"use client";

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

const AGREEMENT = [
  ["Scope of services", "The Consultant shall provide only the services listed in this proposal. Additional work or documentation requires written agreement on scope, fees and schedule."],
  ["Professional fees and payment", "Fees are payable according to the agreed schedule. Advances are credited against the relevant services. Work may proceed after billing, but final drawings, design books and other deliverables are released only after the applicable outstanding fees are cleared."],
  ["Commencement", "Services commence upon acceptance, receipt of the agreed advance and submission of the necessary project information and documents."],
  ["Design development and revisions", "Reasonable revisions within the agreed scope are accommodated during design development. Major changes, new requirements or revisions after design approval may require additional fees and time."],
  ["Client responsibilities", "The Client shall provide accurate land ownership documents, survey data, project requirements, timely decisions and safe site access. The Consultant is not responsible for consequences attributable to incorrect or incomplete information supplied by the Client."],
  ["Government and authority approvals", "Approval assistance is included only if expressly listed. Decisions, processing periods and additional requirements remain with the respective authorities. Approval is not guaranteed."],
  ["Statutory and third-party charges", "Government fees, applicable taxes, testing, registration and other external charges are borne by the Client unless expressly included in this proposal."],
  ["Project completion schedule", "The estimated schedule depends on timely documents, decisions, payments, technical information and approvals. Delays beyond the Consultant's reasonable control may require a revised schedule."],
  ["Construction and site supervision", "Where included, supervision consists of agreed inspections and technical guidance, not continuous site management unless expressly agreed. The contractor or responsible party remains responsible for workmanship, labour, procurement and site safety."],
  ["Unauthorized construction changes", "Deviations from approved architectural or structural drawings require prior written technical approval. The Consultant is not responsible for damage attributable to unauthorized changes, improper workmanship or failure to follow approved designs."],
  ["Intellectual property", "Drawings, models and calculations remain the Consultant's intellectual property. After settlement of applicable fees, the Client may use the deliverables for the specified project only. Reuse on other projects requires written permission."],
  ["Additional services and fee adjustments", "Changes in area, floor count, occupancy, requirements or service scope may require mutually agreed revised fees and delivery dates."],
  ["Suspension and termination", "Either party may terminate by written notice. Overdue payments or missing essential information may justify suspension. Fees for completed work and properly incurred expenses remain payable; refundable advances are reconciled."],
  ["Confidentiality", "Both parties shall protect project, financial and personal information, except where disclosure is legally required or necessary for authorized project activities."],
  ["Force majeure", "Neither party is responsible for delays caused by circumstances beyond reasonable control, including natural disasters or government restrictions."],
  ["Dispute resolution", "Disputes should first be resolved through mutual discussion. Unresolved disputes are subject to applicable laws of Bangladesh. Nothing excludes liability that cannot lawfully be excluded."],
  ["Validity and acceptance", "This proposal is valid for the period stated on the cover. Signed acceptance confirms the proposed scope, fees and terms. Previously accepted agreements are not amended without mutual written consent."],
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
      <div><strong>LAND VIEW Architects &amp; Engineers</strong><span>Feni Sadar, Feni, Bangladesh</span><span>www.landview.com.bd</span></div>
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
.lvProposalPage .lvProposalTerms{columns:2;column-gap:6mm;font-size:9pt;line-height:1.23;margin:2mm 0}
.lvProposalPage .lvProposalClause{break-inside:avoid;page-break-inside:avoid;margin:0 0 2mm}
.lvProposalPage .lvProposalClause b{display:block;color:#176044;margin-bottom:.5mm}
.lvProposalPage .lvProposalSignatures{display:flex;gap:10mm;justify-content:space-between;margin-top:12mm;break-inside:avoid}
.lvProposalPage .lvProposalSignatures>div{width:46%;border-top:1px solid #51645a;padding-top:2mm;font-size:8.5pt}
.lvProposalPage .lvProposalFooter{position:absolute;left:14mm;right:14mm;bottom:8mm;display:flex;justify-content:space-between;gap:5mm;border-top:.45mm solid #176044;padding-top:2mm;font-size:8pt;line-height:1.3;color:#52645b}
.lvProposalPage .lvProposalFooter span{display:block}
.lvProposalPage .lvProposalFooter>div:last-child{text-align:right}
.lvProposalPage .lvProposalFooter a{color:inherit}
`;

export default function ProposalFinanceBillingDocument({ bundle }: { bundle: ProposalBundle }) {
  const result = useMemo(() => toFinanceInvoice(bundle, bundle.proposal.Proposal_ID || ""), [bundle]);
  const proposal = bundle.proposal;
  const categories = result.invoices;
  const totalPages = categories.length + 2;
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
        body:has([data-lv-v4-print]) .proposal-finance-billing{display:none!important}
        [data-lv-v4-print]:has(.lvProposalV2){position:absolute!important;left:0!important;top:0!important;visibility:visible!important;z-index:100000!important}
        [data-lv-v4-print] .lvProposalV2 .lvInvoiceRevampPrint{position:static!important;display:block!important}
        [data-lv-v4-print] .lvProposalV2 .lvInvoiceRevampPrint *{visibility:visible!important}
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
        <ProposalPage result={result} title="Terms & Conditions" page={totalPages} total={totalPages}>
          <h2>Terms, Conditions &amp; Service Agreement</h2>
          <p>Between LAND VIEW Architects &amp; Engineers (the Consultant) and {result.client.name || "the Client"}, for the services specified in this proposal.</p>
          {archived && <div className="lvProposalNote">Reference copy: these proposed standard conditions do not replace any previously accepted agreement.</div>}
          <div className="lvProposalTerms">{AGREEMENT.filter((_,i)=>i!==8 || categories.some(c=>c.name==="Supervision")).map(([heading,content],index)=><div key={heading} className="lvProposalClause"><b>{String(index+1).padStart(2,"0")}. {heading}</b>{content}</div>)}</div>
          <div><h2>Declaration of acceptance</h2><p>I/We acknowledge the scope, professional fees, payment schedule and conditions stated in this proposal and agree to proceed accordingly.</p><p>Payment schedule: __________________________________________________</p>
            <div className="lvProposalSignatures"><div><b>Client signature</b><br/>Name: ______________________<br/>Date: _______________________</div><div><b>Authorized signature &amp; seal</b><br/>LAND VIEW Architects &amp; Engineers<br/>Date: _______________________</div></div>
          </div>
        </ProposalPage>
      </section>
    </div>}
  </section>;
}
