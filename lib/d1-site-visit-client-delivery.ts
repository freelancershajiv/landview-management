import "server-only";
import { managementData } from "@/lib/d1-management";
import { formatClientSiteVisitMessage, type ClientSiteVisitResult } from "@/lib/whatsapp-site-visits";
import { originalPhotos } from "@/lib/site-visit-whatsapp-media";
export async function deliverClientSiteVisit(visitId:string,service?:{claim:any;call:(action:string,input:Record<string,any>)=>Promise<any>}):Promise<ClientSiteVisitResult>{
 const base=String(process.env.WHATSAPP_BOT_URL||"").trim().replace(/\/+$/,""),token=String(process.env.WHATSAPP_BOT_API_TOKEN||"").trim();
 if((!base||!token)&&!service)return {status:"failed",reason:"Client WhatsApp configuration unavailable."};
 let claim:any;
 const call=service?.call||managementData;
 try{claim=service?service.claim:await call("siteVisitClientClaim",{visitId});}
 catch{return {status:"failed",reason:"Client delivery could not be claimed. Refresh before retrying."};}
 if(claim?.status!=="claimed")return {status:claim?.status==="sent"?"sent":claim?.status==="review"?"review":claim?.status==="skipped"?"skipped":"failed",reason:claim?.reason};
 const {visit,project,lease,recipient,expectedPhone}=claim;
 let status:"sent"|"failed"|"review"="failed",reason="",messageId="",mediaCount=0,started=false;
 try{
   if(!base||!token)throw Error("Client WhatsApp configuration unavailable.");
   if(typeof visit.media_items==="string")visit.media_items=JSON.parse(visit.media_items);
   const photos=await originalPhotos(visit);
   const message=formatClientSiteVisitMessage({visitId,projectId:project.project_code,projectName:project.project_name||project.client_name_snapshot,visitDate:visit.visit_date,purpose:visit.visit_purpose||visit.purpose,problemDetails:visit.observations,actionRequired:visit.action_required});
   const allowed=await call("siteVisitClientCheck",{visitId,lease});
   if(!allowed?.allowed)throw Error("Client consent or verified recipient changed. Nothing sent.");
   started=true;
   const response=await fetch(base+"/client/send-site-visit",{method:"POST",headers:{"content-type":"application/json","x-land-view-bot-token":token},body:JSON.stringify({recipient,expectedPhone,message,media:photos,idempotencyKey:"client-site-visit:"+visitId}),cache:"no-store",signal:AbortSignal.timeout(150000)});
   const result=await response.json().catch(()=>null);
   if(response.ok&&result?.ok&&result.messageId&&Number(result.mediaCount)===photos.length){status="sent";messageId=String(result.messageId);mediaCount=photos.length;}
   else if(result?.deliveryUncertain===false&&[409,423].includes(response.status)){status="failed";reason="Client WhatsApp connection or registration unavailable.";}
   else{status="review";reason="Client delivery outcome uncertain. Verify before retrying.";}
 }catch(e){status=started?"review":"failed";reason=started?"Client delivery outcome uncertain. Verify before retrying.":e instanceof Error?e.message:"Could not prepare client notification.";}
 try{const result=await call("siteVisitClientFinish",{visitId,lease,status,reason,messageId,mediaCount});if(!result?.confirmed)throw Error("Not confirmed");}
 catch{return {status:"review",reason:"Could not confirm stored client delivery status. Do not resend without review."};}
 return {status,reason};
}
