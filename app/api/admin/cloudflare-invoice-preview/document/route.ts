import {NextRequest,NextResponse} from "next/server";
import {requireOriginalLocalSession,roleOf} from "@/lib/local-session";
import {cloudflareInvoicePreviewEnabled,loadCloudflareInvoicePreview} from "@/lib/cloudflare-invoice-preview";
import {documentPage,documentA4Css,documentTable,documentTotals,escapeDocumentText} from "@/lib/document-a4";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Landview-Data":"cloudflare-d1","X-Content-Type-Options":"nosniff"};
const money=(n:number)=>"BDT "+new Intl.NumberFormat("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const unavailable=(status:number)=>new NextResponse("Archived document unavailable.",{status,headers});
const notice='<div class="lv-doc-sample">CLOUDFLARE ARCHIVE COPY · 14 DECEMBER 2026 · NOT VALID FOR COLLECTION OR OFFICIAL ISSUANCE</div>';
export async function GET(request:NextRequest){
 if(!cloudflareInvoicePreviewEnabled())return unavailable(404);
 const user=await requireOriginalLocalSession(request);
 if(!user)return unavailable(401);
 if(roleOf(user)!=="admin")return unavailable(403);
 const kind=request.nextUrl.searchParams.get("kind"),id=request.nextUrl.searchParams.get("id")||"";
 if(!["invoice","receipt"].includes(kind||"")||! /^[a-zA-Z0-9_-]{1,128}$/.test(id))return unavailable(400);
 try{
 const snapshot=await loadCloudflareInvoicePreview();
 let article:string;
 if(kind==="invoice"){
  const r=snapshot.rows.find(x=>x.invoiceId===id);
  if(!r)return unavailable(404);
  const totals=[{label:"Archived invoice value",value:money(r.amount)},{label:"Allocated payments",value:money(r.allocated)},{label:"Invoice balance before project relief",value:money(r.invoiceUnallocatedBalance),emphasis:"balance" as const}];
  if(r.billed!==null)totals.unshift({label:"Gross billed amount",value:money(r.billed)});
  if(r.discount!==null&&r.discount>0)totals.splice(1,0,{label:"Discount",value:money(r.discount)});
  article=documentPage({title:"ARCHIVED INVOICE",subtitle:r.invoiceCode,ref:"Cloudflare staging",page:"Archive review",fields:[["Project ID",r.projectCode],["Project",r.projectName],["Issue date",r.issueDate],["Archived status",r.status]],bodyHtml:notice+documentTable("Service",[{label:"Description",width:48},{label:"Rate (BDT)",width:18,align:"num"},{label:"Quantity",width:14,align:"num"},{label:"Net amount",width:20,align:"num"}],[[r.service,String(r.rate??"—"),String(r.quantity??"—"),money(r.amount)]])+documentTotals(totals)+'<p class="lv-doc-note">Archived invoice balance is not a new payment request. Project-level advances and write-offs may reduce collectible debt.</p>'});
 }else{
  const r=snapshot.receipts.find(x=>x.receiptId===id);
  if(!r)return unavailable(404);
  article=documentPage({title:"ARCHIVED PAYMENT RECEIPT",subtitle:r.receiptCode,ref:"Cloudflare staging",page:"Archive review",fields:[["Project ID",r.projectCode],["Project",r.projectName],["Payment ID",r.paymentCode],["Date",r.paymentDate],["Payment method",r.paymentMethod]],bodyHtml:notice+documentTotals([{label:"Recorded payment",value:money(r.amount),emphasis:"primary"},{label:"Allocated to invoices",value:money(r.allocated)},{label:"Unallocated advance",value:money(r.advance)}])+'<p class="lv-doc-note">Historical receipt copy for internal review. No verification QR, public verification token, or new receipt number is issued.</p>'});
 }
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+escapeDocumentText(kind==='invoice'?'Archived invoice':'Archived receipt')+' · LAND VIEW</title><style>'+documentA4Css+'body{margin:0;background:#edf1f4}.lv-doc{margin:16px auto;box-shadow:0 4px 20px #0002}.lv-doc-preview-controls{max-width:210mm;margin:16px auto;font:14px Arial;color:#142032;padding:8px}</style></head><body><div class="lv-doc-preview-controls">Use your browser’s Print or Save as PDF command. Archive copy only.</div>'+article+'</body></html>';
 return new NextResponse(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
 }catch{return unavailable(503);}
}
