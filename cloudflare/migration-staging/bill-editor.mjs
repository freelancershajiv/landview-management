// Billing-only editor: create, edit/issue or void unpaid drafts; issued
// discounts use relief-engine. Historical billed gross and paid money are protected.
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
 if(/3d.*interior|interior.*3d/.test(n))return "3D Design - Interior";
 if(/3d.*exterior|exterior.*3d/.test(n)||n==="3d design"||n==="3d design bill")return "3D Design - Exterior";
 const rules=[[/architect/,"Architectural Design"],[/structural/,"Structural Design"],[/electrical/,"Electrical Design"],[/fire/,"Fire Safety Design"],[/plumbing/,"Plumbing Design"],[/plan approval design/,"Plan Approval Design"],[/estimate|costing/,"Estimate & Costing"],[/design book/,"Design Books"],[/re.?design/,"Re-Design Fees"],[/soil/,"Soil Test"],[/survey/,"Digital Survey"],[/municipality|file pass|plan pass/,"Municipality Approval Contract"],[/site visit|engineer supervision|engineer site visit/,"Site Supervision"]];
 return rules.find(([re])=>re.test(n))?.[1]||s;
}
export async function buildBillEdit(input,ctx,actor,now=new Date()){
 if(actor?.role!=="admin"||!actor.userId||input.projectId!==ctx.project.id||!["create","draft_update","draft_issue","draft_void"].includes(input.kind)||typeof input.submissionKey!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.submissionKey))throw Error("Invalid bill edit.");
 if(!Number.isSafeInteger(ctx.revision)||ctx.revision<0)throw Error("Invalid revision.");
 const reason=clean(input.reason??"",1200);if(reason.length<12)throw Error("Revision reason required.");
 const p=ctx.project,at=now.toISOString(),eventKey="cf-bill:"+input.submissionKey;
 const statements=[guard("EXISTS(SELECT 1 FROM billing_data_revision WHERE id=1 AND revision=?) AND NOT EXISTS(SELECT 1 FROM billing_events WHERE event_key=?)",[ctx.revision,eventKey])];
 let old=null,inv=null,item=null;
 if(input.kind!=="create"){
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
  if(!categories.has(category)||!service||/^3d\b/i.test(service)&&input.kind==="create")throw Error("Invalid or disabled service category.");
  const when=Date.parse(date+"T00:00:00Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(when)||new Date(when).toISOString().slice(0,10)!==date)throw Error("Invalid bill date.");
  const rate=paisa(input.kind==="draft_issue"?old.unit_price:n.unitPrice),qty=paisa(input.kind==="draft_issue"?old.quantity:n.quantity),gross=(rate*qty+50n)/100n,discount=paisa(input.kind==="draft_issue"?old.discount:n.discount??"0");
  if(rate<=0n||qty<=0n||gross<=0n||gross>100000000000n||discount<0n||discount>gross)throw Error("Invalid rate, quantity or discount.");
  if(input.kind==="draft_issue"&&(gross!==paisa(old.amount)||gross-discount!==paisa(old.net_amount??"0")))throw Error("Draft totals require review.");
  net=decimal(gross-discount);status=input.kind==="draft_issue"||input.kind==="create"&&n.status==="Issued"?(gross===discount?"ADJUSTED":"ISSUED"):"DRAFT";
  if(input.kind==="create"&&!["Draft","Issued"].includes(n.status))throw Error("Choose draft or issued.");
  values={category,service,notes,date,rate:decimal(rate),quantity:decimal(qty),gross:decimal(gross),discount:decimal(discount)};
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
   statements.push(insert("bills",{id:billId,bill_code:billCode,project_id:p.id,bill_date:date,billing_category:category,category,description:desc,amount:values.gross,discount:values.discount,net_amount:net,status:billStatus,notes,created_via:"Cloudflare Full Bill Editor",source_created_by:actor.userId,source_created_at:at,source_updated_at:at,idempotency_key:eventKey,unit_price:values.rate,quantity:values.quantity,created_at:at,updated_at:at}),insert("invoices",{id:invoiceId,invoice_code:invoiceCode,invoice_no:invoiceCode,project_id:p.id,issue_date:date,amount:net,status,notes,bill_code:billCode,category,paid_amount_snapshot:"0.00",due_amount_snapshot:net,project_name_snapshot:p.project_name??null,client_name_snapshot:p.client_name_snapshot??null,total_bill_snapshot:net,total_paid_snapshot:"0.00",source_created_by:actor.userId,source_created_at:at,source_updated_at:at,created_at:at,updated_at:at}),insert("invoice_items",{id:crypto.randomUUID(),invoice_id:invoiceId,bill_id:billId,bill_code:billCode,service_name:canonical,service_key:serviceKey,billing_category:category,description:desc,gross_amount:values.gross,discount_amount:values.discount,net_amount:net,sort_order:1,created_at:at,updated_at:at}));
  }else{
   statements.push({sql:"UPDATE bills SET bill_date=?,billing_category=?,category=?,description=?,amount=?,discount=?,net_amount=?,status=?,notes=?,unit_price=?,quantity=?,updated_at=?,source_updated_at=? WHERE id=?",params:[date,category,category,desc,values.gross,values.discount,net,billStatus,notes,values.rate,values.quantity,at,at,billId]},{sql:"UPDATE invoice_items SET service_name=?,service_key=?,billing_category=?,description=?,gross_amount=?,discount_amount=?,net_amount=?,updated_at=? WHERE id=?",params:[canonical,serviceKey,category,desc,values.gross,values.discount,net,at,item.id]},{sql:"UPDATE invoices SET issue_date=?,category=?,amount=?,status=?,notes=?,total_bill_snapshot=?,due_amount_snapshot=?,updated_at=?,source_updated_at=? WHERE id=?",params:[date,category,net,status,notes,net,net,at,at,invoiceId]});
  }
 }
 const result={kind:input.kind,billCode,invoiceCode,net,status};
 const fingerprint=await paymentFingerprint({kind:input.kind,projectId:p.id,billId:input.billId??null,expectedUpdatedAt:input.expectedUpdatedAt??null,values,reason});
 statements.push(guard("EXISTS(SELECT 1 FROM bills b JOIN invoice_items ii ON ii.bill_id=b.id JOIN invoices i ON i.id=ii.invoice_id WHERE b.id=? AND i.id=? AND b.project_id=? AND b.net_amount=? AND ii.net_amount=b.net_amount AND i.amount=b.net_amount AND i.status=? AND i.due_amount_snapshot=b.net_amount AND CAST(i.paid_amount_snapshot AS REAL)=0)",[billId,invoiceId,p.id,net,status]),insert("billing_events",{id:crypto.randomUUID(),project_id:p.id,project_code:p.project_code,event_type:"cloudflare_bill_edit",event_key:eventKey,amount:net,actor:actor.userId,details:JSON.stringify({fingerprint,result,reason,before:old,after:values}),created_at:at}),{sql:"DELETE FROM migration_rehearsal_guard WHERE stage='assert'"});
 return {result,statements};
}
export async function rehearseBillEdit(query,input,actor){
 const ctx=await readPaymentContext(query,input.projectId,input.accountId),plan=await buildBillEdit(input,ctx,actor);
 try{await query({batch:[...plan.statements,{sql:"INSERT INTO migration_rehearsal_guard(stage,ok) VALUES('rollback',1)"}]});}
 catch(e){if(!String(e).includes("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK"))throw e;return {...plan.result,rehearsed:true,rolledBack:true};}
 throw Error("CRITICAL: bill rehearsal did not roll back.");
}
