"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { landViewApi, type BillingBookData } from "@/lib/api";
import type { ProjectStatementV43 } from "@/lib/project-statement-v43";
import {
  BILL_CATEGORIES,
  BILL_SERVICE_CATALOG,
  type BillCategory,
  type BillEntryMode,
  normalizedBillPricing,
  numberValue,
  serviceDefinition,
} from "@/lib/billing-entry";

type BillState = "Draft" | "Issued";
type ProjectRow = Record<string, unknown>;
type ServiceLine = {
  id: string;
  category: BillCategory;
  service: string;
  entryMode: BillEntryMode;
  quantity: string;
  unitPrice: string;
  amount: string;
  discount: string;
};
type ApiEnvelope = { success?: boolean; error?: string; message?: string; data?: unknown };

function text(value: unknown) { return String(value ?? "").trim(); }
function field(record: ProjectRow, keys: string[]) {
  for (const key of keys) {
    const current = record[key];
    if (current !== undefined && current !== null && String(current).trim() !== "") return current;
  }
  return "";
}
function normalizeProjectId(value: unknown) {
  const raw = text(value).toUpperCase();
  const match = raw.match(/^(?:LV[\s_-]*)?0*(\d+)$/i);
  return match ? `LV-${String(Number(match[1])).padStart(3,"0")}` : raw;
}
function money(value: number) {
  return new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 0 }).format(value || 0);
}
function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function freshLines(): ServiceLine[] {
  return BILL_SERVICE_CATALOG.map((item, index) => ({
    id: `default-${index}`,
    category: item.category,
    service: item.service,
    entryMode: item.defaultMode,
    quantity: "1",
    unitPrice: "",
    amount: "",
    discount: "",
  }));
}
function pricingFor(line: ServiceLine) {
  return normalizedBillPricing({ mode: line.entryMode, quantity: line.quantity, unitPrice: line.unitPrice, amount: line.amount });
}
async function writeFullBillBatch(payload: Record<string, unknown>) {
  const response = await fetch("/api/billing/batch", {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store",
    body: JSON.stringify(payload),
  });
  const json = await response.json().catch(() => null) as ApiEnvelope | null;
  if (!response.ok || !json?.success) throw new Error(json?.error || json?.message || "Could not save the full bill batch.");
  return json.data as { count: number; recovered: boolean; billCodes: string[] };
}
async function batchFingerprint(payload: Record<string, unknown>) {
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function loadScopedBillSnapshot(code: string): Promise<ProjectStatementV43> {
  const response = await fetch("/api/billing/project-statement?projectId="+encodeURIComponent(code), {credentials:"same-origin",cache:"no-store"});
  const json = await response.json().catch(()=>null);
  if (!response.ok || !json?.success || json.data?.project?.code !== code) throw new Error(json?.error || "Could not verify project billing.");
  return json.data;
}

export default function DirectFullBillWorkspace({ fixedProjectId, onBusyChange }: { fixedProjectId?: string; onBusyChange?: (busy: boolean) => void } = {}) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [book, setBook] = useState<BillingBookData | null>(null);
  const [scopedSnapshot,setScopedSnapshot] = useState<ProjectStatementV43|null>(null);
  const [projectId, setProjectId] = useState(fixedProjectId || "");
  const [billDate, setBillDate] = useState(today());
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<ServiceLine[]>(freshLines);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  useEffect(() => { onBusyChange?.(saving); }, [saving, onBusyChange]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [savedProjectId, setSavedProjectId] = useState("");
  const [savedState, setSavedState] = useState<BillState | "">("");
  const pendingBatch = useRef<{ id: string; fingerprint: string } | null>(null);
  const [pendingWarning, setPendingWarning] = useState(false);
  function clearPendingBatch() {
    pendingBatch.current = null;
    setPendingWarning(false);
    try { window.sessionStorage.removeItem("lv-billing-full-batch-v4"); } catch { /* Browser storage disabled. */ }
  }
  function startNewBatchAfterReview() {
    if (!window.confirm("Only start a new submission after checking the project's Bill Manager for an earlier saved bill. Continue?")) return;
    clearPendingBatch();
    setError("");
  }

  useEffect(() => {
    let cancelled = false;
    const queryId = normalizeProjectId(fixedProjectId || new URLSearchParams(window.location.search).get("fileId") || "");
    if (queryId) setProjectId(queryId);
    try {
      const stored = window.sessionStorage.getItem("lv-billing-full-batch-v4");
      const previous = stored ? JSON.parse(stored) : null;
      if (previous && typeof previous.id === "string" && typeof previous.fingerprint === "string" && previous.createdAt > Date.now() - 86400000) {
        pendingBatch.current = { id: previous.id, fingerprint: previous.fingerprint };
        window.setTimeout(() => setPendingWarning(true), 0);
      }
    } catch { /* Browser storage disabled. */ }
    if (fixedProjectId) {
      setScopedSnapshot(null);
      loadScopedBillSnapshot(queryId).then(snapshot => { if (!cancelled) setScopedSnapshot(snapshot); })
        .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Could not load the selected project."); })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }
    Promise.all([landViewApi.getProjects(), landViewApi.getBillingBook()])
      .then(([projectRows, billingBook]) => {
        if (cancelled) return;
        setProjects(projectRows || []);
        setBook(billingBook);
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Could not load projects and billing history."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fixedProjectId]);

  const projectOptions = useMemo(() => projects.map((project) => {
    const id = normalizeProjectId(field(project, ["Project_ID", "Project ID", "ProjectId"]));
    const clientName = text(field(project, ["Client_Name", "Client Name", "Client"]));
    const projectName = text(field(project, ["Project_Name", "Project Name", "Name"]));
    const phone = text(field(project, ["Phone_Number", "Phone Number", "Phone", "Client_Phone", "Client Phone"]));
    const address = text(field(project, ["Address", "Project_Address", "Project Address", "Client_Address", "Client Address", "Location"]));
    const status = text(field(project, ["Status", "Project_Status", "Project Status", "Stage", "Project_Stage", "Project Stage"]));
    return { id, clientName, projectName, phone, address, status };
  }).filter((project) => project.id).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })), [projects]);

  const selectedProject = useMemo(() => fixedProjectId ? scopedSnapshot && scopedSnapshot.project.code === fixedProjectId ? { id:scopedSnapshot.project.code, clientName:scopedSnapshot.project.client, projectName:scopedSnapshot.project.name, phone:"", address:scopedSnapshot.project.location, status:"" } : undefined : projectOptions.find((project) => project.id === normalizeProjectId(projectId)), [projectOptions, projectId, fixedProjectId, scopedSnapshot]);
  const existing = useMemo(() => (book?.projects || []).find((project) => normalizeProjectId(project.projectId) === normalizeProjectId(projectId)), [book, projectId]);
  const activeLines = useMemo(() => lines.filter((line) => pricingFor(line).gross > 0), [lines]);
  const grossTotal = useMemo(() => activeLines.reduce((sum, line) => sum + pricingFor(line).gross, 0), [activeLines]);
  const discountTotal = useMemo(() => activeLines.reduce((sum, line) => sum + Math.max(0, numberValue(line.discount)), 0), [activeLines]);
  const netTotal = Math.max(0, grossTotal - discountTotal);
  const existingBilled = scopedSnapshot?.totals.billedNetAfterAdjustments ?? numberValue(existing?.billed);
  const existingPaid = scopedSnapshot?.totals.receivedPayments ?? numberValue(existing?.paid);
  const projectedDue = Math.max(0, existingBilled + netTotal - existingPaid);

  function updateLine(id: string, patch: Partial<ServiceLine>) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line));
  }
  function updateService(id: string, value: string) {
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      const definition = serviceDefinition(value);
      return definition ? { ...line, service: value, category: definition.category, entryMode: definition.defaultMode } : { ...line, service: value };
    }));
  }
  function updateCategory(id: string, category: BillCategory) {
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      if (serviceDefinition(line.service)) return line;
      return { ...line, category, entryMode: category === "Other Services Bill" && !line.amount && !line.unitPrice ? "quantity_rate" : line.entryMode };
    }));
  }
  function addCustomLine() {
    setLines((current) => [...current, {
      id: `custom-${crypto.randomUUID()}`,
      category: "Engineering Bill",
      service: "",
      entryMode: "flat_amount",
      quantity: "1",
      unitPrice: "",
      amount: "",
      discount: "",
    }]);
  }
  function deleteLine(id: string) { setLines((current) => current.filter((line) => line.id !== id)); }
  function restoreStandardServices() { setLines(freshLines()); setError(""); }
  async function createFullBill(status: BillState) {
    if (submitting.current || saving) return;
    const normalizedId = normalizeProjectId(projectId);
    if (fixedProjectId && normalizedId !== fixedProjectId) { setError("Project selection changed. Reopen the billing workspace."); return; }
    if (!normalizedId || !selectedProject) { setError("Choose a valid existing LAND VIEW File ID / project first."); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(billDate)) { setError("Choose a valid bill date."); return; }
    if (!activeLines.length) { setError("Enter a rate/quantity or flat amount for at least one service."); return; }
    for (const line of activeLines) {
      if (!line.service.trim()) { setError("Every billed line needs a service / description."); return; }
      const pricing = pricingFor(line);
      const discount = numberValue(line.discount);
      if (line.entryMode === "quantity_rate" && !(numberValue(line.quantity) > 0)) { setError(`Quantity for ${line.service} must be greater than zero.`); return; }
      if (line.entryMode === "quantity_rate" && !(numberValue(line.unitPrice) > 0)) { setError(`Enter a valid unit rate for ${line.service}.`); return; }
      if (!(pricing.gross > 0)) { setError(`Enter a valid amount for ${line.service || "the service"}.`); return; }
      if (discount < 0 || discount > pricing.gross) { setError(`Discount for ${line.service} must be between zero and the gross amount.`); return; }
    }

    submitting.current = true;
    setSaving(true); setError(""); setMessage(""); setSavedProjectId(""); setSavedState("");
    try {
      const payload = {
        projectId: normalizedId, billDate, status, notes: notes.trim(),
        lines: activeLines.map((line) => {
          const pricing = pricingFor(line);
          return {
            category: line.category, service: line.service.trim(), quantity: pricing.quantity,
            unitPrice: pricing.unitPrice, amount: pricing.gross, discount: numberValue(line.discount),
          };
        }),
      };
      const fingerprint = await batchFingerprint(payload);
      const previous = pendingBatch.current;
      if (previous && previous.fingerprint !== fingerprint) {
        throw new Error("An earlier full-bill request is unresolved. Check Bill Manager before changing or resubmitting the batch.");
      }
      const batchId = previous?.id || crypto.randomUUID();
      if (!previous) {
        pendingBatch.current = { id: batchId, fingerprint };
        setPendingWarning(true);
        try { window.sessionStorage.setItem("lv-billing-full-batch-v4", JSON.stringify({ id: batchId, fingerprint, createdAt: Date.now() })); }
        catch { /* The in-memory batch ID is still retained. */ }
      }
      const result = await writeFullBillBatch({ ...payload, batchId });
      clearPendingBatch();
      setSavedProjectId(normalizedId);
      setSavedState(status);
      setMessage(result.recovered
        ? `Existing full-bill submission was verified: ${result.count} service rows. No duplicate bill was created.`
        : `Full bill saved atomically: ${result.count} service rows ${status === "Draft" ? "drafted" : "issued"}. All rows succeeded in one transaction.`);
      if (fixedProjectId) {
        const updated = await loadScopedBillSnapshot(fixedProjectId).catch(() => null);
        setScopedSnapshot(updated);
        if (!updated) setError("Bill saved, but the refreshed balance could not be verified. Return to project billing and reopen the form.");
      } else {
        const updatedBook = await landViewApi.getBillingBook().catch(() => null);
        if (updatedBook) setBook(updatedBook);
      }
      setLines(freshLines()); setNotes("");
    } catch (err) {
      setError(`${err instanceof Error ? err.message : "Could not save the full bill."} Check the project Bill Manager; use the same unchanged batch to safely retry.`);
    } finally { submitting.current = false; setSaving(false); }
  }

  return <div className="direct-bill-page">
    <style>{`
      .direct-bill-page{color:var(--theme-ink-_e8edf1,#e8edf1);line-height:1.45}.db-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:18px}.db-head small{display:block;color:#ef6c66;font-weight:900;letter-spacing:.11em}.db-head h1{margin:5px 0 0;font-size:32px;color:var(--theme-ink-_f8fafc,#f8fafc)}.db-actions,.db-row-actions{display:flex;gap:8px;flex-wrap:wrap}.db-btn{border:1px solid var(--theme-line-_3b454e,#3b454e);background:var(--theme-bg-_151d24,#151d24);color:var(--theme-ink-_edf1f4,#edf1f4);padding:10px 13px;border-radius:8px;font-weight:850;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;min-height:40px}.db-btn.primary{background:var(--lv-brand-primary);border-color:var(--lv-brand-primary);color:#fff;-webkit-text-fill-color:#fff}.db-btn.draft{border-color:#8a7440;background:#292417;color:#f6dc9a}.db-btn:disabled{opacity:.55;cursor:not-allowed}.db-note{padding:11px 13px;border:1px solid var(--theme-line-_31513d,#31513d);background:var(--theme-bg-_18281f,#18281f);color:var(--theme-ink-_a9deb8,#a9deb8);border-radius:8px;margin-bottom:14px}.db-note.error{border-color:#67352f;background:#34201e;color:#ffaaa3}.db-panel{border:1px solid var(--theme-line-_313b44,#313b44);border-radius:11px;background:var(--theme-bg-_11181e,#11181e);padding:16px;margin-bottom:14px}.db-panel h2{margin:0 0 12px;font-size:18px}.db-grid{display:grid;grid-template-columns:1fr 1fr;gap:11px}.db-field{display:grid;gap:6px}.db-field.full{grid-column:1/-1}.db-field label{font-size:10px;font-weight:900;color:var(--theme-ink-_aab5bd,#aab5bd);text-transform:uppercase;letter-spacing:.05em}.db-field input,.db-field select,.db-field textarea{min-height:42px;padding:9px 10px;border:1px solid var(--theme-line-_36414a,#36414a);border-radius:7px;background:var(--theme-bg-_0d141a,#0d141a);color:var(--theme-ink-_fff,#fff);color-scheme:dark}.db-field textarea{min-height:76px;resize:vertical}.db-project{grid-column:1/-1;display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:4px}.db-project div,.db-stat{border:1px solid var(--theme-line-_35414a,#35414a);border-radius:8px;background:var(--theme-bg-_0f171d,#0f171d);padding:10px}.db-project span,.db-stat span{display:block;color:var(--theme-ink-_8f9aa3,#8f9aa3);font-size:9px;text-transform:uppercase;letter-spacing:.05em}.db-project strong,.db-stat strong{display:block;margin-top:4px;font-size:12px;word-break:break-word}.db-discount-panel{display:flex;justify-content:space-between;align-items:end;gap:14px;padding:12px 13px;margin:0 0 12px;border:1px solid #6c5930;border-radius:9px;background:#211e15}.db-discount-copy strong{display:block;color:#f5d98c;font-size:12px}.db-discount-copy span{display:block;margin-top:4px;color:var(--theme-ink-_aab5bd,#aab5bd);font-size:10px}.db-discount-control{display:flex;gap:8px;align-items:end;min-width:320px}.db-discount-control label{display:grid;gap:5px;flex:1;font-size:9px;font-weight:900;text-transform:uppercase;color:#f5d98c}.db-discount-control input{min-height:40px;width:100%;padding:8px 10px;border:1px solid #746237;border-radius:7px;background:#11100c;color:#fff}.db-table{overflow:auto;border:1px solid var(--theme-line-_303b44,#303b44);border-radius:9px}.db-table table{width:100%;border-collapse:collapse;min-width:1320px}.db-table th,.db-table td{padding:8px;border-bottom:1px solid var(--theme-line-_28323a,#28323a);text-align:left;font-size:11px;vertical-align:middle}.db-table th{font-size:9px;text-transform:uppercase;color:var(--theme-ink-_8f9aa3,#8f9aa3);letter-spacing:.05em}.db-table input,.db-table select{width:100%;min-height:38px;padding:7px 8px;border:1px solid var(--theme-line-_36414a,#36414a);border-radius:6px;background:var(--theme-bg-_0d141a,#0d141a);color:var(--theme-ink-_fff,#fff);color-scheme:dark}.db-table input:disabled{opacity:.55}.db-service{min-width:220px}.db-mode{width:145px}.db-qty{width:85px}.db-money{width:125px}.db-gross{white-space:nowrap}.db-delete{border:1px solid #73363a;background:#351b1d;color:#ffaaa5;border-radius:7px;padding:8px 10px;font-weight:900;cursor:pointer;white-space:nowrap}.db-delete:disabled{opacity:.5;cursor:not-allowed}.db-bottom{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap}.db-summary{display:grid;grid-template-columns:repeat(5,minmax(120px,1fr));gap:8px;margin-top:14px}.db-stat strong{font-size:17px}.db-due strong{color:#ff9e97}.db-paid strong{color:#a9deb8}.db-submit{display:flex;justify-content:flex-end;gap:8px;margin-top:15px;flex-wrap:wrap}.db-help{font-size:11px;color:var(--theme-ink-_9da9b2,#9da9b2);margin:8px 0 0}@media(max-width:900px){.db-head{align-items:flex-start;flex-direction:column}.db-grid{grid-template-columns:1fr}.db-field.full{grid-column:auto}.db-project{grid-template-columns:1fr 1fr}.db-summary{grid-template-columns:1fr 1fr}.db-discount-panel{align-items:stretch;flex-direction:column}.db-discount-control{min-width:0;width:100%}}@media(max-width:600px){.db-project,.db-summary{grid-template-columns:1fr}.db-actions{width:100%}.db-actions .db-btn{flex:1}.db-submit{flex-direction:column}.db-submit .db-btn{width:100%}.db-discount-control{flex-direction:column;align-items:stretch}.db-discount-control .db-btn{width:100%}}
    `}</style>

    {pendingWarning && <section className="db-note" role="status" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <span>A full-bill submission needs confirmation. Check Bill Manager before starting a different batch.</span>
      <button type="button" className="db-btn" onClick={startNewBatchAfterReview} disabled={saving}>Start different batch after review</button>
    </section>}
    <header className="db-head">
      <div><small>LAND VIEW / CLIENT BILLING</small><h1>Create Bill</h1><p className="db-help">Save every service row together in one atomic database transaction. A failed insert rolls back all rows; repeated submissions reuse a unique batch ID.</p></div>
{!fixedProjectId && <div className="db-actions"><Link className="db-btn" href="/admin/billing">← Billing Home</Link>{savedProjectId && <Link className="db-btn primary" href={savedState === "Draft" ? `/admin/finance/full-bill-editor?fileId=${encodeURIComponent(savedProjectId)}` : `/admin/finance/invoices?fileId=${encodeURIComponent(savedProjectId)}`}>{savedState === "Draft" ? "Review draft" : "Open invoice"}</Link>}</div>}
    </header>

    <div className="db-note"><strong>One pricing model everywhere.</strong> Every service can be entered as Quantity × Rate or Flat Amount. Other Services default to Quantity × Rate, so Soil Test, Survey, Municipality work and similar items can carry proper quantities.</div>
    {error && <div className="db-note error">{error}</div>}
    {message && <div className="db-note">{message}</div>}

    <section className="db-panel">
      <h2>Client / Project</h2>
      <div className="db-grid">
        <div className="db-field full"><label>File ID / Project</label><input list="direct-bill-project-list" value={projectId} disabled={!!fixedProjectId || loading || saving} onChange={(event) => { setProjectId(event.target.value); setSavedProjectId(""); setSavedState(""); }} onBlur={() => setProjectId(normalizeProjectId(projectId))} placeholder={loading ? "Loading projects…" : "e.g. LV-199"}/><datalist id="direct-bill-project-list">{projectOptions.map((project) => <option key={project.id} value={project.id}>{project.clientName || project.projectName || project.id}</option>)}</datalist></div>
        {selectedProject ? <div className="db-project"><div><span>Client</span><strong>{selectedProject.clientName || "—"}</strong></div><div><span>Project</span><strong>{selectedProject.projectName || "—"}</strong></div><div><span>Phone</span><strong>{selectedProject.phone || "—"}</strong></div><div><span>Status / Stage</span><strong>{selectedProject.status || "—"}</strong></div><div style={{gridColumn:"1/-1"}}><span>Address</span><strong>{selectedProject.address || "—"}</strong></div></div> : projectId && !loading ? <div className="db-note error" style={{gridColumn:"1/-1",margin:0}}>No existing project matches {normalizeProjectId(projectId)}.</div> : null}
        <div className="db-field"><label>Bill date</label><input type="date" value={billDate} disabled={saving} onChange={(event) => setBillDate(event.target.value)}/></div>
        <div className="db-field"><label>Billing type</label><input value="Full Bill · Direct Billing" disabled/></div>
        <div className="db-field full"><label>Invoice / internal note</label><textarea value={notes} disabled={saving} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note for this full bill"/></div>
      </div>
    </section>

    <section className="db-panel">
      <h2>Complete Service Billing</h2>
      <div className="db-table lvb5-edit-table"><table><thead><tr><th>Category</th><th>Service / Description</th><th>Entry Type</th><th>Qty</th><th>Rate / Flat BDT</th><th>Gross</th><th>Service discount (৳)</th><th>Net</th><th>Action</th></tr></thead><tbody>{lines.map((line) => {
        const pricing = pricingFor(line);
        const discount = Math.max(0, numberValue(line.discount));
        return <tr key={line.id}>
          <td data-label="Category"><select value={line.category} disabled={saving || Boolean(serviceDefinition(line.service))} onChange={(event) => updateCategory(line.id, event.target.value as BillCategory)}>{BILL_CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></td>
          <td data-label="Service / description" className="db-service"><input list="direct-full-service-list" value={line.service} disabled={saving} onChange={(event) => updateService(line.id, event.target.value)}/></td>
          <td data-label="Entry type" className="db-mode"><select value={line.entryMode} disabled={saving} onChange={(event) => updateLine(line.id, { entryMode: event.target.value as BillEntryMode })}><option value="quantity_rate">Qty × Rate</option><option value="flat_amount">Flat Amount</option></select></td>
          <td data-label="Quantity" className="db-qty"><input inputMode="decimal" value={line.entryMode === "quantity_rate" ? line.quantity : "1"} disabled={saving || line.entryMode === "flat_amount"} onChange={(event) => updateLine(line.id, { quantity: event.target.value })} placeholder="1"/></td>
          <td data-label="Rate / flat amount" className="db-money"><input inputMode="decimal" value={line.entryMode === "quantity_rate" ? line.unitPrice : line.amount} disabled={saving} onChange={(event) => updateLine(line.id, line.entryMode === "quantity_rate" ? { unitPrice: event.target.value } : { amount: event.target.value })} placeholder="0"/></td>
          <td data-label="Gross" className="db-gross"><strong>{money(pricing.gross)}</strong></td>
          <td data-label="Service discount" className="db-money"><input aria-label={`Discount for ${line.service}`} inputMode="decimal" value={line.discount} disabled={saving} onChange={(event) => updateLine(line.id, { discount: event.target.value })} placeholder="0"/></td>
          <td data-label="Net" className="db-gross"><strong>{money(Math.max(0, pricing.gross - discount))}</strong></td>
          <td data-label="Action"><button type="button" className="db-delete" data-lv-button="danger" disabled={saving} onClick={() => deleteLine(line.id)}>Delete</button></td>
        </tr>;
      })}</tbody></table></div>
      <datalist id="direct-full-service-list">{BILL_SERVICE_CATALOG.map((item) => <option key={item.service} value={item.service}/>)}</datalist>
      {lines.length === 0 && <div className="db-note" style={{marginTop:12}}>No service rows remain. Restore the standard services or add a custom service.</div>}
      <div className="db-bottom"><div className="db-row-actions"><button type="button" className="db-btn" disabled={saving} onClick={addCustomLine}>+ Custom service</button><button type="button" className="db-btn" disabled={saving} onClick={restoreStandardServices}>Restore standard services</button></div><span className="db-help">Only rows with a computed gross greater than zero are saved. Quantity and Unit Rate are stored with each bill.</span></div>

      <div className="db-summary">
        <div className="db-stat"><span>Already billed</span><strong>{money(existingBilled)}</strong></div>
        <div className="db-stat db-paid"><span>Payments received</span><strong>{money(existingPaid)}</strong></div>
        <div className="db-stat"><span>This full bill</span><strong>{money(netTotal)}</strong></div>
        <div className="db-stat"><span>Gross / Discount</span><strong>{money(grossTotal)} / {money(discountTotal)}</strong></div>
{!fixedProjectId && <div className="db-stat db-due"><span>Estimated due (before offsets)</span><strong>{money(projectedDue)}</strong></div>}
      </div>
      <p className="db-help">{!fixedProjectId && "Estimated due excludes project-level offsets. "}Save a draft to review service amounts and discounts before issuing.</p>
      <div className="db-submit">{!fixedProjectId && <Link className="db-btn" href="/admin/finance">Cancel</Link>}<button type="button" className="db-btn draft" data-lv-button="warning" disabled={saving || loading || !selectedProject} onClick={() => void createFullBill("Draft")}>{saving ? "Saving…" : `Save as Draft${activeLines.length ? ` · ${activeLines.length} item${activeLines.length === 1 ? "" : "s"}` : ""}`}</button><button type="button" className="db-btn primary" disabled={saving || loading || !selectedProject} onClick={() => void createFullBill("Issued")}>{saving ? "Issuing…" : `Issue Now${activeLines.length ? ` · ${activeLines.length} item${activeLines.length === 1 ? "" : "s"}` : ""}`}</button></div>
    </section>
  </div>;
}