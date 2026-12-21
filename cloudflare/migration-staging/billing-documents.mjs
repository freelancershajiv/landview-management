// Fixed projections for receipt verification and invoice rendering. Never return
// a receipt verification token except when that exact receipt was requested by
// an authenticated administrator. Public token lookup must match the entire token.
import {paisa,decimal} from "./financial-planner.mjs";
import {receivablePaymentIsEffective} from "./receivable-authority.mjs";
const uid=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const validToken=v=>typeof v==="string"&&/^(?:[a-zA-Z0-9]{32}|[a-f0-9]{64})$/.test(v);
function checked(r,count){if(!Array.isArray(r)||r.length!==count||r.some(x=>x.success!==true||!Array.isArray(x.results)))throw Error("Document data unavailable.");return r.map(x=>x.results);}
export async function loadReceiptDocument(query,{token,id,actor}){
 const byId=id!==undefined;
 if(byId){if((actor?.role!=="admin"&&!(actor?.role==="manager"&&actor?.canReadBillingDocument===true))||!uid(id))throw Error("Administrator required.");}
 else if(!validToken(token))return null;
 const field=byId?"id":"verification_token",value=byId?id:token;
 // Token, payment and receipt must be linked; query all document rows in one batch.
 const common=" FROM payment_receipts r JOIN payments p ON p.id=r.payment_id JOIN projects pr ON pr.id=p.project_id WHERE r."+field+"=?";
 const join=" FROM payment_invoice_allocations a JOIN payment_receipts r ON r.payment_id=a.payment_id LEFT JOIN bills b ON b.id=a.bill_id WHERE r."+field+"=?";
 const [rows,allocations]=checked(await query({batch:[
  {sql:"SELECT r.id,r.receipt_code,r.payment_code,r.payment_id,r.project_id,r.amount,r.allocated_amount,r.unallocated_amount,r.status AS receipt_status,r.voided_at,r.receipt_path,r.verification_token,p.amount AS payment_amount,p.project_id AS payment_project_id,p.payment_code AS linked_payment_code,p.receipt_url,p.payment_date,p.payment_method,p.reference_no,p.notes,p.approval_status,p.status,p.transaction_type,p.affects_business_balance,p.is_legacy_manual,pr.project_code,pr.project_name,pr.client_name_snapshot"+common+" LIMIT 2",params:[value]},
  {sql:"SELECT a.project_id,a.bill_code,a.invoice_code,a.billing_category,a.service_name,a.allocated_amount,b.description"+join+" ORDER BY a.id LIMIT 501",params:[value]}
 ]}),2);
 if(rows.length!==1)return null;
 const row=rows[0],path="/verify/receipt/"+row.verification_token;
 if(!validToken(row.verification_token)||(!byId&&row.verification_token!==token)||row.receipt_path!==path||row.receipt_url!==path||row.project_id!==row.payment_project_id||row.payment_code!==row.linked_payment_code||String(row.receipt_status).toLowerCase()!=="issued"||row.voided_at||!receivablePaymentIsEffective({...row,affects_business_balance:row.affects_business_balance==null?null:!!row.affects_business_balance,is_legacy_manual:!!row.is_legacy_manual}))return null;
 const amount=paisa(row.amount);
 if(amount<=0n||amount!==paisa(row.payment_amount)||allocations.length>500||allocations.some(a=>a.project_id!==row.project_id))throw Error("Receipt linkage mismatch.");
 let allocated=0n;
 for(const a of allocations){const x=paisa(a.allocated_amount);if(x<0n)throw Error("Negative allocation.");allocated+=x;}
 if(allocated>amount)throw Error("Receipt allocations exceed received amount.");
 return {receiptId:row.id,receiptCode:row.receipt_code,paymentCode:row.payment_code,projectCode:row.project_code,projectName:row.project_name,clientName:row.client_name_snapshot,paymentDate:row.payment_date,paymentMethod:row.payment_method,reference:row.reference_no,notes:row.notes,amount:decimal(amount),allocated:decimal(allocated),advance:decimal(amount-allocated),verificationPath:path,allocations:allocations.map(a=>({billCode:a.bill_code,invoiceCode:a.invoice_code,category:a.billing_category,service:a.description||a.service_name,amount:decimal(paisa(a.allocated_amount))}))};
}
export async function loadInvoiceDocument(query,id,actor){
 if((actor?.role!=="admin"&&!(actor?.role==="manager"&&actor?.canReadBillingDocument===true))||!uid(id))throw Error("Administrator required.");
 const [rows,items]=checked(await query({batch:[
  {sql:"SELECT i.id,i.invoice_code,i.invoice_no,i.bill_code,i.category,i.issue_date,i.amount,i.status,i.paid_amount_snapshot,i.due_amount_snapshot,i.project_id,p.project_code,p.project_name,p.client_name_snapshot FROM invoices i JOIN projects p ON p.id=i.project_id WHERE i.id=? LIMIT 2",params:[id]},
  {sql:"SELECT ii.bill_id,ii.bill_code,ii.service_name,ii.service_key,ii.gross_amount,ii.discount_amount,ii.net_amount,b.amount,b.discount,b.net_amount AS bill_net,b.unit_price,b.quantity,b.project_id FROM invoice_items ii JOIN bills b ON b.id=ii.bill_id WHERE ii.invoice_id=? ORDER BY ii.sort_order,ii.id LIMIT 501",params:[id]}
 ]}),2);
 if(rows.length!==1||!items.length)return null;
 const row=rows[0];
 if(!["issued","partially paid","paid","adjusted"].includes(String(row.status).toLowerCase())||items.length>500||items.some(x=>x.project_id!==row.project_id||x.bill_code!==row.bill_code))return null;
 const amount=paisa(row.amount),paid=paisa(row.paid_amount_snapshot??"0"),due=paisa(row.due_amount_snapshot??"0");
 if(amount<0n||paid<0n||paid>amount||due!==amount-paid||items.reduce((s,x)=>s+paisa(x.net_amount),0n)!==amount)throw Error("Invoice totals require reconciliation.");
 return {invoiceId:row.id,billCode:row.bill_code,invoiceCode:row.invoice_code||row.invoice_no,projectCode:row.project_code,projectName:row.project_name,clientName:row.client_name_snapshot,issueDate:row.issue_date,category:row.category,status:row.status,amount:decimal(amount),paid:decimal(paid),due:decimal(due),items:items.map(x=>({service:x.service_name,rate:x.unit_price,quantity:x.quantity,gross:decimal(paisa(x.gross_amount)),discount:decimal(paisa(x.discount_amount)),net:decimal(paisa(x.net_amount))}))};
}
