"use client";

import { officeAddress } from "@/lib/site-info";

import { useMemo, type ReactNode } from "react";
import DeveloperCreditLink from "@/components/developer-credit-link";
import { SERVICE_MASTER, masterRank } from "@/lib/service-master.mjs";
import { type ProposalBundle, type ProposalItem } from "@/lib/proposal-api";
import type { SheetInvoices } from "@/lib/sheet-invoices";
import styles from "@/app/admin/finance/invoices/invoice.module.css";
import { sortServicesByStandardOrder, standardServiceLabel } from "@/lib/service-order";

const ENGINEERING_SERVICES = new Set([
  "architectural design","structural design","3d design","3d design exterior","3d design - exterior","re-design fees","electrical design","plumbing design","estimate & costing","plan approval design","architectural & structural design book","a4 site book","3d design book","electrical design book","plumbing design book","soil test book","site visit - soil test day","municipality approval sheet","digital survey report",
]);
const SUPERVISION_SERVICES = new Set(["site supervision","supervision"]);

function normalize(value: unknown) { return String(value ?? "").trim().toLowerCase(); }
function firstText(record: Record<string, unknown> | null | undefined, keys: string[]) { if (!record) return ""; for (const key of keys) { const value = String(record[key] ?? "").trim(); if (value) return value; } return ""; }
// Explicit saved category is authoritative. The master and legacy names
// are only fallbacks; a moved service must never appear in two categories.
function categoryOf(item: ProposalItem): "Engineering" | "Others" | "Supervision" {
  const category = normalize(item.Category).replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (["engineering", "engineering bill", "design books", "design book"].includes(category)) return "Engineering";
  if (["others", "other", "others bill", "other bill", "other services", "other services bill"].includes(category)) return "Others";
  if (["supervision", "supervision bill"].includes(category)) return "Supervision";
  const service = normalize(standardServiceLabel(item.Service) || item.Service);
  const master = SERVICE_MASTER.find((entry) => normalize(entry.name) === service);
  if (master) return master.category === "Engineering Bill" ? "Engineering" : master.category === "Supervision Bill" ? "Supervision" : "Others";
  if (SUPERVISION_SERVICES.has(service)) return "Supervision";
  return ENGINEERING_SERVICES.has(service) ? "Engineering" : "Others";
}
function roundMoney(value: number) { return Math.round(value * 100) / 100; }
function grossOf(item: ProposalItem) {
  const quantity = Math.round(Math.max(0, Number(item.Quantity) || 0) * 100);
  const rate = Math.round(Math.max(0, Number(item.Rate) || 0) * 100);
  return Math.round(quantity * rate / 100) / 100;
}
function serviceDiscountOf(item: ProposalItem) { return Math.min(grossOf(item), roundMoney(Math.max(0, Number(item.Discount) || 0))); }
// The editor seeds every standard service with a zero rate. Do not print
// unused rows, but retain quoted free services with an explicit description.
function includedService(item: ProposalItem) {
  return Boolean(item.Service?.trim()) && Number(item.Quantity) > 0 &&
    (grossOf(item) > 0 || Boolean(item.Description?.trim()));
}
function allocateDiscount(base: number, totalBase: number, totalDiscount: number, previousBase: number, previousAllocated: number) {
  if (totalDiscount <= 0 || totalBase <= 0 || base <= 0) return 0;
  const cumulative = roundMoney(totalDiscount * Math.min(1, (previousBase + base) / totalBase));
  return Math.min(base, Math.max(0, roundMoney(cumulative - previousAllocated)));
}

