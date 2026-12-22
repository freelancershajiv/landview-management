import "server-only";
import { managementData } from "@/lib/d1-management";
import { attemptQueuedGroupDelivery, type SiteVisitWhatsAppResult } from "@/lib/whatsapp-site-visits";
import { normalizeWhatsAppPhone } from "@/lib/employee-whatsapp-identity";
import { originalPhotos } from "@/lib/site-visit-whatsapp-media";
const num=(x:unknown)=>x==null||x===""?null:Number.isFinite(Number(x))?Number(x):null;
export async function deliverSavedSiteVisit(visitId:string,options?:boolean|{claim:any;call:(action:string,input:Record<string,any>)=>Promise<any>}):Promise<SiteVisitWhatsAppResult>{
 const service=typeof options==="object"?options:undefined;
 const recovery=options===true;
 let claim:any;
 const call=service?.call||managementData;
 try{claim=service?service.claim:await call("siteVisitDeliveryClaim",{visitId});}
 catch{return {status:"failed",reason:"Visit saved; delivery could not be started. Refresh its status before retrying."};}
 if(claim?.status!=="claimed")return {status:claim?.status==="sent"?"sent":claim?.status==="review"?"review":"failed",reason:claim?.reason,messageId:claim?.messageId,mediaCount:claim?.mediaCount};
 const {visit,employee,project,lease}=claim;
 let result:SiteVisitWhatsAppResult;
 try{
   if(typeof visit.media_items==="string")visit.media_items=JSON.parse(visit.media_items);
   const media=await originalPhotos(visit);
   result=await attemptQueuedGroupDelivery({visitId,projectId:project.project_code,projectName:project.project_name||project.client_name_snapshot,projectLocation:project.location,employeeId:employee.employee_code,senderEmployeeId:employee.employee_code,employeeName:employee.name,visitDate:visit.visit_date,purpose:visit.visit_purpose||visit.purpose,problemDetails:visit.observations,actionRequired:visit.action_required,notes:visit.notes,locationLatitude:num(visit.location_latitude),locationLongitude:num(visit.location_longitude),locationAccuracyM:num(visit.location_accuracy_m),locationDistanceM:num(visit.location_distance_m),locationVerificationStatus:visit.location_verification_status,recovery,mediaItems:media},service?{active:true,phone:normalizeWhatsAppPhone(employee.phone_number)}:undefined,async()=>{const check=await call("siteVisitDeliveryCheck",{visitId,lease,employeeId:employee.id,projectId:project.id,phoneNumber:employee.phone_number});return check?.allowed===true;});
 }catch(e){result={status:"failed",reason:e instanceof Error?e.message:"Could not prepare original photos. Nothing sent."};}
 if(!["sent","failed","review"].includes(result.status))result={status:"review",reason:"Provider result unconfirmed. Do not resend before review."};
 try{const saved=await call("siteVisitDeliveryFinish",{visitId,lease,status:result.status,reason:result.reason||"",messageId:result.messageId||"",mediaCount:result.mediaCount||0,preSendTimeout:result.preSendTimeout===true});if(!saved?.confirmed)throw Error("Not confirmed");if(saved.retryScheduled)return {status:"queued",reason:"Connection unavailable before sending. A retry is scheduled."};}
 catch{return {status:"review",reason:"Delivery status could not be recorded. Verify the WhatsApp group before any resend."};}
 return result;
}
