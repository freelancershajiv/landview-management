import "server-only";
import {billCategories,type BillCategory} from "@/lib/bill-categories";
import {categoryPayments} from "@/lib/category-payments";
import {d1} from "@/lib/d1-server";
import {type IntegrationSnapshot,snapshotReader,compileCloudflareInvoiceSnapshot} from "@/lib/cloudflare-invoice-preview";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {compileFinancialReportV44} from "@/lib/billing-reports-v44";
import {billingReview} from "@/lib/billing-v5-review";

export async function liveWorkspace(accessToken:string,canEdit=false,document?:{code:string;category:BillCategory|"all"}){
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
 const project=document?source.projects.find(p=>p.project_code===document.code):undefined;
 const state=project?authority.projects.get(project.id):undefined;
 const makeCategoryBill=(category:BillCategory)=>project&&state?{
   category,
   owner:String(project.client_name_snapshot||"—"),type:String(project.project_type||"—"),
   address:String(project.location||"—"),floors:String(project.number_of_stories_text||project.floors||"—"),
   area:String(project.project_area_text||project.plot_area||"—"),due:state[`${category.key}Due` as const],
   charges:authority.bills.filter(b=>b.projectId===project.id&&b.category===category.key).map(b=>({
     service:String(b.row.description||b.billCode),amount:b.effectiveAmount,discount:b.effectiveDiscount,
     quantity:b.row.quantity,rate:b.row.unit_price,review:b.settled&&b.allocated+0.01<b.effectiveAmount
   })),
   payments:categoryPayments(authority,source.payment_invoice_allocations,project.id,category.key)
 }:undefined;
 const categoryBill=document&&document.category!=="all"?makeCategoryBill(document.category):undefined;
 const categoryBills=document?.category==="all"?billCategories.flatMap(category=>{const detail=makeCategoryBill(category);return detail&&detail.charges.length?[detail]:[]}):undefined;
 return {
   ...(categoryBill?{categoryBill}:{}),
   ...(categoryBills?{categoryBills}:{}),
   backend:"cloudflare-d1",snapshotDate:date.toISOString(),
   invoiceCenter:{snapshotAt:date.toISOString(),complete:true,remindersEnabled:canEdit,summary:snapshot.summary,rows:snapshot.rows.map(row=>({...row,reminderEligible:canEdit&&row.projectCollectibleDue>0.009&&verified.has(row.projectCode)}))},
   receipts:snapshot.receipts,report,
 };
}
