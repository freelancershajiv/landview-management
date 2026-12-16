import "server-only";
import { headers } from "next/headers";
const endpoint = "https://landview-visitor-analytics.landview-management.workers.dev";
export type ReportRow = {label:string;total:number};
export type VisitorReport = {events:ReportRow[];days:ReportRow[];pages:ReportRow[];countries:ReportRow[];devices:ReportRow[];sources:ReportRow[]};
export async function visitorAnalytics<T>(operation:"record"|"report", input:Record<string,unknown>):Promise<T>{
 const key = (await headers()).get("x-vercel-oidc-token");
 if(process.env.VERCEL_ENV !== "production" || !key) throw new Error("Analytics service not configured.");
 const response = await fetch(endpoint+"/"+operation,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(5000),redirect:"error"});
 if(!response.ok) throw new Error("Analytics service unavailable.");
 const data = await response.json();
 if(!data?.ok) throw new Error("Analytics service unavailable.");
 return data as T;
}
