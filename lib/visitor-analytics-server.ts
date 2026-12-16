import "server-only";
import { getVercelOidcToken } from "@vercel/oidc";
const endpoint = "https://landview-visitor-analytics.landview-management.workers.dev";
export type ReportRow = {label:string;total:number};
export type VisitorReport = {events:ReportRow[];days:ReportRow[];pages:ReportRow[];countries:ReportRow[];devices:ReportRow[];sources:ReportRow[]};
export class VisitorAnalyticsError extends Error {
 constructor(public readonly code:string){super("Analytics service unavailable.");this.name="VisitorAnalyticsError";}
}
export async function visitorAnalytics<T>(operation:"record"|"report", input:Record<string,unknown>):Promise<T>{
 if(process.env.VERCEL_ENV !== "production")throw new VisitorAnalyticsError("not-production");
 let key:string;
 try{key=await getVercelOidcToken();}catch{throw new VisitorAnalyticsError("oidc-token-unavailable");}
 if(!key)throw new VisitorAnalyticsError("oidc-token-unavailable");
 let response:Response;
 try{response=await fetch(endpoint+"/"+operation,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(10000),redirect:"error"});}
 catch{throw new VisitorAnalyticsError("worker-unreachable");}
 if(!response.ok)throw new VisitorAnalyticsError("worker-http-"+response.status);
 const data=await response.json().catch(()=>null);
 if(!data?.ok)throw new VisitorAnalyticsError("invalid-worker-response");
 return data as T;
}
