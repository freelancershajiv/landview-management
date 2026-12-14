import "server-only";
import {createHash,createHmac,randomBytes} from "node:crypto";
import type {NextRequest} from "next/server";
const gateway="https://landview-ledger.landview-management.workers.dev/ledger";
export const access="__Host-landview_access";
export const refresh="__Host-landview_refresh";
export const sessionToken=(request:NextRequest)=>request.cookies.get(access)?.value;
export async function d1(action:string,input:Record<string,unknown>={}){
 const live=process.env.VERCEL_ENV==="production";
 const key=live?process.env.LANDVIEW_D1_SERVICE_KEY:process.env.LANDVIEW_D1_CHECK_KEY;
 if(!key||!/^[a-f0-9]{64}$/.test(key))throw Object.assign(Error("D1 service is not configured."),{status:503});
 const stamp=String(Math.floor(Date.now()/1000)),nonce=randomBytes(16).toString("hex"),mode=live?"live":"check";
 const body=JSON.stringify({...input,action});
 const mac=createHmac("sha256",Buffer.from(key,"hex")).update(["landview-d1/v1",mode,stamp,nonce,"POST","/ledger",createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex");
 const r=await fetch(gateway,{method:"POST",headers:{"content-type":"application/json","x-lv-scope":mode,"x-lv-time":stamp,"x-lv-id":nonce,"x-lv-signature":mac},body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(24000)});
 const j=await r.json().catch(()=>null);
 if(!r.ok||!j?.success)throw Object.assign(Error(j?.error||"Cloudflare service is unavailable."),{status:r.ok?503:r.status});
 return j.data;
}
export async function d1Read(action:string,input:Record<string,unknown>){
 if(action==="selectRows")return d1("read",{read:input});
 if(action==="insertRows"&&input.table==="website_leads"&&Array.isArray(input.rows)&&input.rows.length===1)return d1("enquiry",{lead:input.rows[0]});
 throw new Error("This operation is unavailable on the live billing service.");
}
