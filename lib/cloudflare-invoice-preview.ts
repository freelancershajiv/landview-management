import "server-only";
import { createHmac } from "node:crypto";
import { loadReceivableAuthority } from "@/lib/billing-receivable-authority";
import { invoiceCenterRow, invoiceCenterSummary } from "@/lib/invoice-center";
import { invoiceReminderReviewProjects } from "@/lib/invoice-reminders";
import type { selectRows } from "@/lib/supabase-data";

const endpoint="https://landview-data-migration-staging.landview-management.workers.dev/migration-invoice-snapshot";
const expected={projects:154,bills:931,invoices:931,payments:432,payment_invoice_allocations:674,billing_adjustments:11,billing_writeoff_log:17};
type Snapshot=Record<keyof typeof expected,Record<string,any>[]>;

export function cloudflareInvoicePreviewEnabled(){
  return process.env.VERCEL_ENV==="preview"&&process.env.LANDVIEW_CLOUDFLARE_INVOICE_PREVIEW==="true";
}
async function fetchSnapshot():Promise<Snapshot>{
  if(!cloudflareInvoicePreviewEnabled())throw new Error("Preview disabled.");
  const key=process.env.LANDVIEW_CLOUDFLARE_INVOICE_READ_KEY;
  if(!key||!/^[a-f0-9]{64}$/.test(key))throw new Error("Snapshot key unavailable.");
  const timestamp=String(Math.floor(Date.now()/1000));
  const signature=createHmac("sha256",Buffer.from(key,"hex")).update("landview-invoice-snapshot:v1\n"+timestamp+"\nPOST\n/migration-invoice-snapshot").digest("hex");
  const r=await fetch(endpoint,{method:"POST",headers:{"x-landview-read-time":timestamp,"x-landview-read-signature":signature},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
  const j=await r.json().catch(()=>null);
  if(!r.ok||j?.success!==true||!j?.data)throw new Error("Cloudflare snapshot request failed.");
  const data=j.data as Snapshot;
  for(const [table,count] of Object.entries(expected)){
    const rows=data[table as keyof Snapshot];
    if(!Array.isArray(rows)||rows.length!==count||new Set(rows.map(row=>row.id)).size!==count||rows.some(row=>typeof row.id!=="string"||!row.id))throw new Error("Snapshot count or identity mismatch.");
  }
  return data;
}
export async function loadCloudflareInvoicePreview(){
  const data=await fetchSnapshot();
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
  const authority=await loadReceivableAuthority({},readRows);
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
  return {backend:"cloudflare-d1",snapshotDate:"2026-12-14",readOnly:true,summary,rows:rows.map(row=>({
    invoiceCode:row.invoiceCode,projectCode:row.projectCode,projectName:row.projectName,service:row.service,issueDate:row.issueDate,amount:row.amount,allocated:row.allocated,status:row.status
  })),sourceCounts:expected};
}
