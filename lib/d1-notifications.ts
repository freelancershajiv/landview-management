import "server-only";
import {createHash} from "node:crypto";
import {whatsappHostFetch} from "./whatsapp-host-backoff";
const worker="https://landview-notifications.landview-management.workers.dev/admin";
const service="https://landview-whatsapp-bot.onrender.com";
const token=()=>String(process.env.WHATSAPP_BOT_API_TOKEN||process.env.BOT_API_TOKEN||"").trim();

export async function wakeBot(){
 // Delivery is independent from the committed billing response.
 try{
  const r=await whatsappHostFetch(service+"/client/wake",{method:"POST",headers:{"x-land-view-bot-token":token()},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(18000)});
  await r.body?.cancel();
 }catch{ /* The scheduled D1 worker wakes Render if a job is still pending. */ }
}

export async function notifyAdmin(input:Record<string,unknown>,actor:string){
 const key=process.env.LANDVIEW_NOTIFY_ADMIN_KEY;
 const action=String(input?.action||"");
 if(!key||!["deviceRoster","deviceControl","erpGroupChoices","erpSaveRoute","status","reminder","optIn","optOut","visit","erpOverview","erpList","erpGroups","erpAudit","erpDetail"].includes(action))return {error:"Notification service unavailable."};
 const group=String(process.env.WHATSAPP_SITE_VISIT_GROUP_INVITE_CODE||"").trim().replace(/^https?:\/\/chat\.whatsapp\.com\//i,"").split("?")[0];
 const groupHash=group?createHash("sha256").update(group).digest("hex"):"";
 const request=async(body:Record<string,unknown>)=>{
   const r=await fetch(worker,{method:"POST",redirect:"error",signal:AbortSignal.timeout(18000),cache:"no-store",
    headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify({...body,actor})});
   const j=await r.json();
   return r.ok&&j.success?j.data:{error:j.error||"Notification service unavailable."};
 };
 if(action==="deviceRoster")return request({action:"erpDeviceRoster"});
 if(action==="deviceControl"){
   const {employeeId,command,ticket,confirmation}=input;
   if(typeof employeeId!=="string"||!/^EMP-\d{4,8}$/.test(employeeId)||typeof command!=="string"||
      !["inspect","watch","poll","connect","reconnect","change","reset"].includes(command)||!token())
      return {error:"Account control unavailable."};
   const destructive=command==="reset"||command==="change";
   if(destructive&&(confirmation!==employeeId||typeof ticket!=="string"||!/^[a-f0-9-]{36}$/.test(ticket)))
      return {error:"Review this employee before confirming."};
   const check=await request({action:"erpDeviceCheck",employeeId,command,confirmation:destructive?employeeId:undefined});
   if(!check?.number)return {error:check?.error||"Employee verification failed."};
   const r=await whatsappHostFetch(service+"/ops/device",{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(18000),
    headers:{"content-type":"application/json","x-land-view-bot-token":token()},
    body:JSON.stringify({actor,employeeId,command,...(destructive?{ticket,confirmation}:{})})});
   if(r.status===429){await r.body?.cancel();return {error:"Render is temporarily rate limiting the WhatsApp service. Wait before checking again; do not reset the linked device."};}
   const v=await r.json().catch(()=>null);
   if(!r.ok||!v?.ok||v.employeeId!==employeeId||v.shared!==(employeeId==="EMP-0002"))
     return {error:"Unable to confirm this session. Check its live status before retrying."};
   const qr=command!=="inspect"&&command!=="watch"&&command!=="reconnect"&&v.connection==="pairing"&&
    v.ownershipActive===true&&Date.parse(v.qrExpiresAt)>Date.now()&&typeof v.qrDataUrl==="string"&&
    /^data:image\/png;base64,[A-Za-z0-9+/=]{1,120000}$/.test(v.qrDataUrl);
   return {id:employeeId,connection:v.connection,verified:v.connection==="open"&&v.ownershipActive===true&&v.phoneNumber===check.number,
    mismatch:v.connection==="open"&&v.phoneNumber!==check.number,paused:v.sendingPaused===true,
    retrySeconds:Math.ceil(Number(v.retryAfterMs||0)/1000),stage:v.resetStage||"",checked:Date.now(),
    ticket:command==="inspect"?v.ticket:undefined,qr:qr?v.qrDataUrl:null,expires:qr?Date.parse(v.qrExpiresAt):0};
 }
 if(action==="erpGroupChoices"||action==="erpSaveRoute"){
   const {projectCode,revision,confirmed,visits,billing,finance}=input;
   if(typeof projectCode!=="string"||!/^LV-\d{1,10}$/.test(projectCode))return {error:"Select a project."};
   const fields={action,projectCode,revision,confirmed,visits,billing,finance};
   if(action==="erpSaveRoute"&&visits===false&&billing===false&&finance===false)return request(fields);
   if(!token())return {error:"Sender configuration unavailable."};
   const r=await whatsappHostFetch(service+"/groups",{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(19000),
    headers:{"x-land-view-bot-token":token()}});
   if(r.status===429){await r.body?.cancel();return {error:"WhatsApp hosting is temporarily rate limited. No group settings changed."};}
   const data=await r.json().catch(()=>null);
   if(!r.ok||!data?.ok||!Array.isArray(data.groups))return {error:"EMP-0002 is unavailable. Try again after reconnecting."};
   type Choice={title:string;jid:string;members:number;fingerprint:string;shortId:string};
   const choices:Choice[]=[];
   for(const group of data.groups){
    const title=group?.name?.trim(),jid=group?.jid,members=group?.participantCount;
    if(!title||title.length>120||!Number.isSafeInteger(members)||members<1||!/^\d{5,24}(-\d{1,20})?@g\.us$/.test(jid))continue;
    const fingerprint=createHash("sha256").update(JSON.stringify([projectCode,jid,title,members])).digest("hex");
    choices.push({title,jid,members,fingerprint,shortId:jid.split("@")[0].slice(-6)});
   }
   if(action==="erpGroupChoices")return {items:choices.map(({title,members,fingerprint,shortId})=>({title,members,fingerprint,shortId}))};
   const selected=choices.find(c=>c.fingerprint===input.fingerprint);
   if(!selected)return {error:"Group details changed. Reload the list and select the destination again."};
   const {jid,title,members}=selected;
   return request({...fields,jid,title,members});
 }
 // Pure observability: no Render requests, wake, QR, reset, retry, or toggle.
 if(["erpOverview","erpList","erpGroups","erpAudit","erpDetail"].includes(action))return request({action,status:input.status,module:input.module,q:input.q,page:input.page,id:input.id});
 const {projectCode,confirmed,cents,date,summary,image}=input;
 if(action==="optIn"){
   const current=await request({action:"status"});
   const number=current.projects?.find((p:{code:string})=>p.code===projectCode)?.number;
   if(!number||number!==input.number||confirmed!==true)return {error:"Verify the project number and consent first."};
   const r=await whatsappHostFetch(service+"/client/check-number",{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(30000),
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
