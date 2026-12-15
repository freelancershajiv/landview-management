import { NextRequest,NextResponse } from "next/server";
import { cloudflareAuth,cloudflareAuthPreviewEnabled } from "@/lib/cloudflare-auth-preview";
import { invoicePreviewHost } from "@/lib/invoice-preview-host";
const name="__Secure-lv_invoice_demo";
const cookie={path:"/api/invoice-preview",httpOnly:true,secure:true,sameSite:"strict" as const};
const reply=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const enabled=(r:NextRequest)=>invoicePreviewHost(r.headers.get("host"))&&cloudflareAuthPreviewEnabled();
const identity=(user:{name:string;role:string})=>({name:user.name,role:user.role});
export async function GET(r:NextRequest){
  if(!enabled(r))return reply({available:false},404);
  try{
    const accessToken=r.cookies.get(name)?.value;
    if(!accessToken){
      const data=await cloudflareAuth("health");
      return reply({available:data?.ready===true});
    }
    const data=await cloudflareAuth("getUser",{accessToken});
    return reply({available:true,user:data.authenticated?identity(data.user):null});
  } catch(e){
    if((e as {status?:number}).status===401)return reply({available:true});
    return reply({available:false},503);
  }
}
export async function POST(r:NextRequest){
  if(!enabled(r))return reply({error:"Preview unavailable."},404);
  const host=r.headers.get("host");
  if(r.headers.get("origin")!=="https://"+host||r.nextUrl.hostname!==host||
    !r.headers.get("content-type")?.startsWith("application/json"))return reply({error:"Reopen the preview link."},403);
  try{
    const raw=await r.text();
    if(raw.length>4096)return reply({error:"Input too long."},400);
    const body=JSON.parse(raw);
    if(body.action==="logout"){
      const accessToken=r.cookies.get(name)?.value;
      if(accessToken)await cloudflareAuth("logout",{accessToken});
      const res=reply({signedOut:true});
      res.cookies.set(name,"",{...cookie,maxAge:0});return res;
    }
    if(body.action!=="signIn"||typeof body.userId!=="string"||typeof body.password!=="string"||!body.userId.trim()||!body.password)
      return reply({error:"Enter your staging ID and password."},400);
    const data=await cloudflareAuth("signIn",{userId:body.userId.trim(),password:body.password});
    if(!/^lvca_[a-f0-9]{64}$/.test(data.accessToken)||!data.user)throw Error();
    const res=reply({user:identity(data.user)});
    res.cookies.set(name,data.accessToken,{...cookie,maxAge:Math.min(900,data.expiresIn)});
    return res;
  } catch(e){
    const status=(e as {status?:number}).status;
    if(status===401)return reply({error:"Staging sign-in failed. Check your staging credentials."},401);
    if(status===429)return reply({error:"Too many attempts. Try again later."},429);
    return reply({error:"Staging sign-in unavailable. You can still view the sample invoices."},503);
  }
}
