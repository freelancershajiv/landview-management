import "server-only";
import { createHmac } from "node:crypto";
import { loadReceivableAuthority, receivablePaymentIsEffective, type ReceivableAuthority } from "@/lib/billing-receivable-authority";
import { invoiceCenterRow, invoiceCenterSummary } from "@/lib/invoice-center";
import { invoiceReminderReviewProjects } from "@/lib/invoice-reminders";
import type { selectRows } from "@/lib/supabase-data";

const endpoint="https://landview-data-migration-staging.landview-management.workers.dev/migration-invoice-snapshot";
const expected={projects:154,bills:931,invoices:931,payments:432,payment_invoice_allocations:674,billing_adjustments:11,billing_writeoff_log:17,payment_receipts:316};
export type Snapshot=Record<keyof typeof expected,Record<string,any>[]>;
export type IntegrationSnapshot=Snapshot & {invoice_items:Record<string,any>[]};

export function cloudflareInvoicePreviewEnabled(){
  return process.env.VERCEL_ENV==="preview"&&process.env.LANDVIEW_CLOUDFLARE_INVOICE_PREVIEW==="true";
}
export async function fetchCloudflareSnapshot(integration:false):Promise<Snapshot>;
export async function fetchCloudflareSnapshot(integration:true):Promise<IntegrationSnapshot>;
export async function fetchCloudflareSnapshot(integration:boolean):Promise<Snapshot|IntegrationSnapshot>{
  if(!cloudflareInvoicePreviewEnabled())throw new Error("Preview disabled.");
  const key=process.env.LANDVIEW_CLOUDFLARE_INVOICE_READ_KEY;
  if(!key||!/^[a-f0-9]{64}$/.test(key))throw new Error("Snapshot key unavailable.");
  const timestamp=String(Math.floor(Date.now()/1000));
  const path=integration?"/migration-billing-integration":"/migration-invoice-snapshot";
  const purpose=integration?"landview-billing-integration:v1":"landview-invoice-snapshot:v1";
  const signature=createHmac("sha256",Buffer.from(key,"hex")).update(purpose+"\n"+timestamp+"\nPOST\n"+path).digest("hex");
  const r=await fetch(new URL(path,endpoint),{method:"POST",headers:{"x-landview-read-time":timestamp,"x-landview-read-signature":signature},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
  const j=await r.json().catch(()=>null);
  if(!r.ok||j?.success!==true||!j?.data)throw new Error("Cloudflare snapshot request failed.");
  if(integration&&j.backend!=="cloudflare-d1-integration")throw new Error("Wrong integration database.");
  const data=j.data as IntegrationSnapshot;
  const counts=integration?{...expected,invoice_items:931}:expected;
  for(const [table,count] of Object.entries(counts)){
    const rows=data[table as keyof IntegrationSnapshot];
    if(!Array.isArray(rows)||rows.length!==count||new Set(rows.map(row=>row.id)).size!==count||rows.some(row=>typeof row.id!=="string"||!row.id))throw new Error("Snapshot count or identity mismatch.");
  }
  return data;
}
export function snapshotReader(data:Snapshot):typeof selectRows{
  // This loader is deliberately not a general data gateway. It can only return
  // the fixed tables already authenticated and retrieved in the same D1 batch.
  const readRows:typeof selectRows=async(table,options={})=>{
    if(!Object.hasOwn(expected,table)||options.filters||options.inFilters||options.offset||options.order)throw new Error("Unsupported snapshot query.");
    const rows=data[table as keyof Snapshot];
    if(Number(options.limit||0)<rows.length)throw new Error("Snapshot would be truncated.");
    const cols=String(options.select||"*").split(",");
    for(const col of cols)if(col!=="*"&&rows.some(row=>!Object.hasOwn(row,col)))throw new Error("Snapshot column missing.");
    return rows;
  };
  return readRows;
}
export async function loadCloudflareInvoicePreview(){
  const data=await fetchCloudflareSnapshot(false);
  const authority=await loadReceivableAuthority({},snapshotReader(data));
  const full=compileCloudflareInvoiceSnapshot(data,authority);
  return {...full,rows:full.rows.map(row=>({
    invoiceId:row.invoiceId,rate:row.rate,quantity:row.quantity,billed:row.billed,discount:row.discount,invoiceUnallocatedBalance:row.invoiceUnallocatedBalance,invoiceCode:row.invoiceCode,projectCode:row.projectCode,projectName:row.projectName,service:row.service,issueDate:row.issueDate,amount:row.amount,allocated:row.allocated,status:row.status
  }))};
}
export function compileCloudflareInvoiceSnapshot(data:Snapshot,authority:ReceivableAuthority){
  const byId=new Map(data.projects.map(row=>[String(row.id),row]));
  const review=invoiceReminderReviewProjects(authority.bills);
  const rows=authority.invoices.map(invoice=>{
    const project=byId.get(invoice.projectId);
    if(!project)throw new Error("Snapshot invoice has no project.");
    const bill=authority.billByCode.get(invoice.billCode);
    return invoiceCenterRow(invoice,project,authority.projects.get(invoice.projectId),String(bill?.row.description||""),review.has(invoice.projectId),bill);
  }).sort((a,b)=>b.issueDate.localeCompare(a.issueDate)||b.projectCode.localeCompare(a.projectCode,undefined,{numeric:true}));
  const summary=invoiceCenterSummary(rows,authority.totals);
  if(!authority.complete)throw new Error("Incomplete invoice snapshot.");
  const paymentById=new Map(data.payments.map(row=>[row.id,row]));
  const allocationByPayment=new Map<string,Record<string,any>[]>();
  for(const allocation of data.payment_invoice_allocations){
    const id=String(allocation.payment_id);
    const list=allocationByPayment.get(id);
    if(list)list.push(allocation);else allocationByPayment.set(id,[allocation]);
  }
  const receipts=data.payment_receipts.map(row=>{
    const p=paymentById.get(row.payment_id),project=byId.get(row.project_id);
    if(!p||!project||p.project_id!==row.project_id||p.payment_code!==row.payment_code||String(row.status).toLowerCase()!=="issued"||row.voided_at||!receivablePaymentIsEffective(p))throw Error("Receipt linkage or status mismatch.");
    const amount=Number(row.amount);
    if(!Number.isFinite(amount)||amount<=0||Math.abs(amount-Number(p.amount))>0.009)throw Error("Receipt amount mismatch.");
    const allocations=allocationByPayment.get(String(row.payment_id))||[];
    const allocated=allocations.reduce((s,a)=>s+Number(a.allocated_amount),0);
    if(!Number.isFinite(allocated)||allocated<0||allocated>amount+0.009||allocations.some(a=>a.project_id!==row.project_id))throw Error("Receipt allocation mismatch.");
    return {receiptId:row.id,receiptCode:String(row.receipt_code),paymentCode:String(row.payment_code),projectCode:String(project.project_code),projectName:String(project.project_name||""),paymentDate:String(row.payment_date||p.payment_date||""),paymentMethod:String(row.payment_method||p.payment_method||""),amount,allocated:Math.round(allocated*100)/100,advance:Math.round(Math.max(0,amount-allocated)*100)/100};
  });
  return {backend:"cloudflare-d1",snapshotDate:"2026-12-14",readOnly:true,summary,receipts,rows,sourceCounts:expected};
}
