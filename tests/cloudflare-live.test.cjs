const {test}=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID,createHmac,createHash,randomBytes}=require("node:crypto");
const {DatabaseSync}=require("node:sqlite");
const {readFileSync}=require("node:fs");
const ledger=import("../cloudflare/production/ledger.mjs");
const directory=import("../cloudflare/production/directory.mjs");
function memory(source){
 const db=new DatabaseSync(":memory:");
 const load=path=>db.exec(readFileSync(path,"utf8"));
 if(source==="auth"){
  load("cloudflare/migration-staging/auth-schema.sql");load("cloudflare/production/identity.sql");
 }else{
  load("tests/fixtures/d1-ledger.sql");load("cloudflare/production/billing.sql");
  db.exec("CREATE TABLE app_permissions(user_key TEXT,permission TEXT,status TEXT,created_at TEXT)");
 }
 function prepare(sql){
  const st=db.prepare(sql);
  const parts=params=>({bind:(...p)=>parts(p),first:()=>st.get(...params),run:()=>st.run(...params),all:()=>({success:true,results:st.all(...params)})});
  return parts([]);
 }
 return {prepare,db,batch(arr){db.exec("BEGIN");try{const rows=arr.map(x=>x.all());db.exec("COMMIT");return rows;}catch(e){db.exec("ROLLBACK");throw e;}}};
}
const actor={role:"admin",userId:"test"},accountId=randomUUID(),date="2026-01-05";
async function setup(){
 const DB=memory(),AUTH_DB=memory("auth");
 const {editDirectory}=await directory;
 const {id}=await editDirectory(DB,{type:"project",code:"LV-900",fields:{project_name:"Demonstration",client_name_snapshot:"Sample client",phone_number_snapshot:"01700000000"}},actor);
 DB.prepare("INSERT INTO accounts(id,account_code,account_name,opening_balance,status,currency,created_at,updated_at) VALUES(?,'TEST','Demo','0','Active','BDT','2026','2026')").bind(accountId).run();
 return {env:{DB,AUTH_DB,MODE:"live"},projectId:id,q:(await ledger).adapter(DB),revision:()=>DB.prepare("SELECT revision FROM billing_data_revision").first().revision};
}
const bill=(s,rev=s.revision())=>({projectId:s.projectId,accountId,kind:"create",submissionKey:randomUUID(),revision:rev,reason:"Agreed project design fee",next:{category:"Engineering Bill",service:"Architectural Design",date,unitPrice:"6000",quantity:"2",discount:"0",status:"Issued"}});
const pay=s=>({projectId:s.projectId,accountId,submissionKey:randomUUID(),revision:s.revision(),paymentDate:date,category:"Engineering Bill",method:"Cash",amount:"5000",targets:[]});
test("D1 billing lifecycle commits one bill, discount, ledger post and matching receipt, with retries and rollback",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const draft=bill(s);
 const rolled=await transact(s.q,"billSubmit",draft,actor,true);
 assert.ok(rolled.rolledBack);assert.equal(db.prepare("SELECT count(*) n FROM bills").first().n,0);
 await transact(s.q,"billSubmit",draft,actor);
 const row=db.prepare("SELECT id FROM bills").first();
 assert.equal((await transact(s.q,"billSubmit",draft,actor)).replayed,true);
 await assert.rejects(transact(s.q,"billSubmit",bill(s,draft.revision),actor),/Refresh/);
 const d={projectId:s.projectId,accountId,submissionKey:randomUUID(),revision:s.revision(),billId:row.id,category:"Engineering Bill",amount:"7000",kind:"discount",effectiveDate:date,notes:"Test only",reason:"Agreed discount"};
 const relief=await transact(s.q,"reliefSubmit",d,actor);assert.equal(relief.dueAfter,"5000.00");
 const payment=pay(s),r=await transact(s.q,"billingSubmit",payment,actor);
 assert.equal(r.allocated,"5000.00");assert.equal((await transact(s.q,"billingSubmit",payment,actor)).receiptCode,r.receiptCode);
 await assert.rejects(transact(s.q,"billingSubmit",{...payment,amount:"7000"},actor),/already used/);
 for(const t of ["bills","invoices","payments","payment_receipts","transactions","payment_invoice_allocations"])assert.equal(db.prepare("SELECT count(*) n FROM "+t).first().n,1);
 const docs=await import("../cloudflare/migration-staging/billing-documents.mjs");
 const receipt=await docs.loadReceiptDocument(s.q,{actor,id:db.prepare("SELECT id FROM payment_receipts").first().id});
 const invoice=await docs.loadInvoiceDocument(s.q,db.prepare("SELECT id FROM invoices").first().id,actor);
 assert.equal(receipt.amount,"5000.00");assert.equal(invoice.due,"0.00");assert.equal(invoice.paid,receipt.amount);
 const auth=await import("../cloudflare/migration-staging/receivable-authority.mjs");
 const snap=await (await import("../cloudflare/migration-staging/worker.mjs")).readInvoiceSnapshot({INTEGRATION_DB:db},true);
 const authority=await auth.loadReceivableAuthority({},async t=>snap[t]);
 assert.equal(authority.totals.due,0);assert.equal(authority.totals.paid,5000);
});
test("Client access is restricted to the matching phone and file, and cannot post or open the staff snapshot",async()=>{
 const {dispatch}=await ledger,{env}=await setup(),now=1700000000;
 const call=(action,items)=>dispatch(env,{...items,action},false,now);
 assert.equal((await call("clientLogin",{projectId:"LV-900",mobile:"01700000001"})).status,401);
 const r=await call("clientLogin",{projectId:"LV-900",mobile:"01700000000"});
 const {accessToken}= (await r.json()).data;
 assert.equal((await (await call("portal",{accessToken})).json()).data.project,"LV-900");
 for(const action of ["snapshot","directory","billingSubmit","editDirectory"])assert.equal((await call(action,{accessToken})).status,403);
 await call("logout",{accessToken});assert.equal((await call("portal",{accessToken})).status,401);
});
test("A valid staff session can post and can be revoked. Preview requests cannot use the session",async()=>{
 const {dispatch}=await ledger,s=await setup(),{env}=s,now=1700000000;
 const {hash}=await import("../cloudflare/migration-staging/vendor/bcrypt.mjs");
 const secret=randomUUID();
 env.AUTH_DB.prepare("INSERT INTO auth_credentials(user_key,auth_user_id,normalized_username,password_hash,role,full_name,active,must_change_password,confirmed) VALUES('test','1','test',?,'admin','Fixture',1,0,1)").bind(await hash(secret,4)).run();
 const call=(action,items,preview=false)=>dispatch(env,{...items,action},preview,now);
 const r=await call("signIn",{userId:"test",password:secret});
 const {accessToken,refreshToken}=(await r.json()).data;
 assert.equal((await call("snapshot",{accessToken},true)).status,403);
 const req={accessToken,payment:bill(s)};assert.equal((await call("billSubmit",req)).status,200);
 const result=await (await call("snapshot",{accessToken})).json();assert.equal(result.data.invoices.length,1);
 await call("logout",{refreshToken});assert.equal((await call("snapshot",{accessToken})).status,401);
});
test("Scope and body bound signatures, timestamp and single use nonce",async()=>{
 const s=await setup(),{env}=s,worker=(await ledger).default;
 env.SERVICE_KEY=randomBytes(32).toString("hex");
 const body=JSON.stringify({action:"getUser"}),nonce=randomBytes(16).toString("hex"),stamp=String(Math.floor(Date.now()/1000));
 const sig=createHmac("sha256",Buffer.from(env.SERVICE_KEY,"hex")).update(["landview-d1/v1","live",stamp,nonce,"POST","/ledger",createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex");
 const go=(txt,mode)=>worker.fetch(new Request("https://example.test/ledger",{method:"POST",body:txt,headers:{"x-lv-time":stamp,"x-lv-id":nonce,"x-lv-signature":sig,"x-lv-scope":mode}}),env,{waitUntil(){}});
 assert.equal((await go(body+" ","live")).status,401);assert.equal((await go(body,"check")).status,401);
 assert.match(await (await go(body,"live")).text(),/sign in again/i);
 assert.match(await (await go(body,"live")).text(),/Unauthorized/);
});
test("Live routes isolate legacy APIs and keep verified public links",async()=>{
 const {liveRoute:r}=await import("../lib/d1-routing.mjs");
 for(const method of ["GET","POST","PUT"])for(const p of ["/api/login-fast","/api/landview","/api/billing/write","/api/cron/invoice-reminders","/api/cloudflare-auth-preview"])assert.equal(r(p,method,true),"block");
 assert.equal(r("/billing","GET",true),"billing");assert.equal(r("/api/d1","POST",false),"block");assert.equal(r("/api/d1","POST",true),"pass");
 assert.equal(r("/api/public/enquiry","POST",false),"pass");assert.equal(r("/verify/receipt/test","GET",false),"pass");
});

async function messaging(){
 const s=await setup(),db=s.env.DB;
 db.db.exec("CREATE TABLE employees(employee_code TEXT,status TEXT,phone_number TEXT); INSERT INTO employees VALUES('EMP-0002','Active','01711111111'),('EMP-0004','Active','01744444444');");
 db.db.exec(readFileSync("cloudflare/production/whatsapp.sql","utf8"));
 db.db.exec(readFileSync("cloudflare/production/whatsapp-erp.sql","utf8"));
 db.db.exec("UPDATE projects SET whatsapp_updates_enabled=1,whatsapp_checked_phone='+8801700000000',whatsapp_number_status='active',whatsapp_number_checked_at='2026-01-01T00:00:00Z'; UPDATE wa_controls SET enabled=1;");
 const {bot,submit,recover,due}=await import("../cloudflare/production/notify.mjs");
 const {cycle}=await import("../whatsapp-service/d1-delivery.mjs");
 const log=[];
 const sock={user:{id:"8801711111111:2@s.whatsapp.net"},onWhatsApp:async n=>[{exists:true,jid:n+"@s.whatsapp.net"}],groupFetchAllParticipating:async()=>({"1@g.us":{subject:"LAND VIEW Finance"}}),
  sendMessage:async(...args)=>{log.push(args);return {key:{id:"FAKE-12345"}}}};
 const state={sock,connection:"open"};
 const run=(override={})=>cycle({code:"EMP-0002",session:{state,status:()=>({ownershipActive:true})},api:input=>bot(db,input),paused:()=>false,...override});
 const send=(action,p)=>submit(db,{action,actor:"test",projectCode:"LV-900",confirmed:true,...p});
 return {s,db,log,sock,run,send,recover,due,bot,history:()=>db.db.prepare("SELECT * FROM wa_outbox ORDER BY rowid").all(),post:async(kind,p,rollback=false)=>(await ledger).transact(s.q,kind,p,actor,rollback)};
}
test("D1 notifications appear only on commit, retry once per command, manual reminders recheck collectible balances",async()=>{
 const {s,db,log,run,send,due,post,history}=await messaging();
 const b=bill(s);
 await post("billSubmit",b,true);assert.equal(history().length,0);
 await post("billSubmit",b);await post("billSubmit",b);
 assert.deepEqual(history().map(r=>r.kind),["invoice"]);
 await run();assert.equal(log.length,1);assert.equal(log[0][0],"8801700000000@s.whatsapp.net");
 assert.match(log[0][1].text,/Invoice issued/);
 assert.equal(await due(db,s.projectId),1200000);
 assert.ok((await send("reminder",{cents:99})).error);
 assert.equal((await send("reminder",{cents:1200000})).queued,true);
 assert.equal((await send("reminder",{cents:1200000})).queued,false);
 const p=pay(s);await post("billingSubmit",p);await post("billingSubmit",p);
 assert.deepEqual(history().map(x=>x.kind),["invoice","reminder","payment","finance"]);
 await run();assert.equal(history()[1].status,"suppressed");
 await run();await run();await run();
 assert.equal(log.length,3);assert.match(log[1][1].text,/Payment received/);assert.equal(log[2][0],"1@g.us");
 assert.deepEqual(history().map(x=>x.status),["sent","suppressed","sent","sent"]);
});
test("Draft issue and changed consent, pause and ownership cannot leak messages",async()=>{
 const {s,db,run,log,post,history}=await messaging();
 const b=bill(s);b.next.status="Draft";await post("billSubmit",b);assert.equal(history().length,0);
 const draft=db.db.prepare("SELECT id,updated_at FROM bills").get();
 await post("billSubmit",{...bill(s),kind:"draft_issue",billId:draft.id,expectedUpdatedAt:draft.updated_at});
 assert.equal(history().length,1);await run({paused:()=>true});await run({code:"EMP-0004"});
 await run({session:null});assert.equal(history()[0].attempts,0);
 db.db.exec("UPDATE projects SET phone_number_snapshot='01711111112'");
 await run();assert.equal(log.length,0);assert.equal(history()[0].status,"suppressed");
 assert.equal(db.db.prepare("SELECT whatsapp_updates_enabled e FROM projects").get().e,0);
});
test("Provider uncertainty cannot auto-resend. Safe registration failure retries and stale jobs expire",async()=>{
 const {s,db,run,bot,sock,post,recover,history}=await messaging();
 await post("billSubmit",bill(s));
 const original=sock.onWhatsApp;
 sock.onWhatsApp=async()=>{throw Error("Unavailable")};await run();assert.equal(history()[0].status,"pending");
 db.db.exec("UPDATE wa_outbox SET next_try=0");sock.onWhatsApp=original;
 let attempts=0;sock.sendMessage=async()=>{attempts++;throw Error("Unclear provider result")};
 await run();await run();assert.equal(attempts,1);assert.equal(history()[0].status,"review");
 await post("billSubmit",bill(s));
 const poll=()=>bot(db,{action:"poll",phone:"8801711111111",code:"EMP-0002",sending:true,connected:true});
 const jobs=await Promise.all([poll(),poll()]);assert.equal(jobs.filter(j=>j.job).length,1);
 db.db.exec("UPDATE wa_outbox SET changed=0 WHERE status='reserved'");await recover(db);assert.equal(history()[1].status,"pending");
});
test("Only EMP-0004 may send a site visit and the photo includes the caption",async()=>{
 const {run,send,sock,log,history,bot,db}=await messaging(),group="abcdefghijklmnopqrstu";
 const visit={date,summary:"Synthetic visit",image:"/9j/QUJD",groupHash:createHash("sha256").update(group).digest("hex")};
 await bot(db,{action:"poll",code:"EMP-0004",phone:"8801744444444",sending:true,connected:true,groupOK:true,groupHash:visit.groupHash});
 assert.ok((await send("visit",visit)).queued);assert.equal((await send("visit",visit)).queued,false);
 await run();assert.equal(log.length,0);assert.equal(history()[0].attempts,0);
 sock.user.id="8801744444444:3@s.whatsapp.net";sock.groupGetInviteInfo=async()=>({id:"2@g.us"});
 sock.groupFetchAllParticipating=async()=>({"2@g.us":{}});
 await run({code:"EMP-0004",siteGroup:group});
 assert.equal(log.length,1);assert.equal(log[0][0],"2@g.us");assert.match(log[0][1].caption,/Synthetic visit/);assert.equal(history()[0].payload,null);
});


test("Project cheque clearing queues once and delivers only to the configured project group",async()=>{
 const {s,db,run,sock,log,history}=await messaging();
 const cols=new Set(db.db.prepare("PRAGMA table_info(projects)").all().map(x=>x.name));
 if(!cols.has("whatsapp_group_updates_enabled"))db.db.exec("ALTER TABLE projects ADD COLUMN whatsapp_group_updates_enabled INTEGER DEFAULT 0");
 if(!cols.has("whatsapp_group_target"))db.db.exec("ALTER TABLE projects ADD COLUMN whatsapp_group_target TEXT");
 db.db.exec("UPDATE projects SET whatsapp_group_updates_enabled=1,whatsapp_group_target='name:FENI HOME'");
 db.db.exec("CREATE TABLE IF NOT EXISTS project_management_ledger(id TEXT PRIMARY KEY,project_id TEXT,serial_no TEXT,entry_date TEXT,details TEXT,category TEXT,debit TEXT,credit TEXT,cheque_status TEXT,approval_status TEXT,updated_by TEXT,created_by TEXT,received_from TEXT,paid_to TEXT,supplier TEXT,source TEXT,memo TEXT)");
 db.db.exec(readFileSync("cloudflare/production/project-management-whatsapp.sql","utf8"));
 const id=randomUUID();
 db.db.prepare("INSERT INTO project_management_ledger(id,project_id,serial_no,entry_date,details,category,debit,credit,cheque_status,approval_status,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,s.projectId,"1408",date,"Fixture cheque","Cheque","200000","0","on_hold","approved","test");
 assert.equal(history().length,1);
 db.db.prepare("UPDATE project_management_ledger SET cheque_status='cashed' WHERE id=?").run(id);
 db.db.prepare("UPDATE project_management_ledger SET cheque_status='cashed' WHERE id=?").run(id);
 assert.equal(history().length,2);
 sock.groupFetchAllParticipating=async()=>({"2@g.us":{subject:"Feni Home"},"3@g.us":{subject:"Other Group"}});
 await run({code:"EMP-0004"});assert.equal(log.length,0);
 await run({readiness:{groupOK:false}});assert.equal(history()[0].status,"suppressed");
 await run({readiness:{groupOK:false}});assert.equal(log.length,1);assert.equal(log[0][0],"2@g.us");
 assert.equal(log[0][1].text,"💰 *Payment Update | LV-900*\n\nCheque Cashed: ৳200,000.00\nDate: 05 Jan 2026\nCategory: Cheque\nFor: Fixture cheque\n\n*Balance after transaction: ৳200,000.00*");
 assert.equal(history()[1].status,"sent");await run();assert.equal(log.length,1);
});


test("Project Management snapshots preserve four delayed expense balances and LV-157 ledger-only accounting",async()=>{
 const {s,db,run,sock,log,history}=await messaging();
 const cols=new Set(db.db.prepare("PRAGMA table_info(projects)").all().map(x=>x.name));
 if(!cols.has("whatsapp_group_updates_enabled"))db.db.exec("ALTER TABLE projects ADD COLUMN whatsapp_group_updates_enabled INTEGER DEFAULT 0");
 if(!cols.has("whatsapp_group_target"))db.db.exec("ALTER TABLE projects ADD COLUMN whatsapp_group_target TEXT");
 db.db.exec("UPDATE projects SET project_code='LV-157',whatsapp_group_updates_enabled=1,whatsapp_group_target='name:FENI HOME'");
 db.db.exec("CREATE TABLE project_management_ledger(id TEXT PRIMARY KEY,project_id TEXT,serial_no TEXT,entry_date TEXT,details TEXT,category TEXT,debit TEXT,credit TEXT,cheque_status TEXT,approval_status TEXT,updated_by TEXT,created_by TEXT,received_from TEXT,paid_to TEXT,supplier TEXT,source TEXT,memo TEXT)");
 const insert=db.db.prepare("INSERT INTO project_management_ledger(id,project_id,serial_no,entry_date,details,category,debit,credit,cheque_status,approval_status,created_by,memo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
 const add=(serial,details,cat,d,c,status=null,memo=null)=>insert.run(randomUUID(),s.projectId,serial,date,details,cat,d,c,status,"approved","test",memo);
 add("1","Sattapur brick funding","Cash","1000000","0");
 add("2","Sattapur brick delivery","Bricks","0","43477.21");
 add("3","Held cheque","Cheque","800000","0","on_hold","CHEQUE_STATUS:ON_HOLD");
 // Start with 956,522.79 (the held cheque adds no available cash).
 db.db.exec(readFileSync("cloudflare/production/project-management-whatsapp.sql","utf8"));
 // Reapply without duplicating triggers.
 db.db.exec(readFileSync("cloudflare/production/project-management-whatsapp.sql","utf8"));
 const expenses=["3205","3205","2105","2105"];
 for(let i=0;i<expenses.length;i++)add(String(i+4),"Fixture expense","Finishing Masonry","0",expenses[i]);
 assert.deepEqual(history().map(r=>JSON.parse(r.payload).balanceCents),[95331779,95011279,94800779,94590279]);
 sock.groupFetchAllParticipating=async()=>({"2@g.us":{subject:"Feni Home"}});
 for(let i=0;i<4;i++)await run({readiness:{groupOK:false}});
 assert.deepEqual(log.map(x=>x[1].text.match(/Balance after transaction: ৳([0-9,.]+)/)[1]),["953,317.79","950,112.79","948,007.79","945,902.79"]);
 const first=history()[0];
 db.db.prepare("INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload) VALUES(?,?,?,?,?,?,?)").run(first.dedupe+":balance-correction-v1","finance",s.projectId,first.reference,first.amount,"test",JSON.stringify({type:"project-ledger",event:"expense",groupTarget:"name:FENI HOME",balanceCents:95331779,correction:true}));
 await run({readiness:{groupOK:false}});
 assert.match(log[4][1].text,/Payment Update Correction/);
 assert.match(log[4][1].text,/Ledger Entry: 4/);
 assert.match(log[4][1].text,/953,317.79/);
 assert.equal(db.db.prepare("SELECT count(*) n FROM project_management_ledger").get().n,7);
 assert.ok(history().every(r=>r.status==="sent"));
});

test("Project location routes allow only authenticated management methods after D1 cutover",async()=>{
 const {managementRoute:m}=await import("../lib/management-routing.mjs");
 const {liveRoute:r}=await import("../lib/d1-routing.mjs");
 assert.equal(m("/api/projects/locations","GET",true),"controller");
 for(const path of ["/api/projects/locations","/api/projects/locations/resolve"]){
  assert.equal(m(path,"POST",true),"controller");
  assert.equal(m(path,"POST",false),"");
  assert.equal(r(path,"POST",false),"block");
  for(const method of ["PUT","PATCH","DELETE"]){assert.equal(m(path,method,true),"");assert.equal(r(path,method,true),"block");}
 }
 assert.equal(m("/api/projects/locations/resolve","GET",true),"");
 assert.equal(r("/api/projects/locations/resolve","GET",true),"block");
 assert.equal(m("/api/projects/new","POST",true),"controller");
 assert.equal(r("/api/bangladesh-locations","GET",true),"pass");
 assert.equal(m("/api/login-fast","POST",true),"");
});


test("Non-financial management write routes are exact and host-scoped",async()=>{
 const {managementRoute:m}=await import("../lib/management-routing.mjs");
 const {liveRoute:r}=await import("../lib/d1-routing.mjs");
 const methods={"admin/project-reference-images":["POST","DELETE"],"admin/public-portfolio":["POST","PATCH"],"admin/website-curation":["PATCH"],"admin/website-leads":["PATCH"]};
 for(const [name,enabled] of Object.entries(methods)){
  const path="/api/"+name;
  assert.equal(m(path,"GET",true),"controller");
  for(const method of ["POST","PUT","PATCH","DELETE"]){
   assert.equal(m(path,method,true),enabled.includes(method)?"controller":"");
   assert.equal(m(path,method,false),"");
   assert.equal(r(path,method,false),"block");
  }
 }
 for(const name of ["billing/write","billing/full-revision-v42","admin/todo","admin/website-analytics","cron/invoice-reminders","admin/whatsapp/client"]){
  assert.equal(m("/api/"+name,"POST",true),"");
  assert.equal(r("/api/"+name,"POST",true),"block");
 }
});


test("new-project creation supplies the required D1 lifecycle phase for both ID modes",async()=>{
 const {compile}=await import("../cloudflare/production/management.mjs");
 const source=readFileSync("app/api/projects/new/route.ts","utf8");
 assert.match(source,/baseRow\.lifecycle_phase\s*=/);
 const match=source.match(/baseRow\.lifecycle_phase\s*=\s*([\s\S]*?);/);
 assert.ok(match);
 const phase=Function("baseRow","return "+match[1]);
 const db=memory();
 for(const [i,status,expected] of [
  [1,["In Progress","Pending","Completed"],"Design Stage"],
  [2,["Completed","Pending","Completed"],"Approval Stage"],
  [3,["Completed","Completed","In Progress"],"Supervision / Construction Stage"],
  [4,["Completed","Completed","Completed"],"Completed"]
 ]){
  const row={project_code:"LV-"+(900+i),project_name:"Fixture",client_name_snapshot:"Test",design_stage_status:status[0],approval_stage_status:status[1],supervision_stage_status:status[2],public_display:true,public_map_enabled:false};
  // The existing production gateway requires the caller to provide this field.
  assert.throws(()=>{const q=compile({action:"insertRows",table:"projects",rows:[row]},"admin")[0];db.prepare(q.sql).bind(...q.args).all()},/NOT NULL.*lifecycle_phase/i);
  row.lifecycle_phase=phase(row);
  assert.equal(row.lifecycle_phase,expected);
  const q=compile({action:"insertRows",table:"projects",rows:[row]},"admin")[0];
  assert.equal(db.prepare(q.sql).bind(...q.args).all().results[0].lifecycle_phase,expected);
 }
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM projects").first().n,4);
 assert.match(source,/insertRows\("projects", \{ \.\.\.baseRow, project_code: code \}\)/);
});

test("Smart Bill Builder atomically creates independent service bills, preserves subcategory names and replays without duplicates",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const one=bill(s),{next,...base}=one;
 const p={...base,nextItems:[{...next,smartService:true,unitPrice:"3000",quantity:"2",discount:"1000"},{...next,smartService:true,service:"Structural Design",unitPrice:"4000",quantity:"2",discount:"0"}]};
 assert.equal((await transact(s.q,"billSubmit",p,actor,true)).rolledBack,true);
 for(const t of ["bills","invoices","invoice_items","billing_commands","billing_events"])assert.equal(db.prepare("SELECT count(*) n FROM "+t).first().n,0);
 const bad={...p,submissionKey:randomUUID(),nextItems:[p.nextItems[0],{...p.nextItems[1],discount:"8001"}]};
 await assert.rejects(transact(s.q,"billSubmit",bad,actor),/Invalid rate/);
 const mixed={...p,submissionKey:randomUUID(),nextItems:[p.nextItems[0],{...p.nextItems[1],category:"Supervision Bill"}]};
 await assert.rejects(transact(s.q,"billSubmit",mixed,actor),/Invalid bill batch/);
 assert.equal(db.prepare("SELECT count(*) n FROM bills").first().n,0);
 const result=await transact(s.q,"billSubmit",p,actor);
 assert.equal(result.count,2);assert.equal(result.net,"13000.00");assert.equal(result.status,"ISSUED");
 assert.equal((await transact(s.q,"billSubmit",p,actor)).replayed,true);
 await assert.rejects(transact(s.q,"billSubmit",{...p,nextItems:[p.nextItems[0],{...p.nextItems[1],discount:"1"}]},actor),/already used/);
 for(const t of ["bills","invoices","invoice_items","billing_events"])assert.equal(db.prepare("SELECT count(*) n FROM "+t).first().n,2);
 assert.equal(db.prepare("SELECT count(*) n FROM billing_commands").first().n,1);
 assert.equal(db.prepare("SELECT count(*) n FROM migration_rehearsal_guard").first().n,0);
 const docs=await import("../cloudflare/migration-staging/billing-documents.mjs");
 const inv=await docs.loadInvoiceDocument(s.q,db.db.prepare("SELECT id FROM invoices WHERE bill_code=?").get(result.bills[0].billCode).id,actor);
 assert.equal(inv.amount,"5000.00");assert.equal(inv.items[0].service,"Architectural Design");
 const r=await transact(s.q,"billingSubmit",pay(s),actor);assert.equal(r.allocated,"5000.00");
});
test("Custom Bangla service names save atomically with standard services and replay safely",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const {next,...base}=bill(s);
 const custom="বিশেষ পরামর্শ";
 const p={...base,nextItems:[{...next,smartService:true},{...next,smartService:true,service:custom,unitPrice:"1200",quantity:"1",discount:"200"}]};
 assert.equal((await transact(s.q,"billSubmit",p,actor,true)).rolledBack,true);
 assert.equal(db.prepare("SELECT count(*) n FROM bills").first().n,0);
 const result=await transact(s.q,"billSubmit",p,actor);
 assert.equal(result.count,2);
 const row=db.db.prepare("SELECT service_name,service_key,net_amount FROM invoice_items WHERE service_name=?").get(custom);
 assert.equal(row.service_name,custom);
 assert.match(row.service_key,/^custom-[a-f0-9]{64}$/);
 assert.equal(row.net_amount,"1000.00");
 assert.equal((await transact(s.q,"billSubmit",p,actor)).replayed,true);
 assert.equal(db.prepare("SELECT count(*) n FROM bills").first().n,2);
});
test("Full bills accept custom 3D Design and both standard 3D subcategories",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const {next,...base}=bill(s);
 const names=["3D Design","3D Design - Exterior","3D Design - Interior"];
 const p={...base,nextItems:names.map(service=>({...next,service,smartService:true,quantity:"1",unitPrice:"15000",discount:"0"}))};
 assert.equal((await transact(s.q,"billSubmit",p,actor,true)).rolledBack,true);
 const result=await transact(s.q,"billSubmit",p,actor);
 assert.equal(result.net,"45000.00");assert.equal(result.count,3);
 assert.deepEqual(db.db.prepare("SELECT service_name FROM invoice_items ORDER BY service_name").all().map(x=>x.service_name),names);
 assert.equal((await transact(s.q,"billSubmit",p,actor)).replayed,true);
 assert.equal(db.prepare("SELECT count(*) n FROM bills").first().n,3);
});

test("New supervision subcategories survive draft issuance and existing invoice document lookup",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const p=bill(s);p.next={...p.next,category:"Supervision Bill",service:"Monthly Supervision",status:"Draft",smartService:true};
 const result=await transact(s.q,"billSubmit",p,actor);
 const old=db.db.prepare("SELECT id,updated_at FROM bills").get();
 await transact(s.q,"billSubmit",{...bill(s),kind:"draft_issue",billId:old.id,expectedUpdatedAt:old.updated_at},actor);
 assert.equal(db.db.prepare("SELECT service_name FROM invoice_items").get().service_name,"Monthly Supervision");
 assert.equal(db.db.prepare("SELECT status FROM invoices").get().status,"ISSUED");
 const custom=bill(s);custom.next={...custom.next,service:"3D Design",smartService:true};
 await transact(s.q,"billSubmit",custom,actor);
 assert.equal(db.db.prepare("SELECT service_name FROM invoice_items WHERE service_name=?").get("3D Design").service_name,"3D Design");
});


