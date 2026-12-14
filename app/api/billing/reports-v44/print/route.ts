import { NextRequest, NextResponse } from "next/server";
import { buildBillingReportV44 } from "@/lib/billing-reports-v44-server";

export const runtime="nodejs";
export const dynamic="force-dynamic";
import {documentHtml} from "@/lib/billing-report-document";
export async function GET(request:NextRequest) {
 try {
  const report=await buildBillingReportV44(request);
  const html=documentHtml(report,request.nextUrl.searchParams.get("autoprint")==="1");
  return new NextResponse(html,{headers:{
   "Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store, max-age=0",
   "X-Robots-Tag":"noindex, nofollow, noarchive","X-Content-Type-Options":"nosniff",
   "Referrer-Policy":"same-origin",
   "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
  }});
 }catch(error){
  const status=error&&typeof error==="object"&&"status" in error?Number(error.status):503;
  return new NextResponse(error instanceof Error?error.message:"Cannot print report.",{
   status:[401,403,503].includes(status)?status:503,
   headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"private, no-store"},
  });
 }
}
