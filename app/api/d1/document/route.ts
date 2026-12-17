import {masterInvoiceNumber} from "@/lib/bill-categories";
import {NextRequest} from "next/server";
import {d1} from "@/lib/d1-server";
import {requireReader,unavailable,money,verification,printable,readInvoiceProjectHeader} from "@/lib/d1-documents";
import {masterRank} from "@/lib/service-master.mjs";
import {documentPage,documentTable,documentTotals,invoiceHeaderFields,invoiceChargeColumns,invoiceChargeRow,isEngineeringInvoice,type DocumentField} from "@/lib/document-a4";
import {signBillVerification,signProjectVerification} from "@/lib/billing-verification";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 try{
  const accessToken=await requireReader(request),kind=request.nextUrl.searchParams.get("kind"),id=request.nextUrl.searchParams.get("id");
  if(!id||!/^[a-f0-9-]{36}$/i.test(id)||!["invoice","receipt"].includes(kind||""))return unavailable({status:404});
  const d=await d1("billingDocument",{accessToken,payment:{kind,id}});
  if(!d)return unavailable({status:404});
  const fields:DocumentField[]=[["File ID",d.projectCode],["Client",d.clientName||""],["Project",d.projectName||""],["Date",String((kind==="invoice"?d.issueDate:d.paymentDate)||"—")]];
  if(kind==="invoice"){
   const project=await readInvoiceProjectHeader(d.projectCode);
   const invoiceFields=invoiceHeaderFields({...project,owner:project.owner||d.clientName,invoiceId:d.invoiceCode,issueDate:d.issueDate,status:d.status});
   const token=/^BILL-[A-Z0-9-]{5,100}$/i.test(d.billCode)?signBillVerification(d.projectCode,d.billCode):signProjectVerification(d.projectCode);
   const engineering=isEngineeringInvoice(d.category);
   const table=documentTable("Service charges",invoiceChargeColumns(engineering),
    [...d.items].sort((a:Record<string,unknown>,b:Record<string,unknown>)=>masterRank(String(d.category),a.service)-masterRank(String(d.category),b.service)).map((i:Record<string,unknown>,index:number)=>invoiceChargeRow({service:i.service,quantity:i.quantity,rate:i.rate,amount:i.net,discount:i.discount,gross:i.gross},index,engineering)));
   return printable(d.invoiceCode,documentPage({invoiceLayout:true,title:"INVOICE",page:d.status,subtitle:d.invoiceCode,ref:d.category||"",qrRequired:true,qrSrc:verification("/verify/"+token),fields:invoiceFields,bodyHtml:table+documentTotals([{label:"Invoice value",value:money(d.amount)},{label:"Allocated payments",value:money(d.paid)},{label:"Invoice balance before project credits",value:money(d.due),emphasis:"balance"}])+'<p class="lv-doc-note">Project advances and write-offs may reduce the amount collectible. See the current project statement before requesting payment.</p>'}));
  }
  const pages:string[]=[];
  for(let i=0;i<Math.max(1,d.allocations.length);i+=9){
   const rows=d.allocations.slice(i,i+9);
   pages.push(documentPage({title:"PAYMENT RECEIPT",subtitle:d.receiptCode,ref:d.paymentMethod||"",page:"Page "+(i/9+1)+" of "+Math.max(1,Math.ceil(d.allocations.length/9)),qrRequired:true,qrSrc:verification(d.verificationPath),fields:[...fields,["Payment ID",d.paymentCode],["Reference",d.reference||"—"],...(d.dueBillReference?[["Due Bill",d.dueBillReference] as DocumentField]:[])],bodyHtml:(!i?documentTotals([{label:"Amount received",value:money(d.amount),emphasis:"primary"},{label:"Allocated to invoices",value:money(d.allocated)},{label:"Unallocated advance",value:money(d.advance)}]):"")+(rows.length?documentTable("Invoice allocations",[{label:"Service",width:43},{label:"Master invoice",width:35},{label:"Amount",width:22,align:"num"}],rows.map((a:Record<string,unknown>)=>[String(a.service),masterInvoiceNumber(d.projectCode,String(a.category||"")),money(a.amount)])):"")}));
  }
  return printable(d.receiptCode,pages.join(""));
 }catch(e){return unavailable(e);}
}
