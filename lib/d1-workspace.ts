import "server-only";
import {d1} from "@/lib/d1-server";
import {type IntegrationSnapshot,snapshotReader,compileCloudflareInvoiceSnapshot} from "@/lib/cloudflare-invoice-preview";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {compileFinancialReportV44} from "@/lib/billing-reports-v44";
import {billingReview} from "@/lib/billing-v5-review";

export async function liveWorkspace(accessToken:string){
 const source=await d1("snapshot",{accessToken}) as IntegrationSnapshot;
 const authority=await loadReceivableAuthority({},snapshotReader(source));
 if(!authority.complete)throw Error("Incomplete billing snapshot.");
 const snapshot=compileCloudflareInvoiceSnapshot(source,authority);

 const date=new Date();
 const report={...compileFinancialReportV44(authority,source.projects,date),review:billingReview(authority,source.projects)};
 const cents=(n:number)=>Math.round(n*100);
 if(cents(report.summary.collectibleDue)!==cents(snapshot.summary.collectibleDue)||cents(report.summary.creditedPayments)!==cents(snapshot.summary.projectPaid)||cents(report.months.reduce((s,m)=>s+m.payments,0)+report.summary.undatedPaymentAmount)!==cents(report.summary.creditedPayments))throw Error("Monthly report reconciliation failed.");
 return {
   backend:"cloudflare-d1",snapshotDate:date.toISOString(),
   invoiceCenter:{snapshotAt:date.toISOString(),complete:true,remindersEnabled:false,summary:snapshot.summary,rows:snapshot.rows.map(row=>({...row,reminderEligible:false}))},
   receipts:snapshot.receipts,report,
 };
}
