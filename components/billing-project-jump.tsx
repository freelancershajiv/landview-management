"use client";
import Link from "next/link";
import { useState } from "react";
import type { FinancialReportV44 } from "@/lib/billing-reports-v44";
import { useRouter } from "next/navigation";
export default function BillingProjectJump() {
  const [entered,setEntered] = useState("");
  const [error,setError] = useState("");
  const router = useRouter();
  const [summary,setSummary]=useState<FinancialReportV44["summary"]|null>(null);
  const [snapshot,setSnapshot]=useState("");
  const [summaryLoading,setSummaryLoading]=useState(false);
  const [summaryError,setSummaryError]=useState("");
  async function loadSummary(){
    if(summaryLoading)return;
    setSummaryLoading(true);setSummaryError("");setSummary(null);
    try{
      const res=await fetch("/api/billing/reports-v44?view=summary",{cache:"no-store",credentials:"same-origin"});
      const json=await res.json().catch(()=>null);
      if(!res.ok||!json?.success||!json.data?.summary)throw new Error(String(json?.error||"Could not load financial summary."));
      setSummary(json.data.summary);setSnapshot(json.data.snapshotAt);
    }catch(e){setSummaryError(e instanceof Error?e.message:"Could not load financial summary.");}
    finally{setSummaryLoading(false);}
  }
  const money=(n:number)=>"৳"+n.toLocaleString("en-BD",{maximumFractionDigits:2});
  function open() {
    const match=entered.trim().toUpperCase().match(/^(?:LV[\s_-]*)?0*(\d{1,8})$/);
    if (!match || Number(match[1])===0) {setError("Enter a valid File ID, such as LV-157.");return;}
    router.push("/admin/billing/project?fileId="+encodeURIComponent("LV-"+match[1].padStart(3,"0")));
  }
  return <section className="lv-billing5-home">
    <style>{`
      .lv-billing5-home{display:grid;gap:16px;max-width:850px}
      .lv-billing5-home form,.lv-billing5-home .links a{background:var(--lv-surface-panel);border:1px solid var(--lv-border-default);border-radius:12px;padding:18px;color:var(--lv-text-primary)}
      .lv-billing5-home h2{margin:0 0 8px;font-size:18px}
      .lv-billing5-home p{color:var(--lv-text-secondary);margin:0 0 12px;font-size:13px}
      .lv-billing5-home .search{display:flex;flex-wrap:wrap;gap:8px}
      .lv-billing5-home input{flex:1;min-width:150px;min-height:44px;padding:10px;border:1px solid var(--lv-border-default);border-radius:8px;background:var(--lv-surface-input);color:var(--lv-text-primary);font:inherit}
      .lv-billing5-home button{min-height:44px;padding:10px 16px;border-radius:8px;border:1px solid var(--lv-brand-border);background:var(--lv-brand-primary);color:var(--lv-text-inverse)!important;cursor:pointer;font-weight:700}
      .lv-billing5-home .links{display:grid;grid-template-columns:1fr 1fr;gap:12px}
      .lv-billing5-home .links a{text-decoration:none;display:grid;gap:5px;font-weight:700}
      .lv-billing5-home .links small{color:var(--lv-text-secondary);font-weight:400}
      .lv-billing5-summary{padding:16px;border:1px solid var(--lv-border-default);background:var(--lv-surface-panel);border-radius:12px}.lv-billing5-summary-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.lv-billing5-summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px}.lv-billing5-summary-grid>div{padding:12px;border:1px solid var(--lv-border-default);border-radius:8px}.lv-billing5-summary-grid small,.lv-billing5-summary-grid strong{display:block}.lv-billing5-summary-grid strong{font-size:19px;margin-top:6px;overflow-wrap:anywhere}
      @media(max-width:600px){.lv-billing5-home .links{grid-template-columns:1fr}.lv-billing5-summary-grid strong{font-size:16px}}
    `}</style>
    <section className="lv-billing5-summary"><div className="lv-billing5-summary-head"><h2>Financial overview</h2><button type="button" data-lv-button="primary" disabled={summaryLoading} onClick={()=>void loadSummary()}>{summaryLoading?"Loading…":summary?"Refresh totals":"Load totals"}</button></div><p>Load verified totals on demand to avoid unnecessary full-ledger requests.</p>{summaryError&&<p role="alert">{summaryError}</p>}{summary&&<><div className="lv-billing5-summary-grid">{([["Net billed",summary.netBilled],["Client payment credits",summary.creditedPayments],["Operational collections",summary.operationalCollections],["Outstanding dues",summary.collectibleDue]] as [string,number][]).map(([label,value])=><div key={label}><small>{label}</small><strong>{money(value)}</strong></div>)}</div><p>Snapshot: {new Date(snapshot).toLocaleString("en-BD",{timeZone:"Asia/Dhaka"})} · {summary.projectsWithDue} projects with dues.</p></>}</section>
    <form onSubmit={e=>{e.preventDefault();open();}}>
      <h2>Open project billing</h2><p>Manage bills, payments and documents from one project.</p>
      <label htmlFor="lv-billing5-file">File ID</label>
      <div className="search"><input id="lv-billing5-file" value={entered} onChange={e=>{setEntered(e.target.value);setError("");}} placeholder="e.g. LV-157" autoComplete="off"/><button type="submit" data-lv-button="primary">Open project</button></div>
      {error&&<p role="alert" style={{color:"var(--lv-danger)",marginTop:8}}>{error}</p>}
    </form>
    <div className="links"><Link href="/admin/billing/invoices">Classic Invoices<small>Print a single invoice, due bill or full statement</small></Link><Link href="/admin/billing/invoice-center">Invoice Center<small>Search all issued invoices</small></Link><Link href="/admin/billing/due-bills">Outstanding dues<small>Find projects with unpaid balances</small></Link><Link href="/admin/billing/reports">Financial reports<small>Review collections and billing totals</small></Link></div>
  </section>;
}
