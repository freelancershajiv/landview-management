import { NextRequest, NextResponse } from "next/server";
import { requireOriginalLocalSession, roleOf } from "@/lib/local-session";
import { cloudflareInvoicePreviewEnabled, loadCloudflareInvoicePreview } from "@/lib/cloudflare-invoice-preview";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Landview-Data":"cloudflare-d1"};
export async function GET(request:NextRequest){
  if(!cloudflareInvoicePreviewEnabled())return new NextResponse(null,{status:404,headers});
  const user=await requireOriginalLocalSession(request);
  if(!user)return NextResponse.json({success:false,error:"Session expired."},{status:401,headers});
  if(roleOf(user)!=="admin")return NextResponse.json({success:false,error:"Administrator access required."},{status:403,headers});
  try{return NextResponse.json({success:true,data:await loadCloudflareInvoicePreview()},{headers});}
  catch{return NextResponse.json({success:false,error:"Cloudflare snapshot validation failed."},{status:503,headers});}
}
