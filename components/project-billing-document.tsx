"use client";

import { officeAddress } from "@/lib/site-info";

import { documentA4Variables } from "@/lib/document-a4";

import DeveloperCreditLink from "@/components/developer-credit-link";

import { useMemo } from "react";
import { billingQrSvg } from "@/lib/billing-qr";
import type { SheetInvoices } from "@/lib/sheet-invoices";
import styles from "@/app/admin/finance/invoices/invoice.module.css";
import { sortServicesByStandardOrder, standardServiceLabel } from "@/lib/service-order";

const money = (value: number) =>
  new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 0 }).format(Number(value || 0));

const amountText = (value: unknown) => {
  const normalized = String(value ?? "").trim().replace(/BDT|Tk\.?|৳|,/gi, "").replace(/\s/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed)
    ? new Intl.NumberFormat("en-BD", { maximumFractionDigits: 0 }).format(parsed)
    : "—";
};



function isEngineeringBill(category: SheetInvoices["invoices"][number]) {
  const name = String(category.name || "").trim().toLowerCase();
  if (name === "engineering") return true;
  if (["supervision", "others", "design books"].includes(name)) return false;
  const service = String(category.items?.[0]?.service || category.name || "").trim().toLowerCase();
  return /architectural|structural|3d\s*design|electrical|fire\s*safety|plumbing|plan\s*approval|estimate\s*&?\s*costing|re-?design/.test(service);
}

function billLineAmounts(item: SheetInvoices["invoices"][number]["items"][number]) {
  const amount = Math.max(0, Number(item.amount || 0));
  const explicitDiscount = Number(item.billDiscount);
  const explicitNet = Number(item.billNetAmount);
  const discount = Number.isFinite(explicitDiscount)
    ? Math.max(0, explicitDiscount)
    : Number.isFinite(explicitNet)
      ? Math.max(0, amount - explicitNet)
      : 0;
  const net = Number.isFinite(explicitNet)
    ? Math.max(0, explicitNet)
    : Math.max(0, amount - discount);
  return { amount, discount, net };
}

