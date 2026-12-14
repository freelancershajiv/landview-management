import {loadCloudflareBillingWorkspace} from "@/lib/cloudflare-billing-workspace";
import {cloudflareAuth,cloudflareAuthPreviewEnabled} from "@/lib/cloudflare-auth-preview";
import { cloudflareInvoicePreviewEnabled, loadCloudflareInvoicePreview } from "@/lib/cloudflare-invoice-preview";
import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const endpoint = "https://landview-data-migration-staging.landview-management.workers.dev/";
function result(ok: boolean, stage: string) {
  return NextResponse.json({ok,migrationProbe:true,stage},{status:ok?200:503,headers:{"Cache-Control":"no-store"}});
}
export async function GET() {
  if (process.env.VERCEL_ENV !== "preview" || process.env.LANDVIEW_CLOUDFLARE_PROBE !== "true") {
    return new NextResponse(null,{status:404,headers:{"Cache-Control":"no-store"}});
  }
  let url: URL;
  try { url=new URL(process.env.LANDVIEW_CLOUDFLARE_STAGING_URL||""); }
  catch { return result(false,"endpoint-config"); }
  if(url.href!==endpoint)return result(false,"endpoint-config");
  const key=process.env.LANDVIEW_CLOUDFLARE_PROBE_KEY;
  if(!key||! /^[a-f0-9]{64}$/.test(key))return result(false,"probe-key-config");
  const timestamp=String(Math.floor(Date.now()/1000));
  const signature=createHmac("sha256",Buffer.from(key,"hex")).update("landview-migration-probe:v1\n"+timestamp+"\nPOST\n/migration-probe").digest("hex");
  let response: Response;
  try {
    response=await fetch(new URL("/migration-probe",url),{method:"POST",headers:{"x-landview-probe-time":timestamp,"x-landview-probe-signature":signature},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  }catch{return result(false,"worker-network");}
  if(response.status===401)return result(false,"worker-authentication");
  if(response.status===503)return result(false,"worker-database-check");
  if(!response.ok)return result(false,"worker-http-"+response.status);
  const p=await response.json().catch(()=>null);
  const ok=p?.success===true&&p?.data?.backend==="cloudflare-d1"&&p?.data?.staging===true&&p?.data?.readOnly===true&&p?.data?.databaseConnected===true&&p?.data?.coreCountsMatch===true;
  if(!ok)return result(false,"worker-response");
  if(cloudflareAuthPreviewEnabled()){
    try{
      const auth=await cloudflareAuth("health");
      if(auth?.ready!==true)return result(false,"auth-health-failed");
      const billing=await cloudflareAuth("billingStatus");
      if(billing?.ready!==true||billing?.mode!=="rehearsal"||billing?.rehearsalEnabled!==true)return result(false,"billing-service-binding-failed");
      try{await cloudflareAuth("billingOptions",{accessToken:"lvca_"+"0".repeat(64)});return result(false,"billing-unauthorized-accepted");}catch(e){if(Number((e as {status?:number}).status)!==401)return result(false,"billing-authorization-check-failed");}
      try{await cloudflareAuth("getUser",{accessToken:"lvca_"+"0".repeat(64)});return result(false,"auth-invalid-token-accepted");}catch(e){if(Number((e as {status?:number}).status)!==401)return result(false,"auth-invalid-token-check-failed");}
    }catch{return result(false,"auth-health-failed");}
  }
  if(cloudflareInvoicePreviewEnabled()){
    try{
      const snapshot=await loadCloudflareInvoicePreview();
      if(snapshot.rows.length!==snapshot.summary.invoiceCount)return result(false,"invoice-count-mismatch");
      const integration=await loadCloudflareBillingWorkspace();
      const invoice=integration.invoiceCenter.summary,report=integration.report.summary;
      if(invoice.invoiceCount!==snapshot.summary.invoiceCount||invoice.invoiceValue!==snapshot.summary.invoiceValue||invoice.collectibleDue!==snapshot.summary.collectibleDue||integration.receipts.length!==snapshot.receipts.length||report.collectibleDue!==invoice.collectibleDue)return result(false,"integration-reconciliation-failed");
      return result(true,cloudflareAuthPreviewEnabled()?"auth-invoice-monthly-ledger-payment-service-verified":"invoice-monthly-ledger-verified");
    }catch{return result(false,"invoice-snapshot-failed");}
  }
  return result(true,"verified");
}
