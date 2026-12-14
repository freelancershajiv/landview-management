"use client";
import { useEffect, useState } from "react";

type Row={invoiceCode:string;projectCode:string;projectName:string;service:string;issueDate:string;amount:number;allocated:number;status:string};
type Snapshot={backend:string;snapshotDate:string;readOnly:boolean;summary:{invoiceCount:number;invoiceValue:number;projectPaid:number;collectibleDue:number};rows:Row[]};
const money=(n:number)=>new Intl.NumberFormat("en-BD",{maximumFractionDigits:2,minimumFractionDigits:2}).format(n);
export default function CloudflareInvoicePreview(){
 const [data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(""),[search,setSearch]=useState(""),[page,setPage]=useState(0);
 useEffect(()=>{const controller=new AbortController();fetch("/api/admin/cloudflare-invoice-preview",{cache:"no-store",signal:controller.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Snapshot unavailable.");setData(j.data);}).catch(e=>{if(e.name!=="AbortError")setError(String(e.message));});return()=>controller.abort();},[]);
 const filtered=(data?.rows||[]).filter(r=>[r.invoiceCode,r.projectCode,r.projectName,r.service,r.status].join(" ").toLowerCase().includes(search.toLowerCase()));
 return <main className="p-4 md:p-6 space-y-4">
  <header><p className="text-sm font-semibold text-emerald-600">CLOUDFLARE D1 · READ-ONLY STAGING</p><h1 className="text-2xl font-bold">Invoice Center — Cloudflare preview</h1><p className="text-sm opacity-75">Archived snapshot from 14 December 2026. Not live billing. No editing, printing, payment recording or messaging is enabled here.</p></header>
  {error?<p role="alert">{error}</p>:!data?<p>Loading verified snapshot…</p>:<>
  <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">{[["Invoices",String(data.summary.invoiceCount)],["Invoice value","BDT "+money(data.summary.invoiceValue)],["Project collections","BDT "+money(data.summary.projectPaid)],["Collectible due","BDT "+money(data.summary.collectibleDue)]].map(([name,value])=><div key={name} className="rounded-lg border border-current/20 p-4"><p className="text-sm opacity-75">{name}</p><p className="text-lg font-semibold">{value}</p></div>)}</div>
  <label className="block text-sm">Search invoices<input className="block w-full max-w-md rounded border border-current/30 bg-transparent p-2 mt-1" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} placeholder="Invoice, project, service or status"/></label>
  <div className="overflow-x-auto rounded-lg border border-current/20"><table className="w-full text-sm"><thead><tr>{["Invoice","Project","Service","Issue date","Amount (BDT)","Allocated (BDT)","Status"].map(x=><th key={x} className="text-left whitespace-nowrap p-3">{x}</th>)}</tr></thead><tbody>{filtered.slice(page*25,page*25+25).map(r=><tr key={r.invoiceCode} className="border-t border-current/15"><td className="p-3">{r.invoiceCode}</td><td className="p-3">{r.projectCode}</td><td className="p-3">{r.service}</td><td className="p-3 whitespace-nowrap">{r.issueDate}</td><td className="p-3 text-right whitespace-nowrap">{money(r.amount)}</td><td className="p-3 text-right whitespace-nowrap">{money(r.allocated)}</td><td className="p-3">{r.status}</td></tr>)}</tbody></table></div>
  <div className="flex items-center gap-3 text-sm"><button className="border rounded px-3 py-2 disabled:opacity-50" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{filtered.length? page*25+1:0}–{Math.min(filtered.length,(page+1)*25)} of {filtered.length}</span><button className="border rounded px-3 py-2 disabled:opacity-50" disabled={(page+1)*25>=filtered.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>
  </>}
 </main>;
}
