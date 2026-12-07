import { getVercelOidcToken } from "@vercel/oidc";
import { createHash } from "node:crypto";

const AUTH_URL = "https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-auth";
const AUDIENCE = "https://supabase.landview.internal";
const CLOCK_SKEW_RETRY_MS = 2500;
const FUTURE_JWT_ERROR = /jwt\s+issued\s+at\s+future|iat.*future/i;
const SUPPORTED_ROLES = new Set(["admin", "manager", "employee", "client"]);

export type LandviewAuthUser = Record<string, unknown>;

type AuthGatewayResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertSupportedProvisioningRole(action: string, input: Record<string, unknown>) {
  if (action !== "createUser") return;
  const record = input.user && typeof input.user === "object"
    ? input.user as Record<string, unknown>
    : input;
  const role = String(record.Role ?? record.role ?? "employee").trim().toLowerCase();
  if (!SUPPORTED_ROLES.has(role)) throw new Error("Invalid LAND VIEW role.");
}

async function callAuthGateway<T>(oidc: string, action: string, input: Record<string, unknown>) {
  const response = await fetch(AUTH_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${oidc}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action, ...input }),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const json = (await response.json().catch(() => null)) as AuthGatewayResponse<T> | null;
  return { response, json };
}

export async function supabaseAuthGateway<T = any>(action: string, input: Record<string, unknown> = {}): Promise<T> {
  assertSupportedProvisioningRole(action, input);

  const oidc = await getVercelOidcToken({ audience: AUDIENCE });
  if (!oidc) throw new Error("Vercel OIDC token is unavailable.");

  let result = await callAuthGateway<T>(oidc, action, input);

  // Vercel and Supabase clocks can occasionally differ by a fraction of a
  // second. Only retry the explicit future-issued JWT failure, using the same
  // signed token after it has aged past the small skew window. All other auth
  // failures remain immediate and are never bypassed.
  if (!result.response.ok && FUTURE_JWT_ERROR.test(String(result.json?.error || ""))) {
    await sleep(CLOCK_SKEW_RETRY_MS);
    result = await callAuthGateway<T>(oidc, action, input);
  }

  if (!result.response.ok || !result.json?.success) {
    const error = new Error(String(result.json?.error || `Supabase Auth service returned HTTP ${result.response.status}.`));
    (error as any).status = result.response.status;
    (error as any).code = result.json?.code;
    throw error;
  }
  return result.json.data as T;
}

// Refresh tokens rotate. Share only concurrent refreshes for the same token
// within this process; never persist a refresh token or cache completed results.
type RefreshResult={accessToken:string;refreshToken:string;user:Record<string,unknown>};
const pendingRefreshes=new Map<string,Promise<RefreshResult>>();
export async function refreshAuthSession(refreshToken:string):Promise<RefreshResult>{
  const key=createHash("sha256").update(refreshToken).digest("hex");
  const existing=pendingRefreshes.get(key);
  if(existing)return existing;
  if(pendingRefreshes.size>=128)throw new Error("Session refresh is temporarily busy.");
  const pending=supabaseAuthGateway<RefreshResult>("refresh",{refreshToken});
  pendingRefreshes.set(key,pending);
  try{return await pending;}
  finally{if(pendingRefreshes.get(key)===pending)pendingRefreshes.delete(key);}
}
export function isInvalidRefreshSession(error:unknown){
  const e=error as {status?:number;code?:string};
  return e?.code!=="gateway_auth"&&[400,401,403].includes(Number(e?.status));
}
