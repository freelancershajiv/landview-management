import {notifyAdmin,wakeBot} from "@/lib/d1-notifications";
import {NextRequest,NextResponse,after} from "next/server";
import {d1,access,refresh,sessionToken} from "@/lib/d1-server";
import {staffRefreshCookieAge,staffRenewAfter,staffRenewCookie} from "@/lib/staff-session-policy";
import {liveWorkspace} from "@/lib/d1-workspace";
import {dateOnly,filterRegister,registerPage,registerCsv} from "@/lib/invoice-register";
import {signMasterInvoiceVerification,signDueBillVerification} from "@/lib/billing-verification";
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
  // Staff-only read projections; the ledger still supplies one authoritative
  // snapshot. Filtering limits response size and browser work, not D1 authority.
  if(r.nextUrl.searchParams.get("view")==="invoice-register"){
   if(!user.finance||user.role==="client")return fail("Billing access required.",403);
   const params=r.nextUrl.searchParams,project=params.get("project")||"",status=params.get("status")||"all",category=params.get("category")||"all",from=params.get("from")||"",to=params.get("to")||"";
   if(project&&!/^LV-\d{1,10}$/.test(project)||!["all","issued","partial","paid","review"].includes(status)||!["all","engineering","supervision","other"].includes(category)||from&&dateOnly(from)!==from||to&&dateOnly(to)!==to||from&&to&&from>to)return fail("Invalid register filters.",400);
   const filter={project,status,category,from,to,q:(params.get("q")||"").slice(0,180),dueOnly:params.get("dueOnly")==="1"};
   const workspace=await liveWorkspace(accessToken,user.role==="admin"&&user.edit===true);
   const report=workspace.invoiceCenter;
   const scoped=project?report.rows.filter(row=>row.projectCode===project):report.rows;
   if(params.get("format")==="csv"){
    if(!report.complete)return fail("Incomplete register cannot be exported.",409);
    return new NextResponse(registerCsv(filterRegister(scoped,filter)),{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=LAND-VIEW-invoices.csv"}});
   }
   const {rows, ...page}=registerPage(scoped,filter,Number(params.get("page")||1));
   const codes=new Set(page.projectCodes);
   return reply({success:true,data:{...report,rows,pagination:page,review:workspace.report.review.filter(row=>!project||row.projectCode===project),receipts:["admin","manager"].includes(user.role)?workspace.receipts.filter(row=>codes.has(row.projectCode)):[]}});
  }
  if(r.nextUrl.searchParams.get("view")==="lifecycle"){
   if(!user.finance||!["admin","manager"].includes(user.role))return fail("Billing access required.",403);
   const project=r.nextUrl.searchParams.get("project")||"",page=Number(r.nextUrl.searchParams.get("page")||1);
   if(!/^LV-\d{1,10}$/.test(project)||!Number.isSafeInteger(page)||page<1||page>1000)return fail("Invalid project history page.",400);
   const data=await d1("billingLifecycle",{accessToken,payment:{project,page}});
   return reply({success:true,data:{...data,masterLinks:["engineering","other","supervision"].filter(c=>data.categories.includes(c)).map(category=>({category,path:"/verify/"+signMasterInvoiceVerification(project,category as "engineering"|"other"|"supervision")})),due:data.due.map((d:{id:string})=>({...d,path:"/verify/due/"+signDueBillVerification(d.id)}))}});
  }
  if(r.nextUrl.searchParams.get("view")==="reconciliation"){
   if(!user.finance||!["admin","manager"].includes(user.role))return fail("Billing access required.",403);
   return reply({success:true,data:await d1("reconciliationSnapshot",{accessToken})});
  }
  if(r.nextUrl.searchParams.get("view")==="bill-history"){
   if(!user.finance||!["admin","manager"].includes(user.role))return fail("Billing access required.",403);
   const project=r.nextUrl.searchParams.get("project")||"",billCode=r.nextUrl.searchParams.get("billCode")||"";
   if(!/^LV-\d{1,10}$/.test(project)||!billCode||billCode.length>150)return fail("Invalid bill reference.",400);
   return reply({success:true,data:await d1("billHistory",{accessToken,payment:{project,billCode}})});
  }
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
  if(!["billingOptions","billingQuote","billingSubmit","reliefOptions","reliefQuote","reliefSubmit","billSubmit","directory","editDirectory","serviceLibrarySave","dueBillIssue","dueBillActive","reconciliationReview","billingLifecycleSave"].includes(action))return fail("Unknown action.",400);
  const data=await d1(action,{accessToken,payment:input.payment});
  if(data?.saved&&!data.replayed&&(action==="billingSubmit"||action==="billSubmit"&&data.status==="ISSUED"&&data.kind!=="issued_update"))after(wakeBot);
  return reply({success:true,data});
 }catch(e){return e instanceof SyntaxError?fail("Invalid request.",400):handle(e);}
}
