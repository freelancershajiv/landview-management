import "server-only";
import { headers } from "next/headers";
import { getVercelOidcToken } from "@vercel/oidc";
const endpoint = "https://landview-visitor-analytics.landview-management.workers.dev";
export type ReportRow = {label:string;total:number};
export type VisitDetail = {visited_at:string;path:string;country:string;region:string;city:string;masked_ip:string;device:string;device_model:string;browser:string;browser_version:string;os:string;source:string;phone:number;email:number;whatsapp:number;scroll50:number;scroll90:number;engaged30:number};
export type VisitorReport = {events:ReportRow[];days:ReportRow[];pages:ReportRow[];countries:ReportRow[];devices:ReportRow[];sources:ReportRow[];recent?:VisitDetail[];browsers?:ReportRow[];systems?:ReportRow[];models?:ReportRow[];cities?:ReportRow[];detailRetentionDays?:number;ispAvailable?:boolean};
export async function visitorAnalytics<T>(operation:"record"|"report", input:Record<string,unknown>):Promise<T>{
 if(process.env.VERCEL_ENV !== "production") throw new Error("Analytics production only.");
 // The Vercel SDK resolves the function request context even when Next proxy rewrites headers.
 const key = (await headers()).get("x-vercel-oidc-token") || await getVercelOidcToken();
 if(!key) throw new Error("Analytics OIDC token unavailable.");
 const response = await fetch(endpoint+"/"+operation,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(12000),redirect:"error"});
 if(!response.ok) {
  console.warn("[visitor-analytics] Cloudflare responded", operation, response.status);
  throw new Error("Analytics service unavailable.");
 }
 const data = await response.json();
 if(!data?.ok) throw new Error("Analytics service unavailable.");
 return data as T;
}
