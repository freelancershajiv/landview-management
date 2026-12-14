import {NextRequest,NextResponse} from "next/server";
import {d1,sessionToken} from "@/lib/d1-server";
import {documentA4Css,escapeDocumentText} from "@/lib/document-a4";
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
export function unavailable(e:unknown){
 const status=Number((e as {status?:number})?.status);
 return new NextResponse(status===401?"Sign in to the billing workspace again.":"Document unavailable. Check the document status and reconciliation in the billing workspace.",{status:[401,403,404,409].includes(status)?status:503,headers});
}
export function printable(title:string,article:string){
 const css=documentA4Css+'body{margin:0;background:#edf1f4}.lv-doc{margin:16px auto;box-shadow:0 4px 20px #0002;height:auto;min-height:281mm;overflow:visible}.lv-doc-title b,.lv-doc td{overflow-wrap:anywhere}.lv-doc tr{break-inside:avoid}.lv-bar{text-align:center;padding:12px}.lv-bar button{padding:10px 24px;background:#145a3d;color:white;border:0;border-radius:8px;cursor:pointer}@media print{body{background:white}.lv-doc{margin:0;box-shadow:none}.lv-bar{display:none}}';
 return new NextResponse('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeDocumentText(title)+' · LAND VIEW</title><style>'+css+'</style></head><body><div class="lv-bar"><button onclick="window.print()">Print / Save PDF</button></div>'+article+'</body></html>',{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src \'self\' data:; base-uri \'none\'; frame-ancestors \'none\'; form-action \'none\'"}});
}
