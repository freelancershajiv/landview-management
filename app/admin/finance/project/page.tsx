"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { BillingDocumentScope } from "@/components/billing-document-scope";
const Invoice = dynamic(() => import("../invoices/page"), {loading:()=> <p>Loading invoice…</p>});
const CreateBill = dynamic(() => import("../direct-bill/direct-full-bill-workspace"), {loading:()=> <p>Loading bill form…</p>});
const EditBill = dynamic(() => import("../full-bill-editor/full-bill-editor"), {loading:()=> <p>Loading editor…</p>});
const ReceivePayment = dynamic(() => import("../service-payments/receive-payment"), {loading:()=> <p>Loading payment form…</p>});
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectStatementV43 } from "@/lib/project-statement-v43";
import "./project-billing.css";

const root="/admin/billing";
const money=(v:number)=>"৳"+v.toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
function normalize(raw:string){
  const m=raw.trim().toUpperCase().match(/^(?:LV[\s_-]*)?0*(\d{1,8})$/);
  return m&&Number(m[1])>0?"LV-"+m[1].padStart(3,"0"):"";
}
type Tab="services"|"transactions"|"documents";
type Action="create"|"edit"|"payment"|"invoice";
export default function ProjectBilling(){
  const [input,setInput]=useState("");
  const [data,setData]=useState<ProjectStatementV43|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [tab,setTab]=useState<Tab>("services");
  const [action,setAction]=useState<Action|null>(null);
  const [actionBusy,setActionBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  const load=useCallback(async(raw:string)=>{
    const code=normalize(raw);
    if(!code){setError("Enter a valid File ID, such as LV-157.");return;}
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    setLoading(true);setData(null);setError("");setInput(code);setTab("services");
    try{
      const res=await fetch("/api/billing/project-statement?projectId="+encodeURIComponent(code),{credentials:"same-origin",cache:"no-store",signal:controller.signal});
      const json=await res.json().catch(()=>null);
      if(!res.ok||!json?.success||json.data?.project?.code!==code)throw new Error(String(json?.error||"Could not load project billing."));
      if(controller.signal.aborted)return;
      setData(json.data as ProjectStatementV43);
      const url=new URL(window.location.href);url.searchParams.set("fileId",code);window.history.replaceState(null,"",url.pathname+url.search);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Could not load project billing.");}
    finally{if(!controller.signal.aborted)setLoading(false);}
  },[]);
  useEffect(()=>{
    const code=normalize(new URLSearchParams(window.location.search).get("fileId")||"");
    if(code)void load(code);
    return ()=>request.current?.abort();
  },[load]);
  const link=(path:string,anchor="")=>root+path+"?fileId="+encodeURIComponent(data?.project.code||"")+anchor;
  const t=data?.totals;
  const gross=data?.invoices.reduce((sum,row)=>sum+row.gross,0)??0;
  const discount=data?.invoices.reduce((sum,row)=>sum+row.directDiscount,0)??0;
  const selectionChanged=!!data&&normalize(input)!==data.project.code;
  function closeAction(){
    if(actionBusy || !data)return;
    if(action!=="invoice" && !window.confirm("Return to project billing? Any unsaved form entries will be discarded."))return;
    setAction(null);void load(data.project.code);
  }
  if(action && data) return <div className="lvb5-action-view">
    <div className="lvb5"><div className="lvb5-panel lvb5-identity"><div><h2>{data.project.code} · {data.project.client||data.project.name}</h2><p>Project billing</p></div><button type="button" disabled={actionBusy} onClick={closeAction}>Back to project billing</button></div></div>
    {action==="create"?<CreateBill key={data.project.code} fixedProjectId={data.project.code} onBusyChange={setActionBusy}/>:
      action==="edit"?<EditBill key={data.project.code} fixedProjectId={data.project.code} onBusyChange={setActionBusy}/>:
      action==="payment"?<ReceivePayment key={data.project.code} fixedProjectId={data.project.code} onBusyChange={setActionBusy}/>:
      <BillingDocumentScope.Provider value={{projectId:data.project.code,onBusyChange:setActionBusy}}><Invoice key={data.project.code}/></BillingDocumentScope.Provider>}
  </div>;
  return <main className="lvb5">
    <header><h1>Project Billing</h1><p>One project, one billing workspace.</p></header>
    <form className="lvb5-search" onSubmit={e=>{e.preventDefault();void load(input);}}>
      <label htmlFor="lvb5-project">File ID</label><input id="lvb5-project" value={input} onChange={e=>setInput(e.target.value)} placeholder="LV-157" autoComplete="off"/><button className="lvb5-primary" data-lv-button="primary" type="submit" disabled={loading}>{loading?"Loading…":"Open project"}</button>
    </form>
    {error&&<p role="alert" className="lvb5-error">{error}</p>}
    {loading&&<p role="status">Loading verified billing records…</p>}
    {selectionChanged&&<p role="status">Open the entered File ID to switch projects. Actions are hidden until then.</p>}
    {!loading&&!data&&!error&&<section className="lvb5-panel">Enter a File ID to view its billing records.</section>}
    {data&&t&&!selectionChanged&&<>
      <section className="lvb5-panel lvb5-identity">
        <div><h2>{data.project.code} · {data.project.client||data.project.name}</h2><p>{[data.project.name,data.project.location].filter(Boolean).join(" · ")}</p></div>
        <details><summary>More actions</summary><div className="lvb5-menu">
          <Link href={`/admin/projects/${encodeURIComponent(data.project.code)}`}>Project dashboard & workflow</Link><Link href={link("/workspace")}>Contract & milestones</Link><Link href={link("/bills")}>Bill manager</Link>
          <Link href={link("/payment-lifecycle")}>Payment corrections & advances</Link>
          <Link href={link("/writeoffs")}>Write-offs & recoveries</Link><Link href={link("/adjustments")}>Credit / debit notes</Link>
          <Link href={link("/allocation-corrections")}>Allocation corrections</Link><Link href={root+"/invoice-center?q="+encodeURIComponent(data.project.code)}>Invoice register</Link>
        </div></details>
      </section>
      <div className="lvb5-kpis" aria-label="Project financial balances">
        {([["Gross billed",gross],["Direct discounts",discount],["Net billed",t.billedNetAfterAdjustments],["Payments received",t.receivedPayments],["Outstanding due",t.amountDue]] as [string,number][]).map(([label,value])=><div key={label} className={"lvb5-kpi"+(label==="Outstanding due"?" lvb5-due":"")}><span>{label}</span><strong>{money(value)}</strong></div>)}
      </div>
      {(t.remainingAdvanceAfterOffsets>0||t.netWriteoffs>0)&&<div className="lvb5-panel lvb5-note">Remaining advance: <strong>{money(t.remainingAdvanceAfterOffsets)}</strong> · Net write-offs: <strong>{money(t.netWriteoffs)}</strong></div>}
      <div className="lvb5-actions"><button type="button" className="lvb5-primary" data-lv-button="primary" onClick={()=>setAction("create")}>Create Bill</button><button type="button" className="lvb5-primary" data-lv-button="primary" onClick={()=>setAction("payment")}>Receive Payment</button><button type="button" onClick={()=>setAction("invoice")}>Invoice</button></div>
      <section className="lvb5-panel">
        <div className="lvb5-tabs" aria-label="Project billing views">{(["services","transactions","documents"] as Tab[]).map(id=><button key={id} type="button" aria-pressed={tab===id} data-lv-button={tab===id?"primary":"secondary"} onClick={()=>setTab(id)}>{id==="services"?"Service bills":id==="transactions"?"Transactions":"Documents"}</button>)}</div>
        {tab==="services"&&<>
          <div className="lvb5-section-head"><h2>Service bills</h2><button type="button" onClick={()=>setAction("edit")}>Edit bills & discounts</button></div>
          <div className="lvb5-table lvb5-responsive-table"><table><thead><tr><th>Service</th><th>Gross</th><th>Discount</th><th>Net</th><th>Allocated</th><th>Invoice due*</th></tr></thead><tbody>
          {data.invoices.map(r=><tr key={r.billCode}><td data-label="Service"><strong>{r.service||r.billCode}</strong><small>{r.category} · {r.billCode}</small></td><td data-label="Gross">{money(r.gross)}</td><td data-label="Discount">{r.directDiscount?money(r.directDiscount):"—"}</td><td data-label="Net">{money(r.net)}</td><td data-label="Allocated">{money(r.allocated)}</td><td data-label="Invoice due*">{money(r.invoiceDueBeforeProjectOffsets)}</td></tr>)}
          {!data.invoices.length&&<tr><td colSpan={6}>No effective service bills.</td></tr>}
          </tbody></table></div><p>*Invoice dues are before project-level offsets. The outstanding due above is the authoritative project balance.</p>
        </>}
        {tab==="transactions"&&<>
          <div className="lvb5-section-head"><h2>Payments</h2><Link href={link("/payment-lifecycle")}>Review payment lifecycle</Link></div>
          <div className="lvb5-table lvb5-responsive-table"><table><thead><tr><th>Date</th><th>Payment</th><th>Method</th><th>Amount</th><th>Receipt</th></tr></thead><tbody>{data.payments.map(r=><tr key={r.paymentCode}><td data-label="Date">{r.date||"—"}</td><td data-label="Payment">{r.paymentCode}<small>{r.category}</small></td><td data-label="Method">{r.method||"—"}</td><td data-label="Amount">{money(r.amount)}</td><td data-label="Receipt">{r.receiptUrl?<a href={r.receiptUrl} target="_blank" rel="noopener noreferrer">{r.receiptCode||"View receipt"}</a>:"—"}</td></tr>)}{!data.payments.length&&<tr><td colSpan={5}>No effective payments.</td></tr>}</tbody></table></div>
          {(data.adjustments.length>0||data.writeoffs.length>0)&&<details><summary>Adjustments and write-off history</summary><div className="lvb5-table"><table><thead><tr><th>Date</th><th>Type / reference</th><th>Amount</th></tr></thead><tbody>{data.adjustments.map((r,i)=><tr key={"adj-"+r.code+"-"+i}><td>{r.date||"—"}</td><td>{r.kind} · {r.billCode}<small>{r.reason}</small></td><td>{money(r.amount)}</td></tr>)}{data.writeoffs.map((r,i)=><tr key={"wo-"+i}><td>{r.date||"—"}</td><td>{r.kind} · {r.category}</td><td>{money(r.amount)}</td></tr>)}</tbody></table></div></details>}
        </>}
        {tab==="documents"&&<div className="lvb5-documents">
          <button type="button" onClick={()=>setAction("invoice")}>Invoice · view, generate or print</button><Link href={link("/project-statement")}>Detailed statement & receipt history</Link>
          <a href={"/api/billing/project-statement-print?projectId="+encodeURIComponent(data.project.code)+"&autoprint=1"} target="_blank" rel="noopener noreferrer">Print project statement</a>
          <Link href={root+"/invoice-center?q="+encodeURIComponent(data.project.code)}>Invoice register</Link>
          <h2>Verified receipts</h2>
          {data.payments.filter(r=>r.receiptUrl).map(r=><div key={r.paymentCode} className="lvb5-receipt-row"><span>{r.receiptCode||r.paymentCode} · {r.date||"Undated"} · {money(r.amount)}</span><a href={r.receiptUrl} target="_blank" rel="noopener noreferrer">View receipt</a></div>)}
          {!data.payments.some(r=>r.receiptUrl)&&<p>No verified online receipts. Historical payments remain visible in Transactions.</p>}
        </div>}
      </section>
    </>}
  </main>;
}
