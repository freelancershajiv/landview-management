import "server-only";
import { headers } from "next/headers";
import { getVercelOidcToken } from "@vercel/oidc";
const endpoint = "https://landview-visitor-analytics.landview-management.workers.dev";
export type ReportRow = {label:string;total:number};
export type VisitDetail = {visited_at:string;path:string;country:string;region:string;city:string;masked_ip:string;device:string;device_model:string;browser:string;browser_version:string;os:string;source:string;phone:number;email:number;whatsapp:number;scroll50:number;scroll90:number;engaged30:number};
export type VisitorReport = {events:ReportRow[];days:ReportRow[];pages:ReportRow[];countries:ReportRow[];devices:ReportRow[];sources:ReportRow[];recent?:VisitDetail[];browsers?:ReportRow[];systems?:ReportRow[];models?:ReportRow[];cities?:ReportRow[];detailRetentionDays?:number;ispAvailable?:boolean};
export class VisitorAnalyticsError extends Error {
 constructor(public readonly code:string){super("Analytics service unavailable.");this.name="VisitorAnalyticsError";}
}
const retryableStatus=new Set([408,500,502,503,504]);
const reportKeys=["events","days","pages","countries","devices","sources"] as const;
export async function visitorAnalytics<T>(operation:"record"|"report", input:Record<string,unknown>):Promise<T>{
 if(process.env.VERCEL_ENV !== "production") throw new VisitorAnalyticsError("not-production");
 // Preserve the working request-scoped identity; use the official SDK if it is absent
 // or the Worker rejects it. Never accept an unverified token at the Worker.
 let headerToken:string|undefined;
 try{headerToken=(await headers()).get("x-vercel-oidc-token")||undefined;}catch{}
 const sdkToken=async()=>{try{return await getVercelOidcToken();}catch{return undefined;}};
 let key=headerToken||await sdkToken();
 if(!key)throw new VisitorAnalyticsError("oidc-token-unavailable");
 // V2 uses a unique page ID and atomic insert/update triggers. Legacy aggregate
 // writes are not idempotent and must never be retried after an ambiguous failure.
 const replaySafe=operation==="report"||(input.version===2&&typeof input.pageId==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.pageId));
 for(let attempt=0;attempt<2;attempt++){
  let response:Response;
  try{
   response=await fetch(endpoint+"/"+operation,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(12000),redirect:"error"});
  }catch{
   if(attempt===0&&replaySafe)continue;
   throw new VisitorAnalyticsError("worker-unreachable");
  }
  if(!response.ok){
   if(attempt===0&&response.status===401&&headerToken){
    const alternative=await sdkToken();
    // A 401 is returned before any DB access; retry only with a different identity.
    if(alternative&&alternative!==key){key=alternative;continue;}
   }
   if(attempt===0&&replaySafe&&retryableStatus.has(response.status))continue;
   throw new VisitorAnalyticsError("worker-http-"+response.status);
  }
  const data=await response.json().catch(()=>null);
  if(data?.ok===true&&(operation!=="report"||reportKeys.every(k=>Array.isArray(data[k])&&data[k].every((r:ReportRow)=>r&&typeof r.label==="string"&&Number.isFinite(r.total)&&r.total>=0)))){
   return data as T;
  }
  if(attempt===0&&replaySafe)continue;
  throw new VisitorAnalyticsError("invalid-worker-response");
 }
 throw new VisitorAnalyticsError("worker-unreachable");
}
