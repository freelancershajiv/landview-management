import {NextRequest,NextResponse} from "next/server";
import {requireReader,unavailable,headers} from "@/lib/d1-documents";
import {liveWorkspace} from "@/lib/d1-workspace";
import {documentHtml} from "@/lib/billing-report-document";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 try{
  const data=await liveWorkspace(await requireReader(request));
  const html=documentHtml(data.report,false,false).replace('href="/admin/billing/reports"','href="/billing?tab=monthly"');
  return new NextResponse(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
 }catch(e){return unavailable(e);}
}
