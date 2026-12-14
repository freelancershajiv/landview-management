import {NextRequest,NextResponse} from "next/server";
import {cloudflareAuth,cloudflareAuthPreviewEnabled,CF_ACCESS_COOKIE,CF_REFRESH_COOKIE,readCloudflarePreviewUser} from "@/lib/cloudflare-auth-preview";
import {loadCloudflareInvoicePreview} from "@/lib/cloudflare-invoice-preview";
import {loadCloudflareBillingWorkspace} from "@/lib/cloudflare-billing-workspace";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Landview-Auth":"cloudflare-staging"};
const path="/api/cloudflare-auth-preview";
const cookie=(maxAge:number)=>({httpOnly:true,secure:true,sameSite:"strict" as const,path,maxAge});
function reply(data:unknown,status=200){return NextResponse.json(data,{status,headers});}
function error(message:string,status:number){return reply({success:false,error:message},status);}
function clear(response:NextResponse){response.cookies.set(CF_ACCESS_COOKIE,"",cookie(0));response.cookies.set(CF_REFRESH_COOKIE,"",cookie(0));return response;}
function session(data:any){
 if(typeof data?.accessToken!=="string"||!/^lvca_[a-f0-9]{64}$/.test(data.accessToken)||typeof data?.refreshToken!=="string"||!/^lvcr_[a-f0-9]{64}$/.test(data.refreshToken)||!data.user)throw Error("Invalid authentication response.");
 const response=reply({success:true,user:data.user,backend:"cloudflare-auth-staging"});
 response.cookies.set(CF_ACCESS_COOKIE,data.accessToken,cookie(Math.min(900,Math.max(1,Number(data.expiresIn)||900))));
 response.cookies.set(CF_REFRESH_COOKIE,data.refreshToken,cookie(604800));
 return response;
}
function sameOrigin(request:NextRequest){
 const origin=request.headers.get("origin");
 const host=process.env.VERCEL_URL;
 if(!host||!origin)return false;
 return origin==="https://"+host && request.nextUrl.hostname===host;
}
export async function GET(request:NextRequest){
 if(!cloudflareAuthPreviewEnabled())return error("Not found.",404);
 try{
  const user=await readCloudflarePreviewUser(request);
  if(!user)return error("Cloudflare session expired.",401);
  if(request.nextUrl.searchParams.get("view")==="workspace"){
   if(user.role!=="admin")return error("Administrator access required.",403);
   return reply({success:true,data:await loadCloudflareBillingWorkspace()});
  }
  if(request.nextUrl.searchParams.get("view")==="invoices"){
   if(user.role!=="admin")return error("Administrator access required.",403);
   return reply({success:true,data:await loadCloudflareInvoicePreview()});
  }
  return reply({success:true,user,backend:"cloudflare-auth-staging"});
 }catch{return error("Cloudflare preview temporarily unavailable.",503);}
}
export async function POST(request:NextRequest){
 if(!cloudflareAuthPreviewEnabled())return error("Not found.",404);
 if(!sameOrigin(request))return error("Invalid request origin.",403);
 try{
  const body=await request.text();
  if(Buffer.byteLength(body)>8192)return error("Request too large.",413);
  const input=JSON.parse(body);
  if(!input||typeof input!=="object"||Array.isArray(input))return error("Invalid request.",400);
  if(["billingOptions","billingQuote","billingSubmit","reliefOptions","reliefQuote","reliefSubmit","billSubmit"].includes(input.action)){
   const accessToken=request.cookies.get(CF_ACCESS_COOKIE)?.value;
   if(!accessToken)return error("Cloudflare session expired.",401);
   try{return reply({success:true,data:await cloudflareAuth(input.action,{accessToken,payment:input.payment})});}
   catch(e){const status=Number((e as {status?:number}).status);return error(status===401?"Cloudflare session expired.":status===403?"Administrator access required.":status===409?"Payment could not be verified. Refresh the project and check your input.":"Billing service unavailable.",[401,403,409].includes(status)?status:503);}
  }
  if(input.action==="signIn")return session(await cloudflareAuth("signIn",{userId:input.userId,password:input.password}));
  if(input.action==="changePassword"){
   await cloudflareAuth("changePassword",{userId:input.userId,password:input.password,newPassword:input.newPassword});
   return clear(reply({success:true,passwordChanged:true}));
  }
  if(input.action==="refresh"){
   const refreshToken=request.cookies.get(CF_REFRESH_COOKIE)?.value;
   if(!refreshToken)return clear(error("Session expired.",401));
   return session(await cloudflareAuth("refresh",{refreshToken}));
  }
  if(input.action==="logout"){
   const refreshToken=request.cookies.get(CF_REFRESH_COOKIE)?.value,accessToken=request.cookies.get(CF_ACCESS_COOKIE)?.value;
   await cloudflareAuth("logout",{refreshToken,accessToken});
   return clear(reply({success:true}));
  }
  return error("Unsupported action.",400);
 }catch(e){
  const status=Number((e as {status?:number}).status);
  if(status===401)return clear(error("Invalid credentials or session.",401));
  if(status===409)return error("Password change required or account changed. Use the password-change form.",409);
  if(status===429)return error("Too many attempts. Try again later.",429);
  if(status===400||e instanceof SyntaxError)return error("Invalid request or password requirements not met.",400);
  return error("Cloudflare preview temporarily unavailable.",503);
 }
}
