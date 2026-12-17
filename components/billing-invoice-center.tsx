"use client";

import {billCategories} from "@/lib/bill-categories";
import { invoiceUnitPricing } from "@/lib/invoice-unit-pricing";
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

function csvCell(value: unknown) {
  const raw = String(value ?? "");
  // Prevent Excel/Sheets from evaluating potentially untrusted CSV formulas.
  const safe = /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}
function csvExport(rows: InvoiceRow[]) {
  const headers = ["Project", "Client", "Invoice", "Bill", "Service", "Category", "Issued", "Due date", "Status", "Net amount (BDT)", "Allocated (BDT)", "Invoice balance before project relief (BDT)", "Project collectible due (BDT)"];
  const lines = [headers, ...rows.map((r) => [r.projectCode, r.clientName, r.invoiceCode, r.billCode, r.service, r.category, r.issueDate, r.dueDate, statusNames[r.status], r.amount, r.allocated, r.invoiceUnallocatedBalance, r.projectCollectibleDue])];
  const blob = new Blob(["\uFEFF", lines.map((line) => line.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "LAND-VIEW-invoices-" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
  URL.revokeObjectURL(url);
}

type Preview = {editable?:boolean;scoped?:boolean;receipts?:{receiptId:string;receiptCode:string;paymentDate:string;projectCode:string;amount:number}[];live?:boolean;documents?:boolean;report:InvoiceCenterReport;loading:boolean;onRefresh:()=>void};
export default function InvoiceCenterPage({preview}:{preview?:Preview}={}) {
  return <Suspense fallback={<p role="status">Loading Invoice Center…</p>}><InvoiceCenter preview={preview}/></Suspense>;
}

function InvoiceCenter({preview}:{preview?:Preview}) {
  const params=useSearchParams();
  const query = params.get("q") || "";
  const categoryLink=billCategories.find(c=>c.key===params.get("category"))?.key||"all";
  const [liveReport, setReport] = useState<InvoiceCenterReport | null>(null);
  const report=preview?.report??liveReport;
  const [liveLoading, setLoading] = useState(true);
  const loading=preview?.loading??liveLoading;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState(query);
  const [status, setStatus] = useState<Status | "all">("all");
  const [category, setCategory] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [onlyProjectDue, setOnlyProjectDue] = useState(false);
  const [sending, setSending] = useState("");
  const [notified, setNotified] = useState<string[]>([]);

  useEffect(() => {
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

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (report?.rows || []).filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (category !== "all" && row.category !== category) return false;
      if (onlyProjectDue && row.projectCollectibleDue <= 0.009) return false;
      if (fromDate && (!row.issueDate || row.issueDate.slice(0, 10) < fromDate)) return false;
      if (toDate && (!row.issueDate || row.issueDate.slice(0, 10) > toDate)) return false;
      return !q || [row.projectCode, row.projectName, row.clientName, row.invoiceCode, row.billCode, row.service, row.category].some((v) => v.toLowerCase().includes(q));
    });
  }, [report, search, status, category, onlyProjectDue, fromDate, toDate]);
  const categories = useMemo(() => [...new Set((report?.rows || []).map((row) => row.category))].sort(), [report]);
  const groups = useMemo(() => {
    const projects = new Map<string, InvoiceRow[]>();
    for (const row of visible) {
      const group = projects.get(row.projectCode);
      if (group) group.push(row);
      else projects.set(row.projectCode, [row]);
    }
    return [...projects.values()];
  }, [visible]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  function reload() { if(preview){preview.onRefresh();return;} setError(""); setNotice(""); setLoading(true); setRevision((v) => v + 1); }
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
            <button type="button" onClick={() => csvExport(visible)} disabled={!visible.length}>Export filtered CSV</button>
            <button type="button" onClick={reload} disabled={loading}>{loading ? "Refreshing…" : "Refresh register"}</button>
            {!preview&&<Link href="/admin/billing/service-payments">Record service payment</Link>}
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
    {report && <>

      {!report.complete && <p className="ic-error" role="alert">The finance data limit was reached; report totals may be incomplete. Do not use this export for reconciliation until pagination is available.</p>}
      <details className="ic-filters"><summary>{preview?.scoped?"All projects · Billing overview":"Billing overview"}</summary><section className="ic-stats" aria-label="Invoice overview">
        <div><span>Invoices</span><strong>{s?.invoiceCount || 0}</strong><small>{s?.counts.review || 0} historical reviews</small></div>
        <div><span>Invoice value</span><strong>{money(s?.invoiceValue || 0)}</strong><small>Active invoice lines</small></div>
        <div><span>Invoice allocations</span><strong>{money(s?.invoiceAllocated || 0)}</strong><small>Verified allocations</small></div>
        <div><span>Project collectible due</span><strong>{money(s?.collectibleDue || 0)}</strong><small>After project relief & advances</small></div>
        <div><span>Unallocated advances</span><strong>{money(s?.availableAdvances || 0)}</strong><small>Not new invoice debt</small></div>
      </section></details>
      <section className="ic-panel">
        <div className="ic-filterbar">
          <label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} type="search" placeholder="Project, client, invoice or service"/></label>
          <label>Status<select value={status} onChange={(e) => setStatus(e.target.value as Status | "all")}>
            <option value="all">All statuses</option><option value="issued">Issued</option><option value="partial">Partially paid</option><option value="paid">Paid</option><option value="review">Historical review</option>
          </select></label>
        </div>
        <details className="ic-filters">
          <summary>{category!=="all"?(billCategories.find(c=>c.key===category)?.label||category)+" · ":""}More filters{(category !== "all" || fromDate || toDate || onlyProjectDue) && " (active)"}</summary>
          <div className="ic-filterbar">
          <label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All categories</option>{categories.map((name) => <option key={name} value={name}>{billCategories.find(c=>c.key===name)?.label||name}</option>)}
          </select></label>
          <label>Issued from<input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)}/></label>
          <label>Issued to<input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)}/></label>
          <label className="ic-check"><input type="checkbox" checked={onlyProjectDue} onChange={(e) => setOnlyProjectDue(e.target.checked)}/> Project due only</label>
          </div>
        </details>
        <h2 className="ic-register-title">Project register <small>{groups.length} projects · {visible.length} invoices</small></h2>
        {groups.map((rows, index) => {
          const project = rows[0];
          const code = project.projectCode;
          const open = expanded[code] ?? (index === 0 || Boolean(search.trim()));
          const documents = "/admin/billing/invoices?fileId=" + encodeURIComponent(code);
          const projectRows=report.rows.filter(r=>r.projectCode===code);
          const receipts=preview?.live&&preview.documents?preview.receipts?.filter(r=>r.projectCode===code):undefined;
          const reminder = rows.find(row => row.reminderEligible);
          return <section className="ic-project" key={code}>
            <div className="ic-project-head">
              <button className="ic-expand" type="button" aria-expanded={open} onClick={() => setExpanded(previous => ({ ...previous, [code]: !open }))}>
                <span aria-hidden="true">{open ? "▾" : "▸"}</span> {code} <span>{project.clientName || project.projectName}</span>
              </button>
              <div className="ic-project-actions">
                <span>Project due <strong>{money(project.projectCollectibleDue)}</strong></span>
                {preview?.live&&preview.documents&&<><a target="_blank" rel="noopener noreferrer" href={"/api/d1/statement?project="+encodeURIComponent(code)}>Statement</a>{project.projectCollectibleDue>0.009&&<a className="ic-due-action" target="_blank" rel="noopener noreferrer" href={"/api/d1/statement?due=1&project="+encodeURIComponent(code)}>Generate Due Bill</a>}</>}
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
              {report.complete&&projectRows.length>0&&!projectRows.some(r=>r.status==="review")?<a className="ic-due-action" target="_blank" rel="noopener noreferrer" aria-label={code+" · Print all category invoices"} href={"/api/d1/statement?kind=all&project="+encodeURIComponent(code)}>Print All Invoices <span aria-hidden="true">↗</span></a>:<span aria-disabled="true">Print All Invoices<small>Review required</small></span>}
              {billCategories.map(({key,label})=>{
                const items=projectRows.filter(r=>r.category===key);
                const reason=!items.length?"No bills":items.some(r=>r.status==="review")?"Review required":"";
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
                <thead><tr><th>Invoice</th><th>Service</th><th>Billed</th><th>Discount</th><th>Paid</th><th>Invoice balance</th><th>Action</th></tr></thead>
                <tbody>{rows.map(row => <tr key={row.invoiceId}>
                  <td data-mobile-label="Invoice"><strong>{row.invoiceCode || row.billCode}</strong><small>{row.issueDate.slice(0, 10)} · {statusNames[row.status]}</small></td>
                  <td data-mobile-label="Service">{row.service || row.category}<small>{invoiceUnitPricing(row.rate, row.quantity)}</small></td>
                  <td data-mobile-label="Billed">{row.billed === null ? "Unavailable" : money(row.billed)}</td>
                  <td data-mobile-label="Discount">{row.discount === null ? "Unavailable" : row.discount ? money(row.discount) : "—"}</td>
                  <td data-mobile-label="Paid">{money(row.allocated)}</td>
                  <td data-mobile-label="Invoice balance">{money(row.invoiceUnallocatedBalance)}</td>
                  <td data-mobile-label="Action">{preview?(preview.live&&(!preview.documents||row.status==="review")?<span>{row.status==="review"?"Review required":"View only"}</span>:<a target="_blank" rel="noopener noreferrer" href={(preview.live?"/api/d1/document":"/api/cloudflare-auth-preview/official-document")+"?kind=invoice&id="+encodeURIComponent(row.invoiceId)}>{preview.live?"Open invoice":"Document preview"}</a>):row.printable ? <Link prefetch={false} href={documents + "#invoice=" + encodeURIComponent(row.invoiceCode) + "&bill=" + encodeURIComponent(row.billCode)}>Print Invoice</Link> : "Review bill link"}{preview?.live&&preview.editable&&row.status==="issued"&&row.billCode&&<Link className="ic-due-action" style={{display:"inline-block",marginTop:6}} href={"/admin/finance/full-bill-editor?fileId="+encodeURIComponent(row.projectCode)+"&billCode="+encodeURIComponent(row.billCode)}>Edit Bill</Link>}{preview?.live&&preview.editable&&row.status!=="issued"&&<small>Financial history protected</small>}</td>
                </tr>)}</tbody>
              </table></div>
              <p className="ic-relief">Advances applied {money(project.advancesApplied)} · Write-offs {money(project.writeoffTotal)}</p>
            </>}
          </section>;
        })}
        {!groups.length && <p className="ic-empty">No invoices match the selected filters.</p>}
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
.ic-panel{overflow:visible}.ic-project{margin:12px;border:1px solid var(--lv-border-default);border-radius:10px}.ic-project-head,.ic-project-actions,.ic-expand{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.ic-project-head{justify-content:space-between;padding:12px}.ic-expand{font:inherit;font-weight:700;color:inherit;background:transparent;border:0;cursor:pointer;text-align:left}.ic-expand span:last-child{font-weight:500}.ic-project-actions{font-size:13px}.ic-project-actions .ic-due-action{background:var(--lv-brand-primary);color:#fff;padding:9px 12px;border-radius:7px;text-decoration:none;font-weight:700}.ic-project .ic-tool-list{background:var(--lv-surface-panel);box-shadow:0 4px 16px #0002}.ic-project .ic-tool-list a,.ic-project .ic-tool-list button{color:var(--lv-text-primary);font-size:12px;padding:7px}.ic-relief{margin:12px}
.ic-empty{text-align:center;padding:30px!important;color:var(--lv-text-muted)}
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
