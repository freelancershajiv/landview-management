"use client";
import Link from "next/link";
import {Suspense,useCallback,useEffect,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import InvoiceCenter,{type InvoiceCenterReport} from "@/components/billing-invoice-center";
import BillingReports from "@/components/billing-financial-reports";
import PaymentRehearsal from "@/components/cloudflare-payment-rehearsal";
import BillingEditRehearsal from "@/components/cloudflare-billing-edit-rehearsal";
import type {FinancialReportV44} from "@/lib/billing-reports-v44";
type Receipt={receiptId:string;receiptCode:string;paymentCode:string;projectCode:string;projectName:string;paymentDate:string;paymentMethod:string;amount:number;allocated:number;advance:number};
type Workspace={backend:"cloudflare-d1-integration";snapshotDate:string;readOnly:true;invoiceCenter:InvoiceCenterReport;report:FinancialReportV44;receipts:Receipt[]};
const api="/api/cloudflare-auth-preview";
const money=(n:number)=>"৳"+n.toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
function WorkspaceScreen(){
 const params=useSearchParams(),router=useRouter();
 const tab=params.get("tab")==="relief"?"relief":params.get("tab")==="bill"?"bill":params.get("tab")==="payment"?"payment":params.get("tab")==="monthly"?"monthly":params.get("tab")==="receipts"?"receipts":"invoices";
 const [data,setData]=useState<Workspace|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[query,setQuery]=useState(""),[page,setPage]=useState(0);
 const refresh=useCallback(async()=>{
  setBusy(true);setError("");
  try{
   let r=await fetch(api+"?view=workspace",{cache:"no-store"});
   if(r.status===401){
    const fresh=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"refresh"}),cache:"no-store"});
    if(!fresh.ok){setData(null);throw Error("Cloudflare session expired. Sign in again.");}
    r=await fetch(api+"?view=workspace",{cache:"no-store"});
   }
   const j=await r.json().catch(()=>null);
   if(!r.ok||!j?.success||j.data?.backend!=="cloudflare-d1-integration"||j.data?.readOnly!==true){if(r.status===401||r.status===403)setData(null);throw Error(j?.error||"Billing integration unavailable.");}
   setData(j.data);setPage(0);
  }catch(e){setError(e instanceof Error?e.message:"Workspace unavailable.");}finally{setBusy(false);}
 },[]);
 useEffect(()=>{void refresh();},[refresh]);
 async function logout(){
  setBusy(true);
  try{const r=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"logout"}),cache:"no-store"});if(!r.ok)throw Error("Logout failed.");setData(null);router.replace("/cloudflare-auth-preview");}catch(e){setError(e instanceof Error?e.message:"Logout failed.");}finally{setBusy(false);}
 }
 const receipts=(data?.receipts||[]).filter(r=>[r.receiptCode,r.paymentCode,r.projectCode,r.projectName].join(" ").toLowerCase().includes(query.toLowerCase()));
 return <div className="mx-auto max-w-[1600px] p-4 md:p-8 space-y-4">
  <header className="rounded-xl border border-current/20 p-4 space-y-3" style={{background:"var(--lv-surface-panel)"}}>
   <div className="flex flex-wrap justify-between items-center gap-3"><div><p className="text-xs font-semibold" style={{color:"var(--lv-brand-text)"}}>LAND VIEW · CLOUDFLARE BILLING</p><h1 className="text-2xl font-bold">Billing workspace</h1><p className="text-sm opacity-75">Independent Cloudflare login · read-only archive dated 14 December 2026. No live payment recording or official issuance.</p></div><button disabled={busy} onClick={logout} className="rounded border px-4 py-2">Sign out</button></div>
   <nav aria-label="Billing workspace" className="flex flex-wrap gap-2">{[["invoices","Invoice Center"],["monthly","Monthly billing ledger"],["receipts","Receipts"],["payment","Payment rehearsal"],["relief","Discount & write-off"],["bill","Bill editor"]].map(([id,label])=><Link key={id} href={"/cloudflare-auth-preview/billing?tab="+id} prefetch={false} aria-current={tab===id?"page":undefined} className="rounded border px-4 py-2 font-semibold" style={tab===id?{background:"var(--lv-brand-primary)",color:"var(--lv-text-inverse)"}:{}}>{label}</Link>)}</nav>
  </header>
  {error&&<div role="alert" className="rounded border p-3 text-red-600">{error} <Link className="underline" href="/cloudflare-auth-preview">Sign in</Link> <button className="underline" disabled={busy} onClick={()=>void refresh()}>Retry</button></div>}
  {busy&&!data&&<p role="status">Loading Cloudflare billing records…</p>}
  {data&&(tab==="relief"||tab==="bill"?<BillingEditRehearsal key={tab} mode={tab}/>:tab==="payment"?<PaymentRehearsal/>:tab==="invoices"?<InvoiceCenter preview={{report:data.invoiceCenter,loading:busy,onRefresh:refresh}}/>:tab==="monthly"?<BillingReports preview={{report:data.report,loading:busy,onRefresh:refresh}}/>:<section className="rounded-xl border border-current/20 p-4 space-y-3" style={{background:"var(--lv-surface-panel)"}}>
   <div className="flex flex-wrap gap-3 justify-between"><h2 className="text-lg font-semibold">Archived payment receipts ({data.receipts.length})</h2><button disabled={busy} onClick={()=>void refresh()} className="rounded border px-3 py-2">Refresh</button></div>
   <label>Search receipts<input className="block rounded border bg-transparent p-2" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
   <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{["Receipt","Project","Date","Payment","Allocated","Advance","Document"].map(v=><th key={v} className="text-left p-2 whitespace-nowrap">{v}</th>)}</tr></thead><tbody>{receipts.slice(page*25,page*25+25).map(r=><tr key={r.receiptId} className="border-t border-current/10"><td className="p-2">{r.receiptCode}</td><td className="p-2">{r.projectCode}</td><td className="p-2">{r.paymentDate}</td><td className="p-2 text-right">{money(r.amount)}</td><td className="p-2 text-right">{money(r.allocated)}</td><td className="p-2 text-right">{money(r.advance)}</td><td className="p-2"><a className="underline" target="_blank" rel="noopener noreferrer" href={api+"/official-document?kind=receipt&id="+encodeURIComponent(r.receiptId)}>Document preview</a></td></tr>)}</tbody></table></div>
   <div className="flex items-center gap-3"><button className="rounded border px-3 py-1" disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{receipts.length?page*25+1:0}–{Math.min(receipts.length,(page+1)*25)} of {receipts.length}</span><button className="rounded border px-3 py-1" disabled={(page+1)*25>=receipts.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>
  </section>)}
 </div>;
}
export default function CloudflareBillingWorkspace(){return <Suspense fallback={<p role="status">Loading billing workspace…</p>}><WorkspaceScreen/></Suspense>;}
