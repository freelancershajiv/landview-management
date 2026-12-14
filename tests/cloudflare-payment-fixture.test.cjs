const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const schema=readFileSync(path.join(__dirname,"../cloudflare/migration-staging/payment-fixture-schema.sql"),"utf8");
const impl=import("../cloudflare/migration-staging/payment-fixture.mjs");
const CAT="Engineering Bill";
async function fixture(){
 const sql=new DatabaseSync(":memory:");sql.exec(schema);
 const cap=sql.prepare("INSERT INTO fixture_project_caps VALUES(?,?,?)");
 cap.run("p1",CAT,900000);cap.run("p2",CAT,500000);cap.run("p1","Other Services Bill",200000);
 const invoice=sql.prepare("INSERT INTO fixture_invoices(id,bill_id,project_id,category,amount_paisa,paid_paisa,status) VALUES(?,?,?,?,?,?,?)");
 invoice.run("i1","b1","p1",CAT,500000,0,"ISSUED");invoice.run("i2","b2","p1",CAT,500000,0,"ISSUED");invoice.run("i3","b3","p2",CAT,500000,0,"ISSUED");invoice.run("i4","b4","p1","Other Services Bill",200000,0,"ISSUED");
 const db={prepare(query){return {bind(...params){return {query,params};}};},async batch(stmts){sql.exec("BEGIN IMMEDIATE");try{const result=stmts.map(({query,params})=>{const stmt=sql.prepare(query);if(query.startsWith("SELECT"))return {success:true,results:stmt.all(...params)};stmt.run(...params);return {success:true,results:[]};});sql.exec("COMMIT");return result;}catch(e){sql.exec("ROLLBACK");throw e;}}};
 const {recordFixturePayment}=await impl;
 const act=(p)=>recordFixturePayment(db,p,"test-actor");
 const state=()=>JSON.stringify(["fixture_project_caps","fixture_invoices","fixture_payments","fixture_allocations","fixture_receipts","fixture_payment_audit"].map(t=>sql.prepare("SELECT * FROM "+t+" ORDER BY 1,2").all()));
 return {sql,act,state};
}
const base={submissionKey:"submit-001",projectId:"p1",category:CAT,amount:"7500",targets:[{invoiceId:"i1",amount:"5000"},{invoiceId:"i2",amount:"2500"}]};
test("Payment, split allocations, receipt, balance and audit commit together; retries return original receipt",async()=>{
 const {sql,act,state}=await fixture();
 const p=await act(base);assert.equal(p.idempotent,false);assert.equal(p.amount,"7500.00");
 const rows=sql.prepare("SELECT id,paid_paisa,due_paisa,status FROM fixture_invoices WHERE project_id='p1' AND category=? ORDER BY id").all(CAT);
 assert.deepEqual(rows.map(x=>[x.id,x.paid_paisa,x.due_paisa,x.status]),[["i1",500000,0,"PAID"],["i2",250000,250000,"PARTIALLY PAID"]]);
 assert.equal(sql.prepare("SELECT collectible_paisa FROM fixture_project_caps WHERE project_id='p1' AND category=?").get(CAT).collectible_paisa,150000);
 for(const [t,n] of [["fixture_payments",1],["fixture_allocations",2],["fixture_receipts",1],["fixture_payment_audit",1]])assert.equal(sql.prepare("SELECT COUNT(*) n FROM "+t).get().n,n);
 const snapshot=state(),retry=await act({...base,targets:[...base.targets].reverse()});assert.equal(retry.idempotent,true);assert.equal(retry.receiptNo,p.receiptNo);
 await assert.rejects(act({...base,amount:"7501",targets:[{invoiceId:"i1",amount:"5000"},{invoiceId:"i2",amount:"2501"}]}),/Submission key/);
 assert.equal(state(),snapshot);sql.close();
});
test("Invalid, stale and excessive payments cannot change financial state",async()=>{
 const {sql,act,state}=await fixture();await act(base);const snapshot=state();
 const req=(id,amount,targets)=>({...base,submissionKey:id,amount,targets});
 for(const p of [req("bad-0001","100",[{invoiceId:"i3",amount:"100"}]),req("bad-0002","100",[{invoiceId:"i1",amount:"100"}]),req("bad-0003","1500.01",[{invoiceId:"i2",amount:"1500.01"}]),req("bad-0004","100",[{invoiceId:"i2",amount:"50"},{invoiceId:"i2",amount:"50"}]),req("bad-0005","100",[{invoiceId:"i2",amount:"90"}]),req("bad-0006","100",[{invoiceId:"i4",amount:"100"}])]){await assert.rejects(act(p));assert.equal(state(),snapshot);}
 sql.close();
});
test("Injected receipt failure rolls back entire transaction",async()=>{
 const {sql,act,state}=await fixture();const snapshot=state();
 sql.exec("CREATE TRIGGER injected_failure BEFORE INSERT ON fixture_receipts BEGIN SELECT RAISE(ABORT,'receipt failure'); END");
 await assert.rejects(act(base),/receipt failure/);assert.equal(state(),snapshot);sql.close();
});
