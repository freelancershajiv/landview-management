// Only callable via a named Cloudflare service binding, not the public data gateway.
import {WorkerEntrypoint} from "cloudflare:workers";
import gateway from "./worker.mjs";
import {readPaymentContext,planPaymentAllocations,recordPayment} from "./payment-engine.mjs";
import {decimal} from "./financial-planner.mjs";
import {buildRelief,rehearseRelief} from "./relief-engine.mjs";
import {rehearseBillEdit} from "./bill-editor.mjs";
import {loadReceiptDocument,loadInvoiceDocument} from "./billing-documents.mjs";
export default gateway;
function adapter(db){
 return async request=>{
  if(!db)throw Error("Integration database unavailable.");
  if(request.batch){const r=await db.batch(request.batch.map(s=>db.prepare(s.sql).bind(...(s.params||[]))));if(r.some(x=>!x.success))throw Error("D1 batch failed.");return r;}
  const r=await db.prepare(request.sql).bind(...(request.params||[])).all();if(!r.success)throw Error("D1 query failed.");return [r];
 };
}
function requireAdmin(actor){if(actor?.role!=="admin"||typeof actor.userId!=="string"||!actor.userId.trim())throw Error("Administrator required.");}
export class BillingService extends WorkerEntrypoint{
 async status(){const q=adapter(this.env.INTEGRATION_DB),r=await q({batch:[{sql:"SELECT revision FROM billing_data_revision WHERE id=1"},{sql:"SELECT COUNT(*) n FROM migration_rehearsal_guard"}]});return {ready:Number.isSafeInteger(r[0].results[0]?.revision)&&r[1].results[0]?.n===0,backend:"cloudflare-d1-integration",mode:this.env.ENABLE_BILLING_WRITES==="true"?"live":"rehearsal",rehearsalEnabled:this.env.ENABLE_PAYMENT_REHEARSAL==="true",reliefRehearsal:true,billRehearsal:true,documentLookup:true};}
 async options(actor){
  requireAdmin(actor);
  if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true")throw Error("Payment interface disabled.");
  const q=adapter(this.env.INTEGRATION_DB);
  const r=await q({batch:[{sql:"SELECT id,project_code,project_name FROM projects ORDER BY project_code LIMIT 5001"},{sql:"SELECT id,account_code,account_name FROM accounts WHERE status='Active' AND currency='BDT' ORDER BY account_name LIMIT 101"}]});
  if(r[0].results.length>5000||r[1].results.length>100)throw Error("Payment options incomplete.");
  return {projects:r[0].results,accounts:r[1].results,mode:this.env.ENABLE_BILLING_WRITES==="true"?"live":"rehearsal"};
 }
 async quote(input,actor){
  requireAdmin(actor);
  if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true")throw Error("Payment interface disabled.");
  const context=await readPaymentContext(adapter(this.env.INTEGRATION_DB),input.projectId,input.accountId);
  const p=planPaymentAllocations(input,context);
  return {amount:decimal(p.total),allocated:decimal(p.allocated),unallocated:decimal(p.unallocated),collectible:decimal(p.cap),lines:p.chosen.map(l=>({billId:l.bill.id,billCode:l.bill.bill_code,invoiceCode:l.invoice.invoice_code,service:l.item.service_name,amount:decimal(l.take)}))};
 }
 async submit(input,actor){
  requireAdmin(actor);
  if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true")throw Error("Payment interface disabled.");
  if(this.env.ENABLE_BILLING_WRITES==="true")throw Error("Rehearsal disabled during live writes.");
  return recordPayment(adapter(this.env.INTEGRATION_DB),input,actor,{rehearse:true});
 }
 async reliefOptions(input,actor){
  requireAdmin(actor);if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true"||this.env.ENABLE_BILLING_WRITES==="true")throw Error("Relief rehearsal disabled.");
  const ctx=await readPaymentContext(adapter(this.env.INTEGRATION_DB),input.projectId,input.accountId),state=ctx.authority.projects.get(ctx.project.id);
  return {collectible:{engineering:state?.engineeringDue??0,supervision:state?.supervisionDue??0,other:state?.otherDue??0},writeoffs:state?.writeoffByCategory??{engineering:0,supervision:0,other:0},bills:ctx.authority.bills.filter(b=>!b.settled&&b.dueBeforeRelief>0.009).map(b=>({billId:b.billId,billCode:b.billCode,category:b.category,service:b.row.description,due:b.dueBeforeRelief})),drafts:ctx.data.bills.filter(b=>String(b.status).toLowerCase()==="draft").map(b=>({billId:b.id,billCode:b.bill_code,updatedAt:b.updated_at,category:b.billing_category,service:b.description,unitPrice:b.unit_price,quantity:b.quantity,discount:b.discount,date:b.bill_date,notes:b.notes}))};
 }
 async reliefQuote(input,actor){requireAdmin(actor);if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true"||this.env.ENABLE_BILLING_WRITES==="true")throw Error("Relief rehearsal disabled.");const ctx=await readPaymentContext(adapter(this.env.INTEGRATION_DB),input.projectId,input.accountId);const p=await buildRelief(input,ctx,actor);return {kind:p.result.kind,amount:p.result.amount,dueBefore:p.result.dueBefore,dueAfter:p.result.dueAfter,allocations:p.result.allocations};}
 async reliefSubmit(input,actor){requireAdmin(actor);if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true"||this.env.ENABLE_BILLING_WRITES==="true")throw Error("Relief rehearsal disabled.");const p=await rehearseRelief(adapter(this.env.INTEGRATION_DB),input,actor);return {kind:p.kind,amount:p.amount,dueBefore:p.dueBefore,dueAfter:p.dueAfter,rehearsed:p.rehearsed,rolledBack:p.rolledBack};}
 async billSubmit(input,actor){requireAdmin(actor);if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true"||this.env.ENABLE_BILLING_WRITES==="true")throw Error("Bill rehearsal disabled.");const p=await rehearseBillEdit(adapter(this.env.INTEGRATION_DB),input,actor);return {kind:p.kind,status:p.status,net:p.net,rehearsed:p.rehearsed,rolledBack:p.rolledBack};}
 async document(input,actor){requireAdmin(actor);if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true")throw Error("Document interface disabled.");return input.kind==="receipt"?loadReceiptDocument(adapter(this.env.INTEGRATION_DB),{id:input.id,actor}):input.kind==="invoice"?loadInvoiceDocument(adapter(this.env.INTEGRATION_DB),input.id,actor):null;}
 async receiptVerification(input){if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true")throw Error("Document interface disabled.");return loadReceiptDocument(adapter(this.env.INTEGRATION_DB),{token:input.token});}
 async health(){
  if(this.env.ENABLE_PAYMENT_REHEARSAL!=="true"||this.env.ENABLE_BILLING_WRITES==="true")throw Error("Rehearsal health disabled.");
  const q=adapter(this.env.INTEGRATION_DB),t=["payments","payment_receipts","transactions","billing_events","payment_invoice_allocations","payment_service_allocations","invoices","migration_rehearsal_guard"];
  const check=async()=>{const r=await q({batch:[...t.map(x=>({sql:"SELECT COUNT(*) n FROM "+x})),{sql:"SELECT revision n FROM billing_data_revision WHERE id=1"}]});return r.map(x=>x.results[0].n);};
  const before=await check();
  const r=await q({batch:[{sql:"SELECT DISTINCT p.id FROM projects p JOIN invoices i ON i.project_id=p.id JOIN invoice_items ii ON ii.invoice_id=i.id JOIN bills b ON b.id=ii.bill_id WHERE i.category='Engineering Bill' AND upper(i.status)='ISSUED' AND CAST(i.amount AS REAL)>1 AND NOT EXISTS(SELECT 1 FROM payments x WHERE x.project_id=p.id) AND NOT EXISTS(SELECT 1 FROM billing_writeoff_log w WHERE w.project_id=p.id) AND NOT EXISTS(SELECT 1 FROM billing_adjustments a WHERE a.project_id=p.id) ORDER BY p.id LIMIT 10"},{sql:"SELECT id FROM accounts WHERE account_code='ACC-7890E0E3'"},{sql:"SELECT id FROM projects p WHERE NOT EXISTS(SELECT 1 FROM bills b WHERE b.project_id=p.id) AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.project_id=p.id) ORDER BY id LIMIT 1"}]});
  const accountId=r[1].results[0]?.id,actor={role:"admin",userId:"MIGRATION REHEARSAL"};
  if(!accountId||!r[2].results[0])throw Error("Fixture selection failed.");
  let picked;
  for(const row of r[0].results){
   const input={projectId:row.id,accountId,submissionKey:crypto.randomUUID(),category:"Engineering Bill",method:"Cash",amount:"1.23",paymentDate:"2026-12-14",notes:"Synthetic rollback rehearsal",targets:[]};
   try{const ctx=await readPaymentContext(q,row.id,accountId),plan=planPaymentAllocations(input,ctx);if(plan.allocated===123n&&plan.chosen.length){picked={input,billId:plan.chosen[0].bill.id};break;}}catch{}
  }
  if(!picked)throw Error("No eligible fixture.");
  const automatic=await recordPayment(q,picked.input,actor,{rehearse:true});
  const targeted=await recordPayment(q,{...picked.input,submissionKey:crypto.randomUUID(),targets:[{billId:picked.billId,amount:"1.23"}]},actor,{rehearse:true});
  const advance=await recordPayment(q,{...picked.input,projectId:r[2].results[0].id,submissionKey:crypto.randomUUID()},actor,{rehearse:true});
  let stale=false;try{await recordPayment(q,{...picked.input,submissionKey:crypto.randomUUID()},actor,{rehearse:true,forceStaleRevision:true});}catch(e){if(!/CHECK constraint failed/i.test(String(e)))throw e;stale=true;}
  const after=await check();
  if(!stale||!automatic.rolledBack||!targeted.rolledBack||!advance.rolledBack||JSON.stringify(before)!==JSON.stringify(after))throw Error("Rehearsal did not preserve database.");
  return {ready:true,automatic:true,targeted:true,advance:true,staleRejected:true,unchangedTables:t.length};
 }
}
