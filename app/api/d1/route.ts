import {notifyAdmin,wakeBot} from "@/lib/d1-notifications";
import {NextRequest,NextResponse,after} from "next/server";
import {d1,access,refresh,sessionToken} from "@/lib/d1-server";
import {staffRefreshCookieAge,staffRenewAfter,staffRenewCookie} from "@/lib/staff-session-policy";
import {liveWorkspace} from "@/lib/d1-workspace";
import {signCertificateReference} from "@/lib/certificate-verification";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Landview-Data":"cloudflare-d1"};
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const fail=(error:string,status:number)=>reply({success:false,error},status);
const cookie=(maxAge:number)=>({httpOnly:true,secure:true,sameSite:"strict" as const,path:"/",maxAge});
function clear(r:NextResponse){r.cookies.set(access,"",cookie(0));r.cookies.set(refresh,"",cookie(0));r.cookies.set(staffRenewCookie,"",cookie(0));return r;}
function session(r:{user:unknown;accessToken:string;refreshToken?:string;expiresIn:number;refreshExpiresIn?:number}){
 if(!r.user||!/^lvc[ac]_[a-f0-9]{64}$/.test(r.accessToken)||!Number.isFinite(r.expiresIn))throw Error("Session unavailable.");
 const res=reply({success:true,user:r.user});
 res.cookies.set(access,r.accessToken,cookie(Math.min(1800,r.expiresIn)));
 if(r.refreshToken&&/^lvcr_[a-f0-9]{64}$/.test(r.refreshToken)){
  res.cookies.set(refresh,r.refreshToken,cookie(staffRefreshCookieAge(r.refreshExpiresIn)));
  res.cookies.set(staffRenewCookie,"1",cookie(staffRenewAfter));
 }else{res.cookies.set(refresh,"",cookie(0));res.cookies.set(staffRenewCookie,"",cookie(0));}
 return res;
}
function handle(e:unknown){
 const s=Number((e as {status?:number})?.status);
 if(s===401)return fail("Check your sign-in details or sign in again.",401);
 if(s===403)return fail("This account does not have access.",403);
 if([400,409,429].includes(s))return fail(e instanceof Error?e.message:"Please check your input.",s);
 return fail("The billing service is unavailable. Refresh before retrying.",503);
}
export async function GET(r:NextRequest){
 const accessToken=sessionToken(r);
 if(!accessToken)return fail("Sign in to continue.",401);
 try{
  if(r.nextUrl.searchParams.get("view")==="certificates"){
   const result=await d1("myCertificates",{accessToken});
   if(!Array.isArray(result?.certificates))throw Error("Incomplete certificate list.");
   const certificates=result.certificates.map((row:{certificateId:string;type:string;category?:string;subject?:string;reference:string;status:string;issuedAt:string;signed:number})=>{
    const {signed,...record}=row;
    let verificationUrl="";
    if(signed===1&&/^LVC-(?:EMP|INT|PRJ|BLD)-\d{8}-[A-Z0-9]{6}$/.test(record.certificateId))verificationUrl="/certificate/verify/"+encodeURIComponent(signCertificateReference(record.certificateId));
    return {...record,verificationUrl};
   });
   return reply({success:true,data:{certificates}});
  }
  const {user}=await d1("getUser",{accessToken});
  if(r.nextUrl.searchParams.get("view")==="workspace"){
   // An employee with a separate finance grant can still land on the assigned-project dashboard.
   // Role and identity are determined by the verified D1 user, never by the query parameter.
   const ownWorkspace=user.role==="client"||(user.role==="employee"&&r.nextUrl.searchParams.get("portal")==="1");
   const data=user.finance&&!ownWorkspace?await liveWorkspace(accessToken,user.role==="admin"&&user.edit===true):await d1("portal",{accessToken});
   return reply({success:true,user,data});
  }
  return reply({success:true,user});
 }catch(e){return handle(e);}
}
export async function POST(r:NextRequest){
 const host=r.headers.get("host"),origin=r.headers.get("origin");
 if(!host||origin!=="https://"+host||host!=="app.landview.com.bd"||!r.headers.get("content-type")?.startsWith("application/json"))return fail("Invalid request origin.",403);
 if(process.env.VERCEL_ENV!=="production")return fail("Sign-in is available on the live website.",403);
 const accessToken=sessionToken(r),refreshToken=r.cookies.get(refresh)?.value;
 try{
  const body=await r.text(); if(Buffer.byteLength(body)>1200000)return fail("Request too large.",413);
  const input=JSON.parse(body),action=input?.action;
  if(action!=="whatsapp"&&Buffer.byteLength(body)>50000)return fail("Request too large.",413);
  if(action==="signIn")return session(await d1(action,{userId:input.userId,password:input.password}));
  if(action==="clientLogin")return session(await d1(action,{projectId:input.projectId,mobile:input.mobile}));
  if(action==="refresh")return refreshToken?session(await d1(action,{refreshToken})):fail("Sign in again.",401);
  if(action==="logout"){await d1(action,{refreshToken,accessToken});return clear(reply({success:true}));}
  if(action==="changePassword"){try{await d1(action,{userId:input.userId,password:input.password,newPassword:input.newPassword});return clear(reply({success:true}));}catch(e){if((e as {status?:number})?.status===403)return fail("Employee passwords are managed by your administrator.",403);throw e;}}
  if(!accessToken)return fail("Sign in again.",401);
  if(action==="whatsapp"){
   const {user}=await d1("getUser",{accessToken});
   if(user.role!=="admin"||!user.edit)return fail("Administrator access required.",403);
   const result=await notifyAdmin(input.payment,user.userId);
   if(result.error)return fail(result.error,409);
   return reply({success:true,data:result});
  }
  if(!["billingOptions","billingQuote","billingSubmit","reliefOptions","reliefQuote","reliefSubmit","billSubmit","directory","editDirectory","serviceLibrarySave"].includes(action))return fail("Unknown action.",400);
  const data=await d1(action,{accessToken,payment:input.payment});
  if(data.saved&&!data.replayed&&(action==="billingSubmit"||action==="billSubmit"&&data.status==="ISSUED"&&data.kind!=="issued_update"))after(wakeBot);
  return reply({success:true,data});
 }catch(e){return e instanceof SyntaxError?fail("Invalid request.",400):handle(e);}
}
