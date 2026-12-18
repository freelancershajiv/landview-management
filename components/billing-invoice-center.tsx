"use client";

import BillingReconciliation from "@/components/billing-reconciliation";
import DueBillButton from "@/components/due-bill-button";
import {billCategories,masterInvoiceNumber} from "@/lib/bill-categories";
import { invoiceUnitPricing } from "@/lib/invoice-unit-pricing";
import {ageing,filterRegister,registerCsv,type RegisterFilter} from "@/lib/invoice-register";
import {refreshBrowserSession} from "@/lib/staff-session-client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

type Status = "issued" | "partial" | "paid" | "review";
type InvoiceRow = {
  rate: number | string | null; quantity: number | string | null;
  invoiceId: string; billed: number | null; discount: number | null; printable: boolean;
  advancesApplied: number; writeoffTotal: number;
  invoiceCode: string; billCode: string; projectCode: string; projectName: string;
  clientName: string; service: string; category: string; issueDate: string; dueDate: string;
  amount: number; allocated: number; invoiceUnallocatedBalance: number;
  projectCollectibleDue: number; status: Status; reminderEligible: boolean;
};
export type InvoiceCenterReport = {
  snapshotAt: string; complete: boolean; remindersEnabled: boolean; rows: InvoiceRow[];
  pagination?:{page:number;pageCount:number;matchingProjects:number;matchingRows:number;ageing:ReturnType<typeof ageing>;discount:number};
  receipts?:{receiptId:string;receiptCode:string;paymentDate:string;projectCode:string;amount:number}[];
  review?:{projectCode:string;discountExcess:number;settledAllocationGap:number;historicalAllocationGap:number;balanceDifference:number}[];
  summary: {
    invoiceCount: number; invoiceValue: number; invoiceAllocated: number;
    projectBilled: number; projectPaid: number; collectibleDue: number; availableAdvances: number;
    engineeringDue: number; supervisionDue: number; otherDue: number;
    counts: Record<Status, number>;
  };
};
const money = (n: number) => "৳" + Number(n || 0).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const statusNames: Record<Status, string> = {
  issued: "Issued", partial: "Partially paid", paid: "Paid", review: "Historical review",
};

