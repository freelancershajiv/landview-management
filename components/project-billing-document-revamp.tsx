"use client";

import { documentA4 } from "@/lib/document-a4";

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
  const qrUrl = useMemo(() => {
    if (!verificationUrl) return "";
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(billingQrSvg(verificationUrl))}`;
    } catch {
      return "";
    }
  }, [verificationUrl]);

  const statementRef = dueOnly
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

  return (
    <div className={`lvInvoiceRevampRoot${designSample ? " lv-invoice-sample-root" : ""}`} data-document-template="invoice-pre-10.3" data-billing-id={result.id} data-document-kind={dueOnly ? "due" : result.document?.kind || "project"}>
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
            <article className={`${styles.printPage} lvInvoicePage`} key={`${category.name}-${index}`} data-document-template="invoice-pre-10.3">
              <header className="lvInvoiceHeader">
                <div className="lvBrandBlock">
                  <div className="lvBrandLockup">
                    <img src="/land-view-logo.svg" alt="LAND VIEW logo" />
                    <div>
                      <strong>LAND <span>VIEW</span></strong>
                      <small>ENGINEERS AND ARCHITECTS</small>
                    </div>
                  </div>
                  <em>Building a safer tomorrow</em>
                </div>

                <div className="lvTitleBlock">
                  <small>Page {index + 1} of {totalPages}</small>
                  <b>{dueOnly ? "DUE BILL" : "Project Billing Statement"}</b>
                  <strong>{dueOnly ? "Outstanding Due" : `${category.name} Bill`}</strong>
                </div>

                <div className="lvQrBlock">
                  {qrUrl ? (
                    <img data-billing-qr="true" src={qrUrl} alt={`Verify ${result.id}`} width={84} height={84} />
                  ) : (
                    <div className="lvQrPlaceholder">{designSample ? "SAMPLE QR" : "QR unavailable"}</div>
                  )}
                  <small>{qrUrl ? "Scan to verify" : "Not a valid QR"}</small>
                </div>
              </header>

              {designSample && <div className="lvInvoiceSampleNotice">DESIGN PREVIEW · SAMPLE DATA · NOT AN ISSUED DOCUMENT</div>}
              <section className="lvInfoBoard">
                <div className="lvInfoRow"><span>{result.document?.kind === "single" ? "Invoice ID" : "Statement Ref"}</span><strong>{statementRef}</strong><span>Issue Date</span><strong>{issueDate}</strong></div>
                <div className="lvInfoRow"><span>Owner Name</span><strong>{result.client.name || "—"}</strong><span>File ID</span><strong>{result.client.fileId || result.id || "—"}</strong></div>
                <div className="lvInfoRow"><span>Contact No</span><strong>{result.client.phone || "—"}</strong><span>Project Type</span><strong>{result.client.type || "—"}</strong></div>
                <div className="lvInfoRow"><span>Referred By</span><strong>{result.client.referredBy || "—"}</strong><span>Floor/Story</span><strong>{result.client.floor || "—"}</strong></div>
                <div className="lvInfoRow"><span>Ref. Contact</span><strong>{result.client.refContact || "—"}</strong><span>Land Area</span><strong>{result.client.area || "—"}</strong></div>
                <div className="lvInfoRow"><span>Address</span><strong>{result.client.address || "—"}</strong><span>Status</span><strong>{projectStatus}</strong></div>
              </section>

              <section className="lvInvoiceBody">
                <h2 className="lvSectionTitle"><span>{dueOnly ? "OUTSTANDING" : category.name.toUpperCase()}</span> <b>{dueOnly ? "DUE BILL" : "BILL"}</b></h2>

                <div className="lvTableWrap">
                  <table className={`lvInvoiceTable lvBillTable ${engineeringBill ? "lvEngineeringBillTable" : ""} ${simpleEngineeringBill ? "lvUndiscountedEngineeringBillTable" : ""}`}>
                    <colgroup>{simpleEngineeringBill ? <><col /><col /><col /></> : <><col /><col /><col /><col /><col /></>}</colgroup>
                    <thead>
                      <tr>
                        <th>SL.</th>
                        <th>DESCRIPTION</th>
                        {engineeringBill ? <>
                          <th>AMOUNT</th>
                          {showDiscount && <th>DISCOUNT</th>}
                          {showDiscount && <th>NET AMOUNT</th>}
                        </> : <>
                          <th>{dueOnly ? "ORIG. RATE (BDT)" : "RATE (BDT)"}</th>
                          <th>{dueOnly ? "ORIG. QTY" : "QTY"}</th>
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
                              <td>{String(item.price ?? "").trim() || "—"}</td>
                              <td>{String(item.quantity ?? "").trim() || "—"}</td>
                              <td>{amountText(amount)}</td>
                            </>}
                          </tr>
                        );
                      }) : <tr><td colSpan={simpleEngineeringBill ? 3 : 5} className="lvEmptyRow">No bill records.</td></tr>}
                    </tbody>
                  </table>
                </div>

                {!dueOnly && <div className="lvTotalsBlock">
                  <div><span>Bill Subtotal (BDT)</span><strong>{amountText(gross)}</strong></div>
                  {showDiscount && <div><span>Discount (BDT)</span><strong>{amountText(discount)}</strong></div>}
                  <div className="lvGrandTotal"><span>Net Invoice Amount (BDT)</span><strong>{amountText(grandTotal)}</strong></div>
                  <div><span>Total Recorded Received (BDT)</span><strong>{amountText(paid)}</strong></div>
                  {Math.abs(settlementAdjustment) > 0.009 && <div><span>Net settlement adjustment (BDT)</span><strong>{amountText(-settlementAdjustment)}</strong></div>}
                  <div className="lvInvoiceBalanceDue"><span>Balance Due (BDT)</span><strong>{amountText(due)}</strong></div>
                </div>}

                {!dueOnly && <>
                  <h2 className="lvSectionTitle lvDepositTitle"><span>{category.name.toUpperCase()}</span> <b>DEPOSIT / PAYMENTS</b></h2>
                  <div className="lvTableWrap">
                    <table className="lvInvoiceTable lvDepositTable">
                      <colgroup><col /><col /><col /><col /></colgroup>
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
                  {category.payments.length > 0 && <div className="lvPaymentTotal"><span>Total Received (BDT)</span><strong>{amountText(category.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))}</strong></div>}
                </>}

                {reviewNeeded && (
                  <div className="lvAllocationReviewBlock">
                    <strong>PAYMENT ALLOCATION REVIEW REQUIRED</strong>
                    <p>Recorded received: BDT {amountText(paid)} · Linked payments: BDT {amountText(result.document?.allocatedAmount || 0)}. The historical settlement remains unchanged; this notice is not a new payment demand.</p>
                  </div>
                )}
                {fullyPaid ? (
                  <div className="lvPaidBlock">
                    <div><strong>Payment Status</strong><span>Balance due: BDT 0</span></div>
                    <b>{settlementAdjustment > 0.009 ? "SETTLED" : "PAID IN FULL"}</b>
                  </div>
                ) : reviewNeeded ? null : (
                  <div className="lvDueBlock">
                    {!dueOnly && <div className="lvDueRow"><strong>Payment Status</strong><b>{paid > 0.009 ? "PARTIALLY PAID" : "UNPAID"}</b></div>}
                    {dueOnly && <div className="lvDueRow"><strong>Outstanding balance (BDT)</strong><b>{amountText(due)}</b></div>}
                    <div className="lvWordsRow"><strong>Balance in words</strong><span>{amountInWords(due)}</span></div>
                  </div>
                )}
              </section>

              <footer className="lvInvoiceFooter">
                <div className="lvFooterOffice">
                  <strong>LAND VIEW Architects &amp; Engineers</strong>
                  <span>F. Rahman AC Market (2nd Floor), SSK Road, Feni Sadar, Feni</span>
                  <span>+88 0140 80 80 400 · +88 01902 500 400</span>
                </div>
                <div className="lvInvoiceFooterDetails">
                  <span>Generated {new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" }).format(new Date(result.document?.generatedAt || Date.now()))}</span>
                  <span><DeveloperCreditLink showPrintUrl /></span>
                </div>
              </footer>
            </article>
          );
        })}
      </section>

      <style>{`
        .lvInvoiceOriginal .${styles.verificationRef}{display:none!important}

        @media screen {.lv-invoice-sample-root>.lvInvoiceOriginal{display:none!important}}
        @media print {
          .lvInvoiceSampleNotice{font-size:7pt;padding:1mm;margin-bottom:2mm;border:1px solid #d6dbe0;background:#fff9e8;color:#946200;text-align:center}
          .lvInvoiceOriginal .${styles.printSheets}{display:none!important}
          .lvInvoiceRevampPrint.${styles.printSheets}{display:block!important}
          .lvInvoicePage.${styles.printPage}{padding:7mm 7.5mm 7mm!important;font-family:Arial,Helvetica,sans-serif!important;color:#111!important}

          .lvInvoiceHeader{display:grid!important;grid-template-columns:1.28fr .92fr 23mm!important;gap:4mm!important;align-items:start!important;border-bottom:.75mm solid ${documentA4.green}!important;padding-bottom:2.7mm!important;margin-bottom:3mm!important}
          .lvBrandBlock{display:flex!important;flex-direction:column!important;min-width:0!important}
          .lvBrandLockup{display:flex!important;align-items:center!important;gap:2.4mm!important}
          .lvBrandLockup img{display:block!important;width:17mm!important;height:17mm!important;object-fit:contain!important}
          .lvBrandLockup>div{display:flex!important;flex-direction:column!important;min-width:0!important}
          .lvBrandLockup strong{font-size:16.5pt!important;line-height:1!important;white-space:nowrap!important;color:#111!important}
          .lvBrandLockup strong span{color:${documentA4.greenText}!important}
          .lvBrandLockup small{font-size:7.8pt!important;letter-spacing:.28px!important;margin-top:1mm!important;white-space:nowrap!important;color:#222!important}
          .lvBrandBlock em{font-style:normal!important;font-size:7.6pt!important;color:#666!important;margin:1.2mm 0 0 19.4mm!important}
          .lvTitleBlock{display:flex!important;flex-direction:column!important;align-items:flex-end!important;text-align:right!important;padding-top:.6mm!important}
          .lvTitleBlock small{font-size:7.8pt!important;color:#555!important;margin-bottom:1.4mm!important}
          .lvTitleBlock b{font-size:11pt!important;color:#111!important;white-space:nowrap!important}
          .lvTitleBlock strong{font-size:13pt!important;color:${documentA4.navy}!important;margin-top:.8mm!important;text-transform:capitalize!important;white-space:nowrap!important}
          .lvQrBlock{display:flex!important;flex-direction:column!important;align-items:center!important;gap:.8mm!important}
          .lvQrBlock img,.lvQrPlaceholder{width:19mm!important;height:19mm!important;background:#fff!important;border:1px solid #cfd4d8!important;box-sizing:border-box!important}
          .lvQrPlaceholder{display:grid!important;place-items:center!important;color:#777!important;font-size:7.5pt!important}
          .lvQrBlock small{font-size:7.2pt!important;color:#555!important;white-space:nowrap!important}

          .lvInfoBoard{border:1px solid #aeb6bd!important;margin-bottom:3.4mm!important;width:100%!important;box-sizing:border-box!important}
          .lvInfoRow{display:grid!important;grid-template-columns:25mm minmax(0,1.18fr) 25mm minmax(0,.82fr)!important}
          .lvInfoRow span{background:#091536!important;color:#fff!important;font-size:8.1pt!important;font-weight:700!important;white-space:nowrap!important}
          .lvInfoRow span,.lvInfoRow strong{padding:1.3mm 1.7mm!important;min-height:6.5mm!important;display:flex!important;align-items:center!important;box-sizing:border-box!important;border-right:1px solid #c8ced3!important;border-bottom:1px solid #c8ced3!important}
          .lvInfoRow strong{background:#fff!important;color:#111!important;font-size:8.3pt!important;font-weight:700!important;min-width:0!important;overflow-wrap:anywhere!important}
          .lvInfoRow>*:last-child{border-right:0!important}
          .lvInfoRow:last-child>*{border-bottom:0!important}

          .lvInvoiceBody{width:100%!important;box-sizing:border-box!important}
          .lvSectionTitle{display:flex!important;align-items:center!important;justify-content:center!important;gap:1.2mm!important;margin:0 0 1.8mm!important;font-size:14pt!important;color:#111!important;line-height:1.1!important;text-align:center!important;white-space:nowrap!important}
          .lvSectionTitle:before,.lvSectionTitle:after{content:""!important;height:.35mm!important;background:#39aa08!important;flex:1!important}
          .lvSectionTitle:before{margin-right:4mm!important}.lvSectionTitle:after{margin-left:4mm!important}
          .lvSectionTitle span{font-weight:800!important}.lvSectionTitle b{color:#091536!important;font-weight:800!important}
          .lvDepositTitle{margin-top:3.8mm!important}

          .lvTableWrap{width:100%!important;border:1px solid #cbd1d6!important;box-sizing:border-box!important;overflow:hidden!important}
          .lvInvoiceTable{width:100%!important;border-collapse:collapse!important;table-layout:fixed!important;font-size:8.3pt!important;color:#111!important}
          .lvInvoiceTable th{background:#091536!important;color:#fff!important;padding:1.55mm 1.7mm!important;font-size:7.8pt!important;font-weight:800!important;border-right:1px solid #cbd1d6!important;white-space:nowrap!important}
          .lvInvoiceTable td{padding:1.45mm 1.7mm!important;border-top:1px solid #d6dbe0!important;border-right:1px solid #d6dbe0!important;line-height:1.15!important;box-sizing:border-box!important;overflow-wrap:anywhere!important}
          .lvInvoiceTable th:last-child,.lvInvoiceTable td:last-child{border-right:0!important}
          .lvInvoiceTable tbody tr:nth-child(even){background:#fafbfb!important}
          .lvInvoiceTable th:first-child,.lvInvoiceTable td:first-child{text-align:center!important}
          .lvInvoiceTable th:last-child,.lvInvoiceTable td:last-child{text-align:right!important;white-space:nowrap!important}
          .lvEmptyRow{text-align:center!important;color:#666!important;padding:3mm!important}

          .lvBillTable col:nth-child(1){width:7%!important}.lvBillTable col:nth-child(2){width:42%!important}.lvBillTable col:nth-child(3){width:18%!important}.lvBillTable col:nth-child(4){width:12%!important}.lvBillTable col:nth-child(5){width:21%!important}
          .lvBillTable th:nth-child(3),.lvBillTable td:nth-child(3),.lvBillTable th:nth-child(4),.lvBillTable td:nth-child(4){text-align:center!important}
          .lvBillTable th:nth-child(5),.lvBillTable td:nth-child(5){text-align:right!important;white-space:nowrap!important}
          .lvEngineeringBillTable col:nth-child(1){width:7%!important}.lvEngineeringBillTable col:nth-child(2){width:42%!important}.lvEngineeringBillTable col:nth-child(3){width:17%!important}.lvEngineeringBillTable col:nth-child(4){width:16%!important}.lvEngineeringBillTable col:nth-child(5){width:18%!important}
          .lvEngineeringBillTable th:nth-child(3),.lvEngineeringBillTable td:nth-child(3),.lvEngineeringBillTable th:nth-child(4),.lvEngineeringBillTable td:nth-child(4),.lvEngineeringBillTable th:nth-child(5),.lvEngineeringBillTable td:nth-child(5){text-align:right!important;white-space:nowrap!important}
          .lvEngineeringBillTable td:nth-child(4){color:#206c08!important;font-weight:800!important}
          .lvEngineeringBillTable td:nth-child(5){color:#111!important;font-weight:800!important}
          .lvInvoiceRevampRoot .lvInvoicePage .lvBillTable.lvUndiscountedEngineeringBillTable col:nth-child(1){width:8%!important}
          .lvInvoiceRevampRoot .lvInvoicePage .lvBillTable.lvUndiscountedEngineeringBillTable col:nth-child(2){width:72%!important}
          .lvInvoiceRevampRoot .lvInvoicePage .lvBillTable.lvUndiscountedEngineeringBillTable col:nth-child(3){width:20%!important}
          .lvInvoiceRevampRoot .lvInvoicePage .lvBillTable.lvUndiscountedEngineeringBillTable th:nth-child(3),.lvInvoiceRevampRoot .lvInvoicePage .lvBillTable.lvUndiscountedEngineeringBillTable td:nth-child(3){text-align:right!important}

          .lvTotalsBlock{width:100%!important;margin-top:0!important;border:1px solid #cbd1d6!important;border-top:0!important;box-sizing:border-box!important}
          .lvTotalsBlock>div{display:grid!important;grid-template-columns:minmax(0,1fr) 42mm!important;align-items:center!important;min-height:6.6mm!important;border-top:1px solid #d6dbe0!important}
          .lvTotalsBlock>div:first-child{border-top:0!important}
          .lvTotalsBlock span,.lvTotalsBlock strong{padding:1.45mm 2mm!important;font-size:8.5pt!important;box-sizing:border-box!important}
          .lvTotalsBlock span{font-weight:700!important}.lvTotalsBlock strong{text-align:right!important;border-left:1px solid #d6dbe0!important;font-variant-numeric:tabular-nums!important}
          .lvGrandTotal{background:#091536!important;color:#fff!important}
          .lvGrandTotal span,.lvGrandTotal strong{font-size:10pt!important;font-weight:900!important;color:#fff!important;border-color:rgba(255,255,255,.45)!important}
          .lvInvoiceBalanceDue{background:#f3f8f1!important}
          .lvInvoiceBalanceDue span,.lvInvoiceBalanceDue strong{color:#091536!important;font-weight:900!important}
          .lvAllocationReviewBlock{margin-top:2.6mm!important;border:1px solid #d4963c!important;background:#fffaf0!important;padding:2.4mm!important;box-sizing:border-box!important}
          .lvAllocationReviewBlock strong{display:block!important;color:#9b5610!important;font-size:9pt!important}
          .lvAllocationReviewBlock p{margin:1.4mm 0 0!important;font-size:8pt!important;line-height:1.3!important;color:#664a25!important}

          .lvDepositTable col:nth-child(1){width:8%!important}.lvDepositTable col:nth-child(2){width:16%!important}.lvDepositTable col:nth-child(3){width:56%!important}.lvDepositTable col:nth-child(4){width:20%!important}
          .lvDepositTable th:nth-child(2),.lvDepositTable td:nth-child(2){text-align:center!important;white-space:nowrap!important}
          .lvDepositTable th:nth-child(4),.lvDepositTable td:nth-child(4){text-align:right!important;white-space:nowrap!important}
          .lvPaymentTotal{display:grid!important;grid-template-columns:minmax(0,80%) minmax(0,20%)!important;border:1px solid #d6dbe0!important;font-weight:800!important;font-variant-numeric:tabular-nums!important;background:#fff!important;color:#111!important}
          .lvPaymentTotal span,.lvPaymentTotal strong{padding:1mm 1.5mm!important}
          .lvPaymentTotal strong{text-align:right!important;border-left:1px solid #d6dbe0!important}

          .lvDueBlock,.lvPaidBlock{width:100%!important;margin-top:2.6mm!important;box-sizing:border-box!important}
          .lvDueBlock{border:1px solid #c3c7cc!important;background:#f3f8f1!important}
          .lvDueRow{display:grid!important;grid-template-columns:minmax(0,1fr) 45mm!important;align-items:center!important}
          .lvDueRow strong{padding:2.1mm 2.4mm!important;color:#206c08!important;font-size:10.5pt!important}
          .lvDueRow b{padding:2.1mm 2.4mm!important;background:#091536!important;color:#fff!important;text-align:right!important;font-size:12.8pt!important}
          .lvWordsRow{display:grid!important;grid-template-columns:31mm minmax(0,1fr)!important;border-top:1px solid #c3c7cc!important}
          .lvWordsRow strong,.lvWordsRow span{padding:1.9mm 2.4mm!important;font-size:9.2pt!important}.lvWordsRow strong{font-weight:800!important}.lvWordsRow span{font-weight:700!important}

          .lvPaidBlock{display:grid!important;grid-template-columns:minmax(0,1fr) 48mm!important;border:1px solid #8bc9a0!important;background:#f2fbf5!important}
          .lvPaidBlock>div{padding:2.1mm 2.5mm!important;display:flex!important;flex-direction:column!important;justify-content:center!important;gap:.7mm!important}
          .lvPaidBlock>div strong{color:#137a3a!important;font-size:10.5pt!important}.lvPaidBlock>div span{font-size:8.3pt!important;color:#2d4935!important}
          .lvPaidBlock>b{display:grid!important;place-items:center!important;background:#138a42!important;color:#fff!important;font-size:14.8pt!important;letter-spacing:.2px!important}

          .lvInvoiceFooter{position:absolute!important;left:7.5mm!important;right:7.5mm!important;bottom:5mm!important;display:grid!important;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)!important;gap:5mm!important;align-items:start!important;border-top:.5mm solid ${documentA4.green}!important;padding-top:1.7mm!important;font-size:7.5pt!important;color:#59636a!important}
          .lvFooterOffice{display:grid!important;gap:.8mm!important;line-height:1.25!important}
          .lvInvoiceFooter strong{color:#111!important;font-size:8.4pt!important}
          .lvInvoiceFooterDetails{display:flex!important;flex-direction:column!important;align-items:flex-end!important;gap:.35mm!important;text-align:right!important;line-height:1.15!important}
          .lvInvoiceFooterDetails span{display:block!important;text-align:right!important}
        }
      `}</style>
    </div>
  );
}