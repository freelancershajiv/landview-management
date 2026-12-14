import "server-only";
import {createHash,createHmac,randomBytes} from "node:crypto";

const ENDPOINT="https://landview-auth-migration-staging.landview-management.workers.dev/auth";
export const CF_ACCESS_COOKIE="lv_cf_preview_access";
export const CF_REFRESH_COOKIE="lv_cf_preview_refresh";
export function cloudflareAuthPreviewEnabled(){
 return process.env.VERCEL_ENV==="preview"&&process.env.LANDVIEW_CLOUDFLARE_AUTH_PREVIEW==="true";
}
export async function cloudflareAuth(action:string,input:Record<string,unknown>={}){
 if(!cloudflareAuthPreviewEnabled())throw Object.assign(new Error("Cloudflare authentication preview disabled."),{status:503});
 const key=process.env.LANDVIEW_CLOUDFLARE_AUTH_KEY;
 if(!key||!/^[a-f0-9]{64}$/.test(key))throw Object.assign(new Error("Authentication service not configured."),{status:503});
 const body=JSON.stringify({...input,action});
 const stamp=String(Math.floor(Date.now()/1000));
 const nonce=randomBytes(16).toString("hex");
 const signature=createHmac("sha256",Buffer.from(key,"hex")).update("landview-auth-preview:v2\n"+stamp+"\n"+nonce+"\nPOST\n/auth\n"+createHash("sha256").update(body).digest("hex")).digest("hex");
 const response=await fetch(ENDPOINT,{method:"POST",headers:{"content-type":"application/json","x-landview-auth-time":stamp,"x-landview-auth-nonce":nonce,"x-landview-auth-signature":signature},body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
 const j=await response.json().catch(()=>null);
 if(!response.ok||j?.success!==true)throw Object.assign(new Error(String(j?.error||"Cloudflare authentication failed.")),{status:response.status});
 return j.data;
}
