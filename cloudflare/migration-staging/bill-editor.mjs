// Billing-only editor. Issued revisions are limited to reconciled, unpaid,
// unallocated bills; historical paid money and linked accounting remain protected.
import {paisa,decimal} from "./financial-planner.mjs";
import {readPaymentContext} from "./payment-engine.mjs";
import {receivableStatus} from "./receivable-authority.mjs";
import {paymentFingerprint} from "./advance-payment.mjs";
const categories=new Set(["Engineering Bill","Other Services Bill","Supervision Bill"]);
const guard=(condition,params=[])=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
const insert=(table,row)=>({sql:"INSERT INTO "+table+" ("+Object.keys(row).join(",")+") VALUES ("+Object.keys(row).map(()=>"?").join(",")+")",params:Object.values(row)});
const clean=(s,max)=>{if(typeof s!=="string"||s.length>max)throw Error("Invalid text.");return s.trim();};
function serviceName(s,category){
 if(category==="Supervision Bill")return "Site Supervision";
 const n=s.toLowerCase();
 if(category==="Other Services Bill"&&/engineer.*visit.*soil.*test|soil.*test.*engineer.*visit/.test(n))return "Engineer Visit Soil Test Day";
 if(/3d.*interior|interior.*3d/.test(n))return "3D Design - Interior";
 if(/3d.*exterior|exterior.*3d/.test(n)||n==="3d design"||n==="3d design bill")return "3D Design - Exterior";
 const rules=[[/architect/,"Architectural Design"],[/structural/,"Structural Design"],[/electrical/,"Electrical Design"],[/fire/,"Fire Safety Design"],[/plumbing/,"Plumbing Design"],[/plan approval design/,"Plan Approval Design"],[/estimate|costing/,"Estimate & Costing"],[/design book/,"Design Books"],[/re.?design/,"Re-Design Fees"],[/soil/,"Soil Test"],[/survey/,"Digital Survey"],[/municipality|file pass|plan pass/,"Municipality Approval Contract"],[/site visit|engineer supervision|engineer site visit/,"Site Supervision"]];
 return rules.find(([re])=>re.test(n))?.[1]||s;
}
/** One existing invoice and item, no payment or relief history. Used by both the
 *  admin selector and the authoritative transaction; never trust client eligibility. */
