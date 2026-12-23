import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { queueCommand } from "@/lib/site-visit-queue-service";
import { deliverSavedSiteVisit } from "@/lib/d1-site-visit-delivery";
import { deliverClientSiteVisit } from "@/lib/d1-site-visit-client-delivery";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
function authorized(request:NextRequest){
 const expected=Buffer.from(String(process.env.WHATSAPP_BOT_API_TOKEN||"").trim()),supplied=Buffer.from(String(request.headers.get("x-land-view-bot-token")||"").trim());
 return expected.length>0&&expected.length===supplied.length&&timingSafeEqual(expected,supplied);
}
export async function POST(request:NextRequest){
 if(!authorized(request))return reply({success:false,error:"Unauthorized."},401);
 try{
   const data=await queueCommand({action:"claim"});
   if(!data?.job)return reply({success:true,processed:data?.processed?1:0});
   const {job,claim}=data;
   const service={claim,call:(action:string,input:Record<string,any>)=>queueCommand({...input,action:["siteVisitClientCheck","siteVisitDeliveryCheck"].includes(action)?"check":"finish",visitId:job.visit_code,destination:job.destination,jobLease:job.lease})};
   const result=await (job.destination==="group"?deliverSavedSiteVisit:deliverClientSiteVisit)(job.visit_code,service);
   return reply({success:true,processed:1,status:result.status});
 }catch{return reply({success:false,error:"Queue drain unavailable; saved visits retained."},503);}
}
