import {masterInvoiceNumber} from "@/lib/bill-categories";
import {money,verification} from "@/lib/d1-documents";
import {documentPage,documentTable,documentTotals,type DocumentField} from "@/lib/document-a4";
type ReceiptDocument={projectCode:string;clientName:string;projectName:string;paymentDate:string;receiptCode:string;paymentCode:string;paymentMethod:string;reference:string;dueBillReference?:string;verificationPath:string;amount:string;allocated:string;advance:string;allocations:Record<string,unknown>[]};
export function receiptPages(d:ReceiptDocument){
 const fields:DocumentField[]=[["File ID",d.projectCode],["Client",d.clientName||""],["Project",d.projectName||""],["Date",String(d.paymentDate||"—")]];
  const pages:string[]=[];
  for(let i=0;i<Math.max(1,d.allocations.length);i+=9){
   const rows=d.allocations.slice(i,i+9);
   pages.push(documentPage({title:"PAYMENT RECEIPT",subtitle:d.receiptCode,ref:d.paymentMethod||"",page:"Page "+(i/9+1)+" of "+Math.max(1,Math.ceil(d.allocations.length/9)),qrRequired:true,qrSrc:verification(d.verificationPath),fields:[...fields,["Payment ID",d.paymentCode],["Reference",d.reference||"—"],...(d.dueBillReference?[["Due Bill",d.dueBillReference] as DocumentField]:[])],bodyHtml:(!i?documentTotals([{label:"Amount received",value:money(d.amount),emphasis:"primary"},{label:"Allocated to invoices",value:money(d.allocated)},{label:"Unallocated advance",value:money(d.advance)}]):"")+(rows.length?documentTable("Invoice allocations",[{label:"Service",width:43},{label:"Master invoice",width:35},{label:"Amount",width:22,align:"num"}],rows.map((a:Record<string,unknown>)=>[String(a.service),masterInvoiceNumber(d.projectCode,String(a.category||"")),money(a.amount)])):"")}));
  }
 return pages.join("");
}
