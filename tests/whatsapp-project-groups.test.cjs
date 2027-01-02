const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const file=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
const {DatabaseSync}=require("node:sqlite");
const loadWorker=()=>import("data:text/javascript;base64,"+Buffer.from(file("cloudflare/production/notify.mjs").replace(/^import .*$/gm,"")).toString("base64"));
function setup(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`
 CREATE TABLE projects(id TEXT PRIMARY KEY,project_code TEXT,project_name TEXT,whatsapp_group_target TEXT,whatsapp_group_updates_enabled INTEGER DEFAULT 0,whatsapp_updates_enabled INTEGER DEFAULT 0,whatsapp_number_status,whatsapp_number_checked_at,whatsapp_checked_phone,phone_number_snapshot);
 INSERT INTO projects(id,project_code) VALUES('p','LV-101'),('b','LV-102');
 CREATE TABLE employees(employee_code,status,phone_number);
 INSERT INTO employees VALUES('EMP-0002','Active','8801700000000');
 CREATE TABLE site_visits(visit_code,project_id,visit_date,created_by);
 CREATE TABLE billing_commands(result,actor,submission_key);
 CREATE TABLE invoices(id,project_id,invoice_code,bill_code,status,amount,paid_amount_snapshot,due_amount_snapshot,issue_date);
 CREATE TABLE bills(bill_code,project_id,status,net_amount);
 CREATE TABLE payments(id,project_id,idempotency_key,status,approval_status,amount,payment_date,payment_code,payment_method,ledger_transaction_id,receipt_url);
 CREATE TABLE payment_receipts(payment_id,project_id,receipt_code,status,voided_at,amount,receipt_path);
 CREATE TABLE transactions(id,source_id,credit);
 CREATE TABLE wa_erp_audit(actor,action,reference);
 `);
 sql.exec(file("cloudflare/production/whatsapp.sql").split("CREATE TRIGGER")[0]);
 sql.exec(file("cloudflare/production/project-groups.sql"));
 sql.exec("UPDATE wa_controls SET enabled=1; INSERT INTO wa_heartbeat(sender,connected,verified,sending,seen) VALUES('EMP-0002',1,1,1,unixepoch())");
 const db={prepare:s=>({bind:(...args)=>({first:()=>sql.prepare(s).get(...args),run:()=>sql.prepare(s).run(...args),all:()=>({results:sql.prepare(s).all(...args)})})})};
 return {db,sql};
}
const input={action:"erpSaveRoute",actor:"admin",confirmed:true,revision:0,projectCode:"LV-101",jid:"123456789@g.us",title:"Construction team",members:4,finance:false,billing:false,visits:true};
const poll={action:"poll",code:"EMP-0002",phone:"8801700000000",connected:true,sending:true,groupOK:false};
test("Group opt-in checks project, ownership, revision, confirmation and stale sender",async()=>{
 const {db,sql}=setup(),{submit}=await loadWorker();
 for(const change of [{actor:""},{title:"   "},{confirmed:false},{revision:2},{jid:"invalid"}])assert.ok((await submit(db,{...input,...change})).error);
 sql.exec("UPDATE projects SET whatsapp_group_target='name:Existing team' WHERE id='b'");
 assert.ok((await submit(db,{...input,title:"Existing team"})).error);
 sql.exec("UPDATE projects SET whatsapp_group_target=NULL WHERE id='b'");
 assert.equal((await submit(db,input)).revision,1);
 assert.ok((await submit(db,{...input,projectCode:"LV-102",title:"LV-102 | Reused"})).error);
 assert.ok((await submit(db,input)).error);
 const list=await submit(db,{actor:"admin",action:"erpGroups"});
 assert.equal(list.items[0].visits,true);
 assert.equal(list.items[0].clientEnabled,false);
 assert.equal(list.items[1].revision,0);
 sql.exec("UPDATE wa_heartbeat SET seen=0");
 assert.ok((await submit(db,{...input,revision:1,finance:true})).error);
 assert.equal((await submit(db,{...input,revision:1,visits:false})).revision,2);
});
test("Only new selected events queue, pause cancels pending and reserved jobs",async()=>{
 const {db,sql}=setup(),{submit,bot}=await loadWorker();
 const visit=(id,p="p")=>sql.prepare("INSERT INTO site_visits VALUES(?,?,'2026-12-21','staff')").run(id,p);
 visit("before");await submit(db,input);visit("other","b");visit("new");visit("new");
 assert.equal(sql.prepare("SELECT count(*) n FROM wa_outbox").get().n,1);
 const {job}=await bot(db,poll);
 assert.equal(job.groupTarget,"jid:"+input.jid);
 assert.equal(job.groupMembers,4);assert.match(job.message,/LV-101.*Site visit/);
 visit("pending");await submit(db,{...input,revision:1,visits:false});visit("paused");
 assert.equal(sql.prepare("SELECT count(*) n FROM wa_outbox WHERE status='suppressed'").get().n,2);
});
test("Billing is independent from finance and direct permission, with live invoice and receipt checks",async()=>{
 const {db,sql}=setup(),{submit,bot}=await loadWorker();
 await submit(db,{...input,visits:false,billing:true});
 sql.exec(`
 INSERT INTO invoices VALUES('i','p','INV','B','ISSUED',900,0,900,'2026-12-21');
 INSERT INTO bills VALUES('B','p','Issued',900);
 INSERT INTO billing_commands VALUES('{"saved":1,"kind":"create","status":"ISSUED","invoiceCode":"INV","billCode":"B"}','admin','a');
 INSERT INTO payments VALUES('pay','p','cf-payment:z','POSTED','Approved',500,'2026-12-21','PAY','Cash','t','r');
 INSERT INTO payment_receipts VALUES('pay','p','REC','Issued',NULL,500,'r');
 INSERT INTO transactions VALUES('t','PAY',500);
 INSERT INTO billing_commands VALUES('{"saved":1,"paymentId":"pay","receiptCode":"REC"}','admin','z');
 `);
 assert.equal(sql.prepare("SELECT whatsapp_group_updates_enabled v FROM projects WHERE id='p'").get().v,0);
 for(const expected of [/Invoice issued/,/Payment received/]){
  const {job}=await bot(db,poll);assert.equal(job.groupTarget,"jid:"+input.jid);assert.match(job.message,expected);assert.equal(job.to,undefined);
 }
});

