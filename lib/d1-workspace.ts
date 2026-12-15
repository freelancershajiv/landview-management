import "server-only";
import {d1} from "@/lib/d1-server";
import {type IntegrationSnapshot,snapshotReader,compileCloudflareInvoiceSnapshot} from "@/lib/cloudflare-invoice-preview";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {compileFinancialReportV44} from "@/lib/billing-reports-v44";
import {billingReview} from "@/lib/billing-v5-review";

export async function liveWorkspace(accessToken:string,canEdit=false){
 const source=await d1("snapshot",{accessToken}) as IntegrationSnapshot;
 const authority=await loadReceivableAuthority({},snapshotReader(source));
 if(!authority.complete)throw Error("Incomplete billing snapshot.");
 const snapshot=compileCloudflareInvoiceSnapshot(source,authority);

 const normalize=(value:unknown)=>{
   const raw=String(value??"").trim();
   if(!/^\+?[\d ()-]+$/.test(raw))return "";
   const n=raw.replace(/\D/g,"");
   const international=/^01\d{9}$/.test(n)?"88"+n:/^1\d{9}$/.test(n)?"880"+n:n.replace(/^00/,"");
   return /^[1-9]\d{7,14}$/.test(international)?international:"";
 };
 const review=new Set(authority.bills.filter(b=>b.settled&&b.effectiveAmount>0.009&&b.allocated+0.01<b.effectiveAmount).map(b=>b.projectId));
 const verified=new Set(source.projects.filter(p=>p.whatsapp_updates_enabled===true&&p.whatsapp_number_status==="active"&&normalize(p.phone_number_snapshot)&&normalize(p.phone_number_snapshot)===normalize(p.whatsapp_checked_phone)&&!review.has(p.id)).map(p=>p.project_code));
 const date=new Date();
 const report={...compileFinancialReportV44(authority,source.projects,date),review:billingReview(authority,source.projects)};
 const cents=(n:number)=>Math.round(n*100);
 if(cents(report.summary.collectibleDue)!==cents(snapshot.summary.collectibleDue)||cents(report.summary.creditedPayments)!==cents(snapshot.summary.projectPaid)||cents(report.months.reduce((s,m)=>s+m.payments,0)+report.summary.undatedPaymentAmount)!==cents(report.summary.creditedPayments))throw Error("Monthly report reconciliation failed.");
 return {
   backend:"cloudflare-d1",snapshotDate:date.toISOString(),
   invoiceCenter:{snapshotAt:date.toISOString(),complete:true,remindersEnabled:canEdit,summary:snapshot.summary,rows:snapshot.rows.map(row=>({...row,reminderEligible:canEdit&&row.projectCollectibleDue>0.009&&verified.has(row.projectCode)}))},
   receipts:snapshot.receipts,report,
 };
}
