"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function BillingProjectJump() {
  const [entered,setEntered] = useState("");
  const [error,setError] = useState("");
  const router = useRouter();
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
      @media(max-width:600px){.lv-billing5-home .links{grid-template-columns:1fr}}
    `}</style>
    <form onSubmit={e=>{e.preventDefault();open();}}>
      <h2>Open project billing</h2><p>Manage bills, payments and documents from one project.</p>
      <label htmlFor="lv-billing5-file">File ID</label>
      <div className="search"><input id="lv-billing5-file" value={entered} onChange={e=>{setEntered(e.target.value);setError("");}} placeholder="e.g. LV-157" autoComplete="off"/><button type="submit">Open project</button></div>
      {error&&<p role="alert" style={{color:"var(--lv-danger)",marginTop:8}}>{error}</p>}
    </form>
    <div className="links"><Link href="/admin/billing/due-bills">Outstanding dues<small>Find projects with unpaid balances</small></Link><Link href="/admin/billing/reports">Financial reports<small>Review collections and billing totals</small></Link></div>
  </section>;
}