export function issuedBillEditContext(ctx,old){
 try{
  if(!old||old.project_id!==ctx.project.id||receivableStatus(old.status)!=="issued"||!categories.has(old.billing_category)||!old.updated_at)return null;
  const items=ctx.data.invoice_items.filter(x=>x.bill_id===old.id);
  const item=items.length===1?items[0]:null,inv=item?ctx.data.invoices.find(x=>x.id===item.invoice_id):null;
  if(!item||!inv||item.bill_code!==old.bill_code||item.billing_category!==old.billing_category||inv.project_id!==old.project_id||inv.bill_code!==old.bill_code||inv.category!==old.billing_category||receivableStatus(inv.status)!=="issued"||ctx.data.invoices.filter(x=>x.bill_code===old.bill_code).length!==1||ctx.data.invoice_items.filter(x=>x.invoice_id===inv.id).length!==1||item.milestone_id||item.contract_service_id)return null;
  if(ctx.data.payment_invoice_allocations.some(a=>a.invoice_id===inv.id||a.bill_id===old.id||a.bill_code===old.bill_code)||ctx.data.payments.some(p=>p.invoice_id===inv.id)||ctx.data.billing_adjustments.some(a=>a.bill_id===old.id||a.bill_code===old.bill_code||a.mirror_bill_id===old.id||a.mirror_bill_code===old.bill_code))return null;
  const state=ctx.authority.billById.get(old.id),project=ctx.authority.projects.get(old.project_id);
  if(!state||state.settled||state.allocated>0.009||state.creditAdjustment>0.009||state.debitAdjustment>0.009||Number(project?.writeoffTotal||0)>0.009||ctx.authority.payments.some(p=>p.projectId===old.project_id&&p.effective&&p.unallocated>0.009))return null;
  const gross=paisa(old.amount),discount=paisa(old.discount),net=paisa(old.net_amount);
  if(gross<=0n||discount<0n||gross-discount!==net||net<=0n||paisa(item.gross_amount)!==gross||paisa(item.discount_amount)!==discount||paisa(item.net_amount)!==net||paisa(inv.amount)!==net||paisa(inv.due_amount_snapshot)!==net||paisa(inv.paid_amount_snapshot??"0")!==0n||paisa(inv.total_paid_snapshot??"0")!==0n||Math.round(state.effectiveAmount*100)!==Number(net)||Math.round(state.dueBeforeRelief*100)!==Number(net))return null;
  return {old,inv,item};
 }catch{return null;}
}
export async function buildBillEdit(input,ctx,actor,now=new Date()){
 if(actor?.role!=="admin"||!actor.userId||input.projectId!==ctx.project.id||!["create","draft_update","draft_issue","draft_void","issued_update"].includes(input.kind)||typeof input.submissionKey!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.submissionKey))throw Error("Invalid bill edit.");
 if(!Number.isSafeInteger(ctx.revision)||ctx.revision<0)throw Error("Invalid revision.");
 const reason=clean(input.reason??"",1200);if(reason.length<12)throw Error("Revision reason required.");
 const p=ctx.project,at=now.toISOString(),eventKey="cf-bill:"+input.submissionKey;
 const statements=[guard("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?) AND NOT EXISTS(SELECT 1 FROM billing_events WHERE event_key=?)",[ctx.revision,eventKey])];
 let old=null,inv=null,item=null;
 const issued=input.kind==="issued_update";
 if(issued){
  const linked=issuedBillEditContext(ctx,ctx.data.bills.find(b=>b.id===input.billId));
  if(!linked)throw Error("Selected bill has payment, relief, linkage or reconciliation history; use the correction workflow.");
  ({old,inv,item}=linked);
  if(old.updated_at!==input.expectedUpdatedAt)throw Error("Selected bill changed since opened. Refresh project balances.");
  // Guard exact identity and no linked payment/adjustment history at commit time too.
  statements.push(guard("EXISTS(SELECT 1 FROM bills WHERE id=? AND updated_at=? AND lower(status)='issued') AND NOT EXISTS(SELECT 1 FROM payment_invoice_allocations WHERE invoice_id=? OR bill_id=? OR bill_code=?) AND NOT EXISTS(SELECT 1 FROM payments WHERE invoice_id=?) AND NOT EXISTS(SELECT 1 FROM billing_adjustments WHERE bill_id=? OR bill_code=? OR mirror_bill_id=? OR mirror_bill_code=?) AND (SELECT COUNT(*) FROM invoices WHERE bill_code=?)=1 AND (SELECT COUNT(*) FROM invoice_items WHERE invoice_id=?)=1 AND (SELECT COUNT(*) FROM invoice_items WHERE bill_id=?)=1",[old.id,old.updated_at,inv.id,old.id,old.bill_code,inv.id,old.id,old.bill_code,old.id,old.bill_code,old.bill_code,inv.id,old.id]));
 }else if(input.kind!=="create"){
  old=ctx.data.bills.find(b=>b.id===input.billId);
  if(!old||old.project_id!==p.id||receivableStatus(old.status)!=="draft")throw Error("Only unpaid drafts can be edited here.");
  if(old.updated_at!==input.expectedUpdatedAt)throw Error("Draft changed since opened.");
  const items=ctx.data.invoice_items.filter(x=>x.bill_id===old.id);
  item=items[0];inv=items.length===1?ctx.data.invoices.find(x=>x.id===item.invoice_id):null;
  if(!inv||inv.project_id!==p.id||inv.bill_code!==old.bill_code||receivableStatus(inv.status)!=="draft"||ctx.data.invoice_items.filter(x=>x.invoice_id===inv.id).length!==1||ctx.data.payment_invoice_allocations.some(a=>a.invoice_id===inv.id)||paisa(inv.paid_amount_snapshot??"0")!==0n||ctx.data.billing_adjustments.some(a=>a.bill_id===old.id||a.bill_code===old.bill_code)||item.milestone_id||item.contract_service_id)throw Error("Draft has linked financial/workflow history; review required.");
 }
 // New or newly issued bills must not bypass the legacy automatic advance reconciliation.
 if(input.kind!=="draft_void"&&ctx.authority.payments.some(x=>x.projectId===p.id&&x.effective&&x.unallocated>0.009))throw Error("Outstanding advances require reconciliation before changing bills.");
 let billId=old?.id??crypto.randomUUID(),billCode=old?.bill_code??"BILL-"+crypto.randomUUID().replace(/-/g,"").toUpperCase(),invoiceId=inv?.id??crypto.randomUUID(),invoiceCode=inv?.invoice_code??"INV-"+billCode,net,status,values;
 if(input.kind==="draft_void"){
  net="0.00";status="VOID";values={gross:old.amount,discount:old.amount};
  statements.push({sql:"UPDATE bills SET status='Void',discount=amount,net_amount='0.00',updated_at=?,source_updated_at=? WHERE id=?",params:[at,at,billId]},{sql:"UPDATE invoice_items SET discount_amount=gross_amount,net_amount='0.00',updated_at=? WHERE id=?",params:[at,item.id]},{sql:"UPDATE invoices SET status='VOID',amount='0.00',total_bill_snapshot='0.00',due_amount_snapshot='0.00',updated_at=?,source_updated_at=? WHERE id=?",params:[at,at,invoiceId]});
 }else{
  const n=input.next??{},category=input.kind==="draft_issue"?old.billing_category:n.category,service=input.kind==="draft_issue"?item.service_name:clean(n.service,250),notes=input.kind==="draft_issue"?old.notes??"":clean(n.notes??"",2000),date=input.kind==="draft_issue"?old.bill_date:clean(n.date,10);
  if(!categories.has(category)||!service)throw Error("Invalid service category.");
  if(issued&&(category!==old.billing_category||date!==old.bill_date))throw Error("Invalid bill change: keep the issued category and original bill date.");
  const when=Date.parse(date+"T00:00:00Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(when)||new Date(when).toISOString().slice(0,10)!==date)throw Error("Invalid bill date.");
  // The due date belongs to the invoice. Existing issued dates are immutable;
  // an omitted dueDate preserves the existing value for older clients.
  const suppliedDue=input.kind==="draft_issue"?undefined:n.dueDate;
  const dueDate=suppliedDue===undefined?(inv?.due_date??null):suppliedDue===""?null:clean(suppliedDue,10);
  if(suppliedDue!==undefined&&dueDate){
   const due=Date.parse(dueDate+"T00:00:00Z");
   if(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)||!Number.isFinite(due)||new Date(due).toISOString().slice(0,10)!==dueDate||dueDate<date)throw Error("Invalid payment due date.");
  }
  const rate=paisa(input.kind==="draft_issue"?old.unit_price:n.unitPrice),qty=paisa(input.kind==="draft_issue"?old.quantity:n.quantity),gross=(rate*qty+50n)/100n,discount=paisa(input.kind==="draft_issue"?old.discount:n.discount??"0");
  if(rate<=0n||qty<=0n||gross<=0n||gross>100000000000n||discount<0n||discount>gross)throw Error("Invalid rate, quantity or discount.");
  if(input.kind==="draft_issue"&&(gross!==paisa(old.amount)||gross-discount!==paisa(old.net_amount??"0")))throw Error("Draft totals require review.");
  net=decimal(gross-discount);status=issued||input.kind==="draft_issue"||input.kind==="create"&&n.status==="Issued"?(gross===discount?"ADJUSTED":"ISSUED"):"DRAFT";
  if(input.kind==="create"&&!["Draft","Issued"].includes(n.status))throw Error("Choose draft or issued.");
  values={category,service,notes,date,dueDate,rate:decimal(rate),quantity:decimal(qty),gross:decimal(gross),discount:decimal(discount)};
  const desc="["+category+"] "+service,canonical=input.kind==="draft_issue"?item.service_name:n.smartService===true?service:serviceName(service,category);
  let serviceKey=input.kind==="draft_issue"?item.service_key:canonical.toLowerCase().replace(/\s*&\s*/g,"-and-").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  // Preserve existing ASCII keys; a custom name in Bangla or another script may have no ASCII slug.
  // A stable digest avoids empty keys and does not replace the customer-facing service name.
  if(!serviceKey&&input.kind!=="draft_issue"){
   const normalized=canonical.normalize("NFC").toLowerCase();
   const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(normalized));
   serviceKey="custom-"+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
  }
  if(!serviceKey)throw Error("Invalid service key.");
  const billStatus=status==="DRAFT"?"Draft":"Issued";
  if(input.kind==="create"){
   statements.push(insert("bills",{id:billId,bill_code:billCode,project_id:p.id,bill_date:date,billing_category:category,category,description:desc,amount:values.gross,discount:values.discount,net_amount:net,status:billStatus,notes,created_via:"Cloudflare Full Bill Editor",source_created_by:actor.userId,source_created_at:at,source_updated_at:at,idempotency_key:eventKey,unit_price:values.rate,quantity:values.quantity,created_at:at,updated_at:at}),insert("invoices",{id:invoiceId,invoice_code:invoiceCode,invoice_no:invoiceCode,project_id:p.id,issue_date:date,due_date:dueDate,amount:net,status,notes,bill_code:billCode,category,paid_amount_snapshot:"0.00",due_amount_snapshot:net,project_name_snapshot:p.project_name??null,client_name_snapshot:p.client_name_snapshot??null,total_bill_snapshot:net,total_paid_snapshot:"0.00",source_created_by:actor.userId,source_created_at:at,source_updated_at:at,created_at:at,updated_at:at}),insert("invoice_items",{id:crypto.randomUUID(),invoice_id:invoiceId,bill_id:billId,bill_code:billCode,service_name:canonical,service_key:serviceKey,billing_category:category,description:desc,gross_amount:values.gross,discount_amount:values.discount,net_amount:net,sort_order:1,created_at:at,updated_at:at}));
  }else{
   statements.push({sql:"UPDATE bills SET bill_date=?,billing_category=?,category=?,description=?,amount=?,discount=?,net_amount=?,status=?,notes=?,unit_price=?,quantity=?,updated_at=?,source_updated_at=? WHERE id=?",params:[date,category,category,desc,values.gross,values.discount,net,billStatus,notes,values.rate,values.quantity,at,at,billId]},{sql:"UPDATE invoice_items SET service_name=?,service_key=?,billing_category=?,description=?,gross_amount=?,discount_amount=?,net_amount=?,updated_at=? WHERE id=?",params:[canonical,serviceKey,category,desc,values.gross,values.discount,net,at,item.id]},{sql:"UPDATE invoices SET issue_date=?,due_date=?,category=?,amount=?,status=?,notes=?,total_bill_snapshot=?,due_amount_snapshot=?,updated_at=?,source_updated_at=? WHERE id=?",params:[issued?inv.issue_date:date,dueDate,category,net,status,notes,net,net,at,at,invoiceId]});
  }
 }
 const result={kind:input.kind,billCode,invoiceCode,net,status};
 const fingerprint=await paymentFingerprint({kind:input.kind,projectId:p.id,billId:input.billId??null,expectedUpdatedAt:input.expectedUpdatedAt??null,values,reason});
 statements.push(guard("EXISTS(SELECT 1 FROM bills b JOIN invoice_items ii ON ii.bill_id=b.id JOIN invoices i ON i.id=ii.invoice_id WHERE b.id=? AND i.id=? AND b.project_id=? AND b.net_amount=? AND ii.net_amount=b.net_amount AND i.amount=b.net_amount AND i.status=? AND i.due_amount_snapshot=b.net_amount AND CAST(i.paid_amount_snapshot AS REAL)=0 AND i.due_date IS ?)",[billId,invoiceId,p.id,net,status,Object.hasOwn(values,"dueDate")?values.dueDate:inv?.due_date??null]),insert("billing_events",{id:crypto.randomUUID(),project_id:p.id,project_code:p.project_code,event_type:"cloudflare_bill_edit",event_key:eventKey,amount:net,actor:actor.userId,details:JSON.stringify({fingerprint,result,reason,before:old,...(inv?{invoiceBefore:inv,itemBefore:item}:{}),after:values}),created_at:at}),{sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"});
 return {result,statements};
}
export async function rehearseBillEdit(query,input,actor){
 const ctx=await readPaymentContext(query,input.projectId,input.accountId),plan=await buildBillEdit(input,ctx,actor);
 try{await query({batch:[...plan.statements,{sql:"INSERT INTO migration_rehearsal_guard(stage,ok) VALUES('rollback',1)"}]});}
 catch(e){if(!String(e).includes("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK"))throw e;return {...plan.result,rehearsed:true,rolledBack:true};}
 throw Error("CRITICAL: bill rehearsal did not roll back.");
}