test("Mock delivery requires the exact group ID, title and participant count",async()=>{
 const {cycle}=await import("../whatsapp-service/d1-delivery.mjs");
 for(const scenario of ["missing","renamed","resized","valid"]){
  const calls=[],sent=[];
  const sock={user:{id:poll.phone+"@s.whatsapp.net"},sendMessage:async jid=>{sent.push(jid);return {key:{id:"mock"}}},
   groupFetchAllParticipating:async()=>({[scenario==="missing"?"888888@g.us":input.jid]:{subject:scenario==="renamed"?"Other":input.title,participants:Array(scenario==="resized"?3:4)}})};
  await cycle({code:poll.code,paused:()=>false,session:{state:{connection:"open",sock},status:()=>({ownershipActive:true})},
   api:async({action})=>{calls.push(action);return action==="poll"?{job:{id:"mock",claim:"mock",sender:poll.code,expectedPhone:poll.phone,kind:"finance",groupTarget:"jid:"+input.jid,groupTitle:input.title,groupMembers:4,message:"Mock"}}:{ok:true}}});
  assert.deepEqual(sent,scenario==="valid"?[input.jid]:[]);
  assert.deepEqual(calls,scenario==="valid"?["poll","start","sent"]:["poll","suppress"]);
 }
});

test("Projects stay readable before migration and finance uses the approved ledger trigger",async()=>{
 const {db,sql}=setup(),{submit,bot}=await loadWorker();
 sql.exec("DROP TABLE wa_project_groups");
 assert.equal((await submit(db,{action:"erpGroups",actor:"admin"})).items[0].installed,false);
 sql.exec(file("cloudflare/production/project-groups.sql"));
 sql.exec("CREATE TABLE project_management_ledger(id,project_id,serial_no,entry_date,details,category,debit,credit,cheque_status,approval_status,received_from,paid_to,supplier,source,memo,updated_by,created_by)");
 sql.exec(file("cloudflare/production/project-management-whatsapp.sql"));
 await submit(db,{...input,visits:false,finance:true});
 sql.exec("INSERT INTO project_management_ledger(id,project_id,entry_date,category,debit,credit,approval_status) VALUES('one','p','2026-12-21','Deposit',100,0,'approved')");
 const {job}=await bot(db,poll);
 assert.equal(job.groupTitle,input.title);
 assert.match(job.message,/Balance after transaction/);
});

