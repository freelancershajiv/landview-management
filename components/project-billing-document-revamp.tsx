"use client";

import { officeAddress } from "@/lib/site-info";

import { documentA4Css, documentMeta, invoiceHeaderFields } from "@/lib/document-a4";

import DeveloperCreditLink from "@/components/developer-credit-link";

import { useMemo } from "react";
import { billingQrSvg } from "@/lib/billing-qr";
import type { SheetInvoices } from "@/lib/sheet-invoices";
import styles from "@/app/admin/finance/invoices/invoice.module.css";
import OriginalProjectBillingDocument, {
  billingIssueDate,
  hasBillingData,
  hasInvoiceDiscount,
} from "./project-billing-document";

export * from "./project-billing-document";

type BillingItem = SheetInvoices["invoices"][number]["items"][number] & {
  billStatus?: string;
  billNetAmount?: number;
  billDiscount?: number;
  billDueAmount?: number;
};

type Props = {
  result: SheetInvoices;
  verificationUrl?: string;
  verificationError?: string;
  dueOnly?: boolean;
  designSample?: boolean;
};

const amountText = (value: unknown) => {
  const normalized = String(value ?? "")
    .trim()
    .replace(/BDT|Tk\.?|৳|,/gi, "")
    .replace(/\s/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed)
    ? new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(parsed)
    : "—";
};

