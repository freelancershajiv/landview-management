import type {liveWorkspace} from "@/lib/d1-workspace";
import {documentPage,documentTable,documentTotals} from "@/lib/document-a4";
import {money} from "@/lib/d1-documents";

type Detail=NonNullable<Awaited<ReturnType<typeof liveWorkspace>>["engineering"]>;
export function engineeringPages(d:Detail,code:string,date:string,qrSrc:string){
  const sum=(rows:{amount:number}[])=>rows.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
  const net=sum(d.charges),received=sum(d.payments);
  const fields=[
    ["Owner",d.owner],["File ID",code],["Issue date",date],["Project type",d.type],
    ["Address",d.address],["Floor / Story",d.floors],["Land area",d.area],
    ["Status",d.due>0.009?"Outstanding":"No due"]
  ] as const;
  const charges=d.charges.map((r,i)=>[String(i+1),r.service+
    (r.rate!=null&&r.quantity!=null?" · "+r.quantity+" × "+money(Number(r.rate)):"")+
    (r.discount>0.009?" · Discount "+money(r.discount):""),money(r.amount)]);
  const deposits=d.payments.map((r,i)=>[String(i+1),r.date,r.details,money(r.amount)]);
  const totals=documentTotals([
    {label:"Net invoice amount",value:money(net),emphasis:"primary"},
    {label:"Total recorded engineering payments",value:money(received)},
    {label:"Engineering balance due",value:money(d.due),emphasis:"balance"}
  ]);
  const note=Math.abs(net-received-d.due)>0.009?
    '<p class="lv-doc-note">The balance reflects project allocations, advances and relief. See the project statement for the overall balance.</p>':"";
  const pages:string[]=[];
  for(let i=0;i<charges.length;i+=10){
    const last=i+10>=charges.length;
    pages.push(documentTable("Engineering bill",[{label:"SL.",width:8},{label:"Description",width:65},{label:"Amount (BDT)",width:27,align:"num"}],charges.slice(i,i+10))+(last?totals+note:""));
  }
  const paymentTable=(start:number,end:number)=>documentTable("Engineering deposit / payments",
    [{label:"SL.",width:7},{label:"Date",width:19},{label:"Payment details",width:48},{label:"Amount (BDT)",width:26,align:"num"}],
    deposits.slice(start,end),end>=deposits.length?money(received):undefined);
  if(deposits.length&&charges.length+deposits.length<=10)pages[0]+=paymentTable(0,deposits.length);
  else for(let i=0;i<deposits.length;i+=10)pages.push(paymentTable(i,i+10));
  return pages.map((bodyHtml,i)=>documentPage({title:"Engineering invoice",subtitle:"Engineering Bill",ref:code,
    page:"Page "+(i+1)+" of "+pages.length,fields,bodyHtml,qrRequired:true,qrSrc})).join("");
}
