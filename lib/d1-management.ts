import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { access, d1Read } from "@/lib/d1-server";

export async function managementData(action:string,input:Record<string,any>) {
  // Public and cached pages keep using their narrow, original read service.
  if (process.env.VERCEL_ENV !== "production" || input.filters?.public_display===true ||
      ["website_testimonials","compliance_public_credentials"].includes(input.table) ||
      (action==="insertRows"&&input.table==="website_leads") ||
      (await headers()).get("x-landview-management")!=="1") return d1Read(action,input);
  const token=(await cookies()).get(access)?.value;
  if (!token || !/^lvca_[a-f0-9]{64}$/.test(token)) throw Error("Session expired.");
  const key=process.env.LANDVIEW_MANAGEMENT_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw Error("Management service is unavailable.");
  const body=JSON.stringify({token,query:{...input,action}});
  const stamp=String(Math.floor(Date.now()/1000)),id=randomBytes(16).toString("hex");
  const signature=createHmac("sha256",Buffer.from(key,"hex")).update(["landview-management/v1",stamp,id,body].join("\n")).digest("hex");
  const res=await fetch("https://landview-management-data.landview-management.workers.dev/management",{
    method:"POST",cache:"no-store",redirect:"error",body,signal:AbortSignal.timeout(25000),
    headers:{"content-type":"application/json","x-lv-time":stamp,"x-lv-id":id,"x-lv-signature":signature}
  });
  const result=await res.json().catch(()=>null);
  if(res.status===409&&action.startsWith("proposal")&&typeof result?.data?.error==="string"&&result.data.error.length<=200)throw Error(result.data.error);
  if(!res.ok||!result?.success)throw Error(res.status===401?"Session expired.":res.status===403?"Management access required.":
    action==="selectRows"||action==="countRows"?"Could not load the management records.":"Change could not be confirmed. Refresh before retrying.");
  return result.data;
}

// Explicit rollout gate: old Workers and preview environments use Phase 01.
// Authentication or data failures must never silently downgrade authorization.
export async function projectManagementSnapshot(projectId: string) {
  if (process.env.LANDVIEW_PM_NATIVE_READ !== "1" || process.env.VERCEL_ENV !== "production" || (await headers()).get("x-landview-management") !== "1") return null;
  const data = await managementData("projectManagementSnapshot", {input:{projectId}});
  if (!data || !["ledger","transactions","expenses","summary","contracts","bills"].every(key=>Array.isArray(data[key]))) throw Error("Could not load the project management snapshot.");
  return data;
}

// Run a read-only comparison within the existing authenticated management request.
// Never return financial rows or hashes to the browser or write them to logs.
export async function verifyProjectManagementSnapshot(projectId: string) {
  if (process.env.VERCEL_ENV !== "production" || (await headers()).get("x-landview-management") !== "1") throw Error("Verification requires the production management session.");
  return managementData("projectManagementParity", {input:{projectId}});
}
