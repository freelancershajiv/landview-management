// Atomic Phase 5 relief transactions for the migrated D1 schema.
// Preview-only until live cutover. Existing issued gross/rates and allocations are never rewritten.
import {paisa,decimal} from "./financial-planner.mjs";
import {loadReceivableAuthority,receivableCategory,receivableStatus} from "./receivable-authority.mjs";
import {readPaymentContext,buildPaymentTransaction,planPaymentAllocations} from "./payment-engine.mjs";
import {paymentFingerprint} from "./advance-payment.mjs";
const categories=new Set(["Engineering Bill","Supervision Bill","Other Services Bill"]);
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const exact=n=>{if(!Number.isFinite(n)||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>0.00001)throw Error("Non-exact balance.");return BigInt(Math.round(n*100));};
const text=(v,max)=>{if(typeof v!=="string"||v.length>max)throw Error("Invalid text.");return v.trim();};
const insert=(table,row)=>({sql:"INSERT INTO "+table+" ("+Object.keys(row).join(",")+") VALUES ("+Object.keys(row).map(()=>"?").join(",")+")",params:Object.values(row)});
const guard=(condition,params=[])=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
const clear={sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"};
async function authority(data){return loadReceivableAuthority({},async t=>{if(!Array.isArray(data[t]))throw Error("Incomplete relief snapshot.");return data[t];});}
const sumDue=(a,id,key)=>exact(a.projects.get(id)?.[key+"Due"]??0);
export async function buildRelief(input,ctx,actor,now=new Date()){
 if(actor?.role!=="admin"||!actor.userId||!uuid(input.submissionKey)||input.projectId!==ctx.project.id||!categories.has(input.category)||!["discount","write_off","recovery"].includes(input.kind))throw Error("Invalid relief request.");
 const amount=paisa(input.amount),category=receivableCategory(input.category),before=sumDue(ctx.authority,ctx.project.id,category);
 if(amount<=0n||amount>100000000000n)throw Error("Invalid relief amount.");
 const day=text(input.effectiveDate,10),stamp=Date.parse(day+"T00:00:00Z"),today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day||day>today)throw Error("Invalid relief date.");
 const reason=text(input.reason??"",500),notes=text(input.notes??"",1200);if(!reason||!notes)throw Error("Reason and note required.");
 if(!Number.isSafeInteger(ctx.revision)||ctx.revision<0)throw Error("Revision unavailable.");
 const p=ctx.project,at=now.toISOString(),key="cf-relief:"+input.submissionKey,code=(input.kind==="discount"?"DISC-":input.kind==="write_off"?"WO-":"REC-")+crypto.randomUUID().replace(/-/g,"").toUpperCase();
 const norm={kind:input.kind,projectId:p.id,category:input.category,amount:decimal(amount),effectiveDate:day,reason,notes,billId:input.billId??null,accountId:input.kind==="recovery"?input.accountId:null,method:input.kind==="recovery"?input.method:null};
 const fingerprint=await paymentFingerprint(norm),sim=structuredClone(ctx.data),statements=[guard("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?) AND NOT EXISTS(SELECT 1 FROM billing_events WHERE event_key=?)",[ctx.revision,key])];
 let paymentCode=null,allocations=[];
 if(input.kind==="discount"){
  if(amount>before)throw Error("Discount exceeds collectible category due.");
  const b=ctx.authority.billById.get(input.billId);
  if(!b||b.projectId!==p.id||b.category!==category||b.settled||amount>exact(b.dueBeforeRelief)||exact(b.creditAdjustment)!==0n||exact(b.debitAdjustment)!==0n)throw Error("Choose an unpaid or partially paid service without existing credit/debit adjustments.");
  const items=sim.invoice_items.filter(x=>x.bill_id===b.billId),inv=items.length===1?sim.invoices.find(x=>x.id===items[0].invoice_id):null;
  if(!inv||inv.bill_code!==b.billCode||inv.project_id!==p.id||sim.invoice_items.filter(x=>x.invoice_id===inv.id).length!==1||!["issued","partially paid"].includes(receivableStatus(inv.status)))throw Error("Invoice linkage requires review.");
  const bill=b.row,item=items[0],gross=paisa(bill.amount),oldDiscount=paisa(bill.discount),net=paisa(bill.net_amount??decimal(gross-oldDiscount)),paid=sim.payment_invoice_allocations.filter(x=>x.invoice_id===inv.id).reduce((s,x)=>s+paisa(x.allocated_amount),0n);
  if(net!==gross-oldDiscount||net!==paisa(inv.amount)||net!==paisa(item.net_amount)||gross!==paisa(item.gross_amount)||oldDiscount!==paisa(item.discount_amount)||paid!==exact(b.allocated)||paid!==paisa(inv.paid_amount_snapshot??"0")||net-paid!==paisa(inv.due_amount_snapshot??"0")||amount>net-paid)throw Error("Historical amount mismatch; reconcile before discounting.");
  const next=net-amount,discount=oldDiscount+amount,due=next-paid,status=next===0n?"ADJUSTED":due===0n?"PAID":paid>0n?"PARTIALLY PAID":"ISSUED";
  const d=decimal(discount),n=decimal(next),u=decimal(due);
  Object.assign(sim.bills.find(x=>x.id===b.billId),{discount:d,net_amount:n});
  Object.assign(inv,{amount:n,due_amount_snapshot:u,status});
  Object.assign(item,{discount_amount:d,net_amount:n});
  allocations=[{billId:b.billId,billCode:b.billCode,amount:decimal(amount)}];
  statements.push({sql:"UPDATE bills SET discount=?,net_amount=?,updated_at=?,source_updated_at=? WHERE id=? AND project_id=?",params:[d,n,at,at,b.billId,p.id]},{sql:"UPDATE invoice_items SET discount_amount=?,net_amount=?,updated_at=? WHERE id=?",params:[d,n,at,item.id]},{sql:"UPDATE invoices SET amount=?,total_bill_snapshot=?,due_amount_snapshot=?,status=?,updated_at=?,source_updated_at=? WHERE id=?",params:[n,n,u,status,at,at,inv.id]},insert("billing_discount_log",{id:crypto.randomUUID(),discount_code:code,project_id:p.id,billing_category:input.category,amount:decimal(amount),discount_date:day,notes:reason+" | "+notes,created_by:actor.userId,idempotency_key:key,allocations:JSON.stringify(allocations),created_at:at}),guard("EXISTS(SELECT 1 FROM bills b JOIN invoice_items ii ON ii.bill_id=b.id JOIN invoices i ON i.id=ii.invoice_id WHERE b.id=? AND b.discount=? AND b.net_amount=? AND ii.net_amount=b.net_amount AND i.amount=b.net_amount AND i.due_amount_snapshot=? AND i.status=?)",[b.billId,d,n,u,status]));
 }else{
  const written=exact(ctx.authority.projects.get(p.id)?.writeoffByCategory[category]??0);
  if(input.kind==="write_off"&&amount>before)throw Error("Write-off exceeds collectible due.");
  if(input.kind==="recovery"&&amount>written)throw Error("Recovery exceeds active write-off.");
  const log={id:crypto.randomUUID(),writeoff_code:code,project_id:p.id,billing_category:input.category,event_type:input.kind,amount:decimal(amount),effective_date:day,reason,notes,created_by:actor.userId,payment_id:null,idempotency_key:key,created_at:at};
  sim.billing_writeoff_log.push(log);
  if(input.kind==="recovery"){
   // Reverse relief, then post the recovered cash in the same atomic batch.
   const restored=await authority(sim),payment={projectId:p.id,accountId:input.accountId,submissionKey:input.submissionKey,category:input.category,method:input.method,amount:decimal(amount),paymentDate:day,notes:"Recovered write-off: "+notes.slice(0,450),targets:[]};
   const restoredContext={...ctx,data:sim,authority:restored},allocation=planPaymentAllocations(payment,restoredContext);
   const plan=await buildPaymentTransaction(payment,restoredContext,actor,now);
   log.payment_id=plan.paymentId;paymentCode=plan.paymentCode;
   // Payment plan's first guard must see the original revision before any financial writes.
   // Execute the payment batch first, then the recovery row in the same transaction.
   statements.push(...plan.statements.filter(x=>x.sql!==clear.sql));
   sim.payments.push({id:plan.paymentId,project_id:p.id,payment_code:plan.paymentCode,amount:decimal(amount),payment_date:day,approval_status:"Approved",status:"POSTED",transaction_type:"Business Income",affects_business_balance:true,is_legacy_manual:false,billing_service_targeted:false,income_category:input.category});
   for(const l of allocation.chosen){sim.payment_invoice_allocations.push({id:crypto.randomUUID(),project_id:p.id,payment_id:plan.paymentId,invoice_id:l.invoice.id,allocated_amount:decimal(l.take)});}
  }
  statements.push(insert("billing_writeoff_log",log),guard("EXISTS(SELECT 1 FROM billing_writeoff_log WHERE id=? AND event_type=? AND amount=? AND payment_id IS ?)",[log.id,input.kind,log.amount,log.payment_id]));
 }
 const afterAuthority=await authority(sim),after=sumDue(afterAuthority,p.id,category);
 // A relief operation must never introduce unrelated category debt or make cash disappear.
 const previousTotal=exact(ctx.authority.projects.get(p.id)?.totalDue??0),nextTotal=exact(afterAuthority.projects.get(p.id)?.totalDue??0);
 if(input.kind==="recovery"){if(nextTotal!==previousTotal||after!==before)throw Error("Recovery would change existing collectible dues; manual review required.");}
 else if(before-after!==amount||previousTotal-nextTotal!==amount)throw Error("Relief does not reconcile with collectible balances.");
 const result={kind:input.kind,code,amount:decimal(amount),dueBefore:decimal(before),dueAfter:decimal(after),paymentCode,allocations};
 statements.push(insert("billing_events",{id:crypto.randomUUID(),project_id:p.id,project_code:p.project_code,event_type:"cloudflare_"+input.kind,event_key:key,amount:decimal(amount),actor:actor.userId,details:JSON.stringify({fingerprint,result,reason,notes}),created_at:at}),clear);
 return {key,fingerprint,result,statements};
}
export async function rehearseRelief(query,input,actor){
 const ctx=await readPaymentContext(query,input.projectId,input.accountId),plan=await buildRelief(input,ctx,actor);
 try{await query({batch:[...plan.statements,{sql:"INSERT INTO migration_rehearsal_guard(stage,ok) VALUES('rollback',1)"}]});}
 catch(e){if(!String(e).includes("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK"))throw e;return {...plan.result,rehearsed:true,rolledBack:true};}
 throw Error("CRITICAL: relief rehearsal did not roll back.");
}
