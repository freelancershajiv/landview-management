import { officeAddress } from "@/lib/site-info";
import { DEVELOPER_CREDIT_HTML } from "@/lib/developer-credit";

/** Shared, opt-in A4 design primitives. Render only trusted, code-owned section HTML. */
export const documentA4 = { widthMm: 210, heightMm: 297, marginMm: 8, navy: "#091536", green: "#39aa08", greenText: "#206c08", rule: "#d6dbe0", soft: "#f3f8f1" } as const;
export const documentA4Variables = { "--lv-doc-navy": documentA4.navy, "--lv-doc-green": documentA4.green, "--lv-doc-green-text": documentA4.greenText, "--lv-doc-rule": documentA4.rule, "--lv-doc-soft": documentA4.soft } as import("react").CSSProperties;
export const documentA4Css = `.lv-doc .lv-payments{margin-top:5mm;border:1.5px solid #146a58;border-radius:6px;overflow:hidden;break-inside:avoid}
.lv-doc .lv-payhead{background:#095848;color:white;display:flex;align-items:center;gap:9px;padding:10px 14px;font-size:16px;font-weight:700;letter-spacing:.25px}
.lv-doc .lv-payhead span{margin-left:auto;font-size:12px;font-weight:500;letter-spacing:0}
.lv-doc .lv-payments table{margin:0;border:none}
.lv-doc .lv-payments .lv-doc-table th{background:#dff0ea;color:#134c40;padding:9px 12px;border-color:#bed9cf;text-align:left}
.lv-doc .lv-payments .lv-doc-table td{padding:11px 12px;border-color:#d6e5e1;font-size:10.5pt}
.lv-doc .lv-payments .lv-doc-table tr:nth-child(even) td{background:#f4faf8}
.lv-doc .lv-payments .lv-doc-table .center{text-align:center}
.lv-doc .lv-payments .lv-doc-table .num{text-align:right;font-weight:bold}
 .lv-doc .lv-payments,.lv-doc .lv-payhead{print-color-adjust:exact;-webkit-print-color-adjust:exact}
.lv-doc .lv-payments.dense .lv-doc-table td{padding:5px 8px;font-size:9pt}
` + "/* Phase 10: opt-in, document-only styles. No dashboard theme selectors. */\n@page{size:A4 portrait;margin:0}\n.lv-doc{--lv-navy:" + documentA4.navy + ";--lv-green:" + documentA4.green + ";--lv-ink:#142032;--lv-green-text:" + documentA4.greenText + ";--lv-muted:#59636a;--lv-rule:" + documentA4.rule + ";--lv-paper:#fff;--lv-soft:" + documentA4.soft + ";box-sizing:border-box;width:210mm;min-height:297mm;padding:8mm 8mm 6mm;display:flex;flex-direction:column;gap:3mm;background:var(--lv-paper);color:var(--lv-ink);font:9.5pt/1.35 Arial,Helvetica,sans-serif;font-variant-numeric:tabular-nums;print-color-adjust:exact;-webkit-print-color-adjust:exact;overflow-wrap:anywhere}\n.lv-doc *{box-sizing:border-box}\n.lv-doc-header{display:grid;grid-template-columns:minmax(0,1.28fr) minmax(0,.92fr) 23mm;gap:4mm;align-items:start;padding-bottom:2.7mm;border-bottom:.75mm solid var(--lv-green)}\n.lv-doc-brand{display:flex;gap:2mm;align-items:center;min-width:0}.lv-doc-brand img{width:15mm;height:15mm;object-fit:contain;flex:none}.lv-doc-brand strong{font-size:19pt;letter-spacing:-.7pt;white-space:nowrap;color:var(--lv-navy)}.lv-doc-brand strong b{color:var(--lv-green)}.lv-doc-brand small{display:block;font-size:7pt;letter-spacing:.4pt;font-weight:700}.lv-doc-brand em{display:block;font-size:7pt;font-weight:400;color:var(--lv-muted);margin-top:.8mm}\n.lv-doc-title{text-align:right}.lv-doc-title small,.lv-doc-title span{display:block;color:var(--lv-muted);font-size:8pt}.lv-doc-title h1{font-size:14pt;line-height:1.15;margin:1.5mm 0 .7mm;color:var(--lv-navy)}.lv-doc-title b{font-size:10pt}\n.lv-doc-qr{text-align:center;font-size:6.5pt;color:var(--lv-muted)}.lv-doc-qr img,.lv-doc-qr-placeholder{width:21mm;height:21mm;object-fit:contain;display:grid;place-items:center;margin:0 auto 1mm;border:1px solid var(--lv-rule)}.lv-doc-qr-placeholder{background:#f7f8f9;color:var(--lv-muted);font-size:7pt;text-align:center;padding:1mm}.lv-doc-header.no-qr{grid-template-columns:1.28fr 1fr}\n.lv-doc-meta{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--lv-rule);border-left:1px solid var(--lv-rule)}.lv-doc-meta>div{display:grid;grid-template-columns:minmax(0,36%) minmax(0,64%);border-right:1px solid var(--lv-rule);border-bottom:1px solid var(--lv-rule);min-width:0}.lv-doc-meta span,.lv-doc-meta strong{padding:1.4mm 1.7mm;font-size:8.5pt;min-width:0}.lv-doc-meta span{background:#f3f5f7;color:var(--lv-muted);border-right:1px solid var(--lv-rule)}\n.lv-doc-section{margin:0 0 2.5mm}.lv-doc-section h2{font-size:11pt;margin:1.8mm 0 1.4mm;color:var(--lv-navy);letter-spacing:.2pt}.lv-doc-section h2 b{color:var(--lv-green)}\n.lv-doc-table{width:100%;border-collapse:collapse;table-layout:fixed}.lv-doc-table th,.lv-doc-table td{border:1px solid var(--lv-rule);padding:1.45mm 1.7mm;font-size:8.8pt;vertical-align:top}.lv-doc-table thead{display:table-header-group}.lv-doc-table th{background:var(--lv-navy);color:#fff;font-size:8pt;text-align:left}.lv-doc-table tr{break-inside:avoid;page-break-inside:avoid}.lv-doc-table .num{text-align:right;white-space:nowrap}.lv-doc-table .center{text-align:center}.lv-doc-table tbody tr:nth-child(even){background:#f8fafb}.lv-doc-table tfoot td{font-weight:700;background:var(--lv-soft)}\n.lv-doc-totals{margin:2mm 0 0 auto;width:60%;border:1px solid var(--lv-rule);break-inside:avoid}.lv-doc-totals>div{display:flex;justify-content:space-between;gap:3mm;padding:1.6mm 2mm;border-bottom:1px solid var(--lv-rule)}.lv-doc-totals>div:last-child{border-bottom:0}.lv-doc-totals strong{white-space:nowrap}.lv-doc-totals .primary{background:var(--lv-navy);color:#fff;font-weight:800}.lv-doc-totals .balance{background:var(--lv-soft);color:var(--lv-navy);font-weight:800}\n.lv-doc-note{padding:2.5mm;border-left:.75mm solid var(--lv-green);background:var(--lv-soft);font-size:9pt;break-inside:avoid}\n.lv-doc-signatures{display:flex;justify-content:space-between;gap:10mm;margin-top:16mm;break-inside:avoid}.lv-doc-signatures>div{width:42%;border-top:1px solid var(--lv-muted);text-align:center;padding-top:2mm;font-size:8.5pt}.lv-doc-certificate{font-size:11pt;line-height:1.65}.lv-doc-certificate h2{text-align:center;font-size:18pt;margin:9mm 0 4mm;color:var(--lv-navy)}\n.lv-doc-footer{display:grid;grid-template-columns:1.3fr 1fr;gap:5mm;margin-top:auto;border-top:.5mm solid var(--lv-green);padding-top:2mm;color:var(--lv-muted);font-size:7.5pt;line-height:1.25;break-inside:avoid}.lv-doc-footer strong{color:var(--lv-navy);font-size:8.4pt}.lv-doc-footer span,.lv-doc-footer small{display:block}.lv-doc-footer a{color:inherit}.lv-doc-footer>div:last-child{text-align:right}\n.lv-doc-sample{font-size:7pt;color:#946200;background:#fff9e8;border:1px solid #e8d7ae;padding:1.2mm 2mm;text-align:center}\n@media print{html,body{margin:0!important;padding:0!important;background:#fff!important}.lv-doc{margin:0!important;box-shadow:none!important;break-after:page;page-break-after:always}.lv-doc:last-child{break-after:auto;page-break-after:auto}.lv-doc-preview-controls{display:none!important}}\n" + "\n/* Invoices only: balanced brand/verification header and true A4 footer. */\n.lv-doc.lv-invoice-doc{min-height:297mm;padding:8mm;gap:3mm}\n.lv-invoice-doc .lv-doc-header{grid-template-columns:minmax(0,1.25fr) minmax(0,.95fr) 23mm;align-items:center;gap:3.5mm;padding-bottom:3mm;border-bottom:.7mm solid var(--lv-green)}\n.lv-invoice-doc .lv-doc-header.no-qr{grid-template-columns:1.25fr 1fr}\n.lv-invoice-doc .lv-doc-brand{gap:2.5mm}.lv-invoice-doc .lv-doc-brand img{width:17mm;height:17mm}.lv-invoice-doc .lv-doc-brand strong{font-size:20pt;line-height:1.1}.lv-invoice-doc .lv-doc-brand small{font-size:7.6pt;letter-spacing:.3pt}.lv-invoice-doc .lv-doc-brand em{font-size:7.5pt}\n.lv-invoice-doc .lv-doc-title h1{font-size:15pt;line-height:1.12;margin:1mm 0}.lv-invoice-doc .lv-doc-title b{font-size:9.5pt}.lv-invoice-doc .lv-doc-title span,.lv-invoice-doc .lv-doc-title small{font-size:8pt}\n.lv-invoice-doc .lv-doc-qr{font-size:7pt}.lv-invoice-doc .lv-doc-qr img{width:21mm;height:21mm;padding:.8mm}\n.lv-invoice-doc .lv-doc-footer{padding-top:2.5mm;gap:4mm;font-size:8.5pt;line-height:1.35;border-top:.65mm solid var(--lv-green)}.lv-invoice-doc .lv-doc-footer strong{font-size:9pt}.lv-invoice-doc .lv-doc-footer small{font-size:7.5pt!important}\n@media print{.lv-doc.lv-invoice-doc{min-height:296mm}}\n";
export function escapeDocumentText(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}
export type DocumentField = readonly [string, string];
export type InvoiceHeaderValues = {
  invoiceId?: unknown; issueDate?: unknown; owner?: unknown; fileId?: unknown;
  phone?: unknown; projectType?: unknown; referredBy?: unknown; floors?: unknown;
  refContact?: unknown; area?: unknown; address?: unknown; status?: unknown;
};
/** Row-major ordering: two label/value pairs per row in the A4 document. */
export function invoiceHeaderFields(v: InvoiceHeaderValues): DocumentField[] {
  const value = (input: unknown) => String(input ?? "").trim() || "—";
  return [
    ["Invoice ID",value(v.invoiceId)],["Issue Date",value(v.issueDate)],
    ["Owner Name",value(v.owner)],["File ID",value(v.fileId)],
    ["Contact No",value(v.phone)],["Project Type",value(v.projectType)],
    ["Referred By",value(v.referredBy)],["Floor/Story",value(v.floors)],
    ["Referral Contact No",value(v.refContact)],["Land Area",value(v.area)],
    ["Address",value(v.address)],["Status",value(v.status)],
  ];
}
export type DocumentColumn = { label: string; width: number; align?: "num" | "center"; headerAlign?: "center" };
/** Currency is stated in the heading; do not repeat BDT in each cell. */
export function invoiceNumber(value: unknown): string {
  if (value == null || String(value).trim() === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-BD", {minimumFractionDigits:2,maximumFractionDigits:2}) : "—";
}
export function isEngineeringInvoice(category: unknown): boolean {
  return /^engineering(?:[ _-]+bill)?$/i.test(String(category??"").trim());
}
export function invoiceChargeColumns(engineering:boolean):DocumentColumn[] {
  return [
    {label:"SL",width:8,align:"center",headerAlign:"center"},
    {label:"DESCRIPTION",width:engineering?65:44,headerAlign:"center"},
    ...(!engineering?[
      {label:"Quantity",width:10,align:"center",headerAlign:"center"},
      {label:"Rate",width:16,align:"num",headerAlign:"center"}
    ] as DocumentColumn[]:[]),
    {label:"Amount (BDT)",width:engineering?27:22,align:"num",headerAlign:"center"}
  ];
}
export type InvoiceCharge = {service:unknown;quantity?:unknown;rate?:unknown;amount:unknown;discount?:unknown;gross?:unknown};
export function invoiceChargeRow(charge:InvoiceCharge,index:number,engineering:boolean):string[] {
  const service=String(charge.service??"").trim().replace(/\s+/g," ")||"—";
  return [String(index+1),service,...(!engineering?[String(charge.quantity??"").trim()||"—",invoiceNumber(charge.rate)]:[]),invoiceNumber(charge.amount)];
}
/** Display-only arithmetic in cents; stored net, payments and balance remain authoritative. */
function discountCents(value:unknown):number {
  const n=Number(value);
  return Number.isFinite(n)&&n>0?Math.round(n*100):0;
}
export function invoiceDiscountTotal(rows:readonly {discount?:unknown}[]):number {
  return rows.reduce((n,row)=>n+discountCents(row.discount),0)/100;
}
export function invoiceAmountBeforeDiscount(net:unknown,discount:unknown):number {
  return (Math.round(Number(net)*100)+discountCents(discount))/100;
}
export type DocumentTotal = { label: string; value: string; emphasis?: "primary" | "balance" };
const e = escapeDocumentText;
export function documentMeta(fields: readonly DocumentField[]): string {
  return '<section class="lv-doc-meta">'+fields.map(([label,value])=>'<div><span>'+e(label)+'</span><strong>'+e(value)+'</strong></div>').join("")+'</section>';
}
export function documentTable(title: string, columns: readonly DocumentColumn[], rows: readonly (readonly string[])[], total?: string, headingHtml?:string, sectionClass=""): string {
  if (columns.length === 0 || columns.some(c=>!Number.isFinite(c.width)||c.width<=0) || Math.abs(columns.reduce((sum,c)=>sum+c.width,0)-100)>0.001 || rows.some(row=>row.length!==columns.length)) throw new Error("Invalid document table dimensions");
  const cell = (value:string,index:number,tag:"td"|"th") => '<'+tag+' class="'+((tag==="th"?columns[index]?.headerAlign:undefined)??columns[index]?.align??"")+'">'+e(value)+'</'+tag+'>';
  return '<section class="lv-doc-section'+(sectionClass?" "+e(sectionClass):"")+'">'+(headingHtml??'<h2>'+e(title)+'</h2>')+'<table class="lv-doc-table"><colgroup>'+columns.map(c=>'<col style="width:'+c.width+'%">').join("")+'</colgroup><thead><tr>'+columns.map((c,i)=>cell(c.label,i,"th")).join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((v,i)=>cell(v,i,"td")).join("")+'</tr>').join("")+(rows.length?"":'<tr><td colspan="'+columns.length+'">No records.</td></tr>')+'</tbody>'+(total===undefined?"":'<tfoot><tr><td colspan="'+(columns.length-1)+'">Total (BDT)</td><td class="num">'+e(total)+'</td></tr></tfoot>')+'</table></section>';
}
export function documentTotals(totals: readonly DocumentTotal[]): string {
  return '<section class="lv-doc-totals">'+totals.map(t=>'<div class="'+(t.emphasis??"")+'"><span>'+e(t.label)+'</span><strong>'+e(t.value)+'</strong></div>').join("")+'</section>';
}
export function documentPage(input: { title:string; subtitle:string; ref:string; page:string; fields?:readonly DocumentField[]; bodyHtml:string; sample?:boolean; qrSrc?:string; qrRequired?:boolean; invoiceLayout?:boolean }): string {
  // Production callers must supply an actual trusted verification QR. Samples never imply validity.
  if(input.qrRequired && !input.qrSrc && !input.sample) throw new Error("Verification QR required");
  const hasQr=Boolean(input.qrSrc||input.qrRequired);
  if(input.qrSrc && !/^data:image\/(?:png|svg\+xml);(?:base64,|charset=utf-8,)/.test(input.qrSrc)) throw new Error("Unsupported verification image");
  return '<article class="lv-doc'+(input.invoiceLayout?' lv-invoice-doc':'')+'"><header class="lv-doc-header'+(hasQr?"":" no-qr")+'"><div class="lv-doc-brand"><img src="/land-view-logo.svg" alt="LAND VIEW logo"><div><strong>LAND <b>VIEW</b></strong><small>'+(input.invoiceLayout?'ARCHITECTS &amp; ENGINEERS':'ENGINEERS AND ARCHITECTS')+'</small><em>Building a safer tomorrow</em></div></div><div class="lv-doc-title"><small>'+e(input.page)+'</small><h1>'+e(input.title)+'</h1><b>'+e(input.subtitle)+'</b><span>'+e(input.ref)+'</span></div>'+(hasQr?'<div class="lv-doc-qr">'+(input.qrSrc?'<img src="'+e(input.qrSrc)+'" alt="Verification QR">':'<div class="lv-doc-qr-placeholder">QR<br>PREVIEW ONLY</div>')+(input.qrSrc?"Scan to verify":"Not a valid QR")+'</div>':'')+'</header>'+(input.sample?'<div class="lv-doc-sample">DESIGN PREVIEW · SAMPLE DATA · NOT AN ISSUED DOCUMENT</div>':'')+(input.fields?documentMeta(input.fields):"")+input.bodyHtml+'<footer class="lv-doc-footer"><div><strong>LAND VIEW — Architects &amp; Engineers</strong><span>'+e(officeAddress)+'</span><span>www.landview.com.bd</span></div><div><span>+88 01902 500 400</span><span>landviewcivil@gmail.com</span><span>'+DEVELOPER_CREDIT_HTML+'</span></div></footer></article>';
}

