import {loadPublicBillVerification} from "@/lib/public-billing-verification";
import {receiptPages} from "@/lib/receipt-pages";
import {NextRequest} from "next/server";
import {d1} from "@/lib/d1-server";
import {requireReader,unavailable,money,verification,printable,readInvoiceProjectHeader} from "@/lib/d1-documents";
import {masterRank} from "@/lib/service-master.mjs";
import {documentPage,invoicePaymentPages,invoiceNumber,invoiceHeaderFields,invoiceChargeRow,isEngineeringInvoice,invoiceDiscountTotal,invoiceAmountBeforeDiscount,type DocumentTotal} from "@/lib/document-a4";
import {signBillVerification,signProjectVerification} from "@/lib/billing-verification";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 try{
  const accessToken=await requireReader(request),kind=request.nextUrl.searchParams.get("kind"),id=request.nextUrl.searchParams.get("id");
  if(!id||!/^[a-f0-9-]{36}$/i.test(id)||!["invoice","receipt"].includes(kind||""))return unavailable({status:404});
  const d=await d1("billingDocument",{accessToken,payment:{kind,id}});
  if(!d)return unavailable({status:404});
  if(kind==="invoice"){
   const project=await readInvoiceProjectHeader(d.projectCode);
   const invoiceFields=invoiceHeaderFields({...project,owner:project.owner||d.clientName,invoiceId:d.invoiceCode,issueDate:d.issueDate,status:d.status});
   const token=/^BILL-[A-Z0-9-]{5,100}$/i.test(d.billCode)?signBillVerification(d.projectCode,d.billCode):signProjectVerification(d.projectCode);
   const engineering=isEngineeringInvoice(d.category);
   const discount=invoiceDiscountTotal(d.items);
   const charges=
    [...d.items].sort((a:Record<string,unknown>,b:Record<string,unknown>)=>masterRank(String(d.category),a.service)-masterRank(String(d.category),b.service)).map((i:Record<string,unknown>,index:number)=>invoiceChargeRow({service:i.service,quantity:i.quantity,rate:i.rate,amount:invoiceAmountBeforeDiscount(i.net,i.discount)},index,engineering));
   const bill:DocumentTotal[]=[
    {label:"Total bill",value:money(invoiceAmountBeforeDiscount(d.amount,discount)),emphasis:"primary"},
    ...(discount>0?[{label:"Total discount",value:"−"+money(discount)}]:[]),
   ];
   const settlement:DocumentTotal[]=[
    {label:"Paid amount",value:money(d.paid)},
    {label:"Total due (before project credits)",value:money(d.due),emphasis:"balance"}
   ];
   let payments:string[][]=[];
   if(Number(d.paid)>0 && /^BILL-[A-Z0-9-]{5,100}$/i.test(d.billCode)){
    const verified=await loadPublicBillVerification(d.projectCode,d.billCode).catch(()=>null);
    if(verified && verified.invoiceId===d.invoiceCode && verified.fileId===d.projectCode &&
       Math.round(verified.totals.paid*100)===Math.round(Number(d.paid)*100)){
     payments=verified.categories.flatMap(c=>c.payments).map((p,i)=>[String(i+1),p.date,p.method,invoiceNumber(p.amount)]);
    }
   }
   if(Number(d.paid)>0 && !payments.length){
    payments.push(["—","—","Recorded payment total · details unavailable",invoiceNumber(d.paid)]);
   }
   const note='<p class="lv-doc-note">Project advances and write-offs may reduce the amount collectible. See the current project statement before requesting payment.</p>';
   const pages=invoicePaymentPages(charges,"Service charges",engineering,bill,payments,settlement,note);
   const qrSrc=verification("/verify/"+token);
   return printable(d.invoiceCode,pages.map((bodyHtml,i)=>documentPage({invoiceLayout:true,title:"INVOICE",
    page:pages.length===1?d.status:d.status+" · Page "+(i+1)+" of "+pages.length,
    subtitle:d.invoiceCode,ref:d.category||"",qrRequired:true,qrSrc,fields:invoiceFields,bodyHtml})).join(""));
  }
  if(request.nextUrl.searchParams.get("share")==="1"){
   return new Response(JSON.stringify({path:d.verificationPath,reference:d.receiptCode,project:d.projectCode}),{headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
  }
  return printable(d.receiptCode,receiptPages(d));
 }catch(e){return unavailable(e);}
}
