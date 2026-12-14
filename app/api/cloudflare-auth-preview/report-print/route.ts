import {NextRequest,NextResponse} from "next/server";
import {requireCloudflarePreviewAdmin} from "@/lib/cloudflare-auth-preview";
import {loadCloudflareBillingWorkspace} from "@/lib/cloudflare-billing-workspace";
import {documentHtml} from "@/lib/billing-report-document";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 try{
  await requireCloudflarePreviewAdmin(request);
  const data=await loadCloudflareBillingWorkspace();
  return new NextResponse(documentHtml(data.report,false,true),{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow, noarchive","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
 }catch(e){const status=Number((e as {status?:number}).status);return new NextResponse("Cloudflare billing report unavailable.",{status:[401,403,404].includes(status)?status:503,headers:{"Cache-Control":"private, no-store"}});}
}