test("Phase 4 proposal planner preserves exact accepted totals, categories and legacy discount rounding",async()=>{
 const {planAcceptedProposal}=await import("../cloudflare/production/proposal-transaction.mjs");
 const p={proposal_code:"PROP-FIXTURE",status:"Accepted",gross_amount:"3.00",discount:"1.00",net_amount:"2.00"};
 const items=["A","B","C"].map((item_code,i)=>({item_code,proposal_code:p.proposal_code,service:["Architectural Design","Municipality Approval","Site Supervision"][i],category:["Engineering","Others","Supervision"][i],quantity:"1",rate:"1",amount:"1.00",discount:"0",net_amount:"1.00",status:"Active"}));
 const r=planAcceptedProposal(p,items);
 assert.equal(r.net,"2.00");assert.deepEqual(r.lines.map(x=>x.discount),["0.34","0.33","0.33"]);
 assert.deepEqual(r.lines.map(x=>x.category),["Engineering Bill","Other Services Bill","Supervision Bill"]);
 assert.throws(()=>planAcceptedProposal({...p,net_amount:"2.01"},items),/accepted net/);
 assert.throws(()=>planAcceptedProposal(p,[items[0],items[0],items[2]]),/duplicate/);
 assert.throws(()=>planAcceptedProposal(p,[{...items[0],service:"3D Design"},...items.slice(1)]),/Disabled 3D/);
 for(const service of ["3D Design - Exterior","3D Design - Interior"]){const plan=planAcceptedProposal(p,[{...items[0],service},...items.slice(1)]);assert.equal(plan.lines[0].service,service);assert.equal(plan.net,"2.00");}
 const {canonicalProjectService}=await import("../cloudflare/production/proposal-task-templates.mjs");assert.equal(canonicalProjectService("3D Design - Interior"),"3D Design - Interior");
 const partial=[{...items[0],discount:"0.50",net_amount:"0.50"},...items.slice(1)];
 assert.equal(planAcceptedProposal(p,partial).net,"2.00");
 assert.throws(()=>planAcceptedProposal({...p,discount:"0.25",net_amount:"2.75"},partial),/discounts do not reconcile/);
 assert.throws(()=>planAcceptedProposal({...p,status:"Converted"},items),/unconverted Accepted/);
 assert.throws(()=>planAcceptedProposal({...p,approval_status:"Pending"},items),/approval is required/);
 assert.equal(planAcceptedProposal({...p,discount:"3.00",net_amount:"0.00"},items).lines[0].invoiceStatus,"ADJUSTED");
});
test("Phase 4 proposal discount transaction is admin-only, revision guarded and atomic",async()=>{
 const {updateProposalDiscounts}=await import("../cloudflare/production/proposal-transaction.mjs");
 const db=memory();
 db.db.exec("CREATE TABLE proposals(proposal_code TEXT PRIMARY KEY,prospect_code TEXT,status TEXT,converted_project_code TEXT,gross_amount TEXT,discount TEXT,net_amount TEXT,updated_at TEXT);CREATE TABLE proposal_items(item_code TEXT PRIMARY KEY,proposal_code TEXT,service TEXT,category TEXT,quantity TEXT,rate TEXT,amount TEXT,discount TEXT,net_amount TEXT,status TEXT,updated_at TEXT);CREATE TABLE proposal_activity(activity_code TEXT PRIMARY KEY,proposal_code TEXT,prospect_code TEXT,action TEXT,from_status TEXT,to_status TEXT,performed_by TEXT,performed_at TEXT,details TEXT,user_key TEXT,role TEXT,reference TEXT);INSERT INTO proposals VALUES('PROP-FIXTURE',NULL,'Draft',NULL,'150.00','0.00','150.00','v1');INSERT INTO proposal_items VALUES('A','PROP-FIXTURE','Architectural Design','Engineering','1','100','100.00','0.00','100.00','Active','v1'),('B','PROP-FIXTURE','Soil Test','Others','1','50','50.00','0.00','50.00','Active','v1')");
 const input={proposalCode:"PROP-FIXTURE",expectedUpdatedAt:"v1",items:[{itemCode:"A",expectedUpdatedAt:"v1",discount:"25.11"},{itemCode:"B",expectedUpdatedAt:"v1",discount:"5.01"}]};
 await assert.rejects(updateProposalDiscounts(db,input,{role:"manager",userId:"manager"}),/Administrator/);
 await assert.rejects(updateProposalDiscounts(db,{...input,items:[input.items[0],{...input.items[1],discount:"51"}]},actor),/exceeds/);
 assert.equal(db.prepare("SELECT discount FROM proposals").first().discount,"0.00");
 db.db.exec("CREATE TRIGGER proposal_fixture_failure BEFORE UPDATE ON proposals BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 await assert.rejects(updateProposalDiscounts(db,input,actor),/fixture failure/);
 assert.equal(db.prepare("SELECT discount FROM proposal_items WHERE item_code='A'").first().discount,"0.00");
 assert.equal(db.prepare("SELECT count(*) n FROM proposal_activity").first().n,0);
 db.db.exec("DROP TRIGGER proposal_fixture_failure");
 const saved=await updateProposalDiscounts(db,input,actor);
 assert.equal(saved.discount,"30.12");assert.equal(saved.net,"119.88");
 assert.equal(db.prepare("SELECT net_amount FROM proposal_items WHERE item_code='A'").first().net_amount,"74.89");
 assert.equal(db.prepare("SELECT net_amount FROM proposals").first().net_amount,"119.88");
 assert.equal(db.prepare("SELECT count(*) n FROM proposal_activity").first().n,1);
 await assert.rejects(updateProposalDiscounts(db,input,actor),/changed/);
 assert.equal(db.prepare("SELECT count(*) n FROM migration_rehearsal_guard").first().n,0);
});

async function proposalFixture(){
 const s=await setup(),db=s.env.DB;db.db.exec(readFileSync("tests/fixtures/d1-proposal.sql","utf8"));
 const input={submissionKey:randomUUID(),record:{Client_Name:"Fixture client",Phone:"01700000000",Project_Title:"Fixture proposal",Gross_Amount:400,Discount:40,Net_Amount:360,Validity_Days:30},items:[
 {Service:"Architectural Design",Category:"Engineering",Rate:100,Quantity:1,Discount:10},
 {Service:"Architectural Design",Category:"Engineering",Rate:50,Quantity:2,Discount:5},
 {Service:"Municipality Approval",Category:"Others",Rate:100,Quantity:1,Discount:0},
 {Service:"Site Supervision",Category:"Supervision",Rate:100,Quantity:1,Discount:0}]};
 const tx=await import("../cloudflare/production/proposal-transaction.mjs");
 return {...s,tx,input,db};
}
test("Phase 4 atomic save, acceptance, conversion, invoice, contract, workflow, rollback and replay",async()=>{
 const {tx,input,db,q,revision}=await proposalFixture();
 const count=t=>db.db.prepare("SELECT count(*) AS n FROM "+t).get().n;
 const baseline={projects:count("projects"),clients:count("clients")};
 const saved=await tx.saveProposalTransaction(db,input,actor);
 assert.equal((await tx.saveProposalTransaction(db,input,actor)).replayed,true);
 assert.equal(count("proposals"),1);assert.equal(count("prospective_clients"),1);assert.equal(count("proposal_items"),4);
 await assert.rejects(tx.saveProposalTransaction(db,{...input,record:{...input.record,Project_Title:"changed"}},actor),/already used/);
 const getProposal=()=>db.db.prepare("SELECT * FROM proposals WHERE proposal_code=?").get(saved.proposalId);
 assert.equal(getProposal().net_amount,"360.00");
 assert.equal(getProposal().lifecycle_phase,"Proposal Draft");
 await tx.proposalStatusTransaction(db,{proposalCode:saved.proposalId,op:"status",status:"Prepared"},actor);
 assert.equal(getProposal().lifecycle_phase,"Proposal Draft");
 await tx.proposalStatusTransaction(db,{proposalCode:saved.proposalId,op:"status",status:"Negotiating"},actor);
 assert.equal(getProposal().lifecycle_phase,"Proposal Sent");
 const p=getProposal();
 const edit={...input,submissionKey:randomUUID(),record:{...input.record,Proposal_ID:p.proposal_code,Updated_At:p.updated_at,Discount:50,Net_Amount:350}};
 db.db.exec("CREATE TRIGGER phase4_save_failure BEFORE INSERT ON proposal_items BEGIN SELECT RAISE(ABORT,'save fixture failure'); END");
 await assert.rejects(tx.saveProposalTransaction(db,edit,actor),/save fixture failure/);
 assert.equal(getProposal().net_amount,"360.00");assert.equal(count("proposal_items"),4);
 db.db.exec("DROP TRIGGER phase4_save_failure");
 await tx.saveProposalTransaction(db,edit,actor);
 assert.equal(getProposal().net_amount,"350.00");
 await assert.rejects(tx.saveProposalTransaction(db,{...edit,submissionKey:randomUUID()},actor),/changed/);
 await assert.rejects(tx.convertProposal(db,{proposalCode:p.proposal_code},actor),/Accepted/);
 await tx.proposalStatusTransaction(db,{proposalCode:p.proposal_code,op:"status",status:"Accepted",expectedUpdatedAt:getProposal().updated_at},actor);
 assert.equal(getProposal().lifecycle_phase,"Proposal Accepted");
 const request={proposalCode:p.proposal_code,expectedUpdatedAt:getProposal().updated_at};
 const preview=await tx.previewProposalConversion(db,request,actor);
 assert.equal(preview.nextProjectId,"LV-901");
 assert.equal(preview.netAmount,350);
 await assert.rejects(tx.convertProposal(db,request,{role:"employee",userId:"bad"}),/permission/);
 db.db.exec("INSERT INTO app_permissions VALUES('manager','proposals.convert','Inactive','2026')");
 await assert.rejects(tx.convertProposal(db,request,{role:"manager",userId:"manager"}),/permission/);
 db.db.exec("CREATE TRIGGER phase4_invoice_failure BEFORE INSERT ON invoice_items BEGIN SELECT RAISE(ABORT,'conversion fixture failure'); END");
 await assert.rejects(tx.convertProposal(db,request,actor),/conversion fixture failure/);
 assert.equal(count("projects"),baseline.projects);assert.equal(count("clients"),baseline.clients);
 for(const table of ["bills","invoices","invoice_items","project_contracts","project_contract_services","billing_milestones","project_service_workflows","tasks","drawing_submissions","approvals","project_lifecycle_transitions","billing_events"])assert.equal(count(table),0,table);
 assert.equal(getProposal().status,"Accepted");
 db.db.exec("DROP TRIGGER phase4_invoice_failure");
 const result=await tx.convertProposal(db,request,actor);
 assert.equal(result.projectId,"LV-901");assert.equal(result.billedNet,350);assert.equal(result.billingLines,4);
 assert.equal(getProposal().status,"Converted");
 assert.equal(count("projects"),baseline.projects+1);assert.equal(count("clients"),baseline.clients+1);
 for(const table of ["bills","invoices","invoice_items","billing_milestones","billing_events"])assert.equal(count(table),4,table);
 for(const table of ["project_contract_services","project_service_workflows"])assert.equal(count(table),3,table);
 assert.equal(count("project_contracts"),1);assert.ok(count("tasks")>=9);
 assert.equal(count("drawing_submissions"),1);assert.equal(count("approvals"),1);assert.equal(count("project_lifecycle_transitions"),1);
 assert.equal(db.db.prepare("SELECT sum(CAST(amount AS REAL)) n FROM invoices").get().n,350);
 assert.equal(db.db.prepare("SELECT contract_net FROM project_contracts").get().contract_net,"350.00");
 assert.equal(db.db.prepare("SELECT count(*) n FROM billing_milestones WHERE status='invoiced' AND bill_id IS NOT NULL").get().n,4);
 assert.equal(db.db.prepare("SELECT count(*) n FROM invoice_items WHERE contract_service_id IS NOT NULL AND milestone_id IS NOT NULL").get().n,4);
 assert.equal((await tx.convertProposal(db,request,actor)).alreadyConverted,true);
 assert.equal(count("invoices"),4);assert.equal(count("payments"),0);assert.equal(count("payment_receipts"),0);
 assert.equal(count("migration_rehearsal_guard"),0);
 await assert.rejects(tx.proposalStatusTransaction(db,{proposalCode:p.proposal_code,op:"status",status:"Draft"},actor),/cannot be reopened/);
 const projectId=db.db.prepare("SELECT id FROM projects WHERE project_code=?").get(result.projectId).id;
 const {transact}=await ledger;
 const payment=await transact(q,"billingSubmit",{...pay({projectId,revision}),amount:"20"},actor);
 assert.equal(payment.allocated,"20.00");
 assert.equal(count("payment_receipts"),1);
 const replay=await tx.convertProposal(db,request,actor);assert.equal(replay.alreadyConverted,true);assert.equal(count("payments"),1);
});
test("Phase 4 website lead conversion is atomic and idempotent",async()=>{
 const {tx,input,db}=await proposalFixture();
 const id=randomUUID();
 db.db.prepare("INSERT INTO website_leads(id,lead_code,name,status,priority,services,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(id,"LEAD-FIXTURE","Lead fixture","New","Normal","[]","v1","v1");
 const command={...input,submissionKey:id,sourceLeadId:id};
 db.db.exec("CREATE TRIGGER phase4_lead_failure BEFORE UPDATE ON website_leads BEGIN SELECT RAISE(ABORT,'lead fixture failure'); END");
 await assert.rejects(tx.saveProposalTransaction(db,command,actor),/lead fixture failure/);
 assert.equal(db.db.prepare("SELECT count(*) n FROM proposals").get().n,0);
 db.db.exec("DROP TRIGGER phase4_lead_failure");
 const saved=await tx.saveProposalTransaction(db,command,actor);
 assert.equal(db.db.prepare("SELECT converted_proposal_code FROM website_leads").get().converted_proposal_code,saved.proposalId);
 assert.equal(db.db.prepare("SELECT source_lead_id FROM proposals").get().source_lead_id,id);
 assert.equal((await tx.saveProposalTransaction(db,command,actor)).proposalId,saved.proposalId);
 assert.equal(db.db.prepare("SELECT count(*) n FROM proposals").get().n,1);
});

test("ERP reports use real outbox state and exact submitted text; never requeue sent or uncertain messages",async()=>{
 const {s,db,run,log,history,post}=await messaging();
 const {submit}=await import("../cloudflare/production/notify.mjs");
 const admin=(action,fields={})=>submit(db,{action,actor:"test-admin",...fields});
 const b=bill(s);await post("billSubmit",b);
 const row=history()[0];
 const overview=await admin("erpOverview");assert.equal(overview.counts.find(x=>x.kind==="invoice"&&x.status==="pending").n,1);
 assert.equal((await admin("erpList",{q:"LV-900"})).items[0].id,row.id);
 await run();assert.equal(history()[0].status,"sent");
 const detail=await admin("erpDetail",{id:row.id});assert.equal(detail.body,log[0][1].text);assert.equal(detail.exact,true);
 assert.ok((await admin("erpRetry",{id:row.id,confirmed:true})).error);
 for(const action of ["erpPause","erpRetry","erpGroupToggle","erpAccount"]){assert.ok((await admin(action,{enabled:false,confirmed:true,id:row.id})).error);}
 assert.equal((await admin("erpOverview")).controls.enabled,1);
 assert.equal((await admin("erpAudit")).items.length,0);
 assert.equal(history()[0].status,"sent");assert.equal(log.length,1);
 assert.ok((await submit(db,{action:"erpOverview"})).error);
});

test("WhatsApp ERP reads cannot start or retry a pending delivery",async()=>{
 const {s,db,log,history,post}=await messaging();const {submit}=await import("../cloudflare/production/notify.mjs");await post("billSubmit",bill(s));const row=history()[0];const before=JSON.stringify(history());for(const action of ["erpOverview","erpList","erpGroups","erpAudit","erpDetail"])assert.ok(!(await submit(db,{action,actor:"fixture",id:row.id})).error);assert.equal(JSON.stringify(history()),before);assert.equal(log.length,0);assert.ok((await submit(db,{action:"erpRetry",actor:"fixture",id:row.id,confirmed:true})).error);assert.equal(JSON.stringify(history()),before);
});

test("Issued certificates use authenticated exact owner references, with no request writes or private data exposure",async()=>{
 const {dispatch}=await ledger,{env}=await setup(),now=1700000000;
 const db=env.DB.db;
 db.exec("CREATE TABLE certificates(certificate_code TEXT,type TEXT,category TEXT,subject TEXT,reference TEXT,status TEXT,issued_at TEXT,deleted_at TEXT,verification_token TEXT,nid_no TEXT); CREATE TABLE employees(employee_code TEXT,status TEXT); INSERT INTO employees VALUES('EMP-0004','Active'),('EMP-0002','Active');");
 const insert=db.prepare("INSERT INTO certificates VALUES(?,?,?,?,?,'Active','2026-01-01',NULL,'private-token','private-nid')");
 for(const [id,type,ref] of [["mine","project","LV-900"],["foreign","project","LV-901"],["wrong-type","employee","LV-900"],["staff-mine","employee","EMP-0004"],["staff-other","employee","EMP-0002"],["unlinked","employee",""],["wrong-staff-type","project","EMP-0004"]])insert.run(id,type,type,"Fixture",ref);
 db.exec("UPDATE certificates SET deleted_at='2026-01-02' WHERE certificate_code='foreign'");
 const call=(action,input,preview=false)=>dispatch(env,{...input,action},preview,now);
 const cr=await call("clientLogin",{projectId:"LV-900",mobile:"01700000000"});
 const ct=(await cr.json()).data.accessToken;
 const c=await (await call("myCertificates",{accessToken:ct,payment:{projectId:"LV-901",employeeId:"EMP-0004"}})).json();
 assert.deepEqual(c.data.certificates.map(r=>r.certificateId),["mine"]);
 assert.equal(c.data.certificates[0].signed,1);
 assert.doesNotMatch(JSON.stringify(c),/private-token|private-nid|verification_token|nid_no/);
 assert.equal((await call("myCertificates",{accessToken:ct},true)).status,403);
 const {hash}=await import("../cloudflare/migration-staging/vendor/bcrypt.mjs");
 const secret=randomUUID();
 env.AUTH_DB.prepare("INSERT INTO auth_credentials(user_key,auth_user_id,normalized_username,password_hash,role,full_name,employee_code,active,must_change_password,confirmed) VALUES('staff','2','staff',?,'employee','Fixture','EMP-0004',1,0,1)").bind(await hash(secret,4)).run();
 const er=await call("signIn",{userId:"staff",password:secret});
 const et=(await er.json()).data.accessToken;
 const e=await (await call("myCertificates",{accessToken:et,payment:{employeeId:"EMP-0002"}})).json();
 assert.deepEqual(e.data.certificates.map(r=>r.certificateId),["staff-mine"]);
 await call("logout",{accessToken:ct});
 assert.equal((await call("myCertificates",{accessToken:ct})).status,401);
 assert.equal(db.prepare("SELECT count(*) n FROM certificates").get().n,7);
});

test("issued bill revision is atomic, audited, idempotent and rejects protected history",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 await transact(s.q,"billSubmit",bill(s),actor);
 const read=table=>db.prepare("SELECT * FROM "+table).first();
 const old=read("bills"),invoice=read("invoices"),item=read("invoice_items");
 const edit={...bill(s),kind:"issued_update",billId:old.id,expectedUpdatedAt:old.updated_at,next:{...bill(s).next,service:"Structural Design",unitPrice:"7000",quantity:"2",discount:"1000",smartService:true},reason:"Correct agreed design service and fee"};
 await assert.rejects(transact(s.q,"billSubmit",{...edit,expectedUpdatedAt:"stale"},actor),/changed|Refresh/);
 await assert.rejects(transact(s.q,"billSubmit",{...edit,next:{...edit.next,category:"Other Services Bill"}},actor),/category/);
 await assert.rejects(transact(s.q,"billSubmit",{...edit,next:{...edit.next,date:"2026-01-06"}},actor),/date/);
 await assert.rejects(transact(s.q,"billSubmit",edit,{role:"manager",userId:"manager"}),/Invalid request|Invalid bill edit/);
 assert.ok((await transact(s.q,"billSubmit",edit,actor,true)).rolledBack);
 assert.deepEqual(read("bills"),old);assert.deepEqual(read("invoices"),invoice);assert.deepEqual(read("invoice_items"),item);
 const r=await transact(s.q,"billSubmit",edit,actor);assert.equal(r.net,"13000.00");assert.equal(r.billCode,old.bill_code);assert.equal(r.invoiceCode,invoice.invoice_code);
 assert.equal(read("bills").id,old.id);assert.equal(read("bills").net_amount,"13000.00");assert.equal(read("invoices").id,invoice.id);assert.equal(read("invoices").issue_date,invoice.issue_date);assert.equal(read("invoices").amount,"13000.00");assert.equal(read("invoice_items").id,item.id);assert.equal(read("invoice_items").net_amount,"13000.00");
 const event=db.prepare("SELECT details FROM billing_events WHERE event_key=?").bind("cf-bill:"+edit.submissionKey).first();const audit=JSON.parse(event.details);assert.equal(audit.before.net_amount,old.net_amount);assert.equal(audit.invoiceBefore.id,invoice.id);assert.equal(audit.itemBefore.id,item.id);assert.equal(audit.reason,edit.reason);
 assert.equal((await transact(s.q,"billSubmit",edit,actor)).replayed,true);
 for(const table of ["payments","payment_receipts","transactions","payment_invoice_allocations"])assert.equal(db.prepare("SELECT count(*) n FROM "+table).first().n,0);
 await transact(s.q,"billingSubmit",pay(s),actor);
 await assert.rejects(transact(s.q,"billSubmit",{...edit,revision:s.revision(),submissionKey:randomUUID(),expectedUpdatedAt:read("bills").updated_at},actor),/payment|relief|linkage|reconciliation/);
});

test("invoice control v2 preserves audit history, validates due dates, and rejects duplicate lines atomically",async()=>{
 const s=await setup(),{transact,readBillHistory}=await ledger,db=s.env.DB;
 const base=bill(s);base.next.dueDate="2026-02-01";
 const created=await transact(s.q,"billSubmit",base,actor);
 const read=()=>db.prepare("SELECT * FROM invoices WHERE invoice_code=?").bind(created.invoiceCode).first();
 assert.equal(read().due_date,"2026-02-01");
 const old=db.prepare("SELECT * FROM bills WHERE bill_code=?").bind(created.billCode).first();
 const edit={...bill(s),kind:"issued_update",billId:old.id,expectedUpdatedAt:old.updated_at,next:{...base.next,unitPrice:"8000",dueDate:"2026-02-10"},reason:"Revised agreed design and payment deadline"};
 await transact(s.q,"billSubmit",edit,actor);
 assert.equal(read().due_date,"2026-02-10");
 const history=await readBillHistory(s.q,{project:"LV-900",billCode:created.billCode});
 assert.equal(history.entries.length,2);
 const revision=history.entries.find(e=>e.kind==="issued_update");
 assert.equal(revision.before,"12000.00");assert.equal(revision.after,"16000.00");
 assert.equal(revision.dueDateBefore,"2026-02-01");assert.equal(revision.dueDateAfter,"2026-02-10");
 await assert.rejects(readBillHistory(s.q,{project:"LV-901",billCode:created.billCode}),/Bill unavailable/);
 const invalid=bill(s);invalid.next.dueDate="2026-01-01";
 await assert.rejects(transact(s.q,"billSubmit",invalid,actor),/Invalid payment due date/);
 const duplicate=bill(s),next=duplicate.next;delete duplicate.next;duplicate.nextItems=[next,{...next,unitPrice:"6000.00"}];
 const count=db.prepare("SELECT count(*) n FROM bills").first().n;
 await assert.rejects(transact(s.q,"billSubmit",duplicate,actor),/Duplicate service line/);
 assert.equal(db.prepare("SELECT count(*) n FROM bills").first().n,count);
});

test("Due Bill is non-posting, only linked payments count, original balances and receipt agree",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const {issueDueBill,loadDueBill,dueMatchesCurrent,projectContext}=await import("../cloudflare/production/due-bills.mjs");
 await transact(s.q,"billSubmit",bill(s),actor);
 // Pay 5,000 before issuing; the original 12,000 invoice leaves 7,000 due.
 await transact(s.q,"billingSubmit",pay(s),actor);
 const first=await issueDueBill(s.q,"LV-900",actor);
 assert.equal(first.amount,"7000.00");
 assert.equal(first.reference,"INV-LV-900-DUE");
 assert.equal(first.paid,"0.00");
 assert.equal(first.lines.length,1);
 assert.equal(first.payments.length,0);
 assert.equal((await issueDueBill(s.q,"LV-900",actor)).id,first.id);
 const count=t=>db.prepare("SELECT count(*) n FROM "+t).first().n;
 assert.equal(count("bills"),1);assert.equal(count("invoices"),1);
 assert.equal(count("transactions"),1);assert.equal(count("payments"),1);
 const p={...pay(s),amount:"2000",dueBillId:first.id};
 await assert.rejects(transact(s.q,"billingSubmit",{...p,amount:"8000"},actor),/Payment exceeds/);
 const rolled=await transact(s.q,"billingSubmit",p,actor,true);
 assert.ok(rolled.rolledBack);assert.equal(count("due_bill_payments"),0);
 const result=await transact(s.q,"billingSubmit",p,actor);
 assert.equal((await transact(s.q,"billingSubmit",p,actor)).receiptCode,result.receiptCode);
 const due=await loadDueBill(s.q,{id:first.id});
 assert.equal(due.paid,"2000.00");assert.equal(due.remaining,"5000.00");
 assert.equal(due.payments[0].receiptCode,result.receiptCode);
 assert.equal(dueMatchesCurrent(due,await projectContext(s.q,"LV-900")),true);
 assert.equal(db.prepare("SELECT due_amount_snapshot FROM invoices").first().due_amount_snapshot,"5000.00");
 assert.equal(count("payments"),2);assert.equal(count("transactions"),2);assert.equal(count("due_bill_payments"),1);
 // A direct main-invoice payment does not count as payment against the earlier Due Bill.
 await transact(s.q,"billingSubmit",{...pay(s),amount:"1000"},actor);
 const stale=await loadDueBill(s.q,{id:first.id});
 assert.equal(stale.paid,"2000.00");assert.equal(dueMatchesCurrent(stale,await projectContext(s.q,"LV-900")),false);
 await assert.rejects(transact(s.q,"billingSubmit",{...pay(s),amount:"1000",dueBillId:first.id},actor),/Refresh project/);
 const next=await issueDueBill(s.q,"LV-900",actor);
 assert.notEqual(next.id,first.id);assert.equal(next.reference,"INV-LV-900-DUE-R02");assert.equal(next.amount,"4000.00");assert.equal(next.paid,"0.00");
 assert.equal((await loadDueBill(s.q,{id:first.id})).superseded,true);
 assert.equal((await loadDueBill(s.q,{id:first.id})).reference,first.reference);
 const {dueReceiptReference}=await import("../cloudflare/production/due-bills.mjs");
 const receiptId=db.prepare("SELECT id FROM payment_receipts WHERE receipt_code=?").bind(result.receiptCode).first().id;
 assert.equal(await dueReceiptReference(s.q,receiptId),first.reference);
 await transact(s.q,"billingSubmit",{...pay(s),amount:"4000",dueBillId:next.id},actor);
 assert.equal((await loadDueBill(s.q,{id:next.id})).remaining,"0.00");
 assert.equal(Number(db.prepare("SELECT due_amount_snapshot FROM invoices").first().due_amount_snapshot),0);
 assert.equal(count("bills"),1);assert.equal(count("invoices"),1);assert.equal(count("transactions"),4);assert.equal(count("due_bill_payments"),2);
});

