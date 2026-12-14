import {NextRequest,NextResponse} from "next/server";
import {cloudflareAuth,CF_ACCESS_COOKIE,requireCloudflarePreviewAdmin} from "@/lib/cloudflare-auth-preview";
import {documentPage,documentA4Css,documentTable,documentTotals,escapeDocumentText} from "@/lib/document-a4";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow, noarchive","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const unavailable=(status:number)=>new NextResponse("Document unavailable.",{status,headers});
const money=(v:unknown)=>"BDT "+Number(v).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
export async function GET(request:NextRequest){
 try{
  await requireCloudflarePreviewAdmin(request);
  const kind=request.nextUrl.searchParams.get("kind"),id=request.nextUrl.searchParams.get("id");
  if(!id||!/^[a-f0-9-]{36}$/i.test(id)||!["invoice","receipt"].includes(kind||""))return unavailable(400);
  const d=await cloudflareAuth("billingDocument",{accessToken:request.cookies.get(CF_ACCESS_COOKIE)?.value,payment:{kind,id}});
  if(!d)return unavailable(404);
  const notice='<div class="lv-doc-sample">DOCUMENT LAYOUT REHEARSAL · NOT FOR OFFICIAL ISSUANCE</div>';
  const fields:[[string,string],[string,string],[string,string],[string,string]]=[["File ID",String(d.projectCode||"")],["Client",String(d.clientName||"")],["Project",String(d.projectName||"")],["Date",String(kind==="invoice"?d.issueDate||"":d.paymentDate||"")]];
  const article=kind==="invoice"?documentPage({title:"INVOICE",subtitle:String(d.invoiceCode),ref:"Cloudflare rehearsal",page:"Preview",fields,bodyHtml:notice+documentTable("Service charges",[{label:"Description",width:34},{label:"Rate",width:15,align:"num"},{label:"Qty",width:10,align:"num"},{label:"Gross",width:15,align:"num"},{label:"Discount",width:12,align:"num"},{label:"Net",width:14,align:"num"}],d.items.map((i:any)=>[String(i.service),String(i.rate??"—"),String(i.quantity??"—"),money(i.gross),money(i.discount),money(i.net)]))+documentTotals([{label:"Invoice value",value:money(d.amount)},{label:"Allocated payments",value:money(d.paid)},{label:"Invoice balance before project relief",value:money(d.due),emphasis:"balance"}])+'<p class="lv-doc-note">This invoice balance is before project-level advances and write-offs. It is not a new collection request.</p>'}):documentPage({title:"PAYMENT RECEIPT",subtitle:String(d.receiptCode),ref:"Cloudflare rehearsal",page:"Preview",fields:[...fields,["Payment ID",String(d.paymentCode)],["Method",String(d.paymentMethod||"")]],bodyHtml:notice+documentTotals([{label:"Amount received",value:money(d.amount),emphasis:"primary"},{label:"Allocated to invoices",value:money(d.allocated)},{label:"Unallocated advance",value:money(d.advance)}])+(d.allocations.length?documentTable("Invoice allocations",[{label:"Service",width:55},{label:"Bill ID",width:25},{label:"Amount",width:20,align:"num"}],d.allocations.map((a:any)=>[String(a.service),String(a.billCode),money(a.amount)])):"")});
  return new NextResponse('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeDocumentText(String(kind))+' · LAND VIEW</title><style>'+documentA4Css+'body{margin:0;background:#edf1f4}.lv-doc{margin:16px auto;box-shadow:0 4px 20px #0002}@media print{body{background:white}.lv-doc{margin:0;box-shadow:none}}</style></head><body>'+article+'</body></html>',{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
 }catch(e){const status=Number((e as {status?:number}).status);return unavailable([401,403,404].includes(status)?status:503);}
}
