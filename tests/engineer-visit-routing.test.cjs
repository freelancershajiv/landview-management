const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const file=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../cloudflare/production',name),'utf8');

test("Linked visits pin Issue As and block direct copies, historical sends and stale retries",async()=>{
 const {clientSiteVisitDelivery}=await import('../cloudflare/production/site-visit-client-delivery.mjs');
 const sql=new DatabaseSync(':memory:');
 sql.exec(`
 CREATE TABLE projects(id TEXT PRIMARY KEY,project_code,project_name,client_name_snapshot,phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,whatsapp_number_checked_at,whatsapp_group_target);
 CREATE TABLE employees(id,employee_code,status,phone_number);
 CREATE TABLE site_visits(visit_code,project_id,employee_id,created_at);
 CREATE TABLE site_visit_delivery_jobs(visit_code,destination,status,updated_at);
 CREATE TABLE wa_project_groups(project,visits,jid,title,members,revision);
 CREATE TABLE wa_site_visit_client (
 visit_code TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL,
 recipient TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('sending','sent','failed','review')),
 lease TEXT,
 message_id TEXT,
 media_count INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0,
 reason TEXT,
 updated_at TEXT NOT NULL,
 sent_at TEXT
);
 INSERT INTO employees VALUES('a','EMP-0001','Active','01700000001'),('b','EMP-0002','Active','01700000002');
 INSERT INTO projects VALUES('p','LV-001','Test','','01700000003',1,'active','01700000003','2026-12-17','jid:12345@g.us');
 INSERT INTO wa_project_groups VALUES('p',1,'12345@g.us','Test',3,1);
 INSERT INTO site_visits VALUES('old','p','a','2026-12-18');
 `);
 sql.exec(file('whatsapp.sql').split("CREATE TRIGGER")[0]);
 sql.exec(file('engineer-visit-routing.sql'));
 const db={prepare:s=>({bind:(...args)=>({first:()=>sql.prepare(s).get(...args)})})};
 const call=(visitId,action='siteVisitClientClaim',lease)=>clientSiteVisitDelivery(db,{visitId,action,lease},{role:'admin'});
 sql.exec(`UPDATE wa_controls SET enabled=1;
 INSERT INTO site_visits VALUES('new','p','a','2026-12-21');
 INSERT INTO wa_outbox(dedupe,kind,project,reference,created_by,recipient) VALUES('i','invoice','p','i','a','01700000003');`);
 assert.equal(sql.prepare('SELECT status FROM wa_outbox').get().status,'suppressed');
 assert.equal((await call('old')).status,'skipped');
 const claim=await call('new');
 assert.equal(claim.group.employeeId,'EMP-0001');
 assert.equal(claim.expectedPhone,'8801700000001');
 assert.equal((await call('new')).status,'review');
 const check=async()=> (await call('new','siteVisitClientCheck',claim.lease)).allowed;
 assert.equal(await check(),true);
 sql.exec("UPDATE wa_project_groups SET revision=2, visits=0; INSERT INTO site_visits VALUES('paused','p','a','2026-12-21')");
 assert.equal(await check(),false);
 assert.equal((await call('paused')).status,'skipped');
 sql.exec("DELETE FROM wa_project_groups; UPDATE projects SET whatsapp_group_target=NULL; INSERT INTO site_visits VALUES('direct','p','a','2026-12-21')");
 assert.equal(await check(),false);
 assert.equal((await call('direct')).recipient,'8801700000003');
 sql.close();
});

test("Only the registered engineer sends the caption and photo to the reviewed group",async()=>{
 const {deliverEngineerVisit}=await import('../whatsapp-service/group-delivery.mjs');
 const jid='12345@g.us',employeeId='EMP-0001',sent=[];
 const target={subject:'Test',participants:[{},{}]};
 const sock={user:{id:'8801700000001:3@s.whatsapp.net'},groupFetchAllParticipating:async()=>({[jid]:target}),sendMessage:async(to,body)=>{sent.push({to,body});return {key:{id:'ok'}}}};
 const session={state:{sock,connection:'open'},status:()=>({ownershipActive:true})};
 const body={expectedPhone:'8801700000001',message:'Visit report',media:[{mimeType:'image/jpeg',base64:'YWJj'}],group:{employeeId,jid,title:'Test',members:2},idempotencyKey:'project-site-visit:SV-123'};
 const send=()=>deliverEngineerVisit(session,body,employeeId,()=>false);
 target.participants.pop();assert.equal((await send()).ok,false);
 target.participants.push({});sock.user.id='8801700000002@s.whatsapp.net';assert.equal((await send()).ok,false);
 sock.user.id='8801700000001@s.whatsapp.net';assert.equal((await send()).ok,true);
 assert.equal(sent.length,1);assert.equal(sent[0].to,jid);assert.equal(sent[0].body.caption,body.message);
});
