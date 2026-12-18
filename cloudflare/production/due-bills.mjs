import {decimal,paisa} from "../migration-staging/financial-planner.mjs";
import {planPaymentAllocations,readPaymentContext} from "../migration-staging/payment-engine.mjs";
import {receivablePaymentIsEffective} from "../migration-staging/receivable-authority.mjs";
const categories=[["engineering","Engineering Bill"],["other","Other Services Bill"],["supervision","Supervision Bill"]];
const uid=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const cents=n=>BigInt(Math.round(n*100));
const sum=lines=>lines.reduce((a,l)=>a+paisa(l.amount),0n);
// Customer-facing number only: UUIDs remain the permanent document/payment/QR keys.
export function dueReference(projectCode,ordinal){
 if(!/^LV-\d{1,10}$/.test(projectCode)||!Number.isSafeInteger(ordinal)||ordinal<1)throw Error("Invalid Due Bill reference.");
 return "INV-"+projectCode+"-DUE"+(ordinal===1?"":"-R"+String(ordinal).padStart(2,"0"));
}
// Documents are append-only. Order historical issues deterministically, including
// legacy same-timestamp rows. New issues must sort strictly after all older ones.
const dueOrdinal="(SELECT COUNT(*) FROM due_bill_documents h WHERE h.project_id=d.project_id AND (h.issued_at<d.issued_at OR (h.issued_at=d.issued_at AND h.id<=d.id)))";
export async function dueReceiptReference(q,receiptId){
 const [link]=await q({sql:"SELECT p.project_code,"+dueOrdinal+" AS ordinal FROM due_bill_documents d JOIN projects p ON p.id=d.project_id JOIN due_bill_payments l ON l.due_bill_id=d.id JOIN payment_receipts r ON r.payment_id=l.payment_id WHERE r.id=? LIMIT 2",params:[receiptId]});
 if(link.results.length>1)throw Error("Ambiguous Due Bill receipt.");
 const row=link.results[0];
 return row?dueReference(row.project_code,row.ordinal):null;
}
const guard=(condition,params)=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
// Display-only metadata; never used for payment calculations.
const description=(bill,item)=>String(bill.description||item.description||item.service_name||"").replace(/^\[[^\]]+\]\s*/,"").trim()||item.service_name;
const details=(bill,item)=>({service:description(bill,item),quantity:bill.quantity??null,rate:bill.unit_price??null,discount:item.discount_amount??bill.discount??null,detailVersion:1});
export function collectibleLines(ctx){
 const state=ctx.authority.projects.get(ctx.project.id);
 const out=[];
 for(const [key,category] of categories){
  const cap=cents(state?.[key+"Due"]??0);
  if(cap===0n)continue;
  const plan=planPaymentAllocations({category,amount:decimal(cap),targets:[]},ctx);
  if(plan.allocated!==cap||plan.unallocated!==0n)throw Error("Due bill requires reconciliation.");
  for(const l of plan.chosen)out.push({billId:l.bill.id,invoiceCode:l.invoice.invoice_code,category,...details(l.bill,l.item),amount:decimal(l.take)});
 }
 return out;
}
export async function projectContext(q,code){
 if(!/^LV-\d{1,10}$/.test(code))throw Error("Invalid project.");
 const [p,a]=await q({batch:[{sql:"SELECT id FROM projects WHERE project_code=? LIMIT 2",params:[code]},{sql:"SELECT id FROM accounts WHERE status='Active' AND currency='BDT' ORDER BY id LIMIT 1"}]});
 if(p.results.length!==1||!a.results.length)throw Error("Project unavailable.");
 return readPaymentContext(q,p.results[0].id,a.results[0].id);
}
export async function loadDueBill(q,{id,projectId}){
 if(id!==undefined&&!uid(id))throw Error("Invalid due bill.");
 const [r]=await q({sql:"SELECT d.*,p.project_code,p.project_name,"+dueOrdinal+" AS ordinal FROM due_bill_documents d JOIN projects p ON p.id=d.project_id WHERE "+(id!==undefined?"d.id=?":"d.project_id=? AND d.superseded_at IS NULL")+" LIMIT 2",params:[id??projectId]});
 if(r.results.length!==1)return null;
 const row=r.results[0],lines=JSON.parse(row.lines);
 if(!Array.isArray(lines)||!lines.length||lines.length>90||new Set(lines.map(l=>l.billId)).size!==lines.length||lines.some(l=>paisa(l.amount)<=0n))throw Error("Invalid due bill lines.");
 const [payments,allocations]=await q({batch:[
  {sql:"SELECT d.payment_id AS linked_payment_id,p.*,r.receipt_code,r.status AS receipt_status,r.voided_at,r.project_id AS receipt_project_id,r.payment_code AS receipt_payment_code,r.amount AS receipt_amount,r.allocated_amount AS receipt_allocated_amount,r.unallocated_amount AS receipt_unallocated_amount FROM due_bill_payments d LEFT JOIN payments p ON p.id=d.payment_id LEFT JOIN payment_receipts r ON r.payment_id=p.id WHERE d.due_bill_id=? LIMIT 501",params:[row.id]},
  {sql:"SELECT a.payment_id,a.bill_id,a.project_id,a.allocated_amount,a.invoice_code AS allocation_invoice_code,i.invoice_code AS linked_invoice_code,i.project_id AS invoice_project_id, i.bill_code AS invoice_bill_code,a.bill_code AS allocation_bill_code FROM due_bill_payments d JOIN payment_invoice_allocations a ON a.payment_id=d.payment_id LEFT JOIN invoices i ON i.id=a.invoice_id WHERE d.due_bill_id=? LIMIT 2701",params:[row.id]}
 ]});
 if(payments.results.length>500||allocations.results.length>2700)throw Error("Due bill history too large.");
 const paidByBill=new Map(),history=[];
 for(const p of payments.results){
  if(!p.id||p.id!==p.linked_payment_id||p.project_id!==row.project_id)throw Error("Due bill payment linkage mismatch.");
  if(!receivablePaymentIsEffective({...p,affects_business_balance:p.affects_business_balance==null?null:!!p.affects_business_balance,is_legacy_manual:!!p.is_legacy_manual}))continue;
  const linked=allocations.results.filter(a=>a.payment_id===p.id);
  const paid=linked.reduce((s,a)=>{
   const amount=paisa(a.allocated_amount);
   if(a.project_id!==row.project_id||a.invoice_project_id!==row.project_id||!a.linked_invoice_code||a.linked_invoice_code!==a.allocation_invoice_code||a.invoice_bill_code!==a.allocation_bill_code||!lines.some(l=>l.billId===a.bill_id&&l.invoiceCode===a.linked_invoice_code)||amount<=0n)throw Error("Due bill allocation mismatch.");
   paidByBill.set(a.bill_id,(paidByBill.get(a.bill_id)||0n)+amount);
   return s+amount;
  },0n);
  if(paid!==paisa(p.amount)||!p.receipt_code||p.voided_at||String(p.receipt_status).toLowerCase()!=="issued"||p.receipt_project_id!==row.project_id||p.receipt_payment_code!==p.payment_code||paisa(p.receipt_amount)!==paid||paisa(p.receipt_allocated_amount)!==paid||paisa(p.receipt_unallocated_amount)!==0n)throw Error("Due bill receipt mismatch.");
  history.push({paymentCode:p.payment_code,receiptCode:p.receipt_code,date:p.payment_date,amount:decimal(paid)});
 }
 // Legacy documents retain their issued amount and identity. Recover only display
 // metadata from the exact bill/invoice linkage, never from another service.
 const legacy=lines.filter(l=>l.detailVersion!==1);
 const source=new Map();
 if(legacy.length){
  const [result]=await q({sql:"SELECT b.id AS bill_id,b.description,b.quantity,b.unit_price,b.discount,i.invoice_code,i.category,ii.description AS item_description,ii.service_name,ii.discount_amount FROM bills b JOIN invoices i ON i.project_id=b.project_id AND i.bill_code=b.bill_code JOIN invoice_items ii ON ii.invoice_id=i.id AND ii.bill_id=b.id AND ii.bill_code=b.bill_code WHERE b.project_id=? LIMIT 5001",params:[row.project_id]});
  if(result.results.length<=5000)for(const r of result.results){const key=r.bill_id+"|"+r.invoice_code;source.set(key,source.has(key)?null:r);}
 }
 const detailed=lines.map(l=>{const paid=paidByBill.get(l.billId)||0n,remaining=paisa(l.amount)-paid;if(remaining<0n)throw Error("Due bill overpayment.");const r=source.get(l.billId+"|"+l.invoiceCode);const metadata=l.detailVersion!==1&&r&&r.category===l.category?{...details(r,{description:r.item_description,service_name:r.service_name,discount_amount:r.discount_amount}),service:l.service===r.service_name?description(r,{description:r.item_description,service_name:r.service_name}):l.service,legacyDetails:true}:{};return {...l,...metadata,paid:decimal(paid),remaining:decimal(remaining)};});
 const amount=sum(lines),paid=history.reduce((s,p)=>s+paisa(p.amount),0n);
 return {id:row.id,projectId:row.project_id,projectCode:row.project_code,projectName:row.project_name,reference:dueReference(row.project_code,row.ordinal),issuedAt:row.issued_at,superseded:!!row.superseded_at,lines:detailed,payments:history,amount:decimal(amount),paid:decimal(paid),remaining:decimal(amount-paid)};
}
export function dueMatchesCurrent(doc,ctx){
 if(doc.superseded||doc.projectId!==ctx.project.id)return false;
 let current;try{current=collectibleLines(ctx);}catch{return false;}
 const expected=doc.lines.filter(l=>paisa(l.remaining)>0n);
 return current.length===expected.length&&expected.every(l=>current.some(c=>c.billId===l.billId&&c.category===l.category&&paisa(c.amount)===paisa(l.remaining)));
}
export async function issueDueBill(q,code,actor){
 const ctx=await projectContext(q,code),existing=await loadDueBill(q,{projectId:ctx.project.id});
 if(existing&&dueMatchesCurrent(existing,ctx))return existing;
 const lines=collectibleLines(ctx);
 if(!lines.length)throw Error("No outstanding services.");
 const id=crypto.randomUUID();
 // Keep sequential display numbers stable even if two issues share a clock tick.
 const now=new Date(Math.max(Date.now(),existing?Date.parse(existing.issuedAt)+1:0)).toISOString();
 await q({batch:[
  guard("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?) AND (SELECT id FROM due_bill_documents WHERE project_id=? AND superseded_at IS NULL) IS ? AND NOT EXISTS(SELECT 1 FROM due_bill_documents WHERE project_id=? AND issued_at>=?)",[ctx.revision,ctx.project.id,existing?.id??null,ctx.project.id,now]),
  {sql:"UPDATE due_bill_documents SET superseded_at=? WHERE project_id=? AND superseded_at IS NULL",params:[now,ctx.project.id]},
  {sql:"INSERT INTO due_bill_documents(id,project_id,issued_at,issued_by,lines) VALUES(?,?,?,?,?)",params:[id,ctx.project.id,now,actor.userId,JSON.stringify(lines)]},
  {sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"}
 ]});
 return loadDueBill(q,{id});
}
export async function validateDuePayment(q,input,ctx){
 if(!input.dueBillId)return null;
 const doc=await loadDueBill(q,{id:input.dueBillId});
 if(!doc||!dueMatchesCurrent(doc,ctx)||input.targets?.length)throw Error("Refresh project Due Bill before payment.");
 const plan=planPaymentAllocations(input,ctx);
 if(plan.unallocated!==0n||plan.allocated!==plan.total||plan.chosen.some(l=>!doc.lines.some(d=>d.billId===l.bill.id&&d.category===input.category&&paisa(d.remaining)>=l.take)))throw Error("Payment exceeds Due Bill balance.");
 return doc;
}
export function linkDuePayment(doc,paymentId){
 return [
  guard("EXISTS(SELECT 1 FROM due_bill_documents WHERE id=? AND project_id=? AND superseded_at IS NULL)",[doc.id,doc.projectId]),
  {sql:"INSERT INTO due_bill_payments(payment_id,due_bill_id) VALUES(?,?)",params:[paymentId,doc.id]},
  {sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"}
 ];
}

