import {receiptPages} from "@/lib/receipt-pages";
import {NextRequest} from "next/server";
import {d1} from "@/lib/d1-server";
import {requireReader,unavailable,money,verification,printable,readInvoiceProjectHeader} from "@/lib/d1-documents";
import {masterRank} from "@/lib/service-master.mjs";
import {documentPage,documentTable,documentTotals,invoiceHeaderFields,invoiceChargeColumns,invoiceChargeRow,isEngineeringInvoice,invoiceDiscountTotal,invoiceAmountBeforeDiscount,type DocumentTotal} from "@/lib/document-a4";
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
   const table=documentTable("Service charges",invoiceChargeColumns(engineering),
    [...d.items].sort((a:Record<string,unknown>,b:Record<string,unknown>)=>masterRank(String(d.category),a.service)-masterRank(String(d.category),b.service)).map((i:Record<string,unknown>,index:number)=>invoiceChargeRow({service:i.service,quantity:i.quantity,rate:i.rate,amount:invoiceAmountBeforeDiscount(i.net,i.discount)},index,engineering)));
   const summary:DocumentTotal[]=[
    {label:"Total amount",value:money(invoiceAmountBeforeDiscount(d.amount,discount)),emphasis:"primary"},
    ...(discount>0?[{label:"Total discount",value:"−"+money(discount)}]:[]),
    {label:"Paid amount",value:money(d.paid)},
    {label:"Due amount (before project credits)",value:money(d.due),emphasis:"balance"}
   ];
   return printable(d.invoiceCode,documentPage({invoiceLayout:true,title:"INVOICE",page:d.status,subtitle:d.invoiceCode,ref:d.category||"",qrRequired:true,qrSrc:verification("/verify/"+token),fields:invoiceFields,bodyHtml:table+documentTotals(summary)+'<p class="lv-doc-note">Project advances and write-offs may reduce the amount collectible. See the current project statement before requesting payment.</p>'}));
  }
  if(request.nextUrl.searchParams.get("share")==="1"){
   return new Response(JSON.stringify({path:d.verificationPath,reference:d.receiptCode,project:d.projectCode}),{headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
  }
  return printable(d.receiptCode,receiptPages(d));
 }catch(e){return unavailable(e);}
}
