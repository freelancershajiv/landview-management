"use client";

import { officeAddress } from "@/lib/site-info";

import { documentA4Variables } from "@/lib/document-a4";
import DeveloperCreditLink from "@/components/developer-credit-link";

import Link from "next/link";
import EstimateRateTemplates from "@/components/estimate-rate-templates";
import { useEffect, useMemo, useState } from "react";
import { landViewApi, type FinanceSheetData } from "@/lib/api";
import { billingQrSvg } from "@/lib/billing-qr";
import { buildSheetInvoices, normalizeFileId } from "@/lib/sheet-invoices";
import { listProposals, type ProposalRecord } from "@/lib/proposal-api";
import styles from "@/app/admin/finance/invoices/invoice.module.css";

type AllowanceRow = { id: string; item: string; amount: number };
type ProjectOption = { id: string; name: string; type: string; floor: string };

const money = (value: number) => new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 0 }).format(Number(value) || 0);
const amount = (value: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 0 }).format(Number(value) || 0);
const qty = (value: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(Number(value) || 0);
const uid = () => `allow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const displayDate = (value: string) => {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value || "—" : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
};
const safeTitle = (value: string) => value.normalize("NFKD").replace(/[^A-Za-z0-9._ -]+/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "LAND-VIEW-Summary-Estimate";
const floorCount = (value: unknown) => {
  const match = String(value ?? "").match(/\d+/);
  const parsed = match ? Number(match[0]) : 0;
  return parsed > 0 ? parsed : 0;
};

const defaultAllowances: AllowanceRow[] = [
  { id: "preliminary", item: "Preliminary / Site Setup", amount: 0 },
  { id: "foundation", item: "Foundation / Soil Condition Adjustment", amount: 0 },
  { id: "mep", item: "Special MEP / Fire Safety Allowance", amount: 0 },
  { id: "external", item: "External Works", amount: 0 },
  { id: "other", item: "Other Provisional Sum", amount: 0 },
];

const fieldStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", border: "1px solid var(--theme-line-_394a55,#394a55)", borderRadius: 7,
  background: "var(--theme-bg-_0a1219,#0a1219)", color: "var(--theme-ink-_fff,#fff)", padding: "9px 10px", fontSize: 10,
};
const labelStyle: React.CSSProperties = { display: "block", marginBottom: 4, fontSize: 8, fontWeight: 900, letterSpacing: ".7px", color: "var(--theme-ink-_94a3ad,#94a3ad)", textTransform: "uppercase" };

export default function SummaryEstimateFinanceWorkspace() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [proposals, setProposals] = useState<ProposalRecord[]>([]);
  const [loadingSources, setLoadingSources] = useState(true);
  const [sourceError, setSourceError] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedProposal, setSelectedProposal] = useState("");

  const [estimateId, setEstimateId] = useState("EST-NEW");
  const [issueDate, setIssueDate] = useState(today());
  const [ownerName, setOwnerName] = useState("");
  const [contactNo, setContactNo] = useState("");
  const [referredBy, setReferredBy] = useState("");
  const [refContact, setRefContact] = useState("");
  const [address, setAddress] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [location, setLocation] = useState("");
  const [projectType, setProjectType] = useState("");
  const [floorStory, setFloorStory] = useState("");
  const [landArea, setLandArea] = useState("");
  const [status, setStatus] = useState("Draft");

  const [floorArea, setFloorArea] = useState(0);
  const [floors, setFloors] = useState(1);
  const [ratePerSft, setRatePerSft] = useState(0);
  const [allowances, setAllowances] = useState<AllowanceRow[]>(defaultAllowances);
  const [contingencyPct, setContingencyPct] = useState(0);

  const [verificationUrl, setVerificationUrl] = useState("");
  const [verificationKey, setVerificationKey] = useState("");
  const [verificationError, setVerificationError] = useState("");
  const [verificationBusy, setVerificationBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingSources(true); setSourceError("");
      try {
        const [fileList, proposalRows] = await Promise.all([landViewApi.getFinanceSheet("File List"), listProposals().catch(() => [] as ProposalRecord[])]);
        if (!active) return;
        const rows = (fileList.rows || []).map((row): ProjectOption | null => {
          const id = normalizeFileId(String(row[0] || ""));
          if (!id) return null;
          return { id: `LV-${id}`, name: String(row[1] || "").trim(), floor: String(row[4] || "").trim(), type: String(row[5] || "").trim() };
        }).filter((row): row is ProjectOption => Boolean(row)).sort((a,b) => Number(b.id.slice(3))-Number(a.id.slice(3)));
        setProjects(rows);
        setProposals((proposalRows || []).slice().sort((a,b) => String(b.Proposal_ID || "").localeCompare(String(a.Proposal_ID || ""), undefined, { numeric: true })));
      } catch (error) {
        if (active) setSourceError(error instanceof Error ? error.message : "Could not load project/proposal lists.");
      } finally { if (active) setLoadingSources(false); }
    }
    void load();
    return () => { active = false; };
  }, []);

  const totals = useMemo(() => {
    const totalArea = Math.max(0, floorArea) * Math.max(1, floors);
    const baseCost = totalArea * Math.max(0, ratePerSft);
    const allowanceTotal = allowances.reduce((sum,row) => sum + Math.max(0, Number(row.amount) || 0), 0);
    const subtotal = baseCost + allowanceTotal;
    const contingency = subtotal * Math.max(0, contingencyPct) / 100;
    return { totalArea, baseCost, allowanceTotal, subtotal, contingency, grand: subtotal + contingency };
  }, [floorArea, floors, ratePerSft, allowances, contingencyPct]);

  const verificationSnapshot = useMemo(() => ({
    estimateId: estimateId || "EST-NEW",
    issueDate,
    referenceId,
    ownerName,
    contactNo,
    projectTitle,
    location,
    projectType,
    floorStory: floorStory || `${floors} Floor${floors === 1 ? "" : "s"}`,
    landArea,
    status: status || "Draft",
    totalArea: totals.totalArea,
    ratePerSft,
    baseCost: totals.baseCost,
    allowanceTotal: totals.allowanceTotal,
    contingency: totals.contingency,
    grandTotal: totals.grand,
  }), [estimateId, issueDate, referenceId, ownerName, contactNo, projectTitle, location, projectType, floorStory, floors, landArea, status, totals, ratePerSft]);

  const snapshotKey = useMemo(() => JSON.stringify(verificationSnapshot), [verificationSnapshot]);

  useEffect(() => {
    if (verificationKey && verificationKey !== snapshotKey) {
      setVerificationUrl("");
      setVerificationKey("");
      setVerificationError("");
    }
  }, [snapshotKey, verificationKey]);

  const qrUrl = useMemo(() => {
    if (!verificationUrl) return "";
    try { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(billingQrSvg(verificationUrl))}`; }
    catch { return ""; }
  }, [verificationUrl]);

  async function chooseProject(value: string) {
    setSelectedProject(value); setSelectedProposal("");
    if (!value) return;
    const project = projects.find((row) => row.id === value);
    if (project) {
      setReferenceId(project.id); setEstimateId(`EST-${project.id}-01`); setOwnerName(project.name); setProjectTitle(project.name);
      setProjectType(project.type); setFloorStory(project.floor); setStatus("Project");
      const count = floorCount(project.floor); if (count) setFloors(count);
    }
    try {
      const id = normalizeFileId(value);
      if (!id) return;
      const response = await fetch(`/api/project-billing?fileId=${encodeURIComponent(`LV-${id}`)}`, { credentials: "same-origin", cache: "no-store" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success || !Array.isArray(json?.data?.sheets)) return;
      const billing = buildSheetInvoices(json.data.sheets as FinanceSheetData[], id);
      setOwnerName(billing.client.name || project?.name || ""); setContactNo(billing.client.phone || ""); setReferredBy(billing.client.referredBy || "");
      setRefContact(billing.client.refContact || ""); setAddress(billing.client.address || ""); setProjectType(billing.client.type || project?.type || "");
      setFloorStory(billing.client.floor || project?.floor || ""); setLandArea(billing.client.area || ""); setStatus(billing.client.status || "Project");
    } catch { /* File List identity is enough if billing details are unavailable. */ }
  }

  function chooseProposal(value: string) {
    setSelectedProposal(value); setSelectedProject("");
    if (!value) return;
    const p = proposals.find((row) => String(row.Proposal_ID || "") === value);
    if (!p) return;
    setReferenceId(String(p.Proposal_ID || "")); setEstimateId(`EST-${String(p.Proposal_ID || "NEW")}-01`); setOwnerName(p.Client_Name || "");
    setContactNo(p.Phone || ""); setReferredBy(p.Referred_By || ""); setRefContact(p.Ref_Contact || ""); setAddress(p.Address || "");
    setProjectTitle(p.Project_Title || p.Client_Name || ""); setLocation(p.Project_Location || ""); setProjectType(p.Project_Type || "");
    setFloorStory(p.Floors || ""); setLandArea(p.Plot_Area || ""); setStatus(p.Status || "Draft");
    const count = floorCount(p.Floors); if (count) setFloors(count);
  }

  function clearSource() {
    setSelectedProject(""); setSelectedProposal(""); setEstimateId("EST-NEW"); setOwnerName(""); setContactNo(""); setReferredBy("");
    setRefContact(""); setAddress(""); setReferenceId(""); setProjectTitle(""); setLocation(""); setProjectType(""); setFloorStory(""); setLandArea(""); setStatus("Draft");
  }

  async function ensureVerification() {
    if (verificationUrl && verificationKey === snapshotKey) return verificationUrl;
    setVerificationBusy(true); setVerificationError("");
    try {
      const response = await fetch("/api/estimate-verification", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot: verificationSnapshot }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success || !json?.url) throw new Error(String(json?.error || "Could not create estimate verification QR."));
      const url = String(json.url);
      setVerificationUrl(url);
      setVerificationKey(snapshotKey);
      return url;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create estimate verification QR.";
      setVerificationError(message);
      throw new Error(message);
    } finally { setVerificationBusy(false); }
  }

  async function printEstimate() {
    try { await ensureVerification(); }
    catch (error) {
      window.alert(error instanceof Error ? error.message : "Verification QR could not be created. The estimate was not printed.");
      return;
    }

    await new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
    const qrImage = document.querySelector<HTMLImageElement>("img[data-estimate-qr]");
    if (qrImage) {
      try { await qrImage.decode(); }
      catch {
        window.alert("The verification QR did not finish loading. Try Print / Save PDF again.");
        return;
      }
    }

    const previous = document.title;
    document.title = safeTitle(`${estimateId}-${ownerName || projectTitle || "Project"}-Summary-Estimate`);
    const restore = () => { document.title = previous; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore, { once: true });
    window.setTimeout(restore, 60000);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
  }

  const activeAllowances = allowances.filter((row) => row.item.trim() || row.amount > 0);
  const printedRows = [
    { description: "Base Construction Cost", rate: ratePerSft, quantity: totals.totalArea, unit: "sft", total: totals.baseCost },
    ...activeAllowances.map((row) => ({ description: row.item || "Allowance", rate: row.amount, quantity: 1, unit: "LS", total: row.amount })),
    ...(totals.contingency > 0 || contingencyPct > 0 ? [{ description: `Contingency (${qty(contingencyPct)}%)`, rate: totals.contingency, quantity: 1, unit: "LS", total: totals.contingency }] : []),
  ];

  return <div className={`${styles.workspace} summary-estimate-workspace`}>
    <style>{`
      .summary-estimate-workspace{padding-top:18px!important;max-width:1380px!important}
      .summary-estimate-workspace .${styles.header}{margin-bottom:16px!important}
      .summary-estimate-workspace .${styles.header} h1{font-size:32px!important}
      .summary-estimate-workspace .${styles.lookup}{padding:14px!important;margin-bottom:16px!important}
      .summary-estimate-workspace .${styles.projectCard}{margin-bottom:16px!important}
      .summary-estimate-workspace .${styles.projectCard}>div{padding:14px!important}
      .summary-estimate-workspace .${styles.projectCard} strong{font-size:17px!important}
      .summary-estimate-workspace .${styles.categoryGrid}{gap:14px!important}
      .summary-estimate-workspace .${styles.categoryHeader}{padding:15px 18px!important}
      .summary-estimate-workspace .${styles.categoryHeader} h2{font-size:19px!important}
      .summary-estimate-workspace .${styles.metrics}>div{padding:12px 18px!important}
      .summary-estimate-workspace .${styles.split}{padding:16px 18px!important}
      .summary-estimate-workspace .${styles.grandSummary}{margin-top:16px!important}
      .summary-estimate-workspace .${styles.grandSummary}>div{padding:15px 17px!important}
      @media print{
        .summary-estimate-compact{padding:7mm 9mm 7mm!important}
        .summary-estimate-compact .${styles.sheetHeader}{gap:3.5mm!important;padding-bottom:2mm!important;margin-bottom:2mm!important}
        .summary-estimate-compact .${styles.sheetBrandLogo}{width:10mm!important;height:10mm!important;flex:0 0 10mm!important}
        .summary-estimate-compact .${styles.sheetBrandWords}>strong{font-size:12.5pt!important}
        .summary-estimate-compact .${styles.sheetBrandWords} small,
        .summary-estimate-compact .${styles.sheetBrand}>em,
        .summary-estimate-compact .${styles.sheetTitle} small{font-size:7.5pt!important}
        .summary-estimate-compact .${styles.sheetTitle} b{font-size:9.5pt!important}
        .summary-estimate-compact .${styles.sheetTitle} strong,
        .summary-estimate-compact .${styles.sheetMain} h2{font-size:11pt!important}
        .summary-estimate-compact .${styles.sheetInfoRow} span,
        .summary-estimate-compact .${styles.sheetInfoRow} strong{font-size:8pt!important;min-height:6.3mm!important;padding:1mm 1.4mm!important}
        .summary-estimate-compact .${styles.sheetMain} th,
        .summary-estimate-compact .${styles.sheetMain} td{font-size:8pt!important;padding:1.4mm 1.5mm!important;line-height:1.08!important}
        .summary-estimate-compact .${styles.sheetSummary}>div{font-size:8pt!important;padding:1.6mm 2mm!important}
        .summary-estimate-compact .${styles.sheetSummary} h3{font-size:9pt!important;padding:1.7mm 2mm!important}
        .summary-estimate-compact .${styles.sheetFooter},
        .summary-estimate-compact .${styles.sheetFooter} *{font-size:7.5pt!important}
      }
    `}</style>

    <header className={styles.header}>
      <div><Link href="/admin/estimate">← Estimate Types</Link><span className={styles.eyebrow}>LAND VIEW / ESTIMATE & COSTING</span><h1>Summary Estimate</h1><p>Compact Finance Billing style estimate with permanent signed verification QR.</p></div>
      <button className={styles.printButton} type="button" onClick={() => void printEstimate()} disabled={verificationBusy}>{verificationBusy ? "Preparing QR…" : "Print / Save PDF"}</button>
    </header>

    <EstimateRateTemplates rates={{ ratePerSft, contingencyPct, allowances }} apply={(rates) => {
      setRatePerSft(rates.ratePerSft);
      setContingencyPct(rates.contingencyPct);
      setAllowances(rates.allowances);
    }} />
    <section className={styles.lookup}>
      <label>Estimate Source — optional</label>
      <select value={selectedProject} onChange={(e) => void chooseProject(e.target.value)} disabled={loadingSources} style={{...fieldStyle,width:310}}>
        <option value="">{loadingSources ? "Loading projects…" : "Select Project / File ID"}</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.name || "Unnamed"} · {p.type || "Project"}</option>)}
      </select>
      <select value={selectedProposal} onChange={(e) => chooseProposal(e.target.value)} disabled={loadingSources} style={{...fieldStyle,width:310}}>
        <option value="">{loadingSources ? "Loading proposals…" : "Select Proposal"}</option>
        {proposals.map((p) => <option key={String(p.Proposal_ID)} value={String(p.Proposal_ID || "")}>{p.Proposal_ID} · {p.Client_Name || "Unnamed"} · {p.Project_Title || p.Project_Type || "Proposal"}</option>)}
      </select>
      <button type="button" onClick={clearSource}>Clear / New Estimate</button>
      {selectedProject && <Link href={`/projectmanagement/expenses?projectId=${encodeURIComponent(selectedProject)}`}>View actual project expenses</Link>}
      <span style={{width:"100%",fontSize:10,color:sourceError?"var(--lv-danger)":"var(--lv-text-muted)"}}>{sourceError || "Choose either source, or leave both blank and enter a new estimate manually."}</span>
    </section>

    <section className={styles.projectCard}>
      <div><span>ESTIMATE ID</span><strong>{estimateId || "EST-NEW"}</strong><small>{displayDate(issueDate)}</small></div>
      <div><span>CLIENT</span><strong>{ownerName || "New / Unassigned"}</strong><small>{contactNo || "Manual estimate"}</small></div>
      <div><span>PROJECT TYPE</span><strong>{projectType || "—"}</strong><small>{floorStory || `${floors} Floor${floors===1?"":"s"}`}</small></div>
      <div className={styles.totalDueCard}><span>ESTIMATED COST (BDT)</span><strong>{amount(totals.grand)}</strong></div>
    </section>

    <section className={styles.categoryGrid}>
      <article className={styles.category}>
        <div className={styles.categoryHeader}><div><span>ESTIMATE INFORMATION</span><h2>Project / Client Details</h2></div><div className={styles.paidBadge}>{status || "Draft"}</div></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:10,padding:18}}>
          {[
            ["Estimate ID",estimateId,setEstimateId],["Issue Date",issueDate,setIssueDate],["Owner Name",ownerName,setOwnerName],["Contact No",contactNo,setContactNo],
            ["Referred By",referredBy,setReferredBy],["Ref. Contact",refContact,setRefContact],["Address",address,setAddress],["File / Proposal ID",referenceId,setReferenceId],
            ["Project / Title",projectTitle,setProjectTitle],["Location",location,setLocation],["Project Type",projectType,setProjectType],["Floor / Story",floorStory,setFloorStory],
            ["Land Area",landArea,setLandArea],["Status",status,setStatus],
          ].map(([label,value,setter],index) => <div key={String(label)}><label style={labelStyle}>{label as string}</label><input type={index===1?"date":"text"} value={value as string} onChange={(e)=> (setter as (v:string)=>void)(e.target.value)} style={fieldStyle}/></div>)}
        </div>
      </article>

      <article className={styles.category}>
        <div className={styles.categoryHeader}><div><span>SUMMARY COSTING</span><h2>Area × Rate + Allowances</h2></div></div>
        <div className={styles.metrics}>
          <div><span>TYPICAL FLOOR AREA</span><strong>{qty(floorArea)} sft</strong></div><div><span>NO. OF FLOORS</span><strong>{floors}</strong></div><div><span>RATE / SFT</span><strong>{money(ratePerSft)}</strong></div><div><span>TOTAL BUILT-UP AREA</span><strong>{qty(totals.totalArea)} sft</strong></div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:10,padding:"16px 18px"}}>
          <div><label style={labelStyle}>Typical Floor Area (sft)</label><input type="number" min={0} value={floorArea} onChange={(e)=>setFloorArea(Math.max(0,Number(e.target.value)||0))} style={fieldStyle}/></div>
          <div><label style={labelStyle}>No. of Floors</label><input type="number" min={1} value={floors} onChange={(e)=>setFloors(Math.max(1,Math.floor(Number(e.target.value)||1)))} style={fieldStyle}/></div>
          <div><label style={labelStyle}>Construction Rate (BDT / sft)</label><input type="number" min={0} value={ratePerSft} onChange={(e)=>setRatePerSft(Math.max(0,Number(e.target.value)||0))} style={fieldStyle}/></div>
          <div><label style={labelStyle}>Contingency (%)</label><input type="number" min={0} step="0.1" value={contingencyPct} onChange={(e)=>setContingencyPct(Math.max(0,Number(e.target.value)||0))} style={fieldStyle}/></div>
        </div>
        <div className={styles.split} style={{gridTemplateColumns:"1fr"}}>
          <section><h3>Project Allowances</h3><div className={styles.tableWrap}><table><thead><tr><th>SL.</th><th>Description</th><th>Amount (BDT)</th><th>Action</th></tr></thead><tbody>{allowances.map((row,index)=><tr key={row.id}><td>{index+1}</td><td><input value={row.item} onChange={(e)=>setAllowances((rows)=>rows.map((r)=>r.id===row.id?{...r,item:e.target.value}:r))} style={{...fieldStyle,padding:"6px 7px"}}/></td><td><input type="number" min={0} value={row.amount} onChange={(e)=>setAllowances((rows)=>rows.map((r)=>r.id===row.id?{...r,amount:Math.max(0,Number(e.target.value)||0)}:r))} style={{...fieldStyle,padding:"6px 7px",textAlign:"right"}}/></td><td><button className={styles.printButton} type="button" onClick={()=>setAllowances((rows)=>rows.filter((r)=>r.id!==row.id))} style={{padding:"6px 8px"}}>Remove</button></td></tr>)}</tbody></table></div><button className={styles.printButton} type="button" style={{marginTop:9,padding:"8px 11px"}} onClick={()=>setAllowances((rows)=>[...rows,{id:uid(),item:"Custom Allowance",amount:0}])}>+ Add Allowance</button></section>
        </div>
        <div className={styles.formula}><span>{money(totals.baseCost)} + {money(totals.allowanceTotal)} + {money(totals.contingency)}</span><strong>= {money(totals.grand)}</strong></div>
      </article>
    </section>

    <section className={styles.grandSummary}>
      <div><span>Base Construction</span><strong>{money(totals.baseCost)}</strong></div><div><span>Allowances</span><strong>{money(totals.allowanceTotal)}</strong></div><div><span>Contingency</span><strong>{money(totals.contingency)}</strong></div><div className={styles.grandDue}><span>Estimated Project Cost</span><strong>{money(totals.grand)}</strong></div>
    </section>

    <section className={styles.verificationBlock}>
      <div>
        <span className={styles.verificationLabel}>ESTIMATE QR</span>
        <strong>{verificationUrl ? "Issued estimate verification ready" : verificationBusy ? "Creating signed verification…" : "Create a permanent verification QR"}</strong>
        <p>{verificationError || (verificationUrl ? "This QR verifies the exact estimate values currently issued. Editing the estimate invalidates this preview until a new QR is generated." : "Generate the signed QR before printing so clients and third parties can verify this estimate later.")}</p>
        {verificationUrl && <a href={verificationUrl} target="_blank" rel="noreferrer">Open estimate verification ↗</a>}
        {!verificationUrl && <button className={styles.printButton} type="button" onClick={() => void ensureVerification()} disabled={verificationBusy}>{verificationBusy ? "Generating…" : "Generate Verification QR"}</button>}
      </div>
      {qrUrl && <img data-estimate-qr="true" className={styles.qrCode} src={qrUrl} loading="eager" alt={`Verification QR for ${estimateId}`} width={132} height={132}/>} 
    </section>

    <section className={styles.printSheets}>
      <article className={`${styles.printPage} summary-estimate-compact`} style={documentA4Variables}>
        <header className={styles.sheetHeader}>
          <div className={styles.sheetBrand}><div className={styles.sheetBrandLockup}><img className={styles.sheetBrandLogo} src="/land-view-logo.svg" alt="LAND VIEW logo"/><div className={styles.sheetBrandWords}><strong>LAND <span>VIEW</span></strong><small>ENGINEERS AND ARCHITECTS</small></div></div><em>Building a safer tomorrow</em></div>
          <div className={styles.sheetTitle}><small>Page 1 of 1</small><b>Summary Estimate</b><strong>{estimateId || "EST-NEW"}</strong></div>
          {qrUrl && <div className={styles.sheetHeaderQr}><img data-estimate-qr="true" className={styles.sheetHeaderQrImage} src={qrUrl} loading="eager" alt={`Verify ${estimateId}`} width={96} height={96}/><small>Scan to verify</small></div>}
        </header>

        <section className={styles.sheetInfoBoard}>
          <div className={styles.sheetInfoRow}><span>Estimate ID</span><strong>{estimateId || "—"}</strong><span>Issue Date</span><strong>{displayDate(issueDate)}</strong></div>
          <div className={styles.sheetInfoRow}><span>Owner Name</span><strong>{ownerName || "—"}</strong><span>File ID</span><strong>{referenceId || "—"}</strong></div>
          <div className={styles.sheetInfoRow}><span>Contact No</span><strong>{contactNo || "—"}</strong><span>Project Type</span><strong>{projectType || "—"}</strong></div>
          <div className={styles.sheetInfoRow}><span>Referred By</span><strong>{referredBy || "—"}</strong><span>Floor/Story</span><strong>{floorStory || `${floors} Floor${floors===1?"":"s"}`}</strong></div>
          <div className={styles.sheetInfoRow}><span>Ref. Contact</span><strong>{refContact || "—"}</strong><span>Land Area</span><strong>{landArea || "—"}</strong></div>
          <div className={styles.sheetInfoRow}><span>Address</span><strong>{address || location || "—"}</strong><span>Status</span><strong>{status || "Draft"}</strong></div>
        </section>

        <section className={styles.portraitSection}>
          <div className={styles.sheetMain}>
            <h2>SUMMARY <span>ESTIMATE</span></h2>
            <div className={styles.tableWrap}><table className={styles.billTable}><thead><tr><th>SL.</th><th>Description</th><th>Rate (BDT)</th><th>QTY</th><th>AMOUNT (BDT)</th></tr></thead><tbody>{printedRows.map((row,index)=><tr key={`${row.description}-${index}`}><td>{index+1}</td><td>{row.description}{row.unit?` · ${row.unit}`:""}</td><td>{amount(row.rate)}</td><td>{qty(row.quantity)}</td><td className={styles.moneyCell}>{amount(row.total)}</td></tr>)}</tbody></table></div>
            {projectTitle && <h2 className={styles.depositHeading}>PROJECT <span>REFERENCE</span></h2>}
            {projectTitle && <div className={styles.tableWrap}><table><tbody><tr><td style={{width:"30%",fontWeight:800}}>Project / Title</td><td>{projectTitle}</td></tr>{location&&<tr><td style={{fontWeight:800}}>Location</td><td>{location}</td></tr>}</tbody></table></div>}
          </div>
          <aside className={styles.sheetSummary}><h3>SUMMARY ESTIMATE</h3><div><span>Base Construction (BDT)</span><strong>{amount(totals.baseCost)}</strong></div><div><span>Allowances (BDT)</span><strong>{amount(totals.allowanceTotal)}</strong></div><div><span>Contingency (BDT)</span><strong>{amount(totals.contingency)}</strong></div><div className={styles.sheetGrandDue}><span>Grand Total (BDT)</span><strong>{amount(totals.grand)}</strong></div></aside>
        </section>

        <footer className={styles.sheetFooter}><strong>LAND VIEW</strong><span>Estimated Project Cost (BDT): {amount(totals.grand)} · <small style={{ display: "block", whiteSpace: "normal", lineHeight: 1.2 }}>{officeAddress}</small>+88 01902 500 400 · landviewcivil@gmail.com · www.landview.com.bd<small style={{display:"block",fontSize:"6pt"}}><DeveloperCreditLink showPrintUrl /></small></span></footer>
      </article>
    </section>
  </div>;
}