function csvExport(rows: InvoiceRow[]) {
  const blob = new Blob([registerCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "LAND-VIEW-invoices-" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

type HistoryEntry={id:string;at:string;actor:string;kind:string;reason:string;before:string|null;after:string|null;dueDateBefore:string|null;dueDateAfter:string|null};
function BillHistory({project,billCode}:{project:string;billCode:string}){
 const [history,setHistory]=useState<HistoryEntry[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function read(){
  if(busy)return;setBusy(true);setError("");
  try{
   const path="/api/d1?"+new URLSearchParams({view:"bill-history",project,billCode});
   let r=await fetch(path,{cache:"no-store"});if(r.status===401&&(await refreshBrowserSession()).ok)r=await fetch(path,{cache:"no-store"});
   const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data?.entries))throw Error(j.error||"Revision history unavailable.");
   setHistory(j.data.entries);
  }catch(e){setError(e instanceof Error?e.message:"History unavailable.");}finally{setBusy(false);}
 }
 return <details className="ic-filters"><summary>Revision history</summary><div className="ic-history"><button type="button" onClick={()=>void read()} disabled={busy}>{busy?"Loading…":history?"Refresh history":"Load history"}</button>
 {error&&<p role="alert">{error}</p>}{history?.length===0&&<p>No recorded editor revisions. Older imported bills may predate the audit trail.</p>}
 {history?.map(entry=><div key={entry.id}><strong>{entry.kind.replaceAll("_"," ")} · {entry.at.slice(0,10)}</strong><small>{entry.actor}</small><p>{entry.before==null?"New bill":money(Number(entry.before))} → {entry.after==null?"—":money(Number(entry.after))}</p>{entry.dueDateBefore!==entry.dueDateAfter&&<p>Due date: {entry.dueDateBefore||"—"} → {entry.dueDateAfter||"—"}</p>}<p>{entry.reason}</p></div>)}</div></details>;
}
type Preview = {editable?:boolean;scoped?:boolean;serverPaged?:boolean;fixedProjectId?:string;receipts?:{receiptId:string;receiptCode:string;paymentDate:string;projectCode:string;amount:number}[];live?:boolean;documents?:boolean;report?:InvoiceCenterReport;loading:boolean;onRefresh:()=>void};
export default function InvoiceCenterPage({preview}:{preview?:Preview}={}) {
  return <Suspense fallback={<p role="status">Loading Invoice Center…</p>}><InvoiceCenter preview={preview}/></Suspense>;
}

function InvoiceCenter({preview}:{preview?:Preview}) {
  const params=useSearchParams();
  const query = params.get("q") || "";
  const categoryLink=billCategories.find(c=>c.key===params.get("category"))?.key||"all";
  const [liveReport, setReport] = useState<InvoiceCenterReport | null>(null);
  const serverPaged=preview?.serverPaged===true;
  const report=serverPaged?liveReport:preview?.report??liveReport;
  const [liveLoading, setLoading] = useState(true);
  const loading=serverPaged?liveLoading:preview?.loading??liveLoading;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState(query);
  const [page,setPage]=useState(1);
  const [status, setStatus] = useState<Status | "all">("all");
  const [category, setCategory] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [onlyProjectDue, setOnlyProjectDue] = useState(false);
  const [sending, setSending] = useState("");
  const [notified, setNotified] = useState<string[]>([]);

  useEffect(() => {
    setPage(1);
    setSearch(query);
    setStatus("all");
    setCategory(categoryLink);
    setFromDate("");
    setToDate("");
    setOnlyProjectDue(false);
  }, [query,categoryLink]);

  useEffect(() => {
    if(preview)return;
    const controller = new AbortController();
    fetch("/api/billing/invoice-center", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const payload = await res.json().catch(() => null);
        if (!res.ok || !payload?.success) throw new Error(String(payload?.error || "Could not load invoices."));
        return payload.data as InvoiceCenterReport;
      })
      .then((data) => { if (!controller.signal.aborted) { setReport(data); setError(""); } })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load invoices."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision,preview]);

  const filter=useMemo<RegisterFilter>(()=>({q:search,status,category,from:fromDate,to:toDate,dueOnly:onlyProjectDue,project:preview?.fixedProjectId}),[search,status,category,fromDate,toDate,onlyProjectDue,preview?.fixedProjectId]);
  const registerUrl=useMemo(()=>{
    const p=new URLSearchParams({view:"invoice-register",q:search,status,category,from:fromDate,to:toDate,dueOnly:onlyProjectDue?"1":"0",page:String(page)});
    if(preview?.fixedProjectId)p.set("project",preview.fixedProjectId);
    return "/api/d1?"+p;
  },[search,status,category,fromDate,toDate,onlyProjectDue,page,preview?.fixedProjectId]);
  useEffect(()=>{
    if(!serverPaged)return;
    const controller=new AbortController();
    setLoading(true);setError("");
    const timer=setTimeout(async()=>{
      try{
        const read=()=>fetch(registerUrl,{credentials:"same-origin",cache:"no-store",signal:controller.signal});
        let response=await read();
        if(response.status===401&&!controller.signal.aborted&&(await refreshBrowserSession()).ok)response=await read();
        const result=await response.json();
        if(!response.ok||!result.success||!Array.isArray(result.data?.rows))throw Error(result.error||"Invoice register unavailable.");
        if(!controller.signal.aborted)setReport(result.data);
      }catch(e){if(!controller.signal.aborted){setReport(null);setError(e instanceof Error?e.message:"Invoice register unavailable.");}}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },250);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[serverPaged,registerUrl,revision]);
  const visible=useMemo(()=>filterRegister(report?.rows||[],filter),[report,filter]);
  const categories=serverPaged?billCategories.map(c=>c.key):[...new Set((report?.rows||[]).map(row=>row.category))].sort();
  const groups=useMemo(()=>{
    const projects=new Map<string,InvoiceRow[]>();
    for(const row of visible){const group=projects.get(row.projectCode);if(group)group.push(row);else projects.set(row.projectCode,[row]);}
    return [...projects.values()];
  },[visible]);
  const pagination=report?.pagination;
  const localPage=Math.max(1,Math.min(page,Math.ceil(groups.length/20)||1));
  const shownGroups=serverPaged?groups:groups.slice((localPage-1)*20,localPage*20);
  const activePage=pagination?.page??localPage,pageCount=pagination?.pageCount??Math.max(1,Math.ceil(groups.length/20));
  const age=pagination?.ageing??ageing(visible);
  const discount=pagination?.discount??visible.reduce((n,r)=>n+Math.round((r.discount??0)*100),0)/100;
  const allForPage=useMemo(()=>{
    const map=new Map<string,InvoiceRow[]>();
    for(const row of report?.rows||[]){const list=map.get(row.projectCode);if(list)list.push(row);else map.set(row.projectCode,[row]);}
    return map;
  },[report]);
  const receiptSource=serverPaged?report:preview;
  const receiptsByProject=useMemo(()=>{
    const map=new Map<string,NonNullable<InvoiceCenterReport["receipts"]>>();
    for(const r of receiptSource?.receipts||[]){const list=map.get(r.projectCode);if(list)list.push(r);else map.set(r.projectCode,[r]);}
    return map;
  },[receiptSource?.receipts]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  function reload() { if(preview&&!serverPaged){preview.onRefresh();return;} setError(""); setNotice(""); setLoading(true); setRevision((v) => v + 1); }
  async function sendReminder(row: InvoiceRow) {
    if ((preview&&!preview.live) || !report?.remindersEnabled || sending || notified.includes(row.projectCode) || !row.reminderEligible) return;
    if (!window.confirm("Queue one WhatsApp billing reminder for " + row.projectCode + "?\n\nCurrent collectible project balance: " + money(row.projectCollectibleDue) + "\n\nThe recipient must have client updates enabled; only one reminder per month will be queued.")) return;
    setSending(row.projectCode); setNotice("");
    try {
      const response = await fetch(preview?.live?"/api/d1":"/api/billing/reminders", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preview?.live?{action:"whatsapp",payment:{action:"reminder",projectCode:row.projectCode,confirmed:true,cents:Math.round(row.projectCollectibleDue*100)}}:{ projectCode: row.projectCode, confirmed: true }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(String(json?.error || "Could not queue reminder."));
      setNotified((items) => [...items, row.projectCode]);
      setNotice(json.data.queued ? "Reminder queued for " + row.projectCode + ". Check the WhatsApp tab for delivery status." : "A reminder for " + row.projectCode + " is already in the monthly outbox.");
    } catch (err) { setNotice(err instanceof Error ? err.message : "Could not queue reminder."); }
    finally { setSending(""); }
  }

  const s = report?.summary;
  return <main className="ic">
    <style>{styles}</style>
    <header className="ic-head">
      <div><h1>Invoice Center</h1>
        <p>{preview&&!preview.live?"Cloudflare billing snapshot · read-only · 14 December 2026.":"Find an invoice by project, client, bill number or service."}</p></div>
      <div className="ic-head-actions">
        {preview?.scoped&&<Link href="/admin/billing/invoice-center">All projects</Link>}
        <details className="ic-tools">
          <summary>Billing tools</summary>
          <div className="ic-tool-list">
            {serverPaged?<button type="button" disabled={loading||!report?.complete||!pagination?.matchingRows} onClick={()=>{window.location.assign(registerUrl+"&format=csv");}}>Export filtered CSV</button>:<button type="button" onClick={() => csvExport(visible)} disabled={loading||!report?.complete||!visible.length}>Export filtered CSV</button>}
            <button type="button" onClick={reload} disabled={loading}>{loading ? "Refreshing…" : "Refresh register"}</button>
            {(!preview||preview?.editable)&&<Link href="/admin/billing/service-payments">Record service payment</Link>}
            {preview?.editable&&<Link href="/admin/finance/full-bill-editor">Create bills</Link>}
            {preview?.live&&<Link href="/admin/billing/reports">Monthly ledger</Link>}
            {preview?.live&&!preview.scoped&&<a href="#financial-reconciliation">Financial reconciliation</a>}
            {preview?.live&&preview.documents&&<Link href="/admin/billing/billing-lifecycle">Billing lifecycle</Link>}
            {!preview&&<Link href="/admin/billing/payment-lifecycle">Receipts &amp; advances</Link>}
            {!preview&&<Link href="/admin/billing/integrity">Reconciliation exceptions</Link>}
            {!preview&&<Link href="/admin/billing/due-bills">Project due summary</Link>}
          </div>
        </details>
      </div>
    </header>
    {error && <p role="alert" className="ic-error">{error}</p>}
    {notice && <p role="status" className="ic-notice">{notice}</p>}
    {loading && <p className="ic-notice" role="status">Loading canonical invoice data…</p>}
    {preview?.live&&!preview.scoped&&<BillingReconciliation/>}
    {report && <>

      {!report.complete && <p className="ic-error" role="alert">The finance data limit was reached; report totals may be incomplete. Do not use this export for reconciliation until pagination is available.</p>}
      <details className="ic-filters" open><summary>{preview?.scoped?"Company-wide billing overview":"Billing overview"}</summary><section className="ic-stats" aria-label="Invoice overview">
        <div><span>Service records</span><strong>{s?.invoiceCount || 0}</strong><small>{s?.counts.review || 0} historical reviews</small></div>
        <div><span>Invoice value</span><strong>{money(s?.invoiceValue || 0)}</strong><small>Active invoice lines</small></div>
        <div><span>Invoice allocations</span><strong>{money(s?.invoiceAllocated || 0)}</strong><small>Verified allocations</small></div>
        <div><span>Project collectible due</span><strong>{money(s?.collectibleDue || 0)}</strong><small>After project relief & advances</small></div>
        <div><span>Unallocated advances</span><strong>{money(s?.availableAdvances || 0)}</strong><small>Not new invoice debt</small></div>
      </section></details>
      <details className="ic-filters"><summary>Outstanding invoice ageing · {money(age.overdue)} past recorded due dates</summary><section className="ic-stats" aria-label="Invoice ageing">{age.buckets.map(b=><div key={b.key}><span>{b.label}</span><strong>{money(b.amount)}</strong><small>{b.count} invoices</small></div>)}</section><p className="ic-relief">Filtered invoice balances before project-wide advances and write-offs, as of {age.asOf}. These are not additional collectible debt. {age.review} historical-review invoices excluded. Filtered discounts: {money(discount)}.</p></details>
      {!!report.review?.length&&<details className="ic-filters"><summary>Reconciliation exceptions · {report.review.length} project(s)</summary><div className="ic-table"><table><thead><tr><th>Project</th><th>Discount excess</th><th>Paid allocation gap</th><th>Balance difference</th></tr></thead><tbody>{report.review.map(r=><tr key={r.projectCode}><td><Link href={"/admin/billing/invoice-center?fileId="+encodeURIComponent(r.projectCode)}>{r.projectCode}</Link></td><td>{money(r.discountExcess)}</td><td>{money(r.settledAllocationGap)}</td><td>{money(r.balanceDifference)}</td></tr>)}</tbody></table></div><p className="ic-relief">Read-only flags for review. These amounts are not automatically added to due balances.</p></details>}
      <section className="ic-panel">
        <div className="ic-filterbar">
          <label>Search<input value={search} onChange={(e) => {setPage(1);setSearch(e.target.value);}} type="search" maxLength={180} placeholder="Project, client, invoice or service"/></label>
          <label>Status<select value={status} onChange={(e) => {setPage(1);setStatus(e.target.value as Status | "all");}}>
            <option value="all">All statuses</option><option value="issued">Issued</option><option value="partial">Partially paid</option><option value="paid">Paid</option><option value="review">Historical review</option>
          </select></label>
        </div>
        <details className="ic-filters">
          <summary>{category!=="all"?(billCategories.find(c=>c.key===category)?.label||category)+" · ":""}More filters{(category !== "all" || fromDate || toDate || onlyProjectDue) && " (active)"}</summary>
          <div className="ic-filterbar">
          <label>Category<select value={category} onChange={(e) => {setPage(1);setCategory(e.target.value);}}>
            <option value="all">All categories</option>{categories.map((name) => <option key={name} value={name}>{billCategories.find(c=>c.key===name)?.label||name}</option>)}
          </select></label>
          <label>Issued from<input type="date" value={fromDate} onChange={(e) => {setPage(1);setFromDate(e.target.value);}}/></label>
          <label>Issued to<input type="date" value={toDate} onChange={(e) => {setPage(1);setToDate(e.target.value);}}/></label>
          <label className="ic-check"><input type="checkbox" checked={onlyProjectDue} onChange={(e) => {setPage(1);setOnlyProjectDue(e.target.checked);}}/> Project due only</label>
          </div>
        </details>
        <h2 className="ic-register-title">Project register <small>{pagination?.matchingProjects??groups.length} projects · {pagination?.matchingRows??visible.length} invoices</small></h2>
        {shownGroups.map((rows, index) => {
          const project = rows[0];
          const code = project.projectCode;
          const open = expanded[code] ?? (index === 0 || Boolean(search.trim()));
          const documents = "/admin/billing/invoices?fileId=" + encodeURIComponent(code);
          const projectRows=allForPage.get(code)||[];
          const receipts=preview?.live&&preview.documents?receiptsByProject.get(code):undefined;
          const reminder = rows.find(row => row.reminderEligible);
          return <section className="ic-project" key={code}>
            <div className="ic-project-head">
              <button className="ic-expand" type="button" aria-expanded={open} onClick={() => setExpanded(previous => ({ ...previous, [code]: !open }))}>
                <span aria-hidden="true">{open ? "▾" : "▸"}</span> {code} <span>{project.clientName || project.projectName}</span>
              </button>
              <div className="ic-project-actions">
                <span>Project due <strong>{money(project.projectCollectibleDue)}</strong></span>
                {preview?.live&&preview.documents&&<><a target="_blank" rel="noopener noreferrer" href={"/api/d1/statement?project="+encodeURIComponent(code)}>Statement</a>{report.complete&&project.projectCollectibleDue>0.009&&<DueBillButton projectCode={code} className="ic-due-action"/>}</>}
                {preview?.live&&preview.editable&&<Link href={"/admin/billing/service-payments?fileId="+encodeURIComponent(code)}>Record payment</Link>}
                {preview?.live&&report.remindersEnabled&&reminder&&<button type="button" className="ic-due-action" disabled={Boolean(sending)||notified.includes(code)} onClick={()=>void sendReminder(reminder)}>{sending===code?"Checking…":notified.includes(code)?"Queued this month":"WhatsApp reminder"}</button>}
                {!preview && project.projectCollectibleDue > 0.009 && report.complete && <Link prefetch={false} className="ic-due-action" href={documents + "#due"}>Generate Due Bill</Link>}
                {project.projectCollectibleDue <= 0.009 && <span className="ic-status is-paid">No due</span>}
                {!preview&&<details className="ic-tools"><summary aria-label={"More actions for " + code}>More</summary><div className="ic-tool-list">
                  <Link href={documents}>Full Project Statement</Link>
                  <Link href={"/admin/billing/project?fileId=" + encodeURIComponent(code)}>Open project billing</Link>
                  {report.remindersEnabled && reminder && <button disabled={Boolean(sending) || notified.includes(code)} onClick={() => void sendReminder(reminder)}>{notified.includes(code) ? "Queued" : "WhatsApp reminder"}</button>}
                </div></details>}
              </div>
            </div>
            {preview?.live&&preview.documents&&<div className="ic-bill-types" role="group" aria-label={code+" category invoices"}>
              <Link href={"/admin/billing/billing-lifecycle?fileId="+encodeURIComponent(code)}>Due Bill history &amp; receipts</Link>
              {report.complete&&projectRows.length>0&&!projectRows.some(r=>r.status==="review")?<a className="ic-due-action" target="_blank" rel="noopener noreferrer" aria-label={code+" · Print all category invoices"} href={"/api/d1/statement?kind=all&project="+encodeURIComponent(code)}>Print All Invoices <span aria-hidden="true">↗</span></a>:<span aria-disabled="true">Print All Invoices<small>Review required</small></span>}
              {billCategories.map(({key,label})=>{
                const items=projectRows.filter(r=>r.category===key);
                const reason=!report.complete?"Incomplete register":!items.length?"No bills":items.some(r=>r.status==="review")?"Review required":"";
                return reason?<span key={key} aria-disabled="true">{label}<small>{reason}</small></span>:
                  <a key={key} target="_blank" rel="noopener noreferrer" aria-label={code+" · "+label+" · Print or save PDF"}
                     href={"/api/d1/statement?kind="+key+"&project="+encodeURIComponent(code)}>{label}<span aria-hidden="true">↗</span></a>;
              })}
            </div>}
            {open && <>
              {!!receipts?.length&&<details className="ic-filters">
                <summary>Money receipts ({receipts.length})</summary>
                <div style={{display:"grid",gap:10,padding:12}}>{receipts.map(r=>
                  <a key={r.receiptId} target="_blank" rel="noopener noreferrer" href={"/api/d1/document?kind=receipt&id="+encodeURIComponent(r.receiptId)}>
                    {r.receiptCode} · {r.paymentDate} · {money(r.amount)}
                  </a>)}</div>
              </details>}
              <div className="ic-table"><table data-mobile-table="invoices">
                <thead><tr><th>Master invoice</th><th>Service</th><th>Billed</th><th>Discount</th><th>Paid</th><th>Service balance</th><th>Action</th></tr></thead>
                <tbody>{rows.map(row => <tr key={row.invoiceId}>
                  <td data-mobile-label="Invoice"><strong>{preview?.live?masterInvoiceNumber(row.projectCode,row.category):row.invoiceCode || row.billCode}</strong><small>{row.issueDate.slice(0, 10)} · {statusNames[row.status]}</small>{row.dueDate&&<small>Due {row.dueDate.slice(0,10)}</small>}</td>
                  <td data-mobile-label="Service">{row.service || row.category}<small>{row.category==="engineering"?"":invoiceUnitPricing(row.rate, row.quantity)}</small></td>
                  <td data-mobile-label="Billed">{row.billed === null ? "Unavailable" : money(row.billed)}</td>
                  <td data-mobile-label="Discount">{row.discount === null ? "Unavailable" : row.discount ? money(row.discount) : "—"}</td>
                  <td data-mobile-label="Paid">{money(row.allocated)}</td>
                  <td data-mobile-label="Invoice balance">{money(row.invoiceUnallocatedBalance)}</td>
                  <td data-mobile-label="Action">{preview?(preview.live&&(!report.complete||!preview.documents||row.status==="review")?<span>{row.status==="review"?"Review required":!report.complete?"Incomplete register":"View only"}</span>:<a target="_blank" rel="noopener noreferrer" href={preview.live?"/api/d1/statement?kind="+encodeURIComponent(row.category)+"&project="+encodeURIComponent(row.projectCode):"/api/cloudflare-auth-preview/official-document?kind=invoice&id="+encodeURIComponent(row.invoiceId)}>{preview.live?"Open invoice":"Document preview"}</a>):row.printable ? <Link prefetch={false} href={documents + "#invoice=" + encodeURIComponent(row.invoiceCode) + "&bill=" + encodeURIComponent(row.billCode)}>Print Invoice</Link> : "Review bill link"}{preview?.live&&preview.editable&&row.status==="issued"&&row.billCode&&<Link className="ic-due-action" style={{display:"inline-block",marginTop:6}} href={"/admin/finance/full-bill-editor?fileId="+encodeURIComponent(row.projectCode)+"&billCode="+encodeURIComponent(row.billCode)}>Edit Bill</Link>}{preview?.live&&preview.editable&&row.status!=="issued"&&<small>Financial history protected</small>}{preview?.live&&preview.documents&&row.billCode&&<BillHistory project={row.projectCode} billCode={row.billCode}/>}</td>
                </tr>)}</tbody>
              </table></div>
              <p className="ic-relief">Advances applied {money(project.advancesApplied)} · Write-offs {money(project.writeoffTotal)}</p>
            </>}
          </section>;
        })}
        {!groups.length && <p className="ic-empty">No invoices match the selected filters.</p>}
        {pageCount>1&&<nav className="ic-page" aria-label="Register pages"><button type="button" disabled={loading||activePage<=1} onClick={()=>setPage(activePage-1)}>Previous</button><span>Page {activePage} of {pageCount}</span><button type="button" disabled={loading||activePage>=pageCount} onClick={()=>setPage(activePage+1)}>Next</button></nav>}
        <footer className="ic-footer">
          Invoice balance is before project-wide advances and write-off relief. The project collectible due comes from the canonical receivables engine.
          <span>Historical review means a Paid marker has less allocated payment than its bill amount; it is not proof of additional debt.</span>
        </footer>
      </section>
    </>}
  </main>;
}

const styles = String.raw`
.ic{max-width:1600px;margin:0 auto;color:var(--lv-text-primary)}.ic *{box-sizing:border-box}
.ic-head{display:flex;justify-content:space-between;align-items:end;gap:20px;margin-bottom:18px}.ic-head small{font-size:10px;letter-spacing:.12em;color:var(--lv-brand-text);font-weight:900}.ic-head h1{font-size:29px;margin:4px 0}.ic-head p{font-size:12px;line-height:1.5;margin:0;max-width:650px;color:var(--lv-text-muted)}
.ic-head-actions{display:flex;gap:8px;flex-wrap:wrap}.ic-head-actions a,.ic-head-actions button,.ic-row-actions a,.ic-row-actions button{padding:9px 12px;border-radius:7px;background:var(--lv-surface-panel);border:1px solid var(--lv-border-default);color:var(--lv-text-primary);text-decoration:none;white-space:nowrap;font-size:11px;font-weight:800;cursor:pointer}
.ic-head-actions .ic-primary{background:var(--lv-brand-primary);color:var(--lv-text-inverse);border-color:var(--lv-brand-border)}.ic button:disabled{opacity:.52;cursor:not-allowed}
.ic-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:14px}.ic-stats>div{padding:16px;border:1px solid var(--lv-border-default);border-radius:12px;background:var(--lv-surface-panel)}.ic-stats span{display:block;color:var(--lv-text-muted);font-size:11px}.ic-stats strong{display:block;font-size:20px;margin:8px 0;overflow-wrap:anywhere}.ic-stats small{font-size:10px;color:var(--lv-text-muted)}
.ic-tools{position:relative}.ic-tools summary,.ic-filters summary{cursor:pointer;font-size:12px;font-weight:700;padding:10px}.ic-tool-list{position:absolute;z-index:5;right:0;min-width:190px;padding:8px;display:grid;gap:4px;background:var(--lv-surface-panel);border:1px solid var(--lv-border-default);border-radius:8px}.ic-tool-list>*{text-align:left}
.ic-filters summary{color:var(--lv-text-muted);padding-left:15px}.ic-table td>a{color:var(--lv-brand-text);font-weight:800}
.ic-panel{border:1px solid var(--lv-border-default);border-radius:12px;background:var(--lv-surface-panel);overflow:hidden}
.ic-filterbar{display:flex;flex-wrap:wrap;gap:10px;padding:15px;background:var(--lv-surface-muted)}.ic-filterbar label{display:flex;flex-direction:column;gap:5px;color:var(--lv-text-muted);font-size:10px;font-weight:800;flex:1;min-width:130px}
.ic-filterbar input,.ic-filterbar select{width:100%;min-height:38px;border:1px solid var(--lv-border-default);border-radius:8px;background:var(--lv-surface-input);color:var(--lv-text-primary);padding:8px;font-size:12px}
.ic-filterbar label:first-child{flex:2;min-width:200px}.ic-filterbar .ic-check{flex-direction:row;align-items:end;gap:9px;white-space:nowrap;padding-bottom:10px}.ic-filterbar .ic-check input{width:16px;min-height:16px;accent-color:var(--lv-brand-primary)}
.ic-filter-summary{padding:12px 15px;border-top:1px solid var(--lv-border-subtle);font-size:11px;color:var(--lv-text-muted)}.ic-filter-summary strong{color:var(--lv-text-primary)}.ic-filter-summary span{display:block;margin-top:5px}
.ic-table{overflow:auto}.ic-table table{border-collapse:collapse;width:100%;min-width:780px}.ic-table th,.ic-table td{font-size:11px;text-align:left;padding:12px 10px;border-top:1px solid var(--lv-border-subtle);vertical-align:top}.ic-table th{color:var(--lv-text-muted);font-weight:900;white-space:nowrap}.ic-table td strong{font-size:11px}.ic-table td small{display:block;margin-top:5px;color:var(--lv-text-muted);font-size:10px}.ic-table td.ic-due{color:var(--lv-warning);font-weight:900}.ic-table td.ic-paid{color:var(--lv-success);font-weight:900}
.ic-status{display:inline-block;padding:5px 7px;border:1px solid var(--lv-border-default);border-radius:6px;white-space:nowrap;font-weight:800}.ic-status.is-paid{color:var(--lv-success)}.ic-status.is-partial,.ic-status.is-review{color:var(--lv-warning)}.ic-status.is-issued{color:var(--lv-brand-text)}
.ic-row-actions{display:flex;flex-wrap:wrap;gap:5px;max-width:270px}.ic-row-actions a,.ic-row-actions button{font-size:10px;padding:6px 8px}.ic-row-actions button{color:var(--lv-brand-text)}
.ic-register-title{font-size:18px;margin:18px}.ic-register-title small,.ic-relief{font-size:12px;font-weight:400;color:var(--lv-text-muted)}.ic-register-title small{margin-left:10px}
.ic-panel{overflow:visible}.ic-project{margin:12px;border:1px solid var(--lv-border-default);border-radius:10px}.ic-project-head,.ic-project-actions,.ic-expand{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.ic-project-head{justify-content:space-between;padding:12px}.ic-expand{font:inherit;font-weight:700;color:inherit;background:transparent;border:0;cursor:pointer;text-align:left}.ic-expand span:last-child{font-weight:500}.ic-project-actions{font-size:13px}.ic-project-actions .ic-due-action{border:0;cursor:pointer;background:var(--lv-brand-primary);color:#fff;padding:9px 12px;border-radius:7px;text-decoration:none;font-weight:700}.ic-project .ic-tool-list{background:var(--lv-surface-panel);box-shadow:0 4px 16px #0002}.ic-project .ic-tool-list a,.ic-project .ic-tool-list button{color:var(--lv-text-primary);font-size:12px;padding:7px}.ic-relief{margin:12px}
.ic-empty{text-align:center;padding:30px!important;color:var(--lv-text-muted)}.ic-page{display:flex;align-items:center;justify-content:center;gap:12px;padding:14px}.ic-page button,.ic-history button{padding:6px 9px;border:1px solid var(--lv-border-default);border-radius:6px;color:inherit;background:var(--lv-surface-panel)}.ic-history{max-width:280px}.ic-history div{padding:8px 0;border-top:1px solid var(--lv-border-subtle);overflow-wrap:anywhere}.ic-history p{margin:3px 0}
.ic-footer{padding:14px;font-size:11px;color:var(--lv-text-muted);line-height:1.55}.ic-footer span{display:block;margin-top:5px}
.ic-error,.ic-notice{border:1px solid var(--lv-border-default);border-radius:9px;padding:12px;font-size:12px;background:var(--lv-surface-muted)}.ic-error{color:var(--lv-danger,#c64747)}
.ic-bill-types{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:0 12px 12px}
.ic-bill-types>a,.ic-bill-types>span{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px;min-height:44px;padding:10px 12px;font-size:13px;font-weight:700;border:1px solid var(--lv-border-default);border-radius:8px}
.ic .ic-bill-types>a{color:var(--lv-brand-text);text-decoration:none;background:var(--lv-surface-panel)}
.ic-bill-types>a:is(:hover,:focus-visible){border-color:currentColor;text-decoration:underline}
.ic-bill-types>span{color:var(--lv-text-muted);border-style:dashed}
.ic-bill-types small{font-weight:400;font-size:11px}
@media(max-width:760px){.ic-bill-types{grid-template-columns:1fr}}
@media(max-width:1000px){.ic-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.ic-head{align-items:start;flex-direction:column}}
@media(max-width:650px){
.ic-project-head,.ic-project-actions{gap:8px}.ic-project-actions{width:100%;justify-content:space-between}.ic-table table{min-width:0}.ic-project .ic-table thead{display:none}.ic-project .ic-table tbody,.ic-project .ic-table tr{display:block}.ic-project .ic-table tr{padding:8px 12px;border-top:1px solid var(--lv-border-default)}.ic-project .ic-table td{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px;border:0;padding:4px 0}.ic-project .ic-table td::before{content:attr(data-mobile-label);font-weight:700;color:var(--lv-text-muted)}.ic-project .ic-table td small{width:100%;text-align:right}
}
@media(max-width:600px){.ic-stats{grid-template-columns:1fr}.ic-head-actions{width:100%}.ic-head-actions>*{flex:1;text-align:center}}
`;