test("Due Bill excludes fully paid lines, respects discounts and write-offs across service categories",async()=>{
 const s=await setup(),{transact,dispatch}=await ledger;
 const {issueDueBill,loadDueBill}=await import("../cloudflare/production/due-bills.mjs");
 await transact(s.q,"billSubmit",bill(s),actor);
 await transact(s.q,"billingSubmit",{...pay(s),amount:"12000"},actor);
 for(const [category,service,unitPrice,discount] of [["Other Services Bill","Digital Land Survey","4000","1000"],["Other Services Bill","Soil Test","6000","0"],["Supervision Bill","Site Visit","2000","0"]]){
  const req=bill(s);await transact(s.q,"billSubmit",{...req,next:{...req.next,category,service,unitPrice,quantity:"1",discount}},actor);
 }
 await transact(s.q,"reliefSubmit",{projectId:s.projectId,accountId,submissionKey:randomUUID(),revision:s.revision(),category:"Supervision Bill",amount:"1000",kind:"write_off",effectiveDate:date,notes:"Test only",reason:"Approved write-off"},actor);
 const first=await issueDueBill(s.q,"LV-900",actor);
 assert.equal(first.amount,"10000.00");assert.equal(first.lines.length,3);
 assert.ok(first.lines.every(l=>l.category!=="Engineering Bill"));
 const quoted={...pay(s),category:"Other Services Bill",dueBillId:first.id,amount:"5000"};
 await transact(s.q,"billingSubmit",quoted,actor);
 const d=await loadDueBill(s.q,{id:first.id});assert.equal(d.paid,"5000.00");assert.equal(d.remaining,"5000.00");
 const result=await dispatch(s.env,{action:"dueBillVerify",payment:{id:first.id}},false,1700000000);
 assert.equal(result.status,200);
 const {data}=await result.json();assert.equal(data.reference,"INV-LV-900-DUE");assert.equal(data.paid,"5000.00");assert.equal(data.current,true);assert.equal(data.projectId,undefined);assert.equal(data.lines[0].billId,undefined);
 assert.equal((await dispatch(s.env,{action:"dueBillVerify",payment:{id:first.id}},true,1700000000)).status,403);
 const receipt=s.env.DB.prepare("SELECT verification_token FROM payment_receipts WHERE receipt_code=?").bind(d.payments[0].receiptCode).first();
 const response=await dispatch(s.env,{action:"dueBillReceiptReference",payment:{token:receipt.verification_token}},false,1700000000);
 assert.equal((await response.json()).data.reference,first.reference);
});

