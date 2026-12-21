import { recoverable } from "@/lib/site-visit-recovery";
import { NextRequest, NextResponse } from "next/server";
import { requireLocalSession, roleOf } from "@/lib/local-session";
import { deliverSavedSiteVisit } from "@/lib/d1-site-visit-delivery";
import { deliverClientSiteVisit } from "@/lib/d1-site-visit-client-delivery";
import { selectRows, supabaseGateway } from "@/lib/supabase-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:NextRequest){
 const origin=request.headers.get("origin");
 if(!origin||origin!==request.nextUrl.origin)return reply({success:false,error:"Invalid request origin."},403);
 const user=await requireLocalSession(request);
 if(!user)return reply({success:false,error:"Session expired."},401);
 if(roleOf(user)!=="admin")return reply({success:false,error:"Admin access required."},403);
 const body=await request.json().catch(()=>({}));
 if(!["group","client","both"].includes(body.destination))return reply({success:false,error:"Invalid destination."},400);
 const visitId=String(body.visitId||"").trim().slice(0,120);
 if(!visitId)return reply({success:false,error:"Site Visit ID required."},400);
 if(body.recovery===true){
   if(process.env.VERCEL_ENV!=="production")return reply({success:false},403);
   const [record]=await selectRows("site_visits",{filters:{visit_code:visitId},limit:1});
   if(!record)return reply({success:false},404);
   const [direct]=body.destination==="group"?[]:await supabaseGateway("siteVisitClientStatuses",{visitIds:[visitId]});
   const group=body.destination!=="client" && !record.whatsapp_message_id && !record.whatsapp_sent_at &&
     recoverable(record.created_at,record.whatsapp_publish_status,record.whatsapp_publish_reason,Number(record.whatsapp_attempt_count),"group");
   const client=direct && !direct.provider_message_id && !direct.sent_at &&
     recoverable(record.created_at,direct.status,direct.last_error,Number(direct.attempt_count),"client");
   await Promise.all([group?deliverSavedSiteVisit(visitId):undefined,client?deliverClientSiteVisit(visitId):undefined]);
   return reply({success:true});
 }
 const [result,client]=await Promise.all([
   body.destination==="client"?{}:deliverSavedSiteVisit(visitId),
   body.destination==="group"?undefined:deliverClientSiteVisit(visitId)
 ]);
 const [visit]=await selectRows("site_visits",{filters:{visit_code:visitId},limit:1});
 const [employee]=visit?.employee_id?await selectRows("employees",{filters:{id:visit.employee_id},limit:1}):[];
 return reply({success:true,data:{...result,client,senderEmployeeId:employee?.employee_code||""}});
}