export function toFinanceInvoice(bundle: ProposalBundle, proposalId: string): SheetInvoices {
  const proposal = bundle.proposal;
  const included = bundle.items.filter(includedService);
  const engineeringItems = sortServicesByStandardOrder(included.filter(item => categoryOf(item) === "Engineering"));
  const supervisionItems = sortServicesByStandardOrder(included.filter(item => categoryOf(item) === "Supervision"));
  const otherItems = included.filter(item => categoryOf(item) === "Others")
    .sort((a, b) => masterRank("Other Services Bill", a.Service) - masterRank("Other Services Bill", b.Service));

  const sourceGroups = [
    { name: "Engineering", items: engineeringItems },
    { name: "Others", items: otherItems },
    { name: "Supervision", items: supervisionItems },
  ].filter((group) => group.items.length > 0);

  const totalGross = sourceGroups.reduce((sum, group) => sum + group.items.reduce((inner, item) => inner + grossOf(item), 0), 0);
  const totalServiceDiscount = sourceGroups.reduce((sum, group) => sum + group.items.reduce((inner, item) => inner + serviceDiscountOf(item), 0), 0);
  const combinedDiscount = Math.min(totalGross, Math.max(0, Number(proposal.Discount) || 0));
  const additionalDiscount = Math.max(0, Math.min(totalGross - totalServiceDiscount, combinedDiscount - totalServiceDiscount));
  const totalBaseAfterServiceDiscount = Math.max(0, totalGross - totalServiceDiscount);
  let previousBase = 0;
  let previousAllocated = 0;

  const invoices = sourceGroups.map((group) => {
    const gross = group.items.reduce((sum, item) => sum + grossOf(item), 0);
    const serviceDiscount = group.items.reduce((sum, item) => sum + serviceDiscountOf(item), 0);
    const base = Math.max(0, gross - serviceDiscount);
    const allocatedAdditional = allocateDiscount(base, totalBaseAfterServiceDiscount, additionalDiscount, previousBase, previousAllocated);
    previousBase = roundMoney(previousBase + base);
    previousAllocated = roundMoney(previousAllocated + allocatedAdditional);
    const discount = Math.min(gross, roundMoney(serviceDiscount + allocatedAdditional));

    return {
      name: group.name,
      items: group.items.map((item) => {
        const amount = grossOf(item);
        const itemDiscount = serviceDiscountOf(item);
        const label = item.Description ? `${standardServiceLabel(item.Service) || item.Service} — ${item.Description}` : (standardServiceLabel(item.Service) || item.Service);
        return {
          service: label,
          price: String(Number(item.Rate) || 0),
          quantity: String(Number(item.Quantity) || 0),
          amount,
          billDiscount: itemDiscount,
          billNetAmount: Math.max(0, roundMoney(amount - itemDiscount)),
        };
      }),
      payments: [],
      gross,
      discount,
      paid: 0,
      due: Math.max(0, roundMoney(gross - discount)),
    };
  });

  return {
    id: proposal.Proposal_ID || proposalId,
    client: {
      fileId: proposal.Converted_Project_ID || "Not assigned yet",
      name: proposal.Client_Name || "",
      address: proposal.Address || proposal.Project_Location || "",
      phone: proposal.Phone || "",
      floor: proposal.Floors || "",
      type: proposal.Project_Type || "",
      area: proposal.Plot_Area || "",
      referredBy: proposal.Referred_By || firstText(bundle.prospect, ["referred_by", "Referred_By", "Referred By"]) || proposal.Source || firstText(bundle.prospect, ["source", "Source"]),
      refContact: proposal.Ref_Contact || firstText(bundle.prospect, ["ref_contact", "Ref_Contact", "Ref. Contact", "Ref Contact", "Referral_Contact", "Referral Contact", "Referral_Phone", "Referral Phone", "Reference_Contact", "Reference Contact"]),
      issueDate: proposal.Created_At || "",
      status: proposal.Converted_Project_ID ? "Converted to Project" : (proposal.Status || "Proposal"),
    },
    invoices,
    totals: {
      gross: invoices.reduce((sum, item) => sum + item.gross, 0),
      discount: invoices.reduce((sum, item) => sum + item.discount, 0),
      paid: 0,
      due: invoices.reduce((sum, item) => sum + item.due, 0),
    },
  };
}