test("Due Bill detailed descriptions and source rates survive legacy document display without posting",async()=>{
 const s=await setup(),{transact}=await ledger;
 const {issueDueBill,loadDueBill}=await import("../cloudflare/production/due-bills.mjs");
 for(const [unitPrice,quantity,discount] of [["1000","2","100"],["2000","3","200"]]){
  const req=bill(s);await transact(s.q,"billSubmit",{...req,next:{...req.next,category:"Supervision Bill",service:"Site Visit",unitPrice,quantity,discount}},actor);
 }
 const db=s.env.DB;
 const raw=(await s.q({sql:"SELECT id FROM bills ORDER BY id"}))[0].results;
 for(let i=0;i<raw.length;i++){
  const desc=["Water Tank & Roof Top 3D Design","Basement to 6th Floor Finishing Supervision"][i];
  db.prepare("UPDATE bills SET description=? WHERE id=?").bind(desc,raw[i].id).run();
 }
 const doc=await issueDueBill(s.q,"LV-900",actor);
 assert.equal(doc.amount,"7700.00");
 assert.deepEqual(new Set(doc.lines.map(l=>l.service)),new Set(["Water Tank & Roof Top 3D Design","Basement to 6th Floor Finishing Supervision"]));
 assert.deepEqual(new Set(doc.lines.map(l=>Number(l.quantity))),new Set([2,3]));
 const legacy=doc.lines.map(l=>({billId:l.billId,invoiceCode:l.invoiceCode,category:l.category,service:"Site Visit",amount:l.amount}));
 // Recreate the old generic label from each underlying item.
 for(const line of legacy)line.service=db.prepare("SELECT service_name FROM invoice_items WHERE bill_id=?").bind(line.billId).first().service_name;
 const old=JSON.stringify(legacy);
 db.prepare("UPDATE due_bill_documents SET lines=? WHERE id=?").bind(old,doc.id).run();
 const loaded=await loadDueBill(s.q,{id:doc.id});
 assert.equal(loaded.id,doc.id);assert.equal(loaded.amount,doc.amount);assert.equal(loaded.paid,"0.00");
 assert.deepEqual(new Set(loaded.lines.map(l=>l.service)),new Set(doc.lines.map(l=>l.service)));
 assert.equal(db.prepare("SELECT lines FROM due_bill_documents WHERE id=?").bind(doc.id).first().lines,old);
 assert.equal(db.prepare("SELECT count(*) n FROM transactions").first().n,0);
});


