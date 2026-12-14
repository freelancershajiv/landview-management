const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const schema=name=>readFileSync(path.join(__dirname,"../cloudflare/migration-staging",name),"utf8");
const CAT="Engineering Bill";
function fixture(){
 const db=new DatabaseSync(":memory:");db.exec(schema("payment-fixture-schema.sql"));db.exec(schema("relief-fixture-schema.sql"));
 db.exec("INSERT INTO fixture_project_caps VALUES ('p1','Engineering Bill',1000000),('p2','Engineering Bill',1000000); INSERT INTO fixture_invoices(id,bill_id,project_id,category,amount_paisa,paid_paisa,status) VALUES ('i1','b1','p1','Engineering Bill',1000000,0,'ISSUED'),('i2','b2','p2','Engineering Bill',1000000,0,'ISSUED')");
 const s=db.prepare("INSERT INTO fixture_relief(id,submission_key,project_id,category,kind,invoice_id,prior_id,amount_paisa,reason,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
 const apply=(id,kind,amount,invoice=null,prior=null)=>s.run(id,"submit-"+id,"p1",CAT,kind,invoice,prior,amount,"Test reason","test-actor","2026-12-15");
 const cap=()=>db.prepare("SELECT collectible_paisa n FROM fixture_project_caps WHERE project_id='p1'").get().n;
 const invoice=()=>db.prepare("SELECT amount_paisa,paid_paisa,due_paisa,status FROM fixture_invoices WHERE id='i1'").get();
 const state=()=>JSON.stringify(["fixture_project_caps","fixture_invoices","fixture_relief","fixture_payments","fixture_receipts"].map(t=>db.prepare("SELECT * FROM "+t+" ORDER BY 1,2").all()));
 return {db,apply,cap,invoice,state};
}
test("Discount changes invoice; write-off and recovery change collectible only",()=>{
 const {db,apply,cap,invoice}=fixture();
 apply("d1","discount",200000,"i1");assert.equal(cap(),800000);assert.equal(invoice().amount_paisa,800000);
 apply("w1","write_off",300000);assert.equal(cap(),500000);assert.equal(invoice().amount_paisa,800000);
 apply("r1","recovery",100000,null,"w1");assert.equal(cap(),600000);assert.equal(invoice().due_paisa,800000);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM fixture_payments").get().n,0);
 db.close();
});
test("Invalid relief events are rejected atomically",()=>{
 const {db,apply,state}=fixture();apply("d1","discount",200000,"i1");apply("w1","write_off",300000);apply("r1","recovery",100000,null,"w1");
 const before=state();
 for(const args of [["bad1","discount",600001,"i1"],["bad2","write_off",600001],["bad3","recovery",200001,null,"w1"],["bad4","recovery",10000,null,"d1"],["bad5","discount",10000,"i2"],["w1","write_off",300000]]){
  assert.throws(()=>apply(...args));assert.equal(state(),before);
 }
 assert.throws(()=>db.exec("DELETE FROM fixture_relief WHERE id='w1'"));assert.equal(state(),before);
 db.close();
});
test("A partial payment and discount cannot produce an overpaid invoice",()=>{
 const {db,apply,cap,invoice,state}=fixture();
 db.prepare("INSERT INTO fixture_payments VALUES (?,?,?,?,?,?,?,?)").run("pay1","submit-pay1","p1",CAT,200000,JSON.stringify([{invoiceId:"i1",amountPaisa:200000}]),"test-actor","2026-12-15");
 const before=state();assert.throws(()=>apply("bad1","discount",800001,"i1"));assert.equal(state(),before);
 apply("d1","discount",800000,"i1");assert.equal(cap(),0);assert.equal(invoice().status,"PAID");assert.equal(invoice().due_paisa,0);
 db.close();
});
