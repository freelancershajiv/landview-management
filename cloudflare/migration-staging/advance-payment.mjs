// Server-side transaction builder. No public endpoint, no automatic production writes.
// D1 batch commits atomically. Rehearsal appends an intentional rollback.
// First supported case: projects without bills or invoices. The old engine
// auto-allocates untargeted payments when collectible bills exist; do not
// misclassify them as entirely unallocated. Broader eligibility is gated
// until the category-cap and allocation engine has been ported.
import {paisa,decimal} from "./financial-planner.mjs";
const CATEGORIES=new Set(["Engineering Bill","Supervision Bill","Other Services Bill"]);
const METHODS=new Set(["Cash","Bank Transfer","Cheque","bKash","Nagad","Other"]);
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const str=(v,max)=>{if(typeof v!=="string"||v.length>max)throw Error("Invalid text.");return v.trim();};
const hex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
export async function paymentFingerprint(input){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(input))));}
function insert(table,row){return {sql:"INSERT INTO "+table+" ("+Object.keys(row).join(",")+") VALUES ("+Object.keys(row).map(()=>"?").join(",")+")",params:Object.values(row)};}
const assert=(condition,params=[])=>({sql:"INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END",params});
export async function prepareAdvancePayment(input,project,account,actor,now=new Date(),ids=()=>crypto.randomUUID()){
 if(!input||!uuid(input.projectId)||input.projectId!==project?.id||!uuid(input.accountId)||input.accountId!==account?.id||!uuid(input.submissionKey))throw Error("Invalid project, account or submission key.");
 if(!actor||actor.role!=="admin"||typeof actor.userId!=="string"||!actor.userId.trim())throw Error("Administrator required.");
 if(account.status!=="Active"||account.currency!=="BDT")throw Error("Active BDT account required.");
 if(!CATEGORIES.has(input.category)||!METHODS.has(input.method))throw Error("Invalid billing category or payment method.");
 const amount=paisa(input.amount);if(amount<=0n||amount>100000000000n)throw Error("Invalid payment amount.");
 const day=str(input.paymentDate,10),today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const stamp=Date.parse(day+"T00:00:00Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day||day>today)throw Error("Invalid payment date.");
 const notes=str(input.notes??"",500),reference=str(input.reference??"",120),money=decimal(amount),at=now.toISOString();
 const normalized={projectId:project.id,accountId:account.id,category:input.category,method:input.method,amount:money,paymentDate:day,notes,reference};
 const digest=await paymentFingerprint(normalized),key="cf-advance:"+input.submissionKey,actorId=actor.userId;
 const paymentId=ids(),receiptId=ids(),transactionId=ids(),eventId=ids();
 const code="PAY-"+paymentId.replace(/-/g,"").toUpperCase(),receiptCode="RCPT-"+code,txCode="TXN-PAY-"+code;
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),receiptPath="/verify/receipt/"+token;
 const common={project_id:project.id,payment_code:code,amount:money,payment_date:day,payment_method:input.method,deposit_account:account.account_name,reference_no:reference||null,notes:notes||null};
 const statements=[
  assert("EXISTS(SELECT 1 FROM projects WHERE id=? AND project_code=? AND client_name_snapshot IS ?) AND EXISTS(SELECT 1 FROM accounts WHERE id=? AND account_code=? AND account_name=? AND status='Active' AND currency='BDT') AND NOT EXISTS(SELECT 1 FROM bills WHERE project_id=?) AND NOT EXISTS(SELECT 1 FROM invoices WHERE project_id=?) AND NOT EXISTS(SELECT 1 FROM payments WHERE idempotency_key=?)",[project.id,project.project_code,project.client_name_snapshot??null,account.id,account.account_code,account.account_name,project.id,project.id,key]),
  insert("payments",{id:paymentId,...common,invoice_id:null,created_by:actorId,created_at:at,updated_at:at,payment_for:input.category,income_category:input.category,transaction_type:"Business Income",affects_business_balance:1,approval_status:"Approved",approved_by:actorId,approved_at:at,idempotency_key:key,status:"POSTED",source_created_by:actorId,source_created_at:at,finance_scope:"main",ledger_transaction_id:transactionId,ledger_transaction_code:txCode,ledger_verification_status:"verified",is_legacy_manual:0,invoice_allocated_amount:"0.00",invoice_unallocated_amount:money,invoice_allocation_status:"Unallocated",billing_request_fingerprint:digest,billing_service_targeted:0,billing_bill_targets:"[]",receipt_url:receiptPath}),
  insert("payment_receipts",{id:receiptId,receipt_code:receiptCode,payment_id:paymentId,...common,project_code:project.project_code,client_name_snapshot:project.client_name_snapshot??null,allocated_amount:"0.00",unallocated_amount:money,status:"Issued",verification_token:token,receipt_path:receiptPath,issued_by:actorId,issued_at:at,created_at:at,updated_at:at}),
  {sql:"INSERT INTO transactions(id,transaction_code,transaction_date,transaction_type,source_type,source_id,project_id,account_id,account_snapshot,category,description,debit,credit,reference_no,status,direction,amount,payment_method,source_created_by,source_created_at,created_at,project_code_snapshot,account_code_snapshot,finance_scope,ledger_order) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,COALESCE(MAX(ledger_order),0)+1 FROM transactions",params:[transactionId,txCode,day,"Business Income","PAYMENT",code,project.id,account.id,account.account_name,input.category,notes||"Client advance payment","0.00",money,reference||null,"POSTED","CREDIT",money,input.method,actorId,at,at,project.project_code,account.account_code,"main"]},
  insert("billing_events",{id:eventId,project_id:project.id,project_code:project.project_code,event_type:"payment_recorded",event_key:code,amount:money,actor:actorId,details:JSON.stringify({paymentId,receiptId,transactionId,advance:true,amount:money}),created_at:at}),
  assert("EXISTS(SELECT 1 FROM payments p JOIN payment_receipts r ON r.payment_id=p.id JOIN transactions t ON t.id=p.ledger_transaction_id JOIN billing_events e ON e.event_key=p.payment_code WHERE p.id=? AND p.amount=? AND p.invoice_unallocated_amount=p.amount AND p.invoice_allocated_amount='0.00' AND r.payment_code=p.payment_code AND r.amount=p.amount AND r.unallocated_amount=p.amount AND t.source_id=p.payment_code AND t.credit=p.amount AND t.amount=p.amount AND t.project_id=p.project_id AND e.amount=p.amount) AND NOT EXISTS(SELECT 1 FROM payment_invoice_allocations WHERE payment_id=?) AND NOT EXISTS(SELECT 1 FROM payment_service_allocations WHERE payment_id=?)",[paymentId,money,paymentId,paymentId]),
  {sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"}
 ];
 return {key,fingerprint:digest,paymentId,paymentCode:code,receiptCode,amount:money,statements};
}
// Only invoked by trusted server code. A future authenticated write route must
// explicitly enable writes and publish the official verification page first.
export async function recordAdvancePayment(query,input,project,account,actor,{allowWrites=false,rehearse=false,now=new Date()}={}){
 if(!allowWrites&&!rehearse)throw Error("Billing writes disabled.");
 const plan=await prepareAdvancePayment(input,project,account,actor,now);
 const existing=async()=>{const r=await query({sql:"SELECT id,payment_code,amount,billing_request_fingerprint FROM payments WHERE idempotency_key=?",params:[plan.key]});const row=r[0]?.results?.[0];if(!row)return null;if(row.billing_request_fingerprint!==plan.fingerprint)throw Error("Submission key belongs to a different payment.");return {paymentId:row.id,paymentCode:row.payment_code,amount:row.amount,replayed:true};};
 if(!rehearse){const row=await existing();if(row)return row;}
 try{
  const result=await query({batch:rehearse?[...plan.statements,{sql:"INSERT INTO migration_rehearsal_guard(stage,ok) VALUES('rollback',1)"}]:plan.statements});
  if(!Array.isArray(result)||result.length!==plan.statements.length||result.some(r=>r.success!==true))throw Error("D1 transaction did not report successful completion.");
 }catch(e){
  if(rehearse){if(!String(e).includes("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK"))throw e;return {rehearsed:true,rolledBack:true};}
  const row=await existing();if(row)return row;throw e;
 }
 if(rehearse)throw Error("CRITICAL: rehearsal failed to roll back.");
 return {paymentId:plan.paymentId,paymentCode:plan.paymentCode,receiptCode:plan.receiptCode,amount:plan.amount,replayed:false};
}