test("Due Bill fails closed on missing payment links and inconsistent allocation or receipt evidence",async()=>{
 const s=await setup(),{transact,dispatch}=await ledger,db=s.env.DB;
 const {issueDueBill,loadDueBill}=await import("../cloudflare/production/due-bills.mjs");
 await transact(s.q,"billSubmit",bill(s),actor);
 const doc=await issueDueBill(s.q,"LV-900",actor);
 const missing=randomUUID();
 db.prepare("INSERT INTO due_bill_payments(payment_id,due_bill_id) VALUES(?,?)").bind(missing,doc.id).run();
 await assert.rejects(loadDueBill(s.q,{id:doc.id}),/payment linkage mismatch/);
 db.prepare("DELETE FROM due_bill_payments WHERE payment_id=?").bind(missing).run();
 await transact(s.q,"billingSubmit",{...pay(s),amount:"2000",dueBillId:doc.id},actor);
 assert.equal((await loadDueBill(s.q,{id:doc.id})).paid,"2000.00");
 const receipt=db.prepare("SELECT id,amount FROM payment_receipts").first();
 db.prepare("UPDATE payment_receipts SET amount='1999.00' WHERE id=?").bind(receipt.id).run();
 await assert.rejects(loadDueBill(s.q,{id:doc.id}),/receipt mismatch/);
 await assert.rejects(dispatch(s.env,{action:"dueBillVerify",payment:{id:doc.id}},false,1700000000),/receipt mismatch/);
 db.prepare("UPDATE payment_receipts SET amount=? WHERE id=?").bind(receipt.amount,receipt.id).run();
 const allocation=db.prepare("SELECT id,invoice_code FROM payment_invoice_allocations").first();
 db.prepare("UPDATE payment_invoice_allocations SET invoice_code='INCORRECT' WHERE id=?").bind(allocation.id).run();
 await assert.rejects(loadDueBill(s.q,{id:doc.id}),/allocation mismatch/);
 db.prepare("UPDATE payment_invoice_allocations SET invoice_code=? WHERE id=?").bind(allocation.invoice_code,allocation.id).run();
 const repaired=await loadDueBill(s.q,{id:doc.id});
 assert.equal(repaired.remaining,"10000.00");
 for(const table of ["bills","invoices","payments","transactions","due_bill_payments","payment_receipts"])assert.equal(db.prepare("SELECT count(*) n FROM "+table).first().n,1);
});

