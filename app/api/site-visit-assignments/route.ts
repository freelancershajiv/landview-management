import { NextRequest,NextResponse } from "next/server";
import { requireLocalSession,roleOf } from "@/lib/local-session";
import { managementData } from "@/lib/d1-management";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store, max-age=0","X-Landview-Data":"cloudflare-d1"}});
const failure=(error:string,status:number)=>json({success:false,error},status);
async function schedule(request:NextRequest,write:boolean){
 try{
   const user=await requireLocalSession(request);
   if(!user)return failure("Session expired.",401);
   const role=roleOf(user);
   if(!["admin","manager","employee"].includes(role))return failure("Schedule access denied.",403);
   if(write){
     if(role!=="admin")return failure("Only administrators can change the schedule.",403);
     const origin=request.headers.get("origin");
     if(origin?origin!==request.nextUrl.origin:request.headers.get("sec-fetch-site")!=="same-origin")return failure("Invalid request origin.",403);
   }
   let input:Record<string,unknown>;
   if(write){
     const body=await request.json().catch(()=>null);
     if(!body||typeof body!=="object"||!["create","cancel"].includes(body.action))return failure("Invalid schedule action.",400);
     input={operation:body.action,employeeId:body.employeeId,projectId:body.projectId,visitDate:body.visitDate||body.date,priority:body.priority,instructions:body.instructions,taskCode:body.taskCode,reason:body.reason};
   }else input={operation:"read",date:request.nextUrl.searchParams.get("date")||undefined,open:request.nextUrl.searchParams.get("view")==="open"};
   const result=await managementData("siteVisitSchedule",input);
   if(!result?.ok)return failure(typeof result?.error==="string"?result.error:"Schedule request could not be confirmed.",[400,403,409].includes(result?.status)?result.status:503);
   return json({success:true,data:result.data,...(write?{notification:{whatsapp:{status:"disabled"}}}:{})},write&&input.operation==="create"?201:200);
 }catch(error){
   const message=error instanceof Error?error.message:"";
   return failure(/session expired/i.test(message)?"Session expired.":"Schedule request could not be confirmed. Refresh before retrying.",/session expired/i.test(message)?401:503);
 }
}
export const GET=(request:NextRequest)=>schedule(request,false);
export const POST=(request:NextRequest)=>schedule(request,true);
