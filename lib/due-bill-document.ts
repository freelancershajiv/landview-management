import {documentPage,documentTable,documentTotals,invoiceHeaderFields,invoiceChargeColumns,invoiceChargeRow,invoiceNumber,invoiceDiscountTotal,type DocumentTotal,type InvoiceHeaderValues} from "@/lib/document-a4";
import {money,verification} from "@/lib/d1-documents";
import {signDueBillVerification} from "@/lib/billing-verification";
import {billCategories,masterInvoiceNumber} from "@/lib/bill-categories";
import {masterRank} from "@/lib/service-master.mjs";
export type DueDocument={id:string;reference:string;projectCode:string;projectName:string;issuedAt:string;superseded:boolean;current:boolean;amount:string;paid:string;remaining:string;lines:{category:string;service:string;invoiceCode:string;quantity?:string|number|null;rate?:string|number|null;discount?:string|number|null;legacyDetails?:boolean;amount:string;paid:string;remaining:string}[];payments:{receiptCode:string;paymentCode:string;date:string;amount:string}[]};
export function dueStatus(d:DueDocument){return Number(d.remaining)===0?"Paid":d.superseded?"Superseded":!d.current?"Refresh required":Number(d.paid)>0?"Partially paid":"Outstanding";}
export function duePages(d:DueDocument,project:InvoiceHeaderValues){
 const pages:string[]=[];
 const date=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Dhaka",dateStyle:"medium"}).format(new Date(d.issuedAt));
 const fields=invoiceHeaderFields({...project,invoiceId:d.reference,issueDate:date,status:dueStatus(d)});
 const qrSrc=verification("/verify/due/"+signDueBillVerification(d.id));
 for(const category of billCategories){
  const lines=d.lines.filter(l=>l.category===category.label).sort((a,b)=>masterRank(category.label,a.service)-masterRank(category.label,b.service));
  for(let i=0;i<lines.length;i+=10){
   const engineering=category.key==="engineering";
   const columns=invoiceChargeColumns(engineering).map(c=>c.label==="Amount (BDT)"?{...c,label:"Due at issue (BDT)"}:c);
   pages.push(documentTable(category.label+" · "+masterInvoiceNumber(d.projectCode,category.key),columns,
    lines.slice(i,i+10).map((l,j)=>invoiceChargeRow(l,i+j,engineering))));

  }
 }
 // Source discounts are already reflected in collectible amounts; never subtract them again.
 // A legacy fallback may show present-day source data, so do not total unverified historical discounts.
 const discount=d.lines.every(l=>!l.legacyDetails&&l.discount!=null)?invoiceDiscountTotal(d.lines):0;
 const summary:DocumentTotal[]=[
  {label:"Due Bill amount at issue",value:money(d.amount),emphasis:"primary"},
  ...(discount>0?[{label:"Total service discount (already applied)",value:money(discount)}]:[]),
  {label:"Paid against this Due Bill",value:money(d.paid)},
  {label:"Remaining on this Due Bill",value:money(d.remaining),emphasis:"balance"}
 ];
 pages[pages.length-1]+=documentTotals(summary.slice(0,-2));
 // A current Due Bill needs no explanatory callouts. Retain the payment-safety warning on historical copies.
 const note=d.superseded||!d.current&&Number(d.remaining)>0?'<p class="lv-doc-note">This document is historical. Check the latest Due Bill before making a payment.</p>':"";
 for(let i=0;i<d.payments.length;i+=10)pages.push(documentTable("Payments against this Due Bill",[{label:"Date",width:20},{label:"Receipt",width:55},{label:"Amount (BDT)",width:25,align:"num"}],d.payments.slice(i,i+10).map(p=>[p.date,p.receiptCode,invoiceNumber(p.amount)])));
 pages[pages.length-1]+=documentTotals(summary.slice(-2))+note;
 return pages.map((bodyHtml,i)=>documentPage({invoiceLayout:true,title:"DUE BILL",subtitle:d.reference,ref:d.projectCode,page:"Page "+(i+1)+" of "+pages.length,fields,qrSrc,qrRequired:true,bodyHtml})).join("");
}
