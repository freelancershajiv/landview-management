import { NextRequest, NextResponse } from "next/server";
import { refreshAuthSession, isInvalidRefreshSession } from "@/lib/supabase-auth";
import { requireLocalSession } from "@/lib/local-session";
import { access, refresh } from "@/lib/d1-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {"Cache-Control":"private, no-store","X-Landview-Data":"cloudflare-d1"};
const valid = (user:Record<string,unknown>) => NextResponse.json({success:true,data:{authenticated:true,user,backend:"cloudflare-d1"}},{headers});
const expired = () => NextResponse.json({success:false,error:"Session expired."},{status:401,headers});
const options = (maxAge:number) => ({httpOnly:true,secure:true,sameSite:"strict" as const,path:"/",maxAge});

export async function GET(request:NextRequest) {
  try {
    const user=await requireLocalSession(request,true);
    if(user)return valid(user);
    const token=request.cookies.get(refresh)?.value;
    if(!token||!/^lvcr_[a-f0-9]{64}$/.test(token))return expired();
    const result=await refreshAuthSession(token);
    if(!result.user||!/^lvca_[a-f0-9]{64}$/.test(result.accessToken)||!/^lvcr_[a-f0-9]{64}$/.test(result.refreshToken))return expired();
    const res=valid(result.user);
    res.cookies.set(access,result.accessToken,options(900));
    res.cookies.set(refresh,result.refreshToken,options(604800));
    return res;
  }catch(error){
    if(isInvalidRefreshSession(error))return expired();
    return NextResponse.json({success:false,error:"Please retry session validation."},{status:503,headers});
  }
}