// Append the payment ledger after the complete summary. Keep short tables together.
export function appendPaymentDetails(pages:string[], rows:string[][], lastChargeCount:number, detailLabel:string) {
  const columns:DocumentColumn[]=[
    {label:"SL",width:8,align:"center"},
    {label:"Payment date",width:22},
    {label:detailLabel,width:42},
    {label:"Amount (BDT)",width:28,align:"num"}
  ];
  const aggregate=rows.length===1 && rows[0][0]==="—";
  const count=aggregate?"Recorded total":rows.length===1?"1 payment received":rows.length+" payments received";
  for(let i=0;i<rows.length;i+=10){
    const chunk=rows.slice(i,i+10);
    const range=rows.length>10?(i+1)+"–"+(i+chunk.length)+" of ":"";
    const heading='<div class="lv-payhead"><svg width="21" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4 2h16v20l-4-2-4 2-4-2-4 2zM8 7h8M8 11h8M8 15h5"/></svg>Payment Details<span>'+range+count+'</span></div>';
    const table=documentTable("",columns,chunk,undefined,heading,chunk.length>3?"lv-payments dense":"lv-payments");
    if(i===0 && lastChargeCount+rows.length<=8 && rows.length<=4) pages[pages.length-1]+=table;
    else pages.push(table);
  }
}

export function invoicePaymentPages(charges: string[][], title: string, engineering: boolean,
  bill: DocumentTotal[], payments: string[][], settlement: DocumentTotal[], note: string) {
  const pages: string[] = [];
  for (let i=0; i<charges.length; i+=10) {
    pages.push(documentTable(title,invoiceChargeColumns(engineering),charges.slice(i,i+10)));
  }
  if (!pages.length) throw Error("Missing invoice charges");
  pages[pages.length-1]+=documentTotals([...bill,...settlement])+note;
  appendPaymentDetails(pages,payments,(charges.length-1)%10+1,"Payment method / details");
  return pages;
}
