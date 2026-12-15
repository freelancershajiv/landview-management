import "server-only";
import {createHash} from "node:crypto";
const worker="https://landview-notifications.landview-management.workers.dev/admin";
const service="https://landview-whatsapp-bot.onrender.com";
const token=()=>String(process.env.WHATSAPP_BOT_API_TOKEN||process.env.BOT_API_TOKEN||"").trim();

export async function wakeBot(){
 // Delivery is independent from the committed billing response.
 try{
  const r=await fetch(service+"/client/wake",{method:"POST",headers:{"x-land-view-bot-token":token()},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(18000)});
  await r.body?.cancel();
 }catch{ /* The scheduled D1 worker wakes Render if a job is still pending. */ }
}

export async function notifyAdmin(input:Record<string,unknown>,actor:string){
 const key=process.env.LANDVIEW_NOTIFY_ADMIN_KEY;
 const action=String(input?.action||"");
 if(!key||!["status","reminder","optIn","optOut","visit","erpOverview","erpList","erpGroups","erpAudit","erpDetail","erpPause","erpRetry","erpGroupToggle","erpAccount"].includes(action))return {error:"Notification service unavailable."};
 const group=String(process.env.WHATSAPP_SITE_VISIT_GROUP_INVITE_CODE||"").trim().replace(/^https?:\/\/chat\.whatsapp\.com\//i,"").split("?")[0];
 const groupHash=group?createHash("sha256").update(group).digest("hex"):"";
 const request=async(body:Record<string,unknown>)=>{
   const r=await fetch(worker,{method:"POST",redirect:"error",signal:AbortSignal.timeout(18000),cache:"no-store",
    headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify({...body,actor})});
   const j=await r.json();
   return r.ok&&j.success?j.data:{error:j.error||"Notification service unavailable."};
 };
 if(action==="erpAccount"){
   const employeeId=String(input.employeeId||"");
   if(!/^EMP-\d{4,8}$/.test(employeeId))return {error:"Select an employee account."};
   const overview=await request({action:"erpOverview"});
   if(overview.error||!overview.employees?.some((e:{employee_code:string})=>e.employee_code===employeeId))return {error:"Employee account unavailable."};
   const reset=input.operation==="reset";
   if(reset&&input.confirmed!==true)return {error:"Confirm the selected account reset."};
   if(!reset&&input.operation!=="status")return {error:"Invalid account operation."};
   const path=reset?(employeeId==="EMP-0002"?"/admin/reset":"/employee/reset"):"/employee/status?employeeId="+encodeURIComponent(employeeId);
   const r=await fetch(service+path,{method:reset?"POST":"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(reset?65000:20000),headers:{"content-type":"application/json","x-land-view-bot-token":token()},...(reset?{body:JSON.stringify({employeeId,requestId:crypto.randomUUID()})}:{})});
   const j=await r.json().catch(()=>null);
   if(!r.ok||!j?.ok)return {error:"Account operation could not be confirmed. Refresh status."};
   return {connection:j.connection,paired:!!j.paired,qrAvailable:!!j.qrAvailable,qrDataUrl:j.qrDataUrl||null,qrExpiresAt:j.qrExpiresAt||null,lastError:j.lastError||null};
 }
 if(action.startsWith("erp")){
   const result=await request({action,status:input.status,module:input.module,q:input.q,page:input.page,id:input.id,confirmed:input.confirmed,enabled:input.enabled,projectCode:input.projectCode});
   if(result.queued)await wakeBot();
   return result;
 }
 const {projectCode,confirmed,cents,date,summary,image}=input;
 if(action==="optIn"){
   const current=await request({action:"status"});
   const number=current.projects?.find((p:{code:string})=>p.code===projectCode)?.number;
   if(!number||number!==input.number||confirmed!==true)return {error:"Verify the project number and consent first."};
   const r=await fetch(service+"/client/check-number",{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(30000),
     headers:{"content-type":"application/json","x-land-view-bot-token":token()},body:JSON.stringify({phoneNumber:number})});
   const j=await r.json().catch(()=>null);
   if(!r.ok||!j?.registered||j.jid!==number+"@s.whatsapp.net")return {error:"Could not verify this number on WhatsApp. No settings changed."};
   return request({action,projectCode,checked:number,confirmed});
 }
 const result=await request({action,projectCode,confirmed,cents,date,summary,image,groupHash});
 if(action==="status"&&!result.error){
   const site=result.health?.find((h:{sender:string})=>h.sender==="EMP-0004");
   result.siteConfigured=!!groupHash&&site?.group_hash===groupHash&&site.group_ok===1;
   for(const h of result.health||[])delete h.group_hash;
   if(!result.health?.some((h:{seen:number})=>h.seen>Date.now()/1000-100))await wakeBot();
 }
 return result;
}
