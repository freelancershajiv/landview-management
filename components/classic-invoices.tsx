"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { InvoiceCenterReport } from "./billing-invoice-center";

type Project = {
  projectCode:string; projectName:string; client:string;
  netBilled:number; creditedPayments:number; collectibleDue:number; remainingAdvance:number;
};
const money = (n:number) => "৳" + n.toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
const open = {target:"_blank",rel:"noopener noreferrer"} as const;

export default function ClassicInvoices({report,projects,file,onRefresh,busy,receipts,demo=false}:{
  receipts:{projectCode:string;receiptId:string;receiptCode:string;paymentDate:string;amount:number}[];
  demo?:boolean; report:Pick<InvoiceCenterReport,"rows">; projects:Project[]; file?:string; onRefresh:()=>void; busy:boolean;
}) {
  const [query,setQuery]=useState("");
  const [code,setCode]=useState(file||"");
  const [ref,setRef]=useState("");
  useEffect(()=>{
    const sync=()=>setRef(location.hash.slice(1));
    sync();
    window.addEventListener("hashchange",sync);
    return ()=>window.removeEventListener("hashchange",sync);
  },[]);
  const wanted=new URLSearchParams(ref);
  const term=query.trim().toLowerCase();
  const list=projects.filter(p=>[p.projectCode,p.projectName,p.client].some(v=>v?.toLowerCase().includes(term)));
  const project=projects.find(p=>p.projectCode===code);
  const payments=receipts.filter(r=>r.projectCode===code);
  const rows=report.rows.filter(r=>r.projectCode===code);
  const selected=rows.find(r=>r.invoiceCode===wanted.get("invoice")&&r.billCode===wanted.get("bill"));
  const statement=(demo?"/invoice-preview?kind=statement&project=":"/api/d1/statement?project=")+encodeURIComponent(code);
  const documentUrl=demo?"/invoice-preview?kind=":"/api/d1/document?kind=";
  return <section className="lvb-card">
    <div className="lvb-bar"><h1>Classic Invoice Generator</h1>
      {!demo&&<Link href="/admin/billing/invoice-center">Invoice Center</Link>}
      <button type="button" disabled={busy} onClick={onRefresh}>Refresh</button>
    </div>
    {!file&&<div className="lvb-bar">
      <label>Find a project<input type="search" placeholder="File ID, client or project" value={query} onChange={e=>{setQuery(e.target.value);setCode("");setRef("");}}/></label>
      <label>File ID<select value={code} onChange={e=>{setCode(e.target.value);setRef("");}}>
        <option value="">Select project ({list.length})</option>
        {list.map(p=><option key={p.projectCode} value={p.projectCode}>{p.projectCode} · {p.projectName} · {p.client}</option>)}
      </select></label>
    </div>}
    {file&&<Link href="/admin/billing/invoices">Choose another project</Link>}
    {code&&!project&&<p role="alert">No billing record for {code}.</p>}
    {project&&<>
      <h2>{code} · {project.projectName}</h2><p>{project.client}</p>
      <p>Net billed {money(project.netBilled)} · Credited {money(project.creditedPayments)} · Remaining advance {money(project.remainingAdvance)}</p>
      <h3>Collectible due {money(project.collectibleDue)}</h3>
      <p>Open a document to print or save as PDF. Invoice balances are before project credits.</p>
      <nav>
        {project.collectibleDue>0.009?<a {...open} href={statement+"&due=1"}>Generate Due Bill</a>:<span>No outstanding balance</span>}
        <a {...open} href={statement}>Full Project Statement</a>
        {!demo&&<Link href={"/admin/billing/project?fileId="+encodeURIComponent(code)}>Project billing</Link>}
      </nav>
      <h3>Single invoices</h3>
      {wanted.has("invoice")&&!selected&&<p role="alert">The requested invoice and bill reference do not match this project.</p>}
      {!rows.length?<p>No issued invoices for this file.</p>:<div className="lvb-table"><table>
        <thead><tr>{["Invoice","Service","Rate","Qty","Net","Allocated","Balance","Document"].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r=><tr key={r.invoiceId}>
          <td>{r===selected&&<strong>Requested · </strong>}{r.invoiceCode}<br/>{r.issueDate}</td>
          <td>{r.service}<br/>{r.billCode}</td><td>{r.rate??"—"}</td><td>{r.quantity??"—"}</td>
          <td>{money(r.amount)}</td><td>{money(r.allocated)}</td><td>{money(r.invoiceUnallocatedBalance)}</td>
          <td>{r.status==="review"||!r.invoiceId?"Review required":<a {...open} href={documentUrl+"invoice&id="+encodeURIComponent(r.invoiceId)}>Print invoice</a>}</td>
        </tr>)}</tbody>
      </table></div>}
      {payments.length>0&&<details><summary>Payment receipts ({payments.length})</summary>
        {payments.map(r=><p key={r.receiptId}><a {...open} href={documentUrl+"receipt&id="+encodeURIComponent(r.receiptId)}>{r.receiptCode}</a> · {r.paymentDate} · {money(r.amount)}</p>)}
      </details>}
    </>}
  </section>;
}
