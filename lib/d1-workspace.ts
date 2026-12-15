import "server-only";
import {d1} from "@/lib/d1-server";
import {type IntegrationSnapshot,snapshotReader,compileCloudflareInvoiceSnapshot} from "@/lib/cloudflare-invoice-preview";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {compileFinancialReportV44} from "@/lib/billing-reports-v44";
import {billingReview} from "@/lib/billing-v5-review";

export async function liveWorkspace(accessToken:string,canEdit=false,engineeringCode?:string){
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
 const project=engineeringCode?source.projects.find(p=>p.project_code===engineeringCode):undefined;
 const state=project?authority.projects.get(project.id):undefined;
 const engineering=project&&state?{
   owner:String(project.client_name_snapshot||"—"),type:String(project.project_type||"—"),
   address:String(project.location||"—"),floors:String(project.number_of_stories_text||project.floors||"—"),
   area:String(project.project_area_text||project.plot_area||"—"),due:state.engineeringDue,
   charges:authority.bills.filter(b=>b.projectId===project.id&&b.category==="engineering").map(b=>({
     service:String(b.row.description||b.billCode),amount:b.effectiveAmount,discount:b.effectiveDiscount,
     quantity:b.row.quantity,rate:b.row.unit_price,review:b.settled&&b.allocated+0.01<b.effectiveAmount
   })),
   payments:authority.payments.filter(p=>p.effective&&p.projectId===project.id&&p.category==="engineering").map(p=>({
     date:String(p.row.payment_date||"—"),details:[p.row.payment_method,p.paymentCode].filter(Boolean).join(" · "),amount:p.amount
   })).sort((a,b)=>a.date.localeCompare(b.date))
 }:undefined;
 return {
   ...(engineering?{engineering}:{}),
   backend:"cloudflare-d1",snapshotDate:date.toISOString(),
   invoiceCenter:{snapshotAt:date.toISOString(),complete:true,remindersEnabled:canEdit,summary:snapshot.summary,rows:snapshot.rows.map(row=>({...row,reminderEligible:canEdit&&row.projectCollectibleDue>0.009&&verified.has(row.projectCode)}))},
   receipts:snapshot.receipts,report,
 };
}