test("Invoice 2.2 reconciliation detects evidence gaps, audits review and safely restores an existing source link",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const {reconciliationSnapshot,reconcile}=await import("../cloudflare/production/reconciliation.mjs");
 const admin={...actor,edit:true};
 await transact(s.q,"billSubmit",bill(s),actor);
 await transact(s.q,"billingSubmit",pay(s),actor);
 let snapshot=await reconciliationSnapshot(s.q);
 assert.equal(snapshot.cases.length,0);
 const b=db.prepare("SELECT id FROM bills").first(),p=db.prepare("SELECT id,ledger_transaction_id,ledger_transaction_code FROM payments").first();
 db.prepare("UPDATE bills SET discount='1000.00',status='Paid' WHERE id=?").bind(b.id).run();
 db.prepare("UPDATE payments SET ledger_transaction_id=NULL,ledger_transaction_code=NULL WHERE id=?").bind(p.id).run();
 snapshot=await reconciliationSnapshot(s.q);
 assert.deepEqual(snapshot.cases.map(c=>c.type).sort(),["historical_paid","invoice_amount","ledger_reference"]);
 const gap=snapshot.cases.find(c=>c.type==="invoice_amount");
 assert.equal(gap.difference,"1000.00");
 const link=snapshot.cases.find(c=>c.type==="ledger_reference");assert.equal(link.link.id,p.ledger_transaction_id);assert.equal(link.difference,"0.00");
 const original=Object.fromEntries(["bills","invoices","transactions","payment_invoice_allocations","payment_receipts","due_bill_documents"].map(t=>[t,db.prepare("SELECT * FROM "+t).all().results]));
 const request={caseId:gap.caseId,fingerprint:gap.fingerprint,decision:"reviewed",reason:"Original invoice checked against signed evidence",submissionKey:randomUUID()};
 await assert.rejects(reconcile(s.q,request,{role:"manager",userId:"manager",edit:true}),/Administrator/);
 await reconcile(s.q,request,admin);
 assert.equal((await reconcile(s.q,request,admin)).replayed,true);
 await assert.rejects(reconcile(s.q,{...request,reason:"Different reason must not replay"},admin),/Submission key/);
 assert.equal((await reconciliationSnapshot(s.q)).cases.find(c=>c.caseId===gap.caseId).review,"reviewed");
 const linkRequest={caseId:link.caseId,fingerprint:link.fingerprint,decision:"link",reason:"Verified original cash deposit reference",submissionKey:randomUUID()};
 db.prepare("UPDATE transactions SET credit='4999.00' WHERE id=?").bind(p.ledger_transaction_id).run();
 await assert.rejects(reconcile(s.q,linkRequest,admin),/Refresh reconciliation/);
 db.prepare("UPDATE transactions SET credit='5000.00' WHERE id=?").bind(p.ledger_transaction_id).run();
 await reconcile(s.q,linkRequest,admin);
 assert.equal((await reconcile(s.q,linkRequest,admin)).replayed,true);
 assert.equal(db.prepare("SELECT ledger_transaction_id FROM payments").first().ledger_transaction_id,p.ledger_transaction_id);
 assert.equal((await reconciliationSnapshot(s.q)).cases.some(c=>c.type==="ledger_link"||c.type==="ledger_reference"),false);
 assert.equal((await reconciliationSnapshot(s.q)).history.length,2);
 for(const [t,rows] of Object.entries(original))assert.deepEqual(db.prepare("SELECT * FROM "+t).all().results,rows);
 assert.equal(db.prepare("SELECT count(*) n FROM payments").first().n,1);
 db.prepare("UPDATE bills SET discount='2000.00' WHERE id=?").bind(b.id).run();
 assert.equal((await reconciliationSnapshot(s.q)).cases.find(c=>c.caseId===gap.caseId).review,"open");
});
test("Invoice 2.2 never links a mere same-date/amount candidate without established payment source",async()=>{
 const s=await setup(),{transact}=await ledger,db=s.env.DB;
 const {reconciliationSnapshot,reconcile}=await import("../cloudflare/production/reconciliation.mjs");
 await transact(s.q,"billSubmit",bill(s),actor);await transact(s.q,"billingSubmit",pay(s),actor);
 db.prepare("UPDATE payments SET ledger_transaction_id=NULL,ledger_transaction_code=NULL").run();
 db.prepare("UPDATE transactions SET source_id=NULL,source_type='MANUAL'").run();
 const c=(await reconciliationSnapshot(s.q)).cases.find(c=>c.type==="ledger_link");
 assert.equal(c.link,null);assert.equal(c.evidence.candidates.length,1);
 await assert.rejects(reconcile(s.q,{caseId:c.caseId,fingerprint:c.fingerprint,decision:"link",reason:"Same date is insufficient evidence",submissionKey:randomUUID()},{...actor,edit:true}),/No safe transaction link/);
 assert.equal(db.prepare("SELECT ledger_transaction_id FROM payments").first().ledger_transaction_id,null);
});

