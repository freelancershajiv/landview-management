import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { selectRows, updateRows } from "@/lib/supabase-data";
import { originalPhotos } from "@/lib/site-visit-whatsapp-media";
import { attemptQueuedGroupDelivery, type SiteVisitWhatsAppResult } from "@/lib/whatsapp-site-visits";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
type Row = Record<string, any>;
const reply = (data: unknown, status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
function authorized(request: NextRequest) {
  const expected=Buffer.from(String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim());
  const supplied=Buffer.from(String(request.headers.get("x-land-view-bot-token") || "").trim());
  return expected.length>0 && expected.length===supplied.length && timingSafeEqual(expected,supplied);
}
async function sendingEnabled() {
  const base=String(process.env.WHATSAPP_BOT_URL || "").trim().replace(/\/+$/,"");
  if(!base)return false;
  try { const r=await fetch(base+"/",{cache:"no-store",signal:AbortSignal.timeout(5000)}); const j=await r.json(); return r.ok&&j?.sendingPaused===false; } catch { return false; }
}
function delayMs(attempt:number){return Math.min(15*60_000,30_000*Math.pow(2,Math.min(5,Math.max(0,attempt-1))));}
export async function POST(request:NextRequest){
  if(!authorized(request))return reply({success:false,error:"Unauthorized."},401);
  // The DB trigger independently refuses a sending claim while paused.
  if(!await sendingEnabled())return reply({success:true,paused:true,processed:0});
  const now=new Date();
  const stale=await selectRows("site_visits",{select:"id,whatsapp_lease_token,whatsapp_lease_expires_at",filters:{whatsapp_publish_status:"sending"},order:"whatsapp_lease_expires_at:asc",limit:50});
  for(const row of stale)if(row.whatsapp_lease_expires_at&&Date.parse(row.whatsapp_lease_expires_at)<now.getTime()){
    await updateRows("site_visits",{id:row.id,whatsapp_publish_status:"sending",whatsapp_lease_token:row.whatsapp_lease_token},{whatsapp_publish_status:"review",whatsapp_publish_reason:"Interrupted delivery; verify WhatsApp before any resend.",whatsapp_lease_token:null,whatsapp_lease_expires_at:null,updated_at:now.toISOString()});
  }
  const queued=await selectRows("site_visits",{select:"id,updated_at,whatsapp_queue_requested_at,whatsapp_next_attempt_at,whatsapp_attempt_count",filters:{whatsapp_publish_status:"queued"},order:"whatsapp_next_attempt_at:asc",limit:100});
  const job=queued.find(row=>row.whatsapp_queue_requested_at&&row.whatsapp_next_attempt_at&&Date.parse(row.whatsapp_next_attempt_at)<=now.getTime());
  if(!job)return reply({success:true,processed:0});
  const lease=randomUUID(); const attempts=Number(job.whatsapp_attempt_count||0)+1;
  const claimed=await updateRows("site_visits",{id:job.id,updated_at:job.updated_at,whatsapp_publish_status:"queued",whatsapp_sent_at:null,whatsapp_message_id:null},{
    whatsapp_publish_status:"sending",whatsapp_lease_token:lease,whatsapp_lease_expires_at:new Date(now.getTime()+360_000).toISOString(),
    whatsapp_attempt_count:attempts,whatsapp_last_attempt_at:now.toISOString(),updated_at:now.toISOString(),
  });
  if(!claimed.length)return reply({success:true,processed:0});
  const visit:Row=claimed[0]; let result:SiteVisitWhatsAppResult;
  try {
    const [[project],[employee]]=await Promise.all([selectRows("projects",{filters:{id:visit.project_id},limit:1}),selectRows("employees",{filters:{id:visit.employee_id},limit:1})]);
    if(!project?.project_code||!employee?.employee_code)throw new Error("Original project or employee no longer exists.");
    const mediaItems=await originalPhotos(visit);
    if(!await sendingEnabled())result={status:"failed",reason:"WhatsApp sending is paused; job retained."};
    else result=await attemptQueuedGroupDelivery({
      visitId:visit.visit_code,projectId:project.project_code,projectName:project.project_name||project.client_name_snapshot,
      projectLocation:project.location,employeeId:employee.employee_code,senderEmployeeId:employee.employee_code,employeeName:employee.name||visit.visited_by,
      visitDate:visit.visit_date,purpose:visit.visit_purpose||visit.purpose,problemDetails:visit.observations,actionRequired:visit.action_required,notes:visit.notes,
      locationLatitude:visit.location_latitude,locationLongitude:visit.location_longitude,locationAccuracyM:visit.location_accuracy_m,locationDistanceM:visit.location_distance_m,locationVerificationStatus:visit.location_verification_status,mediaItems,
    });
  }catch(error){result={status:"failed",reason:error instanceof Error?error.message:"Pre-send preparation failed."};}
  const ended=new Date();
  const status=result.status==="sent"?"sent":result.status==="review"?"review":attempts>=24?"failed":"queued";
  const changes:Row={whatsapp_publish_status:status,whatsapp_publish_reason:result.reason||null,whatsapp_lease_token:null,whatsapp_lease_expires_at:null,updated_at:ended.toISOString(),
    whatsapp_next_attempt_at:status==="queued"?new Date(ended.getTime()+delayMs(attempts)).toISOString():null};
  if(status==="sent"){changes.whatsapp_message_id=result.messageId;changes.whatsapp_media_count=result.mediaCount||0;changes.whatsapp_sent_at=ended.toISOString();}
  const completed=await updateRows("site_visits",{id:visit.id,whatsapp_publish_status:"sending",whatsapp_lease_token:lease},changes);
  if(!completed.length)return reply({success:false,error:"Delivery acknowledgement could not be stored; review required."},409);
  return reply({success:true,processed:1,status});
}