test("Admin selects one exact destination among duplicate names and must recheck membership changes",async()=>{
 const {stripTypeScriptTypes}=require("node:module");
 const src=stripTypeScriptTypes(file("lib/d1-notifications.ts").replace('import "server-only";',''));
 const groups=["111111@g.us","222222@g.us"].map(jid=>({jid,name:"Construction team",participantCount:3}));
 const writes=[];
 const mock=async(url,opts)=>{
  if(url.endsWith("/groups"))return Response.json({ok:true,groups});
  assert.ok(url.endsWith("/admin"));
  writes.push(JSON.parse(opts.body));
  return Response.json({success:true,data:{revision:1}});
 };
 const code=src.replaceAll("process.env.","env.").replace('import {whatsappHostFetch} from "./whatsapp-host-backoff";','const whatsappHostFetch=(...args)=>mock(...args);').replaceAll("await fetch(","await mock(");
 const mod=await import("data:text/javascript;base64,"+Buffer.from("const env={WHATSAPP_BOT_API_TOKEN:'test',LANDVIEW_NOTIFY_ADMIN_KEY:'test'};let mock;export function setup(fn){mock=fn}\n"+code).toString("base64"));
 mod.setup(mock);
 const {items}=await mod.notifyAdmin({action:"erpGroupChoices",projectCode:"LV-101"},"admin");
 assert.equal(items.length,2);
 assert.equal(items[0].jid,undefined);
 assert.notEqual(items[0].fingerprint,items[1].fingerprint);
 const save={...input,fingerprint:items[1].fingerprint};
 assert.ok((await mod.notifyAdmin({...save,fingerprint:undefined},"admin")).error);
 assert.ok((await mod.notifyAdmin({...save,projectCode:"LV-102"},"admin")).error);
 await mod.notifyAdmin(save,"admin");
 assert.equal(writes[0].jid,"222222@g.us");
 groups[1].participantCount++;
 assert.ok((await mod.notifyAdmin(save,"admin")).error);
 assert.equal(writes.length,1);
});

test("Five-minute check runs with an empty queue, records one result and never sends",async t=>{
 const {db,sql}=setup(),{default:worker,checkBot}=await loadWorker();
 sql.exec(file("cloudflare/production/whatsapp-health.sql"));
 const requests=t.mock.method(globalThis,"fetch",async(url,options)=>{
   assert.equal(url,"https://landview-whatsapp-bot.onrender.com/");
   assert.equal(options.method,"GET");
   assert.equal(options.headers,undefined);
   return Response.json({ok:true,service:"land-view-whatsapp"});
 });
 const tasks=[];
 await worker.scheduled({scheduledTime:300000},{DB:db},{waitUntil:p=>tasks.push(p)});
 await Promise.all(tasks);
 assert.equal(requests.mock.callCount(),1);
 const result=()=>sql.prepare("SELECT * FROM wa_service_health").get();
 assert.equal(result().healthy,1);
 await checkBot(db,600000,async()=>new Response("not ready",{status:503}));
 assert.equal(result().http_status,503);
 assert.equal(result().healthy,0);
 await checkBot(db,900000,async()=>{throw Error("timeout")});
 assert.equal(result().http_status,0);
 await checkBot(db,300000,async()=>Response.json({ok:true,service:"land-view-whatsapp"}));
 assert.equal(result().scheduled_at,900);
 assert.equal(sql.prepare("SELECT count(*) n FROM wa_service_health").get().n,1);
 assert.equal(sql.prepare("SELECT count(*) n FROM wa_outbox").get().n,0);
});
