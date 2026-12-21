// Read-only register projections. Never recompute or replace collectible balances.
import {orderOtherServiceRows} from "./service-master.mjs";
export type RegisterRow = {projectCode:string;projectName:string;clientName:string;invoiceCode:string;billCode:string;service:string;category:string;issueDate:string;dueDate:string;status:string;projectCollectibleDue:number;invoiceUnallocatedBalance:number;amount:number;allocated:number;discount:number|null};
export type RegisterFilter = {q?:string;status?:string;category?:string;from?:string;to?:string;dueOnly?:boolean;project?:string};
export const AGE_LABELS={current:"Not due",late30:"1–30 days",late60:"31–60 days",late90:"61–90 days",lateOlder:"90+ days",undated:"No due date"} as const;
export type AgeKey=keyof typeof AGE_LABELS;
export function dateOnly(value:unknown):string {
 const raw=String(value??"").slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return "";
 const d=new Date(raw+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===raw?raw:"";
}
export function dhakaDay(now=new Date()):string {
 return new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
export function filterRegister<T extends RegisterRow>(rows:T[],f:RegisterFilter):T[]{
 const q=(f.q||"").trim().toLowerCase();
 return orderOtherServiceRows(rows.filter(r=>(!f.project||r.projectCode===f.project)&&(!f.status||f.status==="all"||r.status===f.status)&&(!f.category||f.category==="all"||r.category===f.category)&&(!f.dueOnly||r.projectCollectibleDue>0.009)&&(!f.from||!!r.issueDate&&r.issueDate.slice(0,10)>=f.from)&&(!f.to||!!r.issueDate&&r.issueDate.slice(0,10)<=f.to)&&(!q||[r.projectCode,r.projectName,r.clientName,r.invoiceCode,r.billCode,r.service,r.category].some(v=>String(v??"").toLowerCase().includes(q)))));
}
export function ageing(rows:RegisterRow[],today=dhakaDay()){
 if(!dateOnly(today))throw Error("Invalid report date.");
 const counts=Object.fromEntries(Object.keys(AGE_LABELS).map(k=>[k,0])) as Record<AgeKey,number>;
 const cents={...counts};
 let review=0;
 for(const r of rows){
  if(r.status==="review"){review++;continue;}
  if(r.status!=="issued"&&r.status!=="partial")continue;
  const amount=Math.round(r.invoiceUnallocatedBalance*100);
  if(!Number.isSafeInteger(amount)||amount<=0)continue;
  const date=dateOnly(r.dueDate);
  const days=date?(Date.parse(today)-Date.parse(date))/86400000:0;
  const key:AgeKey=!date?"undated":days<=0?"current":days<=30?"late30":days<=60?"late60":days<=90?"late90":"lateOlder";
  cents[key]+=amount;counts[key]++;
 }
 return {asOf:today,buckets:Object.entries(AGE_LABELS).map(([k,label])=>({key:k as AgeKey,label,count:counts[k as AgeKey],amount:cents[k as AgeKey]/100})),overdue:(cents.late30+cents.late60+cents.late90+cents.lateOlder)/100,review};
}
export function registerPage<T extends RegisterRow>(rows:T[],filter:RegisterFilter,page:number,pageSize=20){
 const matches=filterRegister(rows,filter);
 const projects=[...new Set(matches.map(r=>r.projectCode))];
 const size=Math.max(1,Math.min(50,Math.floor(pageSize)||20));
 const pageCount=Math.max(1,Math.ceil(projects.length/size));
 const safePage=Math.min(pageCount,Math.max(1,Math.floor(page)||1));
 const visible=new Set(projects.slice((safePage-1)*size,safePage*size));
 // Return ALL rows for page projects so print eligibility remains correct even
 // when the register is filtered to just a few invoices.
 return {rows:orderOtherServiceRows(rows.filter(r=>visible.has(r.projectCode))),page:safePage,pageCount,matchingProjects:projects.length,matchingRows:matches.length,
   projectCodes:[...visible],ageing:ageing(matches),discount:matches.reduce((n,r)=>n+Math.round((r.discount??0)*100),0)/100};
}
// Protect every CSV field against spreadsheet formula injection.
export function csvCell(value:unknown){
 const raw=String(value??"");const safe=/^[\s]*[=+@-]/.test(raw)||/^[\t\r\n]/.test(raw)?"'"+raw:raw;
 return '"'+safe.replace(/"/g,'""')+'"';
}
export function registerCsv(rows:RegisterRow[]){
 const columns=["Project","Client","Invoice","Bill","Service","Category","Issued","Due date","Status","Net amount (BDT)","Allocated (BDT)","Invoice balance before project relief (BDT)","Project collectible due (BDT; once per project)"];
 const seen=new Set<string>();
 return "\uFEFF"+[columns,...rows.map(r=>{const due=seen.has(r.projectCode)?"":r.projectCollectibleDue;seen.add(r.projectCode);return [r.projectCode,r.clientName,r.invoiceCode,r.billCode,r.service,r.category,r.issueDate,r.dueDate,r.status,r.amount,r.allocated,r.invoiceUnallocatedBalance,due];})].map(r=>r.map(csvCell).join(",")).join("\r\n");
}

