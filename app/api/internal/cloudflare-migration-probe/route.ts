import { NextResponse } from "next/server";
import { getVercelOidcToken } from "@vercel/oidc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const audience = "https://cloudflare.landview.internal";
const endpoint = "https://landview-data-migration-staging.landview-management.workers.dev/";
function result(ok: boolean, stage: string) {
  return NextResponse.json({ok,migrationProbe:true,stage},{status:ok?200:503,headers:{"Cache-Control":"no-store"}});
}

export async function GET() {
  if (process.env.VERCEL_ENV !== "preview" || process.env.LANDVIEW_CLOUDFLARE_PROBE !== "true") {
    return new NextResponse(null,{status:404,headers:{"Cache-Control":"no-store"}});
  }
  let url: URL;
  try { url = new URL(process.env.LANDVIEW_CLOUDFLARE_STAGING_URL || ""); }
  catch { return result(false,"endpoint-config"); }
  if (url.href !== endpoint) return result(false,"endpoint-config");
  let token: string;
  try {
    token = await getVercelOidcToken({audience});
    if(!token) return result(false,"token-unavailable");
  } catch { return result(false,"token-exchange-failed"); }
  // Local inspection is diagnostic only. The Worker performs cryptographic verification.
  try {
    const parts=token.split(".");
    if(parts.length!==3) return result(false,"token-format");
    const p=JSON.parse(Buffer.from(parts[1],"base64url").toString("utf8"));
    if(p.aud!==audience && !(Array.isArray(p.aud)&&p.aud.length===1&&p.aud[0]===audience)) return result(false,"token-audience");
    if(!["https://oidc.vercel.com/land-view","https://oidc.vercel.com"].includes(p.iss)) return result(false,"token-issuer");
    if(p.sub!=="owner:land-view:project:landview-management:environment:preview"||p.owner_id!=="team_kaC6Bl6jIOpm4fgjNsF9lFVg"||p.project_id!=="prj_7xFZxWNuu6AkGjkzQat3SbjvGZyH"||p.environment!=="preview")return result(false,"token-workload");
    const now=Math.floor(Date.now()/1000);
    if(![p.iat,p.nbf,p.exp].every(Number.isSafeInteger)||p.iat>now+5||p.nbf>now+5||p.exp<=now||p.exp<=p.iat||p.exp-p.iat>7260) return result(false,"token-lifetime");
  } catch {return result(false,"token-format");}
  let response: Response;
  try {
    response=await fetch(url,{method:"POST",headers:{authorization:`Bearer ${token}`,"content-type":"application/json"},body:JSON.stringify({action:"health"}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  } catch {return result(false,"worker-network");}
  if(response.status===401)return result(false,"worker-authentication");
  if(response.status===503)return result(false,"worker-database-check");
  if(!response.ok)return result(false,"worker-http-"+response.status);
  const p=await response.json().catch(()=>null);
  const ok=p?.success===true&&p?.data?.backend==="cloudflare-d1"&&p?.data?.staging===true&&p?.data?.readOnly===true&&p?.data?.databaseConnected===true&&p?.data?.coreCountsMatch===true;
  return result(ok,ok?"verified":"worker-response");
}
