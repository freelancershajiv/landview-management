// Real-schema Cloudflare payment engine. No user-facing write route yet.
// All financial reads are from one D1 snapshot; every write is one guarded batch.
import {paisa,decimal} from "./financial-planner.mjs";
import {loadReceivableAuthority,receivableCategory,receivableStatus} from "./receivable-authority.mjs";
import {prepareAdvancePayment,paymentFingerprint} from "./advance-payment.mjs";
const CLOSED=new Set(["draft","void","voided","cancelled","canceled","adjusted","rejected","returned","paid","full paid","fully paid","settled","complete","completed"]);
const money=n=>{if(typeof n!=="number"||!Number.isFinite(n)||Math.abs(n*100-Math.round(n*100))>0.00001||!Number.isSafeInteger(Math.round(n*100)))throw Error("Non-exact canonical amount.");return BigInt(Math.round(n*100));};
const min=(a,b)=>a<b?a:b;
const max=(a,b)=>a>b?a:b;
const assert=(condition,params=[])=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
const insert=(table,row)=>({sql:"INSERT INTO "+table+" ("+Object.keys(row).join(",")+") VALUES ("+Object.keys(row).map(()=>"?").join(",")+")",params:Object.values(row)});
const read=(table,id)=>({sql:"SELECT * FROM "+table+" WHERE project_id=? ORDER BY id LIMIT 5001",params:[id]});
function rowFromInsert(statement,table){const m=statement.sql.match(/^INSERT INTO ([a-z_]+) \(([^)]+)\) VALUES \(([^)]+)\)$/);if(!m||m[1]!==table)throw Error("Transaction template changed.");return Object.fromEntries(m[2].split(",").map((k,i)=>[k,statement.params[i]]));}
export async function readPaymentContext(query,projectId,accountId){
 const tables=["bills","invoices","payments","payment_invoice_allocations","billing_adjustments","billing_writeoff_log"];
 const response=await query({batch:[
  {sql:"SELECT revision FROM billing_data_revision WHERE id=1"},
  {sql:"SELECT id,project_code,project_name,client_name_snapshot FROM projects WHERE id=?",params:[projectId]},
  {sql:"SELECT id,account_code,account_name,status,currency FROM accounts WHERE id=?",params:[accountId]},
  ...tables.map(t=>read(t,projectId)),
  {sql:"SELECT ii.* FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.project_id=? ORDER BY ii.id LIMIT 5001",params:[projectId]}
 ]});
 if(response.length!==tables.length+4||response.some(r=>r.success!==true||!Array.isArray(r.results)||r.results.length>5000))throw Error("Incomplete payment snapshot.");
 const revision=response[0].results[0]?.revision,project=response[1].results[0],account=response[2].results[0];
 if(!Number.isSafeInteger(revision)||revision<0||!project||!account)throw Error("Project, account or revision unavailable.");
 const data=Object.fromEntries(tables.map((t,i)=>[t,response[3+i].results]));
 data.payments=data.payments.map(r=>({...r,affects_business_balance:r.affects_business_balance==null?null:r.affects_business_balance===1||r.affects_business_balance===true,is_legacy_manual:r.is_legacy_manual===1||r.is_legacy_manual===true,billing_service_targeted:r.billing_service_targeted===1||r.billing_service_targeted===true}));
 data.invoice_items=response.at(-1).results;
 const authority=await loadReceivableAuthority({},async(table,options)=>{if(!Object.hasOwn(data,table)||options.filters||options.inFilters||options.offset||options.order||data[table].length>=options.limit)throw Error("Unexpected or incomplete canonical query.");return data[table];});
 if(!authority.complete)throw Error("Incomplete canonical payment snapshot.");
 return {revision,project,account,data,authority};
}
export function planPaymentAllocations(input,context){
 const {data,authority,project}=context;
 const category=receivableCategory(input.category),state=authority.projects.get(project.id),cap=money(state?.[category+"Due"]??0),total=paisa(input.amount);
 if(total<=0n)throw Error("Payment must be positive.");
 if(!Array.isArray(input.targets)||input.targets.length>30)throw Error("Invalid bill targets.");
 const targeted=input.targets.length>0;
 if(targeted&&category!=="engineering"&&input.targets.length!==1)throw Error("One bill required for this category.");
 const lines=[];
 for(const b of authority.bills.filter(b=>b.projectId===project.id&&b.category===category&&b.dueBeforeRelief>0.009)){
  // Historic mismatches must never be converted into new collectible balances.
  const bill=b.row,items=data.invoice_items.filter(x=>x.bill_id===b.billId),inv=items.length===1?data.invoices.find(i=>i.id===items[0].invoice_id):null;
  if(!inv||items[0].bill_code!==b.billCode||inv.bill_code!==b.billCode||inv.project_id!==project.id||receivableCategory(inv.category)!==category||CLOSED.has(receivableStatus(bill.status))||CLOSED.has(receivableStatus(inv.status))||!items[0].service_key||!items[0].service_name||data.invoice_items.filter(x=>x.invoice_id===inv.id).length!==1)continue;
  const rawPaid=data.payment_invoice_allocations.filter(a=>a.invoice_id===inv.id).reduce((sum,a)=>sum+paisa(a.allocated_amount),0n);
  const canonicalAmount=money(b.effectiveAmount),canonicalPaid=money(b.allocated),due=money(b.dueBeforeRelief);
  if(rawPaid!==canonicalPaid||rawPaid<0n||paisa(inv.amount)!==canonicalAmount||paisa(inv.paid_amount_snapshot??"0")!==rawPaid||paisa(inv.due_amount_snapshot??"0")!==due||rawPaid+due!==canonicalAmount)continue;
  lines.push({bill,item:items[0],invoice:inv,paid:rawPaid,due,amount:canonicalAmount});
 }
 lines.sort((a,b)=>String(a.invoice.issue_date??"").localeCompare(String(b.invoice.issue_date??""))||String(a.invoice.created_at??"").localeCompare(String(b.invoice.created_at??""))||a.invoice.id.localeCompare(b.invoice.id));
 const chosen=[];
 if(targeted){
  if(total>cap||new Set(input.targets.map(x=>x.billId)).size!==input.targets.length)throw Error("Payment exceeds collectible balance or repeats a bill.");
  for(const t of input.targets){const line=lines.find(l=>l.bill.id===t.billId),take=paisa(t.amount);if(!line||take<=0n||take>line.due)throw Error("Selected bill is no longer eligible. Refresh balances.");chosen.push({...line,take});}
  if(chosen.reduce((s,l)=>s+l.take,0n)!==total)throw Error("Allocations must equal the payment.");
 }else if(cap>0n){
  // The original automatic allocator applies existing category relief to oldest open lines first.
  const allOpen=authority.bills.filter(b=>b.projectId===project.id&&b.category===category).reduce((s,b)=>s+money(b.dueBeforeRelief),0n);
  const eligibleOpen=lines.reduce((s,l)=>s+l.due,0n);
  if(allOpen!==eligibleOpen||cap>eligibleOpen)throw Error("Historical invoice mismatch; explicit reconciliation required before automatic allocation.");
  let relief=max(0n,eligibleOpen-cap),budget=min(total,cap);
  for(const l of lines){const usable=max(0n,l.due-relief);relief=max(0n,relief-l.due);const take=min(budget,usable);if(take>0n){chosen.push({...l,take});budget-=take;}if(budget===0n)break;}
  if(budget!==0n)throw Error("Automatic payment allocation incomplete.");
 }
 if(chosen.length>30||new Set(chosen.map(l=>l.invoice.id)).size!==chosen.length)throw Error("Too many or duplicate invoices.");
 const allocated=chosen.reduce((s,l)=>s+l.take,0n);
 return {chosen,allocated,unallocated:total-allocated,targeted,cap,total};
}
async function paymentIdentity(input,base){
 if(!Array.isArray(input.targets)||input.targets.length>30)throw Error("Invalid bill targets.");
 const targetKey=input.targets.map(t=>({billId:t.billId,amount:decimal(paisa(t.amount))})).sort((a,b)=>a.billId.localeCompare(b.billId));
 return {targetKey,key:"cf-payment:"+input.submissionKey,digest:await paymentFingerprint({base:base.fingerprint,targets:targetKey,...(input.dueBillId?{dueBillId:input.dueBillId}:{})})};
}
export async function buildPaymentTransaction(input,context,actor,now=new Date()){
 const base=await prepareAdvancePayment(input,context.project,context.account,actor,now);
 const p=rowFromInsert(base.statements[1],"payments"),r=rowFromInsert(base.statements[2],"payment_receipts"),e=rowFromInsert(base.statements[4],"billing_events");
 const plan=planPaymentAllocations(input,context),{chosen,allocated,unallocated,targeted}=plan;
 const {project,account,revision}=context;
 if(!Number.isSafeInteger(revision)||revision<0)throw Error("Missing billing revision.");
 const {targetKey,key,digest}=await paymentIdentity(input,base);
 Object.assign(p,{idempotency_key:key,billing_request_fingerprint:digest,billing_bill_targets:JSON.stringify(targetKey.map(t=>({bill_id:t.billId,amount:t.amount}))),billing_service_targeted:targeted?1:0,invoice_id:chosen.length===1?chosen[0].invoice.id:null,invoice_allocated_amount:decimal(allocated),invoice_unallocated_amount:decimal(unallocated),invoice_allocation_status:allocated===0n?"Unallocated":unallocated===0n?"Allocated":"Partially Allocated"});
 Object.assign(r,{allocated_amount:p.invoice_allocated_amount,unallocated_amount:p.invoice_unallocated_amount});
 e.details=JSON.stringify({paymentId:p.id,receiptId:r.id,transactionId:p.ledger_transaction_id,allocated:p.invoice_allocated_amount,unallocated:p.invoice_unallocated_amount,targets:targetKey});
 const statements=[
  assert("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?) AND EXISTS(SELECT 1 FROM projects WHERE id=? AND project_code=? AND client_name_snapshot IS ?) AND EXISTS(SELECT 1 FROM accounts WHERE id=? AND account_code=? AND account_name=? AND status='Active' AND currency='BDT') AND NOT EXISTS(SELECT 1 FROM payments WHERE idempotency_key=?)",[revision,project.id,project.project_code,project.client_name_snapshot??null,account.id,account.account_code,account.account_name,key]),
  insert("payments",p),insert("payment_receipts",r),{...base.statements[3],params:base.statements[3].params.map((v,i)=>i===10?(p.notes||(allocated>0n?"Client billing payment":"Client advance payment")):v)},insert("billing_events",e)
 ];
 const serviceGroups=new Map();
 for(const l of chosen){
  const at=now.toISOString(),amount=decimal(l.take),paid=decimal(l.paid+l.take),due=decimal(l.due-l.take),status=l.due===l.take?"PAID":"PARTIALLY PAID";
  const a={id:crypto.randomUUID(),payment_id:p.id,payment_code:p.payment_code,invoice_id:l.invoice.id,invoice_code:l.invoice.invoice_code,bill_id:l.bill.id,bill_code:l.bill.bill_code,project_id:project.id,project_code:project.project_code,service_name:l.item.service_name,service_key:l.item.service_key,billing_category:l.invoice.category,allocated_amount:amount,created_by:actor.userId,created_at:at,manually_reassigned:0};
  statements.push(insert("payment_invoice_allocations",a),{sql:"UPDATE invoices SET paid_amount_snapshot=?,due_amount_snapshot=?,total_paid_snapshot=?,total_bill_snapshot=?,status=?,updated_at=?,source_updated_at=? WHERE id=? AND project_id=?",params:[paid,due,paid,decimal(l.amount),status,at,at,l.invoice.id,project.id]},assert("EXISTS(SELECT 1 FROM invoices WHERE id=? AND paid_amount_snapshot=? AND due_amount_snapshot=? AND status=?) AND EXISTS(SELECT 1 FROM payment_invoice_allocations WHERE id=? AND payment_id=? AND allocated_amount=?)",[l.invoice.id,paid,due,status,a.id,p.id,amount]));
  if(targeted&&input.category==="Engineering Bill"){
   const old=serviceGroups.get(l.item.service_key);
   if(old){old.total+=l.take;old.bill_id=null;old.bill_code=null;if(l.item.service_name.localeCompare(old.service_name)<0)old.service_name=l.item.service_name;}else serviceGroups.set(l.item.service_key,{service_key:l.item.service_key,service_name:l.item.service_name,bill_id:l.bill.id,bill_code:l.bill.bill_code,total:l.take});
  }
 }
 for(const g of serviceGroups.values()){const {total,...fields}=g;statements.push(insert("payment_service_allocations",{id:crypto.randomUUID(),payment_id:p.id,payment_code:p.payment_code,project_id:project.id,project_code:project.project_code,billing_category:"Engineering Bill",...fields,allocated_amount:decimal(total),discount_allocated:"0.00",created_by:actor.userId,created_at:now.toISOString()}));}
 statements.push(assert("EXISTS(SELECT 1 FROM payments p JOIN payment_receipts r ON r.payment_id=p.id JOIN transactions t ON t.id=p.ledger_transaction_id JOIN billing_events e ON e.event_key=p.payment_code WHERE p.id=? AND p.amount=? AND p.invoice_allocated_amount=? AND p.invoice_unallocated_amount=? AND r.amount=p.amount AND r.allocated_amount=p.invoice_allocated_amount AND r.unallocated_amount=p.invoice_unallocated_amount AND t.source_id=p.payment_code AND t.credit=p.amount AND e.amount=p.amount) AND (SELECT COUNT(*) FROM payment_invoice_allocations WHERE payment_id=?)=? AND (SELECT COUNT(*) FROM payment_service_allocations WHERE payment_id=?)=?",[p.id,p.amount,p.invoice_allocated_amount,p.invoice_unallocated_amount,p.id,chosen.length,p.id,serviceGroups.size]),{sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"});
 return {key,fingerprint:digest,paymentId:p.id,paymentCode:p.payment_code,receiptCode:r.receipt_code,amount:p.amount,allocated:p.invoice_allocated_amount,unallocated:p.invoice_unallocated_amount,invoiceCount:chosen.length,statements};
}
export async function recordPayment(query,input,actor,{rehearse=false,allowWrites=false,now=new Date(),forceStaleRevision=false}={}){
 if(!rehearse&&!allowWrites)throw Error("Billing writes disabled.");
 if(forceStaleRevision&&!rehearse)throw Error("Invalid rehearsal flag.");
 const context=await readPaymentContext(query,input.projectId,input.accountId);
 const base=await prepareAdvancePayment(input,context.project,context.account,actor,now);
 const identity=await paymentIdentity(input,base);
 const existing=async()=>{const result=await query({sql:"SELECT id,payment_code,amount,invoice_allocated_amount,invoice_unallocated_amount,billing_request_fingerprint FROM payments WHERE idempotency_key=?",params:[identity.key]});const r=result[0]?.results?.[0];if(!r)return null;if(r.billing_request_fingerprint!==identity.digest)throw Error("Submission key belongs to another payment.");return {paymentId:r.id,paymentCode:r.payment_code,amount:r.amount,allocated:r.invoice_allocated_amount,unallocated:r.invoice_unallocated_amount,replayed:true};};
 if(!rehearse){const row=await existing();if(row)return row;}
 const plan=await buildPaymentTransaction(input,forceStaleRevision?{...context,revision:context.revision+1}:context,actor,now);
 try{
  const result=await query({batch:rehearse?[...plan.statements,{sql:"INSERT INTO migration_rehearsal_guard(stage,ok) VALUES('rollback',1)"}]:plan.statements});
  if(rehearse)throw Error("CRITICAL: rehearsal did not roll back.");
  if(result.length!==plan.statements.length||result.some(r=>r.success!==true))throw Error("Payment transaction not confirmed.");
 }catch(e){if(rehearse){if(!String(e).includes("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK"))throw e;return {rehearsed:true,rolledBack:true,amount:plan.amount,allocated:plan.allocated,unallocated:plan.unallocated,invoiceCount:plan.invoiceCount};}const row=await existing();if(row)return row;throw e;}
 const {statements,key,fingerprint,...safe}=plan;return {...safe,replayed:false};
}
