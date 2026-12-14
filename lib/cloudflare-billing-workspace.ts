import "server-only";
import {fetchCloudflareSnapshot,snapshotReader,compileCloudflareInvoiceSnapshot} from "@/lib/cloudflare-invoice-preview";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {compileFinancialReportV44} from "@/lib/billing-reports-v44";
import {billingReview} from "@/lib/billing-v5-review";

export async function loadCloudflareBillingWorkspace(){
 const source=await fetchCloudflareSnapshot(true);
 const authority=await loadReceivableAuthority({},snapshotReader(source));
 if(!authority.complete)throw Error("Incomplete billing snapshot.");
 const snapshot=compileCloudflareInvoiceSnapshot(source,authority);
 // Keep report dates tied to the actual archive date, not the request date.
 const date=new Date("2026-12-14T17:59:59Z");
 const report={...compileFinancialReportV44(authority,source.projects,date),review:billingReview(authority,source.projects)};
 const cents=(n:number)=>Math.round(n*100);
 if(cents(report.summary.collectibleDue)!==cents(snapshot.summary.collectibleDue)||cents(report.summary.creditedPayments)!==cents(snapshot.summary.projectPaid)||cents(report.months.reduce((s,m)=>s+m.payments,0)+report.summary.undatedPaymentAmount)!==cents(report.summary.creditedPayments))throw Error("Monthly report reconciliation failed.");
 return {
   backend:"cloudflare-d1-integration",snapshotDate:snapshot.snapshotDate,readOnly:true,
   invoiceCenter:{snapshotAt:date.toISOString(),complete:true,remindersEnabled:false,summary:snapshot.summary,rows:snapshot.rows.map(row=>({...row,reminderEligible:false}))},
   receipts:snapshot.receipts,report,
 };
}
