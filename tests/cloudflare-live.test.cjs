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
