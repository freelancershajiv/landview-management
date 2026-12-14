const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {stripTypeScriptTypes}=require("node:module");
const core=import("../cloudflare/migration-staging/receivable-authority.mjs");
const engine=import("../cloudflare/migration-staging/payment-engine.mjs");
const p="fixture-project",b="fixture-bill",i="fixture-invoice";
function fixture(){
 return {bills:[{id:b,project_id:p,bill_code:"B-1",billing_category:"Engineering Bill",category:"Engineering Bill",status:"ISSUED",amount:"1000.00",discount:"0.00",net_amount:"1000.00"}],invoices:[{id:i,project_id:p,bill_code:"B-1",invoice_code:"INV-1",category:"Engineering Bill",status:"ISSUED",amount:"1000.00",paid_amount_snapshot:"0.00",due_amount_snapshot:"1000.00",issue_date:"2026-01-01"}],invoice_items:[{id:"fixture-item",bill_id:b,invoice_id:i,bill_code:"B-1",service_key:"architectural_design",service_name:"Architectural Design"}],payments:[],payment_invoice_allocations:[],billing_adjustments:[],billing_writeoff_log:[]};
}
test("Cloudflare canonical receivables agree with original TypeScript across history and relief cases",async()=>{
 const ts=fs.readFileSync("lib/billing-receivable-authority.ts","utf8").replace('import { selectRows } from "@/lib/supabase-data";','const selectRows=()=>{throw Error("Unexpected original gateway");};');
 const original=await import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(ts,{mode:"strip"})).toString("base64"));
 const migrated=await core;
 const cases=[fixture(),{...fixture(),payments:[{id:"pay",project_id:p,amount:"300",status:"POSTED",approval_status:"Approved",affects_business_balance:true,billing_service_targeted:false,income_category:"Engineering Bill"}]}, {...fixture(),billing_writeoff_log:[{id:"w",project_id:p,billing_category:"Engineering Bill",event_type:"write_off",amount:"250"}]}, {...fixture(),billing_adjustments:[{id:"a",project_id:p,bill_id:b,bill_code:"B-1",amount:"100",status:"POSTED",adjustment_type:"Credit Note"}]}];
 const normalize=x=>JSON.stringify(x,(_,v)=>v instanceof Map?[...v.entries()]:v);
 for(const data of cases){const reader=async table=>data[table]||[];assert.equal(normalize(await original.loadReceivableAuthority({},reader)),normalize(await migrated.loadReceivableAuthority({},reader)));}
});
test("Automatic payments respect collectible cap, preserve excess as advance, and reject mismatches",async()=>{
 const {loadReceivableAuthority}=await core,{planPaymentAllocations}=await engine;
 const data=fixture(),authority=await loadReceivableAuthority({},async table=>data[table]);
 const ctx={project:{id:p},data,authority};
 const req={category:"Engineering Bill",amount:"1200.00",targets:[]};
 let plan=planPaymentAllocations(req,ctx);assert.equal(plan.allocated,100000n);assert.equal(plan.unallocated,20000n);
 plan=planPaymentAllocations({...req,amount:"50.00",targets:[{billId:b,amount:"50.00"}]},ctx);assert.equal(plan.allocated,5000n);assert.equal(plan.targeted,true);
 assert.throws(()=>planPaymentAllocations({...req,targets:[{billId:b,amount:"1200.00"}]},ctx));
 assert.throws(()=>planPaymentAllocations({...req,amount:"50.00",targets:[{billId:"wrong",amount:"50.00"}]},ctx));
 data.invoices[0].due_amount_snapshot="1.00";assert.throws(()=>planPaymentAllocations(req,ctx),/mismatch/);
});
test("Canonical write-off relief is applied before automatic payment",async()=>{
 const {loadReceivableAuthority}=await core,{planPaymentAllocations}=await engine;
 const data=fixture();data.billing_writeoff_log=[{id:"w",project_id:p,billing_category:"Engineering Bill",event_type:"write_off",amount:"250"}];
 const authority=await loadReceivableAuthority({},async table=>data[table]);
 const plan=planPaymentAllocations({category:"Engineering Bill",amount:"1000",targets:[]},{project:{id:p},data,authority});
 assert.equal(plan.cap,75000n);assert.equal(plan.allocated,75000n);assert.equal(plan.unallocated,25000n);
});
