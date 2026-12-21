// Project-scoped workflow metadata; no accounting entries are created here.
import {projectContext,loadDueBill,dueMatchesCurrent} from "./due-bills.mjs";
import {paisa,decimal} from "../migration-staging/financial-planner.mjs";
import {receivablePaymentIsEffective} from "../migration-staging/receivable-authority.mjs";
import {tokenHash} from "../migration-staging/auth-worker.mjs";
import {reconciliationSnapshot} from "./reconciliation.mjs";
const prefix="lifecycle-7:";
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const day=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const dueTotal=ctx=>{const s=ctx.authority.projects.get(ctx.project.id);return ["engineering","other","supervision"].reduce((n,c)=>n+BigInt(Math.round((s?.[c+"Due"]??0)*100)),0n);};
const guard=(condition,params)=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
function timeline(ctx){
 const d=ctx.data;
 return [
 ...d.bills.map(r=>({kind:"Service bill",id:r.id,reference:r.bill_code,date:r.bill_date,status:r.status,amount:r.net_amount})),
 ...d.payments.map(r=>({kind:"Payment",id:r.id,reference:r.payment_code,date:r.payment_date,status:receivablePaymentIsEffective(r)?"Effective":r.status+" (not effective)",amount:r.amount})),
 ...d.billing_adjustments.map(r=>({kind:"Adjustment",id:r.id,reference:r.bill_code,date:r.effective_date||r.created_at,status:r.status,amount:r.amount})),
 ...d.billing_writeoff_log.map(r=>({kind:"Write-off event",id:r.id,reference:r.billing_category,date:r.effective_date||r.created_at,status:r.event_type,amount:r.amount}))
 ].map(r=>({...r,date:String(r.date??"").slice(0,10),amount:decimal(paisa(String(r.amount??"0")))})).sort((a,b)=>b.date.localeCompare(a.date)||a.kind.localeCompare(b.kind)||String(a.id).localeCompare(String(b.id)));
}
async function metadata(q,code){
 const [r]=await q({sql:"SELECT submission_key,actor,result,recorded_at FROM billing_commands WHERE submission_key LIKE ? ORDER BY recorded_at DESC,submission_key DESC LIMIT 501",params:[prefix+code+":%"]});
 if(r.results.length>500)throw Error("Lifecycle history too large.");
 return r.results.map(x=>({...JSON.parse(x.result),key:x.submission_key,actor:x.actor,at:x.recorded_at}));
}
export function validateInstallments(rows,cap){
 if(!Array.isArray(rows)||rows.length>24)throw Error("Invalid payment schedule.");
 let total=0n;
 const schedule=rows.map(r=>{
  if(!r||!day(r.date)||typeof r.label!=="string"||!r.label.trim()||r.label.trim().length>120||typeof r.amount!=="string"||!/^\d{1,12}(?:\.\d{1,2})?$/.test(r.amount))throw Error("Invalid payment schedule.");
  const n=paisa(r.amount);if(n<=0n)throw Error("Invalid payment schedule.");total+=n;
  return {date:r.date,label:r.label.trim(),amount:decimal(n)};
 }).sort((a,b)=>a.date.localeCompare(b.date));
 if(total>cap)throw Error("Payment schedule exceeds collectible balance.");
 return {schedule,total:decimal(total)};
}
export async function lifecycle(q,input,actor){
 const ctx=await projectContext(q,input.project),page=Number(input.page||1);
 if(!Number.isSafeInteger(page)||page<1||page>1000)throw Error("Invalid project history page.");
 const [docs,receipts,rev]=await q({batch:[
  {sql:"SELECT id FROM due_bill_documents WHERE project_id=? ORDER BY issued_at DESC,id DESC LIMIT 11 OFFSET ?",params:[ctx.project.id,(page-1)*10]},
  {sql:"SELECT id,payment_id,receipt_code,payment_date,amount,status,voided_at FROM payment_receipts WHERE project_id=? ORDER BY payment_date DESC,id DESC LIMIT 501",params:[ctx.project.id]},
  {sql:"SELECT revision FROM billing_data_revision WHERE id=1"}
 ]});
 if(receipts.results.length>500||rev.results[0]?.revision!==ctx.revision)throw Error("Refresh project billing.");
 const due=await Promise.all(docs.results.slice(0,10).map(async r=>{
  const d=await loadDueBill(q,{id:r.id});if(!d||d.projectId!==ctx.project.id)throw Error("Refresh project Due Bill.");
  return {...d,current:dueMatchesCurrent(d,ctx)};
 }));
 const history=await metadata(q,input.project);
 const payments=new Map(ctx.data.payments.map(p=>[p.id,p]));
 const receiptRows=receipts.results.map(r=>({...r,printable:!!payments.get(r.payment_id)&&receivablePaymentIsEffective(payments.get(r.payment_id))&&!r.voided_at&&String(r.status).toLowerCase()==="issued"}));
 const [end]=await q({sql:"SELECT revision FROM billing_data_revision WHERE id=1"});
 if(end.results[0]?.revision!==ctx.revision)throw Error("Refresh project billing.");
 return {project:input.project,revision:ctx.revision,categories:[...new Set(ctx.authority.bills.map(b=>b.category))],collectible:decimal(dueTotal(ctx)),due,page,more:docs.results.length>10,receipts:receiptRows,timeline:timeline(ctx),plans:history.filter(h=>h.kind==="plan"),checkpoints:history.filter(h=>h.kind==="checkpoint"),canEdit:actor.role==="admin"&&actor.edit===true};
}
export async function saveLifecycle(q,input,actor){
 if(actor.role!=="admin"||!actor.edit||!actor.userId||!uuid(input.submissionKey)||!/^LV-\d{1,10}$/.test(input.project)||!["plan","checkpoint"].includes(input.kind))throw Error("Invalid project workflow.");
 const key=prefix+input.project+":"+input.submissionKey,digest=await tokenHash(JSON.stringify([input,actor.userId]));
 const [old]=await q({sql:"SELECT fingerprint,result FROM billing_commands WHERE submission_key=?",params:[key]});
 if(old.results[0]){if(old.results[0].fingerprint!==digest)throw Error("Submission key already used.");return {...JSON.parse(old.results[0].result),replayed:true};}
 const ctx=await projectContext(q,input.project),history=await metadata(q,input.project);
 if(ctx.revision!==input.revision||input.previous!==(history.find(h=>h.kind===input.kind)?.key??null))throw Error("Refresh project workflow.");
 const note=typeof input.note==="string"?input.note.trim():"";
 if(note.length<12||note.length>500)throw Error("Reason and note required.");
 let result={kind:input.kind,project:input.project,revision:ctx.revision,collectible:decimal(dueTotal(ctx)),note};
 if(input.kind==="plan")result={...result,...validateInstallments(input.schedule,dueTotal(ctx))};
 else{
  const month=input.month,today=new Date(Date.now()+6*3600*1000).toISOString().slice(0,7);
  if(typeof month!=="string"||!day(month+"-01")||month>=today)throw Error("Invalid date: select a completed month.");
  const snap=await reconciliationSnapshot(q);
  if(!snap.complete||snap.revision!==ctx.revision||snap.cases.some(c=>c.projectCode===input.project&&(!c.date||String(c.date).slice(0,7)<=month)&&!["reviewed","link"].includes(c.review)))throw Error("Refresh reconciliation and resolve outstanding cases before recording a checkpoint.");
  const events=timeline(ctx);if(events.some(r=>!day(r.date)))throw Error("Invalid date in financial history; review before archiving.");
  const entries=events.filter(r=>r.date.slice(0,7)===month);
  result={...result,month,entries,entryFingerprint:await tokenHash(JSON.stringify(entries))};
 }
 const at=new Date(Math.max(Date.now(),history.length?Date.parse(history[0].at)+1:0)).toISOString();
 await q({batch:[
  guard("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?) AND (SELECT COUNT(*) FROM billing_commands WHERE submission_key LIKE ?)=?",[ctx.revision,prefix+input.project+":%",history.length]),
  {sql:"INSERT INTO billing_commands VALUES(?,?,?,?,?)",params:[key,actor.userId,digest,JSON.stringify(result),at]},
  {sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"}
 ]});
 return {...result,key,at};
}