// Compact conditions of engagement; no change to saved or accepted records.
const AGREEMENT = [
  ["01", "Scope & additional work", "Only the listed services and deliverables are included. Any change to scope, floor count, area, occupancy or requirements requires prior written agreement on fees and time."],
  ["02", "Fees, payment & release", "The Client shall pay the agreed fees when due. Advances are credited to the relevant services. Work may continue after billing; final deliverables are released only after the corresponding outstanding fees are settled."],
  ["03", "Commencement & programme", "Work begins after acceptance, agreed advance and receipt of required information. The Consultant shall perform the agreed services with reasonable professional skill and care. Delayed information, decisions, payments or approvals may extend the programme."],
  ["04", "Client information & cooperation", "The Client shall supply accurate ownership documents, survey data, requirements and safe site access, and provide timely decisions. Consequences attributable to inaccurate information or withheld cooperation remain with the responsible party."],
  ["05", "Design revision & construction changes", "Reasonable in-scope design revisions are included during development. Major redesign or post-approval changes require written agreement. Construction deviations require prior written technical approval; the Consultant is not responsible for damage attributable to unauthorized deviations or improper execution."],
  ["06", "Authority approvals & third-party costs", "Approval assistance is included only where listed. Authorities control their decisions and processing times. Government fees, applicable taxes, testing and other external charges are borne by the Client unless expressly included."],
  ["07", "Site supervision & contractor responsibility", "Supervision, if included, is limited to the agreed inspections and technical guidance; it is not continuous management unless expressly agreed. Contractors remain responsible for workmanship, labour, procurement and site safety."],
  ["08", "Design ownership & confidentiality", "The Consultant retains intellectual property in drawings, models and calculations; after payment the Client may use them only for the agreed project. Both parties protect confidential information except for authorized project use or lawful disclosure."],
  ["09", "Suspension, termination & reconciliation", "Either party may terminate by written notice. The Consultant may suspend services for overdue payment or missing essential information after notice. Completed work and properly incurred expenses remain payable; any refundable advance is reconciled."],
  ["10", "Unavoidable delay & dispute resolution", "Neither party is responsible for delay beyond reasonable control. Disputes shall first be addressed through good-faith discussion, then under applicable Bangladesh law. Nothing limits a liability or remedy that cannot lawfully be limited."],
  ["11", "Validity, acceptance & written changes", "Acceptance must occur within the stated validity period unless extended in writing. The signed proposal, agreed payment schedule and any signed amendments record the parties’ agreement. Prior accepted agreements are unchanged unless both parties agree in writing."],
] as const;

const currency = (value: number) => new Intl.NumberFormat("en-BD", {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(value);
const headingFor = (name: string) => name === "Others" ? "Other Services Bill Proposal" : name + " Bill Proposal";
const dateText = (value: string | undefined) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).format(date);
};

type InvoiceCategory = SheetInvoices["invoices"][number];
type ProposalBillingItem = InvoiceCategory["items"][number] & { billDiscount?: number; billNetAmount?: number };

