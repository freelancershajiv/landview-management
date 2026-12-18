import {paisa,decimal} from "../migration-staging/financial-planner.mjs";
import {loadReceivableAuthority,receivableBillIsActive,receivableAdjustmentMirror,receivablePaymentIsEffective} from "../migration-staging/receivable-authority.mjs";
import {tokenHash} from "../migration-staging/auth-worker.mjs";

const prefix="reconcile-2.2:";
const cents=v=>paisa(v??"0");
const normalized=v=>String(v??"").trim().toLowerCase();
const effective=p=>receivablePaymentIsEffective({...p,affects_business_balance:p.affects_business_balance==null?null:!!p.affects_business_balance,is_legacy_manual:!!p.is_legacy_manual});
const sameAmount=(a,b)=>a!=null&&b!=null&&cents(a)===cents(b);
const rowFields=(r,fields)=>Object.fromEntries(fields.map(k=>[k,r[k]??null]));
const transactionFields=["id","transaction_code","transaction_date","transaction_type","source_type","source_id","project_id","account_id","account_snapshot","debit","credit","amount","status","direction","finance_scope","reference_no","payment_method"];
const paymentFields=["id","payment_code","project_id","payment_date","amount","deposit_account","reference_no","payment_method","ledger_transaction_id","ledger_transaction_code","status","approval_status","finance_scope","transaction_type","affects_business_balance","is_legacy_manual"];
const posted=t=>["posted","approved","received","paid","verified","completed"].includes(normalized(t.status));
function exactMatch(p,t,accounts){
 const account=accounts.get(t.account_id);
 return !!account&&!!String(p.deposit_account??"").trim()&&[t.account_snapshot,account.account_name,account.account_code,account.id].includes(p.deposit_account)&&
  t.project_id===p.project_id&&t.finance_scope==="main"&&normalized(t.source_type)==="payment"&&[p.payment_code,p.id].includes(t.source_id)&&
  t.transaction_date===p.payment_date&&posted(t)&&normalized(t.direction)==="credit"&&normalized(t.transaction_type)==="business income"&&
  sameAmount(t.credit,p.amount)&&sameAmount(t.amount,p.amount)&&cents(t.debit)===0n&&
  normalized(t.payment_method)===normalized(p.payment_method)&&String(t.reference_no??"").trim()===String(p.reference_no??"").trim();
}
const select=(table,cols,limit=10000)=>({sql:"SELECT "+cols+" FROM "+table+" ORDER BY id LIMIT "+(limit+1)});
export async function reconciliationSnapshot(q){
 const tables=["bills","invoices","payments","payment_invoice_allocations","billing_adjustments","billing_writeoff_log"];
 const columns=[
  "id,project_id,bill_code,billing_category,category,description,unit_price,quantity,amount,discount,net_amount,status,created_via,bill_date,created_at",
  "id,project_id,invoice_code,invoice_no,bill_code,category,amount,status,issue_date,due_date,created_at,paid_amount_snapshot,due_amount_snapshot",
  [...new Set([...paymentFields,"payment_for","income_category","service_type","receipt_url","created_at","billing_service_targeted"])].join(","),
  "id,payment_id,invoice_id,project_id,allocated_amount",
  "id,project_id,bill_id,bill_code,adjustment_type,amount,status",
  "id,project_id,billing_category,event_type,amount,effective_date,created_at"
 ];
 const [rev,projects,accounts,tx,receipts,reviews,...raw]=await q({batch:[
  {sql:"SELECT revision FROM billing_data_revision WHERE id=1"},
  select("projects","id,project_code",5000),
  select("accounts","id,account_name,account_code",1000),
  select("transactions",transactionFields.join(","),25000),
  select("payment_receipts","id,payment_id,receipt_code,amount,allocated_amount,status,voided_at",10000),
  {sql:"SELECT submission_key,actor,fingerprint,result,recorded_at FROM billing_commands WHERE submission_key LIKE 'reconcile-2.2:%' ORDER BY recorded_at,submission_key LIMIT 10001"},
  ...tables.map((t,i)=>select(t,columns[i],i===3?20000:10000))
 ]});
 if([projects,accounts,tx,receipts,reviews,...raw].some((r,i)=>r.results.length>[5000,1000,25000,10000,10000,10000,10000,10000,20000,10000,10000][i])||!Number.isSafeInteger(rev.results[0]?.revision))throw Error("Incomplete reconciliation snapshot.");
 const data=Object.fromEntries(tables.map((t,i)=>[t,raw[i].results]));
 data.payments=data.payments.map(p=>({...p,affects_business_balance:p.affects_business_balance==null?null:!!p.affects_business_balance,is_legacy_manual:!!p.is_legacy_manual}));
 const authority=await loadReceivableAuthority({},async(table,opts)=>{if(!Object.hasOwn(data,table)||data[table].length>=opts.limit)throw Error("Incomplete reconciliation authority.");return data[table];});
 if(!authority.complete)throw Error("Incomplete reconciliation authority.");
 const projectMap=new Map(projects.results.map(p=>[p.id,p.project_code])),accountMap=new Map(accounts.results.map(a=>[a.id,a]));
 const history=reviews.results.map(r=>({...JSON.parse(r.result),actor:r.actor,at:r.recorded_at}));
 const group=(rows,key)=>{const m=new Map();for(const row of rows){const k=key(row);const values=m.get(k);if(values)values.push(row);else m.set(k,[row]);}return m;};
 const byTxId=group(tx.results,t=>t.id),byTxCode=group(tx.results,t=>t.transaction_code),
  bySource=group(tx.results.filter(t=>normalized(t.source_type)==="payment"),t=>t.source_id),
  byPaymentTxId=group(data.payments,p=>p.ledger_transaction_id),byPaymentTxCode=group(data.payments,p=>p.ledger_transaction_code),
  byProjectDate=group(tx.results,t=>JSON.stringify([t.project_id,t.transaction_date])),
  byReceiptPayment=group(receipts.results,r=>r.payment_id),byCase=group(history,r=>r.caseId);
 const cases=[];
 async function add(type,id,project,reference,date,recorded,expected,evidence,suggestion,link=null){
  const caseId=type+":"+id;
  const fingerprint=await tokenHash(JSON.stringify([caseId,project,reference,date,decimal(recorded),decimal(expected),evidence,link]));
  const events=(byCase.get(caseId)||[]).filter(r=>r.caseFingerprint===fingerprint);
  cases.push({caseId,fingerprint,type,projectCode:projectMap.get(project)||"Unknown project",reference,date:date??"",recorded:decimal(recorded),expected:decimal(expected),difference:decimal(recorded-expected),evidence,suggestion,link,review:events.at(-1)?.decision??"open",history:events});
 }
 for(const b of data.bills){
  if(!receivableBillIsActive(b)||receivableAdjustmentMirror(b)||b.net_amount==null)continue;
  const gross=cents(b.amount),discount=cents(b.discount),expected=gross>discount?gross-discount:0n;
  if(cents(b.net_amount)!==expected)await add("invoice_amount",b.id,b.project_id,b.bill_code,b.bill_date,cents(b.net_amount),expected,{service:b.description,status:b.status,gross:decimal(gross),discount:decimal(discount),invoiceAmounts:data.invoices.filter(i=>i.project_id===b.project_id&&i.bill_code===b.bill_code).map(i=>({code:i.invoice_code,amount:i.amount,status:i.status}))},"Compare the issued invoice and approved discounts. Do not edit paid history or create a second bill.");
 }
 for(const b of authority.bills){
  if(!b.settled||b.effectiveAmount-b.allocated<=0.009)continue;
  await add("historical_paid",b.billId,b.projectId,b.billCode,b.row.bill_date,BigInt(Math.round(b.effectiveAmount*100)),BigInt(Math.round(b.allocated*100)),{service:b.row.description,status:b.row.status,invoiceCodes:data.invoices.filter(i=>i.project_id===b.projectId&&i.bill_code===b.billCode).map(i=>i.invoice_code)},"Verify original receipt or imported settlement evidence. Do not collect this difference again merely because allocations are missing.");
 }
 for(const p of data.payments){
  if(!effective(p)||p.finance_scope!=="main"||p.is_legacy_manual||p.affects_business_balance===false||cents(p.amount)<=0n)continue;
  const linked=[...new Set([...(byTxId.get(p.ledger_transaction_id)||[]),...(byTxCode.get(p.ledger_transaction_code)||[])])].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const source=[...new Set([...(bySource.get(p.payment_code)||[]),...(bySource.get(p.id)||[])])].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const exact=source.filter(t=>exactMatch(p,t,accountMap)&&![...(byPaymentTxId.get(t.id)||[]),...(byPaymentTxCode.get(t.transaction_code)||[])].some(other=>other.id!==p.id));
  if(linked.length===1&&source.length===1&&linked[0].id===source[0].id&&p.ledger_transaction_id===source[0].id&&p.ledger_transaction_code===source[0].transaction_code&&exact.length===1)continue;
  const candidates=(byProjectDate.get(JSON.stringify([p.project_id,p.payment_date]))||[]).filter(t=>t.finance_scope==="main"&&sameAmount(t.credit,p.amount)).slice(0,10);
  const link=source.length===1&&exact.length===1&&linked.every(t=>t.id===exact[0].id)&&(!p.ledger_transaction_id||p.ledger_transaction_id===exact[0].id)&&(!p.ledger_transaction_code||p.ledger_transaction_code===exact[0].transaction_code)?rowFields(exact[0],transactionFields):null;
  const comparison=source.length===1&&source[0].project_id===p.project_id?source[0]:linked.length===1&&linked[0].project_id===p.project_id?linked[0]:null;
  const kind=comparison&&source.length===1&&sameAmount(comparison.credit,p.amount)?"ledger_reference":"ledger_link";
  await add(kind,p.id,p.project_id,p.payment_code,p.payment_date,cents(p.amount),comparison?cents(comparison.credit):0n,{payment:rowFields(p,paymentFields),receipt:byReceiptPayment.get(p.id)?.[0]??null,sourceMatches:source.map(t=>rowFields(t,transactionFields)).slice(0,10),candidates:candidates.map(t=>rowFields(t,transactionFields))},link?"An existing source-linked transaction matches the payment. Confirm evidence to restore the reference only.":"Verify the original deposit evidence against the ledger. No safe automatic link is available; do not post another receipt.",link);
 }
 cases.sort((a,b)=>a.projectCode.localeCompare(b.projectCode)||a.type.localeCompare(b.type)||a.reference.localeCompare(b.reference));
 return {snapshotAt:new Date().toISOString(),revision:rev.results[0].revision,cases,history,complete:true};
}
const guard=(condition,params=[])=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
export async function reconcile(q,input,actor){
 if(actor.role!=="admin"||!actor.edit||!actor.userId)throw Error("Administrator required.");
 const {caseId,fingerprint,decision,submissionKey}=input??{},reason=typeof input?.reason==="string"?input.reason.trim():"";
 if(typeof caseId!=="string"||caseId.length>200||!/^[a-f0-9]{64}$/.test(fingerprint??"")||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionKey??"")||!["reviewed","rejected","link"].includes(decision)||reason.length<10||reason.length>1000)throw Error("Invalid reconciliation request.");
 const key=prefix+submissionKey,digest=await tokenHash(JSON.stringify([caseId,fingerprint,decision,reason,actor.userId]));
 const replay=async()=>{const [r]=await q({sql:"SELECT fingerprint,result FROM billing_commands WHERE submission_key=?",params:[key]});const old=r.results[0];if(!old)return null;if(old.fingerprint!==digest)throw Error("Submission key already used.");return {...JSON.parse(old.result),replayed:true};};
 const prior=await replay();if(prior)return prior;
 const snap=await reconciliationSnapshot(q),c=snap.cases.find(x=>x.caseId===caseId&&x.fingerprint===fingerprint);
 if(!c)throw Error("Refresh reconciliation evidence.");
 const at=new Date().toISOString(),result={caseId,caseFingerprint:fingerprint,decision,reason,projectCode:c.projectCode,reference:c.reference,type:c.type,evidence:c.evidence,recorded:c.recorded,expected:c.expected,link:c.link,saved:true};
 const statements=[guard("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?)",[snap.revision])];
 if(decision==="link"){
  if(!c.link||!["ledger_link","ledger_reference"].includes(c.type))throw Error("No safe transaction link.");
  const t=c.link,p=c.evidence.payment;
  // Recheck the complete matched ledger row and exclusivity inside the write transaction.
  statements.push(guard("EXISTS(SELECT 1 FROM transactions WHERE "+transactionFields.map(k=>k+" IS ?").join(" AND ")+") AND (SELECT COUNT(*) FROM transactions WHERE lower(trim(source_type))='payment' AND source_id IN (?,?))=1 AND NOT EXISTS(SELECT 1 FROM payments WHERE id<>? AND (ledger_transaction_id=? OR ledger_transaction_code=?))",
   [...transactionFields.map(k=>t[k]),p.payment_code,p.id,p.id,t.id,t.transaction_code]));
  statements.push({sql:"UPDATE payments SET ledger_transaction_id=?,ledger_transaction_code=?,ledger_verification_status='verified',ledger_verified_at=?,ledger_verification_notes=?,updated_at=? WHERE id=?",params:[t.id,t.transaction_code,at,"Invoice 2.2 evidence review: "+reason,at,p.id]});
  statements.push(guard("EXISTS(SELECT 1 FROM payments WHERE id=? AND ledger_transaction_id=? AND ledger_transaction_code=? AND amount=? AND project_id=?)",[p.id,t.id,t.transaction_code,p.amount,p.project_id]));
 }
 statements.push({sql:"INSERT INTO billing_commands VALUES(?,?,?,?,?)",params:[key,actor.userId,digest,JSON.stringify(result),at]},{sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"});
 try{await q({batch:statements});}catch(e){const old=await replay();if(old)return old;throw e;}
 return result;
}
