import {NextRequest,NextResponse} from "next/server";
import {d1,sessionToken} from "@/lib/d1-server";
import {documentA4Css,escapeDocumentText,type InvoiceHeaderValues} from "@/lib/document-a4";
import {billingQrSvg} from "@/lib/billing-qr";
export const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow, noarchive","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
export const money=(v:unknown)=>"BDT "+Number(v).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
export const verification=(path:string)=>"data:image/svg+xml;base64,"+Buffer.from(billingQrSvg("https://app.landview.com.bd"+path)).toString("base64");
export async function requireReader(request:NextRequest){
 const accessToken=sessionToken(request);
 if(!accessToken)throw Object.assign(Error("Sign in again."),{status:401});
 const {user}=await d1("getUser",{accessToken});
 if(!user.finance||!["admin","manager"].includes(user.role))throw Object.assign(Error("Billing access required."),{status:403});
 return accessToken;
}
/** Call only after requireReader and the requested invoice/project linkage has been checked. */
export async function readInvoiceProjectHeader(code:string):Promise<InvoiceHeaderValues>{
 const rows=await d1("read",{read:{table:"projects",select:"project_code,client_name_snapshot,phone_number_snapshot,project_type,referred_by,ref_contact,number_of_stories_text,floors,project_area_text,plot_area,location,client_address_snapshot",filters:{project_code:code},limit:2}});
 if(!Array.isArray(rows)||rows.length!==1||rows[0].project_code!==code)throw Error("Invoice project details unavailable.");
 const p=rows[0];
 const first=(...values:unknown[])=>values.find(v=>v!=null&&String(v).trim()!==""&&String(v).trim()!=="0");
 return {fileId:p.project_code,owner:p.client_name_snapshot,phone:p.phone_number_snapshot,projectType:p.project_type,referredBy:p.referred_by,refContact:p.ref_contact,floors:first(p.number_of_stories_text,p.floors),area:first(p.project_area_text,p.plot_area),address:first(p.location,p.client_address_snapshot)};
}
export function unavailable(e:unknown){
 const status=Number((e as {status?:number})?.status);
 return new NextResponse(status===401?"Sign in to the billing workspace again.":"Document unavailable. Check the document status and reconciliation in the billing workspace.",{status:[401,403,404,409].includes(status)?status:503,headers});
}
export function printable(title:string,article:string){
 const css=documentA4Css+'body{margin:0;background:#edf1f4}.lv-doc{margin:16px auto;box-shadow:0 4px 20px #0002;height:auto;min-height:281mm;overflow:visible}.lv-doc-title b,.lv-doc td{overflow-wrap:anywhere}.lv-doc tr{break-inside:avoid}.lv-bar{text-align:center;padding:12px}.lv-bar button{padding:10px 24px;background:#145a3d;color:white;border:0;border-radius:8px;cursor:pointer}@media print{body{background:white}.lv-doc{margin:0;box-shadow:none}.lv-bar{display:none}}';
 return new NextResponse('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeDocumentText(title)+' · LAND VIEW</title><style>'+css+'</style></head><body><div class="lv-bar"><button onclick="window.print()">Print / Save PDF</button></div>'+article+'</body></html>',{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src \'self\' data:; base-uri \'none\'; frame-ancestors \'none\'; form-action \'none\'"}});
}

/** Isolated Bangla construction print surface; existing English financial prints remain unchanged. */
export function printableBangla(title:string,article:string){
 const css=documentA4Css+'body{margin:0;background:#edf1f4}.lv-doc{margin:16px auto;box-shadow:0 4px 20px #0002;height:auto;min-height:281mm;overflow:visible}.lv-doc-title b,.lv-doc td{overflow-wrap:anywhere}.lv-doc tr{break-inside:avoid}.lv-bar{text-align:center;padding:12px}.lv-bar button{padding:10px 24px;background:#145a3d;color:white;border:0;border-radius:8px;cursor:pointer}@media print{body{background:white}.lv-doc{margin:0;box-shadow:none}.lv-bar{display:none}}@font-face{font-family:"LV Bengali";src:url("/fonts/noto-sans-bengali-400.woff2") format("woff2");font-style:normal;font-weight:400;font-display:swap}html[lang=bn] .lv-doc,html[lang=bn] .lv-bar button{font-family:"LV Bengali","Noto Sans Bengali","Nirmala UI",Arial,sans-serif}html[lang=bn] .lv-doc .lv-doc-section>div{line-height:1.45!important}html[lang=bn] .lv-doc-title h1{font-size:17px;line-height:1.35}html[lang=bn] .lv-doc-title b{font-size:11px;line-height:1.4}html[lang=bn] .lv-doc-brand,html[lang=bn] .lv-doc-footer{font-family:Arial,sans-serif}';
 const policy="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
 return new NextResponse('<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeDocumentText(title)+' · LAND VIEW</title><style>'+css+'</style></head><body><div class="lv-bar"><button onclick="window.print()">প্রিন্ট / PDF সংরক্ষণ</button></div>'+article+'</body></html>',{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":policy}});
}