// These class names and data attributes are the existing measured A4 export
// contract. The preview, Print / Save PDF and JPG all use the same page markup.
function ProposalPage({result, title, page, total, children}: {result: SheetInvoices; title: string; page: number; total: number; children: ReactNode}) {
  return <article className="lvInvoicePage lvProposalPage" data-document-template="a4-v10.3">
    <header className="lvProposalHeader">
      <div className="lvProposalBrand">
        {/* Existing public LAND VIEW logo, shared with the website. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/land-view-logo.svg" alt="LAND VIEW logo" />
        <div><strong>LAND <b>VIEW</b></strong><small>Architects &amp; Engineers</small></div>
      </div>
      <div className="lvProposalRef">
        <small data-a4-page-counter>Page {page} of {total}</small>
        <strong>{title}</strong><span>{result.id}</span><span>{dateText(result.client.issueDate)}</span>
      </div>
    </header>
    <section className="lvInvoiceBody lvProposalBody">{children}</section>
    <footer className="lvInvoiceFooter lvProposalFooter">
      <div><strong>LAND VIEW Architects &amp; Engineers</strong><span>{officeAddress}</span><span>www.landview.com.bd</span></div>
      <div><span>+88 01902 500 400</span><span>landviewcivil@gmail.com</span><span><DeveloperCreditLink showPrintUrl /></span></div>
    </footer>
  </article>;
}

function CategoryProposal({category}: {category: InvoiceCategory}) {
  const engineering = category.name === "Engineering";
  const showDiscount = category.items.some(item => Number((item as ProposalBillingItem).billDiscount) > 0);
  const serviceDiscount = roundMoney(category.items.reduce((sum, item) => sum + Number((item as ProposalBillingItem).billDiscount || 0), 0));
  const extraDiscount = roundMoney(Math.max(0, category.discount - serviceDiscount));
  return <>
    <h2 className="lvProposalHeading" data-a4-heading>Proposed services</h2>
    <div className="lvProposalTableWrap" data-a4-table>
      <table className="lvProposalTable">
        <thead><tr><th>SL</th><th>Service description</th>{!engineering && <><th>Qty</th><th>Rate</th></>}<th>Amount (BDT)</th>{showDiscount && <><th>Discount</th><th>Net (BDT)</th></>}</tr></thead>
        <tbody>{category.items.map((item, index) => {
          const line = item as ProposalBillingItem;
          return <tr key={index}><td>{index + 1}</td><td>{item.service}</td>{!engineering && <><td>{item.quantity}</td><td>{currency(Number(item.price))}</td></>}<td>{currency(item.amount)}</td>{showDiscount && <><td>{currency(Number(line.billDiscount || 0))}</td><td>{currency(Number(line.billNetAmount ?? item.amount))}</td></>}</tr>;
        })}</tbody>
      </table>
    </div>
    <div className="lvProposalTotals">
      <div><span>Service subtotal (BDT)</span><strong>{currency(category.gross)}</strong></div>
      {serviceDiscount > 0 && <div><span>Service discounts</span><strong>- {currency(serviceDiscount)}</strong></div>}
      {extraDiscount > 0 && <div><span>Allocated proposal discount</span><strong>- {currency(extraDiscount)}</strong></div>}
      <div className="primary"><span>Net proposed fee (BDT)</span><strong>{currency(category.due)}</strong></div>
    </div>
    <div className="lvProposalNote">The fees above cover the listed services only, subject to acceptance and the final agreement. This is a proposal, not an issued invoice or receipt.</div>
  </>;
}

const pageCss = `
.lvProposalV2 .lvProposalPage{position:relative;box-sizing:border-box;width:210mm;min-height:296mm;padding:13mm 14mm 24mm;background:#fff;color:#26342e;font:10pt/1.4 Arial,Helvetica,sans-serif;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.lvProposalPage *{box-sizing:border-box}
.lvProposalPage .lvProposalHeader{display:flex;justify-content:space-between;gap:5mm;align-items:center;padding-bottom:4mm;border-bottom:1mm solid #176044;margin-bottom:6mm}
.lvProposalPage .lvProposalBrand{display:flex;align-items:center;gap:3mm;min-width:0}
.lvProposalPage .lvProposalBrand img{width:20mm;height:20mm;object-fit:contain;flex:none}
.lvProposalPage .lvProposalBrand strong{display:block;font-size:21pt;letter-spacing:.3pt;line-height:1.05;color:#173e31;white-space:nowrap}
.lvProposalPage .lvProposalBrand strong b{color:#176044}
.lvProposalPage .lvProposalBrand small{display:block;font-size:9pt;font-weight:600;margin-top:1mm;color:#40564a}
.lvProposalPage .lvProposalRef{text-align:right;font-size:8.5pt;line-height:1.4;color:#52645b;max-width:80mm}
.lvProposalPage .lvProposalRef>*{display:block}
.lvProposalPage .lvProposalRef strong{color:#173e31;font-size:12pt}
.lvProposalPage .lvProposalBody{display:flow-root;width:100%;color:#26342e}
.lvProposalPage h1{font-size:25pt;line-height:1.14;color:#173e31;margin:0 0 6mm}
.lvProposalPage h2{font-size:13pt;line-height:1.2;color:#176044;margin:4mm 0 2mm}
.lvProposalPage p{margin:0 0 3mm;line-height:1.45}
.lvProposalPage .lvProposalDetails{display:grid;grid-template-columns:1fr 1fr;gap:2mm 5mm;background:#f0f5f2;border:1px solid #d9e5dd;padding:4mm;margin-bottom:5mm;font-size:9pt}
.lvProposalPage .lvProposalDetails span{display:block;color:#52645b;font-size:8pt}
.lvProposalPage .lvProposalDetails strong{display:block;color:#233f31;white-space:pre-wrap}
.lvProposalPage .lvProposalTable{width:100%;border-collapse:collapse;table-layout:fixed;margin:0 0 3mm}
.lvProposalPage .lvProposalTable th,.lvProposalPage .lvProposalTable td{border-bottom:1px solid #dce5df;padding:2.5mm 1.8mm;text-align:right;font-size:9pt;vertical-align:top}
.lvProposalPage .lvProposalTable th{background:#176044;color:#fff;font-size:8.5pt}
.lvProposalPage .lvProposalTable th:first-child,.lvProposalPage .lvProposalTable td:first-child{width:9%;text-align:center}
.lvProposalPage .lvProposalTable th:nth-child(2),.lvProposalPage .lvProposalTable td:nth-child(2){width:36%;text-align:left}
.lvProposalPage .lvProposalTable.lvSummaryTable th:first-child,.lvProposalPage .lvProposalTable.lvSummaryTable td:first-child{width:68%;text-align:left}
.lvProposalPage .lvProposalTable.lvSummaryTable th:nth-child(2),.lvProposalPage .lvProposalTable.lvSummaryTable td:nth-child(2){width:32%;text-align:right}
.lvProposalPage .lvProposalTable tr:nth-child(even) td{background:#f4f7f5}
.lvProposalPage .lvProposalTotals{margin:4mm 0 5mm auto;width:65%;border:1px solid #d4e1d9}
.lvProposalPage .lvProposalTotals>div{display:flex;align-items:center;justify-content:space-between;gap:3mm;padding:2.2mm 3mm;border-bottom:1px solid #d4e1d9}
.lvProposalPage .lvProposalTotals>div:last-child{border:0}
.lvProposalPage .lvProposalTotals .primary{background:#176044;color:white;font-size:11pt;font-weight:bold}
.lvProposalPage .lvProposalNote{padding:3mm 4mm;background:#eef5f0;border-left:1mm solid #176044;margin:3mm 0;font-size:9pt;white-space:pre-wrap}
.lvProposalPage .lvAgreementHeading{font-size:21pt;line-height:1.15;margin:0 0 2.5mm;color:#173e31}
.lvProposalPage .lvAgreementIntro{font-size:10pt;line-height:1.45;margin:0 0 4mm;color:#43554c}
.lvProposalPage .lvProposalClause{display:grid;grid-template-columns:11mm minmax(0,1fr);gap:3mm;padding:4mm 0;border-bottom:1px solid #dce5df;break-inside:avoid;font-size:11pt;line-height:1.45}
.lvProposalPage .lvProposalClause:last-child{border-bottom:0}
.lvProposalPage .lvClauseNo{font-size:11pt;font-weight:700;color:#176044;text-align:center;background:#eef5f0;align-self:start;padding:1.1mm .5mm}
.lvProposalPage .lvProposalClause b{display:block;color:#173e31;font-size:11.5pt;margin-bottom:1mm}
.lvProposalPage .lvAcceptanceSummary{display:grid;grid-template-columns:minmax(0,1fr) 58mm;border:1px solid #d4e1d9;margin:0 0 3mm;break-inside:avoid}
.lvProposalPage .lvAcceptanceSummary>div:first-child{padding:3mm 4mm}
.lvProposalPage .lvAcceptanceSummary span{display:block;font-size:8.5pt;color:#52645b}
.lvProposalPage .lvAcceptanceSummary strong{display:block;font-size:10pt;color:#173e31;overflow-wrap:anywhere}
.lvProposalPage .lvAcceptanceFee{padding:3mm 4mm;background:#176044;color:white;display:flex;flex-direction:column;justify-content:center}
.lvProposalPage .lvAcceptanceFee span,.lvProposalPage .lvAcceptanceFee strong{color:#fff}
.lvProposalPage .lvAcceptanceFee strong{font-size:17pt;line-height:1.15;margin-top:1.5mm}
.lvProposalPage .lvAcceptanceDeclaration{border-left:1mm solid #176044;padding:3mm 4mm;background:#f0f5f2;margin:0 0 3.5mm;break-inside:avoid}
.lvProposalPage .lvAcceptanceDeclaration p{font-size:10pt;line-height:1.45;margin:0 0 2mm}
.lvProposalPage .lvAcceptanceDeclaration p:last-child{margin-bottom:0}
.lvProposalPage .lvAcceptanceBlock{break-inside:avoid;margin:0 0 3mm}
.lvProposalPage .lvAcceptanceBlock h2{margin:0 0 1.5mm}
.lvProposalPage .lvPaymentTable{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9pt}
.lvProposalPage .lvPaymentTable th,.lvProposalPage .lvPaymentTable td{border:1px solid #cddcd2;padding:1.6mm 2mm;text-align:left;vertical-align:middle}
.lvProposalPage .lvPaymentTable th{background:#176044;color:white;font-size:8.5pt}
.lvProposalPage .lvPaymentTable td{height:8mm}
.lvProposalPage .lvPaymentTable th:nth-child(1){width:43%}
.lvProposalPage .lvPaymentTable th:nth-child(2){width:28%}
.lvProposalPage .lvPaymentHint{font-size:8.5pt;color:#52645b;margin:1.8mm 0 0!important}
.lvProposalPage .lvSignatureGrid{display:grid;grid-template-columns:1fr 1fr;gap:4mm;break-inside:avoid}
.lvProposalPage .lvSignatureBox{border:1px solid #cddcd2;padding:3mm;min-width:0}
.lvProposalPage .lvSignatureBox h3{font-size:10.5pt;margin:0;color:#173e31}
.lvProposalPage .lvSignatureSpace{min-height:15mm;border-bottom:1px solid #51645a;margin-bottom:1mm}
.lvProposalPage .lvSignatureLabel{font-size:8pt;color:#52645b;display:block;margin-bottom:2mm}
.lvProposalPage .lvSignLine{display:flex;align-items:baseline;gap:1.5mm;margin-top:2mm;font-size:8.5pt}
.lvProposalPage .lvSignLine>span{flex:none}
.lvProposalPage .lvSignLine>i{border-bottom:1px solid #83968b;min-width:8mm;flex:1;height:3mm}
.lvProposalPage .lvSealAndWitness{display:grid;grid-template-columns:1fr 44mm;gap:4mm;margin-top:3mm;break-inside:avoid}
.lvProposalPage .lvWitnessBox{border:1px solid #cddcd2;padding:2.5mm;font-size:8.5pt}
.lvProposalPage .lvWitnessBox b{color:#173e31;font-size:9pt}
.lvProposalPage .lvSealBox{border:1px dashed #83968b;min-height:22mm;padding:2mm;text-align:center;font-size:8pt;color:#52645b}
.lvProposalPage .lvProposalFooter{position:absolute;left:14mm;right:14mm;bottom:8mm;display:flex;justify-content:space-between;gap:5mm;border-top:.45mm solid #176044;padding-top:2mm;font-size:8pt;line-height:1.3;color:#52645b}
.lvProposalPage .lvProposalFooter>div{min-width:0;overflow-wrap:anywhere}.lvProposalPage .lvProposalFooter>div:first-child{flex:1}.lvProposalPage .lvProposalFooter>div:last-child{flex:0 0 auto}.lvProposalPage .lvProposalFooter span{display:block}
.lvProposalPage .lvProposalFooter>div:last-child{text-align:right}
.lvProposalPage .lvProposalFooter a{color:inherit}
`;

export default function ProposalFinanceBillingDocument({ bundle }: { bundle: ProposalBundle }) {
  const result = useMemo(() => toFinanceInvoice(bundle, bundle.proposal.Proposal_ID || ""), [bundle]);
  const proposal = bundle.proposal;
  const categories = result.invoices;
  const totalPages = categories.length + 4;
  const validity = proposal.Valid_Until ? "Until " + dateText(proposal.Valid_Until) : (Number(proposal.Validity_Days) || 30) + " days from issue";
  const archived = Boolean(proposal.Converted_Project_ID) || /accepted|converted|rejected|cancelled|canceled|expired/i.test(proposal.Status || "");
  const details = [
    ["Client", result.client.name], ["Project", proposal.Project_Title || result.client.type],
    ["Project location", proposal.Project_Location || result.client.address], ["Contact", result.client.phone],
    ["Plot area", result.client.area], ["Floor / story", result.client.floor], ["Validity", validity], ["Status", result.client.status],
  ];
  const mismatch = (proposal.Gross_Amount != null && Math.abs(Number(proposal.Gross_Amount) - result.totals.gross) > 0.009) ||
    (proposal.Discount != null && Math.abs(Number(proposal.Discount) - result.totals.discount) > 0.009) ||
    (proposal.Net_Amount != null && Math.abs(Number(proposal.Net_Amount) - result.totals.due) > 0.009);
  return <section className="proposal-finance-billing" id="proposal-preview">
    <style>{`
      .proposal-finance-billing{margin-top:18px}
      @media screen{
        ${pageCss}
        .lvProposalV2>.lvInvoiceRevampPrint{display:block!important;overflow-x:auto;width:100%}
        .lvProposalV2 .lvProposalPage{display:flex;flex-direction:column;margin:0 auto 18px;box-shadow:0 3px 18px #0002;padding-bottom:8mm}
        .lvProposalPage .lvProposalFooter{position:static;margin-top:auto;padding-top:3mm}
      }
      @media print{
        ${pageCss}
        .lvProposalV2 .lvProposalPage{display:block!important;position:relative!important;height:296mm!important;min-height:296mm!important;max-height:296mm!important;overflow:hidden!important;margin:0!important;break-after:page;page-break-after:always}
        .lvProposalPage:last-child{break-after:auto;page-break-after:auto}
        .lvProposalV2 .lvProposalPage .lvProposalFooter{margin:0!important}
        .lvProposalV2 .lvInvoiceRevampPrint{display:block!important}
        /* The measured export host must be the only print content, in normal
           flow. Its generic measurement CSS otherwise cancels page breaks. */
        @page{size:210mm 297mm;margin:0}
        html:has(> body > [data-lv-v4-print] > .lvProposalV2),body:has(> [data-lv-v4-print] > .lvProposalV2){display:block!important;width:210mm!important;max-width:210mm!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;overflow:visible!important;position:static!important;background:#fff!important}
        body:has(> [data-lv-v4-print] > .lvProposalV2)>:not([data-lv-v4-print]){display:none!important}
        body > [data-lv-v4-print]:has(> .lvProposalV2){display:block!important;position:static!important;left:auto!important;top:auto!important;width:210mm!important;height:auto!important;margin:0!important;padding:0!important;overflow:visible!important;visibility:visible!important;z-index:auto!important;box-shadow:none!important}
        body > [data-lv-v4-print] > .lvProposalV2,body > [data-lv-v4-print] > .lvProposalV2 > .lvInvoiceRevampPrint{position:static!important;display:block!important;width:210mm!important;height:auto!important;margin:0!important;padding:0!important;overflow:visible!important;visibility:visible!important;transform:none!important}
        body > [data-lv-v4-print] > .lvProposalV2 > .lvInvoiceRevampPrint *{visibility:visible!important}
        body > [data-lv-v4-print] > .lvProposalV2 > .lvInvoiceRevampPrint > article.lvProposalPage{display:block!important;width:210mm!important;height:296mm!important;min-height:296mm!important;max-height:296mm!important;margin:0!important;box-sizing:border-box!important;box-shadow:none!important;break-before:auto!important;page-break-before:auto!important;break-inside:avoid!important;page-break-inside:avoid!important;break-after:page!important;page-break-after:always!important}
        body > [data-lv-v4-print] > .lvProposalV2 > .lvInvoiceRevampPrint > article.lvProposalPage:last-child{break-after:auto!important;page-break-after:auto!important}
      }
    `}</style>
    {mismatch ? <div className="lvProposalV2" role="alert">Saved proposal totals do not reconcile with the service lines. Review and save the proposal before generating a document.</div> :
    <div className="lvInvoiceRevampRoot lvProposalV2" data-billing-id={result.id} data-document-kind="project" data-document-template="a4-v10.3">
      <section className={`${styles.printSheets} lvInvoiceRevampPrint`} data-lv-billing-print="true">
        <ProposalPage result={result} title="Cover Letter" page={1} total={totalPages}>
          <h1>Proposal for Architectural<br/> &amp; Engineering Services</h1>
          <div className="lvProposalDetails">{details.map(([label,value])=><div key={label}><span>{label}</span><strong>{value || "—"}</strong></div>)}</div>
          <p>Dear {result.client.name || "Client"},</p>
          <p>Thank you for considering LAND VIEW Architects &amp; Engineers for your proposed development. We are pleased to submit our professional service proposal outlining the scope of work, applicable fees and conditions of engagement.</p>
          <p>Our objective is to deliver coordinated, practical and technically sound solutions tailored to your project requirements. The following pages detail the selected services and the terms of engagement.</p>
          <h2 data-a4-heading>Proposal summary</h2>
          <div data-a4-table><table className="lvProposalTable lvSummaryTable"><thead><tr><th>Service category</th><th>Net fee (BDT)</th></tr></thead><tbody>
            {categories.length ? categories.map(category=><tr key={category.name}><td>{headingFor(category.name)}</td><td>{currency(category.due)}</td></tr>) : <tr><td colSpan={2}>No services selected.</td></tr>}
          </tbody></table></div>
          <div className="lvProposalTotals">
            <div><span>Total gross fees (BDT)</span><strong>{currency(result.totals.gross)}</strong></div>
            {result.totals.discount > 0 && <div><span>Total discount</span><strong>- {currency(result.totals.discount)}</strong></div>}
            <div className="primary"><span>Net proposed fee (BDT)</span><strong>{currency(result.totals.due)}</strong></div>
          </div>
          {proposal.Notes?.trim() && <div className="lvProposalNote"><b>Project-specific notes</b><br/>{proposal.Notes}</div>}
          <div><p>We look forward to working with you.</p><p>Sincerely,<br/><b>Authorized Representative</b><br/>LAND VIEW Architects &amp; Engineers</p></div>
        </ProposalPage>
        {categories.map((category,index)=><ProposalPage key={category.name} result={result} title={headingFor(category.name)} page={index+2} total={totalPages}>
          <div className="lvProposalDetails"><div><span>Client</span><strong>{result.client.name || "—"}</strong></div><div><span>Project</span><strong>{proposal.Project_Title || result.client.type || "—"}</strong></div></div>
          <CategoryProposal category={category}/>
        </ProposalPage>)}
        <ProposalPage result={result} title="Terms & Conditions (1/2)" page={totalPages-2} total={totalPages}>
          <h1 className="lvAgreementHeading">Terms &amp; Conditions</h1>
          <p className="lvAgreementIntro"><b>Part I — Scope, fees &amp; service delivery.</b> LAND VIEW Architects &amp; Engineers (the Consultant) and the Client identified in this proposal.</p>
          {archived && <div className="lvProposalNote">Reference copy only. These conditions do not replace any previously accepted agreement.</div>}
          {AGREEMENT.slice(0,6).map(([number,heading,content])=><div key={number} className="lvProposalClause"><span className="lvClauseNo">{number}</span><div><b>{heading}</b>{content}</div></div>)}
        </ProposalPage>
        <ProposalPage result={result} title="Terms & Conditions (2/2)" page={totalPages-1} total={totalPages}>
          <h1 className="lvAgreementHeading">Terms &amp; Conditions</h1>
          <p className="lvAgreementIntro"><b>Part II — Supervision, rights &amp; agreement administration.</b></p>
          {archived && <div className="lvProposalNote">Reference copy only. These conditions do not replace any previously accepted agreement.</div>}
          {AGREEMENT.slice(6).map(([number,heading,content])=><div key={number} className="lvProposalClause"><span className="lvClauseNo">{number}</span><div><b>{heading}</b>{content}</div></div>)}
        </ProposalPage>
        <ProposalPage result={result} title="Agreement & Acceptance" page={totalPages} total={totalPages}>
          <h1 className="lvAgreementHeading">Declaration of Acceptance</h1>
          {archived && <div className="lvProposalNote">Reference copy only. No new acceptance or amendment is recorded.</div>}
          <div className="lvAcceptanceSummary">
            <div><span>Client / project</span><strong>{result.client.name || "—"}</strong><strong>{proposal.Project_Title || result.client.type || "—"}</strong></div>
            <div className="lvAcceptanceFee"><span>Net proposed fee (BDT)</span><strong>{currency(result.totals.due)}</strong></div>
          </div>
          <div className="lvAcceptanceDeclaration">
            <p>I/We confirm authority to sign, have reviewed this proposal and its terms, and freely accept the stated scope, fees and payment schedule. I/We undertake to pay the agreed fees, provide required cooperation and authorize the agreed services subject to commencement requirements. This agreement takes effect when signed by both parties within the stated validity period or written extension.</p>
          </div>
          <div className="lvAcceptanceBlock">
            <h2>Agreed payment schedule</h2>
            <table className="lvPaymentTable"><thead><tr><th>Payment stage / milestone</th><th>Amount (BDT)</th><th>Due date / event</th></tr></thead><tbody>
              <tr><td>Advance / commencement</td><td></td><td></td></tr>
              <tr><td>Intermediate payment (if agreed)</td><td></td><td></td></tr>
              <tr><td>Final settlement / release</td><td></td><td></td></tr>
            </tbody></table>
            <p className="lvPaymentHint">Complete or attach a signed payment schedule before signing. The total must match the net fee.</p>
          </div>
          <div className="lvAcceptanceBlock">
            <h2>Execution by both parties</h2>
            <div className="lvSignatureGrid">
              <div className="lvSignatureBox"><h3>For the Client</h3><div className="lvSignatureSpace"></div><span className="lvSignatureLabel">Signature</span><div className="lvSignLine"><span>Full name</span><i/></div><div className="lvSignLine"><span>Capacity / authority</span><i/></div><div className="lvSignLine"><span>Date</span><i/></div></div>
              <div className="lvSignatureBox"><h3>For LAND VIEW Architects &amp; Engineers</h3><div className="lvSignatureSpace"></div><span className="lvSignatureLabel">Authorized signature</span><div className="lvSignLine"><span>Full name</span><i/></div><div className="lvSignLine"><span>Designation</span><i/></div><div className="lvSignLine"><span>Date</span><i/></div></div>
            </div>
            <div className="lvSealAndWitness"><div className="lvWitnessBox"><b>Witness (optional)</b><div className="lvSignLine"><span>Name</span><i/></div><div className="lvSignLine"><span>Signature / date</span><i/></div></div><div className="lvSealBox">Official seal / stamp</div></div>
          </div>
        </ProposalPage>
      </section>
    </div>}
  </section>;
}
