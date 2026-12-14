import {NextRequest,NextResponse} from "next/server";
import {requireCloudflarePreviewAdmin} from "@/lib/cloudflare-auth-preview";
import {fetchCloudflareSnapshot,snapshotReader,compileCloudflareInvoiceSnapshot} from "@/lib/cloudflare-invoice-preview";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {renderCloudflareArchiveDocument} from "@/lib/cloudflare-archive-document";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 try{
  await requireCloudflarePreviewAdmin(request);
  return renderCloudflareArchiveDocument(request,async()=>{
   const source=await fetchCloudflareSnapshot(true);
   const authority=await loadReceivableAuthority({},snapshotReader(source));
   return compileCloudflareInvoiceSnapshot(source,authority);
  });
 }catch(e){const status=Number((e as {status?:number}).status);return new NextResponse("Archived document unavailable.",{status:[401,403,404].includes(status)?status:503,headers:{"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});}
}
