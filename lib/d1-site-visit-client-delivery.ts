import { clientWait } from "@/lib/site-visit-recovery";
import "server-only";
import { managementData } from "@/lib/d1-management";
import { waitForEmployeeWhatsApp, formatClientSiteVisitMessage, type ClientSiteVisitResult } from "@/lib/whatsapp-site-visits";
import { originalPhotos } from "@/lib/site-visit-whatsapp-media";

// Only poll a read-only endpoint. A timeout after a send may mean WhatsApp
// accepted the photo, so never retry the POST on an ambiguous response.
async function waitForClientSender(base:string, token:string):Promise<void> {
 const deadline=Date.now()+75_000;
 let delay=1500;
 let blocked=false;
 while(Date.now()<deadline){
   try{
     const response=await fetch(base+"/client/health",{
       method:"GET",headers:{"x-land-view-bot-token":token},cache:"no-store",
       redirect:"error",signal:AbortSignal.timeout(Math.max(1,Math.min(60000,deadline-Date.now())))
     });
     if(response.ok){
       const state=await response.json();
       if(state?.ok===true && state.connection==="open" && state.paired===true &&
          state.ownershipActive===true && state.sendingPaused===false)return;
       if(state?.sendingPaused===true || ["pairing","logged_out"].includes(state?.connection)){blocked=true;break;}
     }else if([401,403,423].includes(response.status)){blocked=true;break;}
   }catch{
     // A sleeping instance may time out before it serves the first check.
   }
   const remaining=deadline-Date.now();
   if(remaining<=0)break;
   await new Promise(resolve=>setTimeout(resolve,Math.min(delay,remaining)));
   delay=Math.min(5000,delay*2);
 }
 if(!blocked)throw Error(clientWait);
 throw Error("Client WhatsApp sender unavailable. Nothing sent. Check the connection and retry client only.");
}

export async function deliverClientSiteVisit(visitId:string,options?:boolean|{claim:any;call:(action:string,input:Record<string,any>)=>Promise<any>}):Promise<ClientSiteVisitResult>{
 const service=typeof options==="object"?options:undefined;
 const recovery=options===true;
 const base=String(process.env.WHATSAPP_BOT_URL||"").trim().replace(/\/+$/,""),token=String(process.env.WHATSAPP_BOT_API_TOKEN||"").trim();
 if((!base||!token)&&!service)return {status:"failed",reason:"Client WhatsApp configuration unavailable."};
 let claim:any;
 const call=service?.call||managementData;
 try{claim=service?service.claim:await call("siteVisitClientClaim",{visitId});}
 catch{return {status:"failed",reason:"Client delivery could not be claimed. Refresh before retrying."};}
 if(claim?.status!=="claimed")return {status:claim?.status==="sent"?"sent":claim?.status==="review"?"review":claim?.status==="skipped"?"skipped":"failed",projectGroup:claim?.projectGroup,reason:claim?.reason};
 const {visit,project,lease,recipient,expectedPhone,group}=claim;
 let status:"sent"|"failed"|"review"="failed",reason="",messageId="",mediaCount=0,started=false,preSendTimeout=false;
 try{
   if(!base||!token)throw Error("Client WhatsApp configuration unavailable.");
   if(typeof visit.media_items==="string")visit.media_items=JSON.parse(visit.media_items);
   const photos=await originalPhotos(visit);
   const message=formatClientSiteVisitMessage({visitId,senderEmployeeId:group?.employeeId,projectId:project.project_code,projectName:project.project_name||project.client_name_snapshot,visitDate:visit.visit_date,purpose:visit.visit_purpose||visit.purpose,problemDetails:visit.observations,actionRequired:visit.action_required});
   if(group){
     const ready=await waitForEmployeeWhatsApp(base,token,group.employeeId,expectedPhone);
     if(!ready.ready){
       if(ready.reason?.startsWith("Employee WhatsApp did not become ready in time")){preSendTimeout=true;throw Error(clientWait);}
       throw Error(ready.reason||"Engineer WhatsApp unavailable.");
     }
   }else {
     try{await waitForClientSender(base,token);}catch(e){if(e instanceof Error&&e.message===clientWait)preSendTimeout=true;throw e;}
   }
   const allowed=await call("siteVisitClientCheck",{visitId,lease,expectedPhone});
   if(!allowed?.allowed)throw Error("Client consent or verified recipient changed. Nothing sent.");
   started=true;
   const response=await fetch(base+(group?"/employee/project-visit":"/client/send-site-visit"),{method:"POST",headers:{"content-type":"application/json","x-land-view-bot-token":token},body:JSON.stringify(group?{group,expectedPhone,message,media:photos,idempotencyKey:"project-site-visit:"+visitId}:{recipient,expectedPhone,message,media:photos,idempotencyKey:"client-site-visit:"+visitId}),cache:"no-store",signal:AbortSignal.timeout(recovery?70000:150000)});
   const result=await response.json().catch(()=>null);
   if(response.ok&&result?.ok&&result.messageId&&(!group||result.employeeId===group.employeeId)&&Number(result.mediaCount)===photos.length){status="sent";messageId=String(result.messageId);mediaCount=photos.length;}
   else if(result?.deliveryUncertain===false&&[409,423].includes(response.status)){status="failed";reason=group?"Check engineer membership, group name and saved member count. No direct message sent.":"Client WhatsApp connection or registration unavailable.";}
   else{status="review";reason="Client delivery outcome uncertain. Verify before retrying.";}
 }catch(e){status=started?"review":"failed";reason=started?"Client delivery outcome uncertain. Verify before retrying.":e instanceof Error?e.message:"Could not prepare client notification.";}
 try{const result=await call("siteVisitClientFinish",{visitId,lease,status,reason,messageId,mediaCount,preSendTimeout:preSendTimeout&&!started});if(!result?.confirmed)throw Error("Not confirmed");if(result.retryScheduled)return {status:"queued",reason:"Connection unavailable before sending. A retry is scheduled.",projectGroup:!!group};}
 catch{return {status:"review",reason:"Could not confirm stored client delivery status. Do not resend without review."};}
 return {status,reason,projectGroup:!!group};
}