function parseDate(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return "—";
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowThousand(value: number) {
  let n = Math.max(0, Math.floor(value));
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} Hundred`);
    n %= 100;
  }
  if (n >= 20) {
    parts.push(TENS[Math.floor(n / 10)]);
    if (n % 10) parts.push(ONES[n % 10]);
  } else if (n > 0) {
    parts.push(ONES[n]);
  }
  return parts.join(" ");
}

function integerWords(value: number): string {
  let n = Math.max(0, Math.floor(value));
  if (n === 0) return "Zero";
  const parts: string[] = [];

  if (n >= 10000000) {
    const crores = Math.floor(n / 10000000);
    parts.push(`${integerWords(crores)} Crore`);
    n %= 10000000;
  }
  if (n >= 100000) {
    parts.push(`${belowThousand(Math.floor(n / 100000))} Lakh`);
    n %= 100000;
  }
  if (n >= 1000) {
    parts.push(`${belowThousand(Math.floor(n / 1000))} Thousand`);
    n %= 1000;
  }
  if (n > 0) parts.push(belowThousand(n));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function amountInWords(value: number) {
  const totalPoisha = Math.round(Math.max(0, value) * 100);
  const poisha = totalPoisha % 100;
  return `${integerWords(Math.floor(totalPoisha / 100))} Taka${poisha ? " and " + integerWords(poisha) + " Poisha" : ""} Only`;
}



function isEngineeringCategory(value: unknown) {
  return String(value ?? "").trim().toLowerCase() === "engineering";
}

export default function ProjectBillingDocumentRevamp({
  result,
  verificationUrl = "",
  verificationError = "",
  dueOnly = false,
  designSample = false,
}: Props) {
  const issueDate = billingIssueDate(result);
  const proposalDocument = /^PROP-/i.test(result.id);
  const qrUrl = useMemo(() => {
    if (!verificationUrl) return "";
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(billingQrSvg(verificationUrl))}`;
    } catch {
      return "";
    }
  }, [verificationUrl]);

  const statementRef = proposalDocument ? result.id : dueOnly
    ? `DUE-${result.id}-${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date()).replace(/-/g, "")}`
    : result.document?.invoiceCode || `STMT-${result.id}-${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date()).replace(/-/g, "")}`;
  const displayBilling = useMemo(() => {
    if (!dueOnly) return result;
    const dueInvoices = result.invoices
      .filter((category) => Number(category.due || 0) > 0.009)
      .map((category) => {
        const dueBalance = Math.max(0, Number(category.due || 0));
        const sourceItems = category.items as BillingItem[];
        const allocatedBills = sourceItems.filter((item) =>
          typeof item.billDueAmount === "number" && Number.isFinite(item.billDueAmount) && item.billDueAmount > 0.009,
        );
        const itemizedDue = allocatedBills.reduce((sum, item) => sum + Math.max(0, Number(item.billDueAmount)), 0);
        // If every remaining taka can be traced to a canonical bill, itemize it.
        // Otherwise show the authoritative outstanding balance instead of
        // accidentally re-billing the full amount of partially paid items.
        const canItemize = allocatedBills.length > 0 && Math.abs(itemizedDue - dueBalance) <= 0.01;
        const dueItems = canItemize
          ? allocatedBills.map((item) => ({
              ...item,
              amount: Math.max(0, Number(item.billDueAmount)),
              billNetAmount: Math.max(0, Number(item.billDueAmount)),
              billDiscount: 0,
            }))
          : [{
              service: `Outstanding ${category.name} balance`,
              price: "",
              quantity: "",
              amount: dueBalance,
              billNetAmount: dueBalance,
              billDiscount: 0,
            }];
        return {
          ...category,
          items: dueItems,
          gross: dueBalance,
          discount: 0,
          paid: 0,
          due: dueBalance,
          payments: [],
        };
      });
    return {
      ...result,
      invoices: dueInvoices,
      totals: {
        gross: dueInvoices.reduce((sum, category) => sum + category.gross, 0),
        discount: dueInvoices.reduce((sum, category) => sum + category.discount, 0),
        paid: 0,
        due: dueInvoices.reduce((sum, category) => sum + category.due, 0),
      },
    };
  }, [dueOnly, result]);
  const projectStatus = result.document?.allocationReview ? "Allocation review required" : (result.client.status || (Number(result.totals.due || 0) > 0.009 ? "Partial / Due" : "Full Paid"));

  const activeCategories = displayBilling.invoices.filter(hasBillingData);
  const printCategories = activeCategories.length ? activeCategories : displayBilling.invoices.slice(0, 1);
  const totalPages = printCategories.length;
  const fields = invoiceHeaderFields({invoiceId:statementRef,issueDate,owner:result.client.name,fileId:result.client.fileId||result.id,phone:result.client.phone,projectType:result.client.type,referredBy:result.client.referredBy,floors:result.client.floor,refContact:result.client.refContact,area:result.client.area,address:result.client.address,status:projectStatus});
  if (proposalDocument || result.document?.kind !== "single") fields[0] = [proposalDocument ? "Proposal ID" : "Statement Ref",statementRef];

  return (
    <div className={`lvInvoiceRevampRoot${designSample ? " lv-a4-sample-root" : ""}`} data-billing-id={result.id} data-document-kind={dueOnly ? "due" : result.document?.kind || "project"} data-document-template="a4-v10.3">
      <div className="lvInvoiceOriginal">
        <OriginalProjectBillingDocument
          result={displayBilling}
          verificationUrl={verificationUrl}
          verificationError={verificationError}
        />
      </div>

      <section className={`${styles.printSheets} lvInvoiceRevampPrint`} data-lv-billing-print="true" aria-hidden="true">
        {printCategories.map((category, index) => {
          const gross = Number(category.gross || 0);
          const discount = Number(category.discount || 0);
          const showDiscount = hasInvoiceDiscount(category);
          const grandTotal = Math.max(0, gross - discount);
          const paid = Math.max(0, Number(category.paid || 0));
          // Never print FULL PAID for a positive net bill without enough
          // bill-specific payments, even when a stale due snapshot says zero.
          const isSingle = result.document?.kind === "single";
          const due = isSingle ? Math.max(0, Number(category.due || 0), grandTotal - paid) : Math.max(0, Number(category.due || 0));
          const settlementAdjustment = !isSingle && !dueOnly ? grandTotal - paid - due : 0;
          const reviewNeeded = Boolean(result.document?.kind === "single" && result.document?.allocationReview);
          const fullyPaid = !reviewNeeded && due <= 0.009;
          const engineeringBill = isEngineeringCategory(result.document?.kind === "single" ? result.document.category : category.name);
          const simpleEngineeringBill = engineeringBill && !showDiscount;

          return (
            <article className="lvInvoicePage lv-doc" key={`${category.name}-${index}`} data-document-template="a4-v10.3">
              <header className={`lv-doc-header${proposalDocument ? " no-qr" : ""}`}>
                <div className="lv-doc-brand">
                  <img src="/land-view-logo.svg" alt="LAND VIEW logo" />
                  <div><strong>LAND <b>VIEW</b></strong><small>ENGINEERS AND ARCHITECTS</small><em>Building a safer tomorrow</em></div>
                </div>
                <div className="lv-doc-title">
                  <small data-a4-page-counter>Page {index + 1} of {totalPages}</small>
                  <h1>{proposalDocument ? "Service proposal / quotation" : dueOnly ? "DUE BILL" : `${category.name === "Others" ? "Other services" : category.name} invoice`}</h1>
                  <b>{dueOnly ? "Outstanding Due" : `${category.name} ${proposalDocument ? "Proposal" : "Bill"}`}</b>
                  <span>{statementRef}</span>
                </div>
                {!proposalDocument && <div className="lv-doc-qr">
                  {qrUrl ? <img data-billing-qr="true" src={qrUrl} alt={`Verify ${result.id}`} width={84} height={84} /> : <div className="lv-doc-qr-placeholder">QR<br />{designSample ? "PREVIEW ONLY" : "Unavailable"}</div>}
                  <small>{qrUrl ? "Scan to verify" : "Not a valid QR"}</small>
                </div>}
              </header>
              {designSample && <div className="lv-doc-sample">DESIGN PREVIEW · SAMPLE DATA · NOT AN ISSUED DOCUMENT</div>}
              <div className="lv-a4-meta-wrap" dangerouslySetInnerHTML={{__html:documentMeta(fields)}} />

              <section className="lvInvoiceBody lv-a4-content">
                <h2 className="lv-a4-heading" data-a4-heading>{proposalDocument ? "PROPOSED SERVICES" : dueOnly ? `OUTSTANDING ${category.name.toUpperCase()} BILL` : `${category.name.toUpperCase()} BILL`}</h2>

                <div className="lv-a4-table-wrap" data-a4-table>
                  <table className={`lv-doc-table lv-a4-bill ${engineeringBill ? "lv-a4-engineering" : ""} ${simpleEngineeringBill ? "lv-a4-simple" : ""}`}>
                    <colgroup>{(simpleEngineeringBill ? [8,72,20] : engineeringBill ? [8,40,16,16,20] : [8,44,10,16,22]).map((width,i)=><col key={i} style={{width:`${width}%`}} />)}</colgroup>
                    <thead>
                      <tr>
                        <th>SL</th>
                        <th>DESCRIPTION</th>
                        {engineeringBill ? <>
                          <th>AMOUNT (BDT)</th>
                          {showDiscount && <th>DISCOUNT</th>}
                          {showDiscount && <th>NET AMOUNT</th>}
                        </> : <>
                          <th>{dueOnly ? "Original Quantity" : "Quantity"}</th>
                          <th>{dueOnly ? "Original Rate" : "Rate"}</th>
                          <th>AMOUNT (BDT)</th>
                        </>}
                      </tr>
                    </thead>
                    <tbody>
                      {category.items.length ? category.items.map((item, itemIndex) => {
                        const billingItem = item as BillingItem;
                        const amount = Number.isFinite(item.amount) ? Math.max(0, Number(item.amount)) : 0;
                        const serviceDiscount = engineeringBill && Number.isFinite(billingItem.billDiscount)
                          ? Math.max(0, Number(billingItem.billDiscount))
                          : 0;
                        const serviceNet = engineeringBill
                          ? Number.isFinite(billingItem.billNetAmount)
                            ? Math.max(0, Number(billingItem.billNetAmount))
                            : Math.max(0, amount - serviceDiscount)
                          : amount;
                        return (
                          <tr key={itemIndex}>
                            <td>{itemIndex + 1}</td>
                            <td>{item.service || "—"}</td>
                            {engineeringBill ? <>
                              <td>{amountText(amount)}</td>
                              {showDiscount && <td>{serviceDiscount > 0.009 ? amountText(serviceDiscount) : "—"}</td>}
                              {showDiscount && <td>{amountText(serviceNet)}</td>}
                            </> : <>
                              <td>{String(item.quantity ?? "").trim() || "—"}</td>
                              <td>{String(item.price ?? "").trim() ? amountText(item.price) : "—"}</td>
                              <td>{amountText(amount)}</td>
                            </>}
                          </tr>
                        );
                      }) : <tr><td colSpan={simpleEngineeringBill ? 3 : 5} className="lvEmptyRow">No bill records.</td></tr>}
                    </tbody>
                  </table>
                </div>

                {!dueOnly && <div className="lv-doc-totals">
                  {showDiscount && <div><span>Bill Subtotal (BDT)</span><strong>{amountText(gross)}</strong></div>}
                  {showDiscount && <div><span>Discount (BDT)</span><strong>{amountText(discount)}</strong></div>}
                  <div className="primary"><span>{proposalDocument ? "Net Proposal Amount (BDT)" : "Net Invoice Amount (BDT)"}</span><strong>{amountText(grandTotal)}</strong></div>
                  {!proposalDocument && <div><span>Total Recorded Received (BDT)</span><strong>{amountText(paid)}</strong></div>}
                  {!proposalDocument && Math.abs(settlementAdjustment) > 0.009 && <div><span>Net settlement adjustment (BDT)</span><strong>{amountText(-settlementAdjustment)}</strong></div>}
                  {!proposalDocument && <div className="balance"><span>Balance Due (BDT)</span><strong>{amountText(due)}</strong></div>}
                </div>}

                {dueOnly && <div className="lv-doc-totals"><div className="primary"><span>Collectible balance (BDT)</span><strong>{amountText(due)}</strong></div></div>}
                {!dueOnly && !proposalDocument && <>
                  <h2 className="lv-a4-heading lv-a4-deposit-title" data-a4-heading>{category.name.toUpperCase()} DEPOSIT / PAYMENTS</h2>
                  <div className="lv-a4-table-wrap" data-a4-table>
                    <table className="lv-doc-table lv-a4-deposit">
                      <colgroup>{[8,16,56,20].map((width,i)=><col key={i} style={{width:`${width}%`}} />)}</colgroup>
                      <thead><tr><th>SL.</th><th>DATE</th><th>PAYMENT DETAILS</th><th>AMOUNT (BDT)</th></tr></thead>
                      <tbody>
                        {category.payments.length ? category.payments.map((payment, paymentIndex) => (
                          <tr key={paymentIndex}>
                            <td>{paymentIndex + 1}</td>
                            <td>{parseDate(payment.date)}</td>
                            <td>{payment.details || "—"}</td>
                            <td>{amountText(payment.amount)}</td>
                          </tr>
                        )) : <tr><td colSpan={4} className="lvEmptyRow">No deposit records.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  {category.payments.length > 0 && <div className="lv-a4-payment-total"><span>Total Received (BDT)</span><strong>{amountText(category.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))}</strong></div>}
                </>}

                {!proposalDocument && reviewNeeded && (
                  <div className="lv-doc-note lv-a4-review">
                    <strong>PAYMENT ALLOCATION REVIEW REQUIRED</strong>
                    <p>Recorded received: BDT {amountText(paid)} · Linked payments: BDT {amountText(result.document?.allocatedAmount || 0)}. The historical settlement remains unchanged; this notice is not a new payment demand.</p>
                  </div>
                )}
                {proposalDocument ? <><div className="lv-doc-note">Proposed scope and pricing are subject to acceptance. This is not an issued invoice or receipt.</div><section className="lv-doc-signatures"><div>Prepared by</div><div>Authorized signatory</div></section></> : fullyPaid ? (
                  <div className="lv-doc-note lv-a4-status">
                    <div><strong>Payment Status</strong><span>Balance due: BDT 0</span></div>
                    <b>{settlementAdjustment > 0.009 ? "SETTLED" : "PAID IN FULL"}</b>
                  </div>
                ) : reviewNeeded ? null : (
                  <div className="lv-doc-note lv-a4-status">
                    {!dueOnly && <div className="lv-a4-status-row"><strong>Payment Status</strong><b>{paid > 0.009 ? "PARTIALLY PAID" : "UNPAID"}</b></div>}
                    {dueOnly && <div>Only the outstanding collectible amount is shown. Historical paid services are excluded.</div>}
                    {!dueOnly && <div className="lv-a4-words"><strong>Balance in words</strong><span>{amountInWords(due)}</span></div>}
                  </div>
                )}
              </section>

              <footer className="lvInvoiceFooter lv-doc-footer">
                <div><strong>LAND VIEW — Architects &amp; Engineers</strong><span>{officeAddress}</span><span>www.landview.com.bd</span></div>
                <div><span>+88 01902 500 400</span><span>landviewcivil@gmail.com</span><span><DeveloperCreditLink showPrintUrl /></span></div>
              </footer>
            </article>
          );
        })}
      </section>

      <style>{`
        .lvInvoiceOriginal .${styles.verificationRef}{display:none!important}
        @media screen {.lv-a4-sample-root>.lvInvoiceOriginal{display:none!important}}
        @media print {
          .lvInvoiceOriginal .${styles.printSheets}{display:none!important}
          .lvInvoiceRevampPrint.${styles.printSheets}{display:block!important}
          ${documentA4Css.split("@media print{")[0].replace("@page{size:A4 portrait;margin:0}","")}
          .lvInvoiceRevampRoot .lvInvoicePage.lv-doc{position:relative!important;display:block!important;width:210mm!important;height:296mm!important;min-height:296mm!important;max-height:296mm!important;padding:8mm 8mm 6mm!important;background:#fff!important;color:#142032!important;font:9.5pt/1.35 Arial,Helvetica,sans-serif!important;overflow:hidden!important}
          .lvInvoicePage.lv-doc .lv-doc-header{margin-bottom:3mm}
          .lvInvoicePage.lv-doc .lv-doc-brand strong{color:var(--lv-navy)!important}
          .lvInvoicePage.lv-doc .lv-doc-brand strong b{color:var(--lv-green)!important}
          .lvInvoicePage.lv-doc .lv-doc-meta span{background:#f3f5f7!important;color:#59636a!important}
          .lvInvoicePage.lv-doc .lv-doc-meta strong{background:#fff!important;color:var(--lv-ink)!important}
          .lvInvoicePage.lv-doc .lv-doc-title h1{color:var(--lv-navy)!important}
          .lvInvoicePage.lv-doc .lv-doc-footer *{color:inherit}
          .lvInvoicePage.lv-doc .lv-doc-sample{margin-bottom:3mm}
          .lvInvoicePage.lv-doc .lv-a4-meta-wrap{margin-bottom:3mm}
          .lvInvoicePage.lv-doc .lv-doc-meta strong{overflow-wrap:anywhere;white-space:normal}
          .lvInvoicePage.lv-doc .lv-a4-content{width:100%;display:flow-root}
          .lvInvoicePage.lv-doc .lv-a4-heading{font-size:11pt;line-height:1.3;margin:1.8mm 0 1.4mm;color:var(--lv-navy);letter-spacing:.2pt}
          .lvInvoicePage.lv-doc .lv-a4-heading b{color:var(--lv-green-text)}
          .lvInvoicePage.lv-doc .lv-a4-deposit-title{margin-top:3mm}
          .lvInvoicePage.lv-doc .lv-doc-table th{background:var(--lv-navy)!important;color:white!important}
          .lvInvoicePage.lv-doc .lv-doc-table td{color:var(--lv-ink)!important;background:white!important}
          .lvInvoicePage.lv-doc .lv-doc-table tbody tr:nth-child(even) td{background:#f8fafb!important}
          .lvInvoicePage.lv-doc .lv-doc-table th:first-child,.lvInvoicePage.lv-doc .lv-doc-table td:first-child{text-align:center}
          .lvInvoicePage.lv-doc .lv-a4-bill thead th{text-align:center!important;white-space:normal;vertical-align:middle}
          .lvInvoicePage.lv-doc .lv-a4-bill tbody td:nth-child(2){text-align:left!important}
          .lvInvoicePage.lv-doc .lv-a4-bill tbody td:nth-child(n+3),.lvInvoicePage.lv-doc .lv-a4-deposit td:last-child{text-align:right;white-space:nowrap}
          .lvInvoicePage.lv-doc .lv-a4-bill:not(.lv-a4-engineering) tbody td:nth-child(3){text-align:center!important}
          .lvInvoicePage.lv-doc .lv-a4-deposit thead th{text-align:center!important}
          .lvInvoicePage.lv-doc .lv-a4-deposit td:nth-child(2){white-space:nowrap}
          .lvInvoicePage.lv-doc .lv-doc-totals{width:60%!important;margin:2mm 0 0 auto!important}
          .lvInvoicePage.lv-doc .lv-doc-totals .primary,.lvInvoicePage.lv-doc .lv-doc-totals .primary *{background:var(--lv-navy)!important;color:#fff!important}
          .lvInvoicePage.lv-doc .lv-doc-totals .balance{background:var(--lv-soft)!important;color:var(--lv-navy)!important}
          .lvInvoicePage.lv-doc .lv-a4-payment-total{display:grid;grid-template-columns:80% 20%;border:1px solid var(--lv-rule);border-top:0;background:var(--lv-soft);font-weight:700;margin-top:-1px}
          .lvInvoicePage.lv-doc .lv-a4-payment-total>*{padding:1.45mm 1.7mm}
          .lvInvoicePage.lv-doc .lv-a4-payment-total strong{text-align:right;border-left:1px solid var(--lv-rule)}
          .lvInvoicePage.lv-doc .lv-doc-note{margin-top:3mm}
          .lvInvoicePage.lv-doc .lv-a4-review{background:#fff9e8;border-color:#a66b17}
          .lvInvoicePage.lv-doc .lv-a4-review p{margin:1mm 0 0}
          .lvInvoicePage.lv-doc .lv-a4-status-row,.lvInvoicePage.lv-doc .lv-a4-status,.lvInvoicePage.lv-doc .lv-a4-words{overflow-wrap:anywhere}
          .lvInvoicePage.lv-doc .lv-a4-status-row{display:flex;justify-content:space-between;gap:3mm}
          .lvInvoicePage.lv-doc .lv-a4-status>b{display:block;color:var(--lv-green-text);text-align:right}
          .lvInvoicePage.lv-doc .lv-a4-words{display:flex;gap:3mm;margin-top:1mm}
          .lvInvoicePage.lv-doc .lv-a4-words strong{flex:none}
          .lvInvoicePage.lv-doc .lv-doc-footer{position:absolute!important;left:8mm!important;right:8mm!important;bottom:6mm!important;margin:0!important}
        }
      `}</style>
    </div>
  );
}
