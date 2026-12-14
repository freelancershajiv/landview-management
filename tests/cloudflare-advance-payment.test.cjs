const {test}=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const engine=import("../cloudflare/migration-staging/advance-payment.mjs");
const project={id:randomUUID(),project_code:"LV-FIXTURE",client_name_snapshot:"Synthetic"};
const account={id:randomUUID(),account_code:"ACC-FIXTURE",account_name:"Office Cash",status:"Active",currency:"BDT"};
const actor={userId:"fixture-admin",role:"admin"},now=new Date("2026-12-14T20:00:00Z");
const input={projectId:project.id,accountId:account.id,submissionKey:randomUUID(),category:"Engineering Bill",method:"Cash",amount:"10000.01",paymentDate:"2026-12-15"};
test("Advance transaction has exact money and guarded no-bill eligibility",async()=>{
 const {prepareAdvancePayment}=await engine;
 const p=await prepareAdvancePayment(input,project,account,actor,now);
 assert.equal(p.amount,"10000.01");
 assert.match(p.statements[0].sql,/NOT EXISTS\(SELECT 1 FROM bills WHERE project_id=\?\)/);
 assert.match(p.statements[0].sql,/NOT EXISTS\(SELECT 1 FROM invoices WHERE project_id=\?\)/);
 assert.equal(p.statements.length,7);
 for(const s of p.statements)assert.equal((s.sql.match(/\?/g)||[]).length,(s.params||[]).length);
 assert.equal(p.statements.filter(s=>s.sql.startsWith("INSERT INTO payments ")).length,1);
 assert.equal(p.statements.filter(s=>s.sql.startsWith("INSERT INTO payment_receipts ")).length,1);
 assert.equal(p.statements.filter(s=>s.sql.startsWith("INSERT INTO transactions")).length,1);
});
test("Rejects invalid amount, invalid calendar date, future date, role and inactive account",async()=>{
 const {prepareAdvancePayment}=await engine;
 for(const change of [{amount:"0"},{amount:"-1"},{amount:"1.001"},{paymentDate:"2026-02-30"},{paymentDate:"2026-12-16"},{projectId:randomUUID()},{category:"Expense"},{method:"unknown"}])await assert.rejects(prepareAdvancePayment({...input,...change},project,account,actor,now));
 await assert.rejects(prepareAdvancePayment(input,project,account,{role:"client",userId:"fixture-client"},now));
 await assert.rejects(prepareAdvancePayment(input,project,{...account,status:"Inactive"},actor,now));
});
test("Writes disabled by default, replay requires matching fingerprint",async()=>{
 const {recordAdvancePayment,prepareAdvancePayment}=await engine;
 let calls=0;const reject=async()=>{calls++;throw Error("Unexpected query");};
 await assert.rejects(recordAdvancePayment(reject,input,project,account,actor,{now}),/disabled/);
 assert.equal(calls,0);
 const plan=await prepareAdvancePayment(input,project,account,actor,now);
 const db=async request=>{assert.ok(request.sql.startsWith("SELECT id,payment_code"));return [{success:true,results:[{id:"fixture-existing",payment_code:"PAY-FIXTURE",amount:"10000.01",billing_request_fingerprint:plan.fingerprint}]}];};
 assert.equal((await recordAdvancePayment(db,input,project,account,actor,{allowWrites:true,now})).replayed,true);
 await assert.rejects(recordAdvancePayment(db,{...input,amount:"10001.01"},project,account,actor,{allowWrites:true,now}),/different payment/);
});
test("Rehearsal succeeds only on intentional rollback",async()=>{
 const {recordAdvancePayment}=await engine;
 const db=async request=>{assert.match(request.batch.at(-1).sql,/rollback/);throw Error("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK");};
 assert.deepEqual(await recordAdvancePayment(db,input,project,account,actor,{rehearse:true,now}),{rehearsed:true,rolledBack:true});
 await assert.rejects(recordAdvancePayment(async()=>{throw Error("CHECK constraint failed")},input,project,account,actor,{rehearse:true,now}),/CHECK constraint/);
 await assert.rejects(recordAdvancePayment(async request=>request.batch.map(()=>({success:true})),input,project,account,actor,{rehearse:true,now}),/did not report|failed to roll back/);
});
