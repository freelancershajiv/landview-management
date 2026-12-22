import "server-only";
import { createHmac, randomBytes } from "node:crypto";
export async function queueCommand(input:Record<string,any>){
 const key=process.env.LANDVIEW_MANAGEMENT_KEY;
 if(!key||!/^[a-f0-9]{64}$/.test(key))throw Error("Queue service unavailable.");
 const body=JSON.stringify(input),stamp=String(Math.floor(Date.now()/1000)),id=randomBytes(16).toString("hex");
 const signature=createHmac("sha256",Buffer.from(key,"hex")).update(["landview-site-visit-queue/v1",stamp,id,body].join("\n")).digest("hex");
 const response=await fetch("https://landview-management-data.landview-management.workers.dev/site-visit-queue",{method:"POST",body,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(25000),headers:{"content-type":"application/json","x-lv-time":stamp,"x-lv-id":id,"x-lv-signature":signature}});
 const result=await response.json().catch(()=>null);
 if(!response.ok||!result?.success)throw Error("Queue command not confirmed.");
 return result.data;
}
export async function wakeSiteVisitQueue(){
 const base=String(process.env.WHATSAPP_BOT_URL||"").trim().replace(/\/+$/,"");
 const token=String(process.env.WHATSAPP_BOT_API_TOKEN||"").trim();
 if(!base||!token)return;
 try{await fetch(base+"/employee/wake",{method:"POST",headers:{"x-land-view-bot-token":token},cache:"no-store",signal:AbortSignal.timeout(10000)});}catch{/* Durable jobs remain available to periodic worker. */}
}
