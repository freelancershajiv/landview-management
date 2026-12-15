import type {ReceivableAuthority,ReceivableCategoryKey} from "@/lib/billing-receivable-authority";
import type {IntegrationSnapshot} from "@/lib/cloudflare-invoice-preview";

// Split a receipt across the invoices it paid. Only the remaining advance
// belongs to the category recorded on the payment itself.
export function categoryPayments(authority:ReceivableAuthority,allocations:IntegrationSnapshot["payment_invoice_allocations"],projectId:string,category:ReceivableCategoryKey){
  const cents=(amount:number)=>Math.round(amount*100);
  const invoices=new Map(authority.invoices.filter(i=>i.projectId===projectId).map(i=>[i.invoiceId,i]));
  const applied=new Map<string,number>(),total=new Map<string,number>();
  for(const a of allocations){
    const invoice=invoices.get(a.invoice_id);
    if(!invoice)continue;
    const value=cents(Number(a.allocated_amount));
    if(a.project_id!==projectId||!Number.isSafeInteger(value)||value<0)throw Object.assign(Error("Check payment allocation."),{status:409});
    total.set(a.payment_id,(total.get(a.payment_id)||0)+value);
    if(invoice.category===category)applied.set(a.payment_id,(applied.get(a.payment_id)||0)+value);
  }
  return authority.payments.filter(p=>p.projectId===projectId&&p.effective).flatMap(p=>{
    if((total.get(p.paymentId)||0)!==cents(p.allocated))throw Object.assign(Error("Payment allocations require review."),{status:409});
    const amount=(applied.get(p.paymentId)||0)+(p.category===category?cents(p.unallocated):0);
    if(!amount)return [];
    const part=amount<cents(p.amount)?"Partial allocation":"";
    return [{date:String(p.row.payment_date||"—"),details:[p.row.payment_method,p.paymentCode,part].filter(Boolean).join(" · "),amount:amount/100}];
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
