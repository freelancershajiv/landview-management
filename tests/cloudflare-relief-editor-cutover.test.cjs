const {test}=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const core=import("../cloudflare/migration-staging/receivable-authority.mjs");
const relief=import("../cloudflare/migration-staging/relief-engine.mjs");
const editor=import("../cloudflare/migration-staging/bill-editor.mjs");
const routes=import("../lib/cloudflare-cutover-policy.mjs");
const project={id:randomUUID(),project_code:"LV-FIXTURE",project_name:"Fixture",client_name_snapshot:"Fixture"};
const account={id:randomUUID(),account_code:"ACC-FIXTURE",account_name:"Cash",status:"Active",currency:"BDT"};
const actor={role:"admin",userId:"fixture-admin"},now=new Date("2026-12-15T01:00:00Z"),billId=randomUUID(),invoiceId=randomUUID();
async function context(empty=false){
 const data={bills:empty?[]:[{id:billId,project_id:project.id,bill_code:"B-1",billing_category:"Engineering Bill",category:"Engineering Bill",status:"Issued",amount:"12000.00",discount:"0.00",net_amount:"12000.00"}],invoices:empty?[]:[{id:invoiceId,project_id:project.id,bill_code:"B-1",invoice_code:"INV-B-1",category:"Engineering Bill",status:"ISSUED",amount:"12000.00",paid_amount_snapshot:"0.00",due_amount_snapshot:"12000.00"}],invoice_items:empty?[]:[{id:randomUUID(),bill_id:billId,invoice_id:invoiceId,bill_code:"B-1",gross_amount:"12000.00",discount_amount:"0.00",net_amount:"12000.00",service_key:"architectural-design",service_name:"Architectural Design"}],payments:[],payment_invoice_allocations:[],billing_adjustments:[],billing_writeoff_log:[]};
 return {revision:0,project,account,data,authority:await (await core).loadReceivableAuthority({},async t=>data[t])};
}
const input={projectId:project.id,accountId:account.id,category:"Engineering Bill",amount:"7000",effectiveDate:"2026-12-15",reason:"Authorized fixture change",notes:"Synthetic only",billId,submissionKey:randomUUID()};
test("Discount and write-off use canonical collectible cap",async()=>{
 const {buildRelief}=await relief,ctx=await context();
 const d=await buildRelief({...input,kind:"discount"},ctx,actor,now);
 assert.equal(d.result.dueAfter,"5000.00");assert.equal(d.result.amount,"7000.00");
 assert.equal(ctx.data.bills[0].discount,"0.00");
 const w=await buildRelief({...input,kind:"write_off"},ctx,actor,now);assert.equal(w.result.dueAfter,"5000.00");
 const z=await buildRelief({...input,kind:"discount",amount:"12000"},ctx,actor,now);assert.equal(z.result.dueAfter,"0.00");
 await assert.rejects(buildRelief({...input,kind:"discount",amount:"12000.01"},ctx,actor,now),/exceeds/);
 await assert.rejects(buildRelief({...input,kind:"recovery",method:"Cash"},ctx,actor,now),/active write-off/);
 await assert.rejects(buildRelief({...input,kind:"discount"},ctx,{role:"client",userId:"client"},now));
 for(const s of d.statements)assert.equal((s.sql.match(/\?/g)||[]).length,(s.params||[]).length);
});
test("Bill editor creates correct invoice and prevents unsafe changes",async()=>{
 const {buildBillEdit}=await editor,ctx=await context(true);
 const req={kind:"create",projectId:project.id,accountId:account.id,submissionKey:randomUUID(),reason:"Authorized fixture creation",next:{category:"Engineering Bill",service:"Architectural Design",unitPrice:"12000",quantity:"1",discount:"7000",date:"2026-12-15",status:"Issued"}};
 const r=await buildBillEdit(req,ctx,actor,now);assert.equal(r.result.net,"5000.00");assert.equal(r.result.status,"ISSUED");
 for(const s of r.statements)assert.equal((s.sql.match(/\?/g)||[]).length,(s.params||[]).length);
 await assert.rejects(buildBillEdit({...req,next:{...req.next,discount:"12001"}},ctx,actor,now));
 await assert.rejects(buildBillEdit({...req,kind:"draft_update",billId},await context(),actor,now),/unpaid drafts/);
 const ctx2=await context(true);ctx2.authority.payments=[{projectId:project.id,effective:true,unallocated:100}];
 await assert.rejects(buildBillEdit(req,ctx2,actor,now),/advances/);
});
test("Strict cutover never falls back to legacy APIs",async()=>{
 const {managementCutoverRoute:r}=await routes;
 for(const path of ["/api/landview","/api/landview-hybrid","/api/billing/service-payments","/api/cron/invoice-reminders","/api/admin/expenses","/api/session-refresh","/client/billing/LV-045"])assert.equal(r(path,"GET").action,"block");
 assert.equal(r("/api/landview","POST").action,"block");assert.equal(r("/admin/billing/service-payments","GET").destination,"/cloudflare-auth-preview/billing?tab=payment");
 assert.equal(r("/api/cloudflare-auth-preview","POST").action,"allow");
});