test("Lifecycle history and installment revisions are non-posting and scoped to the project",async()=>{
 const s=await setup(),{transact}=await ledger,admin={...actor,edit:true};
 const {issueDueBill}=await import("../cloudflare/production/due-bills.mjs");
 const {lifecycle,saveLifecycle,validateInstallments}=await import("../cloudflare/production/billing-lifecycle.mjs");
 await transact(s.q,"billSubmit",bill(s),actor);
 const first=await issueDueBill(s.q,"LV-900",actor);
 let data=await lifecycle(s.q,{project:"LV-900"},admin);
 assert.equal(data.collectible,"12000.00");assert.equal(data.due[0].id,first.id);assert.equal(data.due[0].current,true);
 const input={kind:"plan",project:"LV-900",revision:s.revision(),previous:null,submissionKey:randomUUID(),note:"Approved client installment plan",schedule:[{date:"2027-01-01",label:"First milestone",amount:"6000.25"}]};
 const saved=await saveLifecycle(s.q,input,admin);assert.equal(saved.total,"6000.25");
 assert.equal((await saveLifecycle(s.q,input,admin)).replayed,true);
 await assert.rejects(saveLifecycle(s.q,{...input,submissionKey:randomUUID()},admin),/Refresh/);
 await assert.rejects(saveLifecycle(s.q,{...input,submissionKey:randomUUID()}, {...admin,role:"manager"}),/Invalid/);
 assert.throws(()=>validateInstallments([{date:"2027-02-30",label:"Bad date",amount:"1"}],100n),/Invalid/);
 assert.throws(()=>validateInstallments([{date:"2027-01-01",label:"Too much",amount:"12000.01"}],1200000n),/exceeds/);
 await transact(s.q,"billingSubmit",pay(s),actor);
 const second=await issueDueBill(s.q,"LV-900",actor);
 data=await lifecycle(s.q,{project:"LV-900"},admin);
 assert.equal(data.collectible,"7000.00");assert.equal(data.due[0].id,second.id);assert.equal(data.due[1].id,first.id);assert.equal(data.due[1].paid,"0.00");assert.equal(data.due[1].superseded,true);assert.equal(data.plans[0].key,saved.key);assert.equal(data.timeline.filter(r=>r.kind==="Payment").length,1);assert.equal(data.receipts[0].printable,true);
 const counts=()=>Object.fromEntries(["bills","invoices","payments","payment_receipts","transactions","payment_invoice_allocations"].map(t=>[t,s.env.DB.prepare("SELECT count(*) n FROM "+t).first().n]));
 const before=counts();
 const latest={...input,revision:s.revision(),previous:saved.key,submissionKey:randomUUID(),schedule:[]};
 await saveLifecycle(s.q,latest,admin);
 assert.deepEqual(counts(),before);assert.equal((await lifecycle(s.q,{project:"LV-900"},admin)).plans.length,2);
 const cp=await saveLifecycle(s.q,{kind:"checkpoint",project:"LV-900",month:"2026-01",revision:s.revision(),previous:null,submissionKey:randomUUID(),note:"Reviewed original accounting evidence"},admin);
 assert.equal(cp.month,"2026-01");assert.equal(cp.entries.length,2);assert.match(cp.entryFingerprint,/^[a-f0-9]{64}$/);assert.deepEqual(counts(),before);
});
