import type {liveWorkspace} from "@/lib/d1-workspace";
import {documentPage,invoicePaymentPages,invoiceHeaderFields,invoiceChargeRow,invoiceNumber,invoiceDiscountTotal,invoiceAmountBeforeDiscount,type DocumentTotal,type InvoiceHeaderValues} from "@/lib/document-a4";
import {money} from "@/lib/d1-documents";
import {masterInvoiceNumber} from "@/lib/bill-categories";
import {orderSelected} from "@/lib/service-master.mjs";

type Detail=NonNullable<Awaited<ReturnType<typeof liveWorkspace>>["categoryBill"]>;
type InvoiceReference={invoiceCode:string;issueDate:string;category:string};
export function categoryPages(d:Detail,code:string,date:string,qrSrc:string,project:InvoiceHeaderValues,invoiceRows:InvoiceReference[]){

  const {name,label}=d.category;
  const sum=(rows:{amount:number}[])=>rows.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
  const net=sum(d.charges),received=sum(d.payments),discount=invoiceDiscountTotal(d.charges);
  const rows=invoiceRows.filter(r=>r.category===d.category.key);
  const invoiceId=masterInvoiceNumber(code,d.category.key);
  const issueDate=rows.length===1&&rows[0].issueDate?rows[0].issueDate:date+" (generated)";
  const fields=invoiceHeaderFields({...project,owner:project.owner||d.owner,fileId:code,invoiceId,issueDate,status:d.due>0.009?"Outstanding":"No due"});
  const engineering=d.category.key==="engineering";
  const charges=orderSelected(d.category.label,d.charges.map(r=>({...r,service:r.service.replace(/^\[[^\]]+\]\s*/,"")}))).map((r,i)=>invoiceChargeRow({...r,amount:invoiceAmountBeforeDiscount(r.amount,r.discount)},i,engineering));
  const deposits=d.payments.map((r,i)=>[String(i+1),r.date,r.details,invoiceNumber(r.amount)]);
  const bill:DocumentTotal[]=[
    {label:"Total bill",value:money(invoiceAmountBeforeDiscount(net,discount)),emphasis:"primary"},
    ...(discount>0?[{label:"Total discount",value:"−"+money(discount)}]:[]),
  ];
  const settlement:DocumentTotal[]=[
    {label:"Paid amount",value:money(received)},
    {label:"Total due",value:money(d.due),emphasis:"balance"}
  ];

  const note=Math.abs(net-received-d.due)>0.009?
    '<p class="lv-doc-note">The balance reflects project allocations, advances and relief. See the project statement for the overall balance.</p>':"";
  const pages=invoicePaymentPages(charges,label,engineering,bill,deposits,settlement,note);
  return pages.map((bodyHtml,i)=>documentPage({title:name+" Invoice",invoiceLayout:true,subtitle:label,ref:code,
    page:"Page "+(i+1)+" of "+pages.length,fields,bodyHtml,qrRequired:true,qrSrc})).join("");
}