// Visibility only; retain stored billing values and all payment allocations.
export function hasInvoiceDiscount(category: SheetInvoices["invoices"][number]) {
  return Number(category.discount || 0) > 0.009 ||
    category.items.some((item) => billLineAmounts(item).discount > 0.009);
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function parseBillingDate(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) {
    const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const parsed = new Date(year, Number(match[2]) - 1, Number(match[1]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function paymentDateOnly(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return "—";
  const isoDate = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoDate) return isoDate[1];
  const displayDate = raw.match(/^(\d{1,2}[/.]\d{1,2}[/.]\d{2,4})/);
  if (displayDate) return displayDate[1];
  const parsed = parseBillingDate(raw);
  if (!parsed) return raw;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(parsed);
}

export function billingIssueDate(result: SheetInvoices) {
  const explicitIssueDate = parseBillingDate(result.client.issueDate);
  if (explicitIssueDate) return formatDate(explicitIssueDate);
  const dates = result.invoices.flatMap((category) => category.payments)
    .map((payment) => parseBillingDate(payment.date))
    .filter((date): date is Date => Boolean(date));
  if (!dates.length) return formatDate(new Date());
  return formatDate(new Date(Math.max(...dates.map((date) => date.getTime()))));
}

export function hasBillingData(category: SheetInvoices["invoices"][number]) {
  return category.items.length > 0 || category.payments.length > 0 ||
    Math.abs(Number(category.gross || 0)) > 0.009 ||
    Math.abs(Number(category.discount || 0)) > 0.009 ||
    Math.abs(Number(category.paid || 0)) > 0.009 ||
    Math.abs(Number(category.due || 0)) > 0.009;
}

export function billingVerificationSnapshot(result: SheetInvoices) {
  return {
    clientName: result.client.name || "",
    issueDate: billingIssueDate(result),
    categories: result.invoices.filter(hasBillingData).map((category) => ({
      name: category.name,
      gross: Number(category.gross || 0),
      discount: Number(category.discount || 0),
      paid: Number(category.paid || 0),
      due: Number(category.due || 0),
    })),
    totals: {
      gross: Number(result.totals.gross || 0),
      discount: Number(result.totals.discount || 0),
      paid: Number(result.totals.paid || 0),
      due: Number(result.totals.due || 0),
    },
  };
}

export function safePdfTitle(value: string) {
  return value.normalize("NFKD").replace(/[^A-Za-z0-9._ -]+/g, "").trim()
    .replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "LAND-VIEW-Project-Billing-Statement";
}

// Chromium's Save as PDF suggestion is taken from the current document title.
// Match the JPG export's project/client convention, with a label per document.
export function billingPdfTitle(result: SheetInvoices) {
  const kind = result.document?.kind;
  const documentLabel = /^PROP-/i.test(result.id) ? "Proposal" : kind === "single"
    ? [result.document?.category || "Single", "Bill"].join("-")
    : kind === "due" ? "Due-Bill" : "Billing-Statement";
  return safePdfTitle([
    result.id,
    kind === "single" ? (result.document?.invoiceCode || result.document?.billCode || "") : "",
    result.client.name || "Project",
    documentLabel,
  ].filter(Boolean).join("-"));
}

let billingPrintPending = false;
let previousPrintCleanup: (() => void) | undefined;

export async function printBillingPdf(result: SheetInvoices) {
  if (billingPrintPending) return false;
  previousPrintCleanup?.();
  billingPrintPending = true;
  let prepared: Awaited<ReturnType<typeof import("@/lib/billing-pdf-v4")["prepareBillingV4"]>> | undefined;
  let titleObserver: MutationObserver | undefined;
  let cleanup: (() => void) | undefined;
  let launched = false;
  try {
    const { findBillingPrintRoot, prepareBillingV4 } = await import("@/lib/billing-pdf-v4");
    const root = findBillingPrintRoot(result);
    if (!root) throw new Error("Open the selected invoice before printing.");
    const qrImage = root.querySelector<HTMLImageElement>("img[data-billing-qr]");
    if (/^LV-\d+$/.test(result.id) && !qrImage) {
      throw new Error("The invoice QR is not ready. Wait for verification to finish, then retry.");
    }
    // The shared preparation step validates QR/images, fonts and pagination.
    prepared = await prepareBillingV4(result);
    const previousTitle = document.title;
    const pdfTitle = billingPdfTitle(result);
    const keepPdfTitle = () => {
      if (document.title !== pdfTitle) document.title = pdfTitle;
    };
    let restored = false;
    let restoreDelay: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      titleObserver?.disconnect();
      prepared?.dispose();
      window.removeEventListener("beforeprint", keepPdfTitle);
      window.removeEventListener("afterprint", queueRestore);
      clearTimeout(restoreDelay);
      clearTimeout(watchdog);
      if (document.title === pdfTitle) document.title = previousTitle;
      if (previousPrintCleanup === restoreTitle) previousPrintCleanup = undefined;
      billingPrintPending = false;
    };
    const queueRestore = () => {
      // Keep the suggested filename briefly, but release the export host and
      // lock immediately. A new print cleans up this title observer first.
      prepared?.dispose();
      billingPrintPending = false;
      clearTimeout(watchdog);
      if (!restoreDelay) restoreDelay = setTimeout(restoreTitle, 15000);
    };
    cleanup = restoreTitle;
    previousPrintCleanup = restoreTitle;
    titleObserver = new MutationObserver(keepPdfTitle);
    titleObserver.observe(document.head, { childList: true, characterData: true, subtree: true });
    keepPdfTitle();
    window.addEventListener("beforeprint", keepPdfTitle);
    window.addEventListener("afterprint", queueRestore, { once: true });
    watchdog = setTimeout(restoreTitle, 120000);
    await new Promise<void>((resolve) => {
      let frame = 0;
      const finish = () => { clearTimeout(timer); cancelAnimationFrame(frame); resolve(); };
      const timer = setTimeout(finish, 100);
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(finish); });
    });
    if (restored) return false;
    keepPdfTitle();
    window.print();
    launched = true;
    return true;
  } catch (error) {
    window.alert(error instanceof Error ? error.message : "Unable to prepare the invoice.");
    return false;
  } finally {
    if (!launched) {
      cleanup?.();
      titleObserver?.disconnect();
      prepared?.dispose();
      billingPrintPending = false;
    }
  }
}

