import type {liveWorkspace} from "@/lib/d1-workspace";
import {documentPage,documentTable,documentTotals,invoiceHeaderFields,invoiceChargeColumns,invoiceChargeRow,invoiceNumber,type InvoiceHeaderValues} from "@/lib/document-a4";
import {money} from "@/lib/d1-documents";
import {orderSelected} from "@/lib/service-master.mjs";

type Detail=NonNullable<Awaited<ReturnType<typeof liveWorkspace>>["categoryBill"]>;
type InvoiceReference={invoiceCode:string;issueDate:string;category:string};
export function categoryPages(d:Detail,code:string,date:string,qrSrc:string,project:InvoiceHeaderValues,invoiceRows:InvoiceReference[]){

  const {name,label}=d.category;
  const sum=(rows:{amount:number}[])=>rows.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
  const net=sum(d.charges),received=sum(d.payments);
  const rows=invoiceRows.filter(r=>r.category===d.category.key);
  const ids=[...new Set(rows.map(r=>r.invoiceCode).filter(Boolean))];
  // A category summary may consolidate several issued invoices. Never invent an issued invoice number.
  const invoiceId=rows.length===1&&ids.length===1?ids[0]:rows.length>1?`Multiple invoices (${rows.length})`:"—";
  const issueDate=rows.length===1&&rows[0].issueDate?rows[0].issueDate:date+" (generated)";
  const fields=invoiceHeaderFields({...project,owner:project.owner||d.owner,fileId:code,invoiceId,issueDate,status:d.due>0.009?"Outstanding":"No due"});
  const engineering=d.category.key==="engineering";
  const charges=orderSelected(d.category.label,d.charges.map(r=>({...r,service:r.service.replace(/^\[[^\]]+\]\s*/,"")}))).map((r,i)=>invoiceChargeRow(r,i,engineering));
  const deposits=d.payments.map((r,i)=>[String(i+1),r.date,r.details,invoiceNumber(r.amount)]);
  const totals=documentTotals([
    {label:"Net invoice amount",value:money(net),emphasis:"primary"},
    {label:name+" payments",value:money(received)},
    {label:name+" balance due",value:money(d.due),emphasis:"balance"}
  ]);
  const note=Math.abs(net-received-d.due)>0.009?
    '<p class="lv-doc-note">The balance reflects project allocations, advances and relief. See the project statement for the overall balance.</p>':"";
  const pages:string[]=[];
  for(let i=0;i<charges.length;i+=10){
    const last=i+10>=charges.length;
    pages.push(documentTable(label,invoiceChargeColumns(engineering),charges.slice(i,i+10))+(last?totals+note:""));
  }
  const paymentTable=(start:number,end:number)=>documentTable(name+" deposit / payments",
    [{label:"SL",width:7,align:"center",headerAlign:"center"},{label:"Date",width:19,headerAlign:"center"},{label:"Payment details",width:48,headerAlign:"center"},{label:"Amount (BDT)",width:26,align:"num",headerAlign:"center"}],
    deposits.slice(start,end),end>=deposits.length?invoiceNumber(received):undefined);
  if(deposits.length&&charges.length+deposits.length<=10)pages[0]+=paymentTable(0,deposits.length);
  else for(let i=0;i<deposits.length;i+=10)pages.push(paymentTable(i,i+10));
  return pages.map((bodyHtml,i)=>documentPage({title:name+" Invoice",invoiceLayout:true,subtitle:label,ref:code,
    page:"Page "+(i+1)+" of "+pages.length,fields,bodyHtml,qrRequired:true,qrSrc})).join("");
}
