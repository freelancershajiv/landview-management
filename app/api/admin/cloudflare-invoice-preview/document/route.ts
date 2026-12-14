import {NextRequest,NextResponse} from "next/server";
import {requireOriginalLocalSession,roleOf} from "@/lib/local-session";
import {cloudflareInvoicePreviewEnabled,loadCloudflareInvoicePreview} from "@/lib/cloudflare-invoice-preview";
import {renderCloudflareArchiveDocument} from "@/lib/cloudflare-archive-document";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const unavailable=(status:number)=>new NextResponse("Archived document unavailable.",{status,headers:{"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});
export async function GET(request:NextRequest){
 if(!cloudflareInvoicePreviewEnabled())return unavailable(404);
 const user=await requireOriginalLocalSession(request);
 if(!user)return unavailable(401);
 if(roleOf(user)!=="admin")return unavailable(403);
 return renderCloudflareArchiveDocument(request,loadCloudflareInvoicePreview);
}