type Props = {
  result: SheetInvoices;
  verificationUrl?: string;
  verificationError?: string;
  dueOnly?: boolean;
};

export default function ProjectBillingDocument({ result, verificationUrl = "", verificationError = "", dueOnly = false }: Props) {
  const issueDate = billingIssueDate(result);
  const proposalDocument = /^PROP-/i.test(result.id);
  const qr = useMemo(() => {
    if (!verificationUrl) return { url: "", error: "" };
    try { return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(billingQrSvg(verificationUrl))}`, error: "" }; }
    catch { return { url: "", error: "Could not generate the invoice QR. Reload the billing statement and try again." }; }
  }, [verificationUrl]);
  const qrUrl = qr.url;
  const statementRef = proposalDocument ? result.id : result.document?.invoiceCode || `STMT-${result.id}-${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date()).replace(/-/g, "")}`;
  const projectStatus = result.document?.allocationReview ? "Allocation review required" : (result.client.status || (result.totals.due > 0 ? "Partial / Due" : "Full Paid"));
  const activeCategories = result.invoices.filter(hasBillingData);
  const dueCategories = activeCategories.filter((category) => Number(category.due || 0) > 0.009);
  const printCategories = dueOnly ? (dueCategories.length ? dueCategories : activeCategories) : (activeCategories.length ? activeCategories : result.invoices.slice(0, 1));
  const totalPages = printCategories.length;

  const renderEngineeringBill = (category: SheetInvoices["invoices"][number]) => {
    const items = sortServicesByStandardOrder(category.items);
    if (!items.length) return <p className={styles.empty}>No bill records.</p>;
    const netBilled = Math.max(0, Number(category.gross || 0) - Number(category.discount || 0));
    const showDiscount = hasInvoiceDiscount(category);
    return <div className={styles.tableWrap}>
      <table className={styles.billTable} data-invoice-layout={showDiscount?"engineering-discount":"engineering"}>
        <thead><tr>
          <th>SL</th><th>DESCRIPTION</th><th>Amount (BDT)</th>
          {showDiscount && <th><span style={{ display:"block", margin:"-10px", padding:"10px", background:"#eaf5e7", color:"#206c08", textAlign:"center" }}>Discount (BDT)</span></th>}
          {showDiscount && <th>Net Amount (BDT)</th>}
        </tr></thead>
        <tbody>{items.map((item, index) => {
          const values = billLineAmounts(item);
          return <tr key={`${item.service}-${index}`}>
            <td>{index + 1}</td>
            <td>{standardServiceLabel(item.service) || item.service || "—"}</td>
            <td className={styles.moneyCell}>{amountText(values.amount)}</td>
            {showDiscount && <td className={styles.moneyCell}><span style={{ display:"block", margin:"-10px", padding:"10px", background:values.discount > 0.009 ? "#f3f8f1" : "transparent", color:values.discount > 0.009 ? "#206c08" : "inherit", fontWeight:values.discount > 0.009 ? 800 : 400 }}>{values.discount > 0.009 ? amountText(values.discount) : "—"}</span></td>}
            {showDiscount && <td className={styles.moneyCell}><strong>{amountText(values.net)}</strong></td>}
          </tr>;
        })}</tbody>
        <tfoot>
          <tr><td colSpan={2}><strong>Bill Subtotal (BDT)</strong></td><td className={styles.moneyCell}><strong>{amountText(category.gross)}</strong></td>{showDiscount && <><td className={styles.moneyCell}>—</td><td className={styles.moneyCell}>—</td></>}</tr>
          {showDiscount && <tr><td colSpan={2}><strong>Total Discount (BDT)</strong></td><td className={styles.moneyCell}>—</td><td className={styles.moneyCell}><strong style={{ color:"#206c08" }}>{amountText(category.discount)}</strong></td><td className={styles.moneyCell}>—</td></tr>}
          <tr style={{ background:"#091536" }}><td colSpan={2}><strong style={{ color:"#fff" }}>Grand Total (BDT)</strong></td>{showDiscount && <><td className={styles.moneyCell}>—</td><td className={styles.moneyCell}>—</td></>}<td className={styles.moneyCell}><strong style={{ color:"#fff", fontSize:"1.08em" }}>{amountText(netBilled)}</strong></td></tr>
        </tfoot>
      </table>
    </div>;
  };

  const renderStandardBill = (category: SheetInvoices["invoices"][number]) => {
    const items = sortServicesByStandardOrder(category.items);
    if (!items.length) return <p className={styles.empty}>No bill records.</p>;
    return <div className={styles.tableWrap}><table className={styles.billTable} data-invoice-layout="standard">
      <thead><tr><th>SL</th><th>DESCRIPTION</th><th>{result.document?.kind === "due" ? "Original Quantity" : "Quantity"}</th><th>{result.document?.kind === "due" ? "Original Rate" : "Rate"}</th><th>Amount (BDT)</th></tr></thead>
      <tbody>{items.map((item,index)=>{ return <tr key={`${item.service}-${index}`}>
        <td>{index+1}</td><td>{standardServiceLabel(item.service)||item.service||"—"}</td>
        <td>{String(item.quantity ?? "").trim() || "—"}</td><td>{String(item.price ?? "").trim().replace(/BDT|Tk\.?|৳/gi,"").trim() || "—"}</td>
        <td className={styles.moneyCell}>{amountText(item.amount)}</td>
      </tr>; })}</tbody>
    </table></div>;
  };

  const renderTable = (category: SheetInvoices["invoices"][number], type: "bill" | "deposit") => {
    if (type === "bill") return (result.document?.kind === "single" ? result.document.category === "Engineering" : isEngineeringBill(category)) ? renderEngineeringBill(category) : renderStandardBill(category);
    if (!category.payments.length) return <p className={styles.empty}>No deposit records.</p>;
    return <div className={styles.tableWrap}><table className={styles.depositTable}>
      <thead><tr><th>SL.</th><th>Date</th><th>Payment Details</th><th>Amount (BDT)</th></tr></thead>
      <tbody>{category.payments.map((payment,index)=><tr key={index}>
        <td>{index+1}</td><td className={styles.dateCell}>{paymentDateOnly(payment.date)}</td><td className={styles.detailsCell}>{payment.details||"—"}</td>
        <td className={styles.moneyCell}>{money(payment.amount)}</td>
      </tr>)}</tbody>
      <tfoot><tr><td colSpan={3}><strong>Total Received (BDT)</strong></td><td className={styles.moneyCell}><strong>{money(category.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))}</strong></td></tr></tfoot>
    </table></div>;
  };

  const PrintHeader = ({ page, title }: { page: number; title: string }) => <>
    <header className={styles.sheetHeader}>
      <div className={styles.sheetBrand}><div className={styles.sheetBrandLockup}><img className={styles.sheetBrandLogo} src="/land-view-logo.svg" alt="LAND VIEW logo"/><div className={styles.sheetBrandWords}><strong>LAND <span>VIEW</span></strong><small>ENGINEERS AND ARCHITECTS</small></div></div><em>Building a safer tomorrow</em></div>
      <div className={styles.sheetTitle}><small>Page {page} of {totalPages}</small><b>{proposalDocument ? "Service Proposal / Quotation" : "Project Billing Statement"}</b><strong>{title}</strong></div>
      {qrUrl && <div className={styles.sheetHeaderQr}><img data-billing-qr="true" className={styles.sheetHeaderQrImage} src={qrUrl} loading="eager" alt={`Verify ${result.id}`} width={96} height={96}/><small>Scan to verify</small></div>}
    </header>
    <section className={styles.sheetInfoBoard}>
      <div className={styles.sheetInfoRow}><span>{result.document?.kind === "single" ? "Invoice ID" : "Statement Ref"}</span><strong>{statementRef}</strong><span>Issue Date</span><strong>{issueDate}</strong></div>
      <div className={styles.sheetInfoRow}><span>Owner Name</span><strong>{result.client.name || "—"}</strong><span>File ID</span><strong>{result.client.fileId || result.id || "—"}</strong></div>
      <div className={styles.sheetInfoRow}><span>Contact No</span><strong>{result.client.phone || "—"}</strong><span>Project Type</span><strong>{result.client.type || "—"}</strong></div>
      <div className={styles.sheetInfoRow}><span>Referred By</span><strong>{result.client.referredBy || "—"}</strong><span>Floor/Story</span><strong>{result.client.floor || "—"}</strong></div>
      <div className={styles.sheetInfoRow}><span>Referral Contact No</span><strong>{result.client.refContact || "—"}</strong><span>Land Area</span><strong>{result.client.area || "—"}</strong></div>
      <div className={styles.sheetInfoRow}><span>Address</span><strong>{result.client.address || "—"}</strong><span>Status</span><strong>{projectStatus}</strong></div>
    </section>
  </>;

  return <div data-billing-id={result.id}>
    <main className={styles.report}>
      <header className={styles.printHeader}><div><strong>LAND <span>VIEW</span></strong><small>Engineers and Architects</small></div><div><h2>{proposalDocument ? "SERVICE PROPOSAL / QUOTATION" : "PROJECT BILLING STATEMENT"}</h2><p>Issue date {issueDate}</p></div></header>
      <section className={styles.projectCard}><div><span>FILE ID</span><strong>{result.id}</strong></div><div><span>CLIENT</span><strong>{result.client.name||"—"}</strong><small>{result.client.phone||"—"}</small></div><div><span>PROJECT TYPE</span><strong>{result.client.type||"—"}</strong><small>{result.client.floor||"—"} · Land: {result.client.area||"—"}</small></div><div className={styles.totalDueCard}><span>{proposalDocument ? "TOTAL PROPOSAL (BDT)" : "TOTAL DUE (BDT)"}</span><strong>{amountText(result.totals.due)}</strong></div></section>
      <section className={styles.categoryGrid}>{activeCategories.map(category=><article className={styles.category} key={category.name}><div className={styles.categoryHeader}><div><span>{category.name.toUpperCase()}</span><h2>{category.name} {proposalDocument ? "Proposal" : "Billing"}</h2></div><div className={category.due>0||result.document?.allocationReview?styles.dueBadge:styles.paidBadge}>{proposalDocument ? "PROPOSAL" : result.document?.allocationReview?"REVIEW":category.due>0?"DUE":category.gross-category.discount-category.paid>0.009?"SETTLED":"PAID"}</div></div><div className={styles.metrics}><div><span>Bill (BDT)</span><strong>{amountText(category.gross)}</strong></div>{hasInvoiceDiscount(category) && <div><span>Discount (BDT)</span><strong>{amountText(category.discount)}</strong></div>}<div><span>{proposalDocument ? "Net Proposal (BDT)" : "Net Billed (BDT)"}</span><strong>{amountText(Math.max(0, category.gross - category.discount))}</strong></div>{!proposalDocument && <><div><span>Deposited (BDT)</span><strong>{amountText(category.paid)}</strong></div><div><span>Due (BDT)</span><strong>{amountText(category.due)}</strong></div></>}</div><div className={styles.split}><section><h3>{category.name} Bill</h3>{renderTable(category,"bill")}</section>{!proposalDocument && <section><h3>{category.name} Deposit</h3>{renderTable(category,"deposit")}</section>}</div><div className={styles.formula}><span>{proposalDocument ? "Proposal total" : "Collectible balance"}{!proposalDocument && Math.abs(category.gross-category.discount-category.paid-category.due)>0.009 ? " (after settlement adjustments)" : ""}</span><strong>{amountText(category.due)}</strong></div></article>)}</section>
      <section className={styles.grandSummary}><div><span>Total Bill (BDT)</span><strong>{amountText(result.totals.gross)}</strong></div>{Number(result.totals.discount || 0) > 0.009 && <div><span>Total Discount (BDT)</span><strong>{amountText(result.totals.discount)}</strong></div>}{!proposalDocument && <><div><span>Net Billed (BDT)</span><strong>{amountText(Math.max(0, result.totals.gross - result.totals.discount))}</strong></div><div><span>Total Deposit (BDT)</span><strong>{amountText(result.totals.paid)}</strong></div></>}<div className={styles.grandDue}><span>{proposalDocument ? "Total Proposal (BDT)" : "Grand Total Due (BDT)"}</span><strong>{amountText(result.totals.due)}</strong></div></section>
      <section className={styles.verificationBlock}><div><span className={styles.verificationLabel}>PROJECT QR</span><strong>{qr.error || verificationError ? "QR unavailable" : verificationUrl ? "Live billing verification" : "Preparing project QR…"}</strong><p>{qr.error || verificationError || (verificationUrl ? "Scan this QR to view the project’s current billing and payment verification." : "A secure project verification link is being generated.")}</p>{verificationUrl&&<a href={verificationUrl} target="_blank" rel="noreferrer">Open billing verification ↗</a>}</div>{qrUrl&&<img data-billing-qr="true" className={styles.qrCode} src={qrUrl} loading="eager" alt={`Billing QR for ${result.id}`} width={132} height={132}/>}</section>
    </main>

    <section className={styles.printSheets} data-lv-billing-print="true">
      {printCategories.map((category, index) => {
        const last = index === printCategories.length - 1;
        return <article className={styles.printPage} style={documentA4Variables} key={`${category.name}-${index}`}>
          <PrintHeader page={index + 1} title={`${category.name} ${proposalDocument ? "Proposal" : "Bill"}`}/>
          <section className={styles.portraitSection}>
            <div className={styles.sheetMain}><h2>{category.name.toUpperCase()} <span>{proposalDocument ? "PROPOSED SERVICES" : "BILL"}</span></h2>{renderTable(category,"bill")}{!proposalDocument && <><h2 className={styles.depositHeading}>{category.name.toUpperCase()} <span>DEPOSIT / PAYMENTS</span></h2>{renderTable(category,"deposit")}</>}{proposalDocument && <p style={{fontSize:"8pt",marginTop:"3mm"}}>Proposed scope and pricing subject to acceptance. Not an issued invoice or receipt.</p>}</div>
            <aside className={styles.sheetSummary}><h3>{category.name.toUpperCase()} SUMMARY</h3><div><span>Total Bill (BDT)</span><strong>{amountText(category.gross)}</strong></div>{hasInvoiceDiscount(category) && <div><span>Discount (BDT)</span><strong>{amountText(category.discount)}</strong></div>}{!proposalDocument && <><div><span>Net Billed (BDT)</span><strong>{amountText(Math.max(0, category.gross - category.discount))}</strong></div><div><span>Total Deposit (BDT)</span><strong>{amountText(category.paid)}</strong></div></>}<div className={styles.sheetDue}><span>{proposalDocument ? "Proposal Total (BDT)" : "Due (BDT)"}</span><strong>{amountText(category.due)}</strong></div></aside>
            {result.document?.allocationReview && <p className={styles.allocationReviewNote}>Allocation review required: historical recorded payments and invoice-linked payment references do not reconcile. No additional debt has been created.</p>}
          </section>
          <footer className={styles.sheetFooter}><strong>LAND VIEW</strong><span>{last ? `${proposalDocument ? "Total Proposal" : "Grand Total Due"} (BDT): ${amountText(result.totals.due)} · ` : ""}<small style={{ display: "block", whiteSpace: "normal", lineHeight: 1.2 }}>{officeAddress}</small>+88 01902 500 400 · landviewcivil@gmail.com · www.landview.com.bd<small style={{ display: "block", textAlign: "right", fontSize: "6pt", lineHeight: 1.2 }}><DeveloperCreditLink showPrintUrl /></small></span></footer>
        </article>;
      })}
    </section>
  </div>;
}
