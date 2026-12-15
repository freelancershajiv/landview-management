import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { supabaseAuthGateway } from "@/lib/supabase-auth";

const PROXY_SECRET = process.env.LAND_VIEW_PROXY_SECRET || "";

// v2 auth cookies are persistent across browser restarts. Successful token
// refreshes renew their lifetime; explicit logout still clears them immediately.
export const SESSION_COOKIE = "__Host-landview_access";
export const REFRESH_COOKIE = "__Host-landview_refresh";
export const QUICK_USER_COOKIE = "landview_quick_user_v2";
export const REMEMBER_COOKIE = "landview_remember_device_v2";
export const DEVICE_COOKIE = "landview_device";
export const ACTING_USER_COOKIE = "landview_acting_user_v1";

const SESSION_READ_CACHE_MS = 5_000;
const SESSION_READ_CACHE_MAX = 256;
const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export type WorkspaceUser = Record<string, unknown>;

type SessionCacheEntry = { user: WorkspaceUser; expiresAt: number };
const sessionReadCache = new Map<string, SessionCacheEntry>();
const sessionReadInflight = new Map<string, Promise<WorkspaceUser | null>>();

function hmac(value: string) {
  if (!PROXY_SECRET) return "";
  return createHmac("sha256", PROXY_SECRET).update(value).digest("hex");
}

function secureEqual(a: string, b: string) {
  const aa = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

export function readSignedWorkspaceUser(value: string | undefined): WorkspaceUser | null {
  if (!PROXY_SECRET) return null;
  const text = String(value || "");
  const dot = text.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = text.slice(0, dot);
  const signature = text.slice(dot + 1);
  if (!secureEqual(signature, hmac(`quick-user|${payload}`))) return null;
  try {
    const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as WorkspaceUser;
    const role = roleOf(user);
    return ["admin", "manager", "employee", "client"].includes(role) ? user : null;
  } catch {
    return null;
  }
}

export function signWorkspaceUser(user: WorkspaceUser) {
  const payload = Buffer.from(JSON.stringify(user), "utf8").toString("base64url");
  return `${payload}.${hmac(`quick-user|${payload}`)}`;
}

export function readSignedActingWorkspaceUser(value: string | undefined): WorkspaceUser | null {
  if (!PROXY_SECRET) return null;
  const text = String(value || "");
  const dot = text.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = text.slice(0, dot);
  const signature = text.slice(dot + 1);
  if (!secureEqual(signature, hmac(`acting-user|${payload}`))) return null;
  try {
    const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as WorkspaceUser;
    return roleOf(user) === "employee" && user?.actingFromAdmin === true ? user : null;
  } catch {
    return null;
  }
}

export function signActingWorkspaceUser(user: WorkspaceUser) {
  const payload = Buffer.from(JSON.stringify(user), "utf8").toString("base64url");
  return `${payload}.${hmac(`acting-user|${payload}`)}`;
}

export function roleOf(user: WorkspaceUser | null | undefined) {
  return String(user?.role || user?.Role || "").trim().toLowerCase();
}

export function userIdOf(user: WorkspaceUser | null | undefined) {
  return String(user?.userId || user?.User_ID || user?.username || user?.Username || "").trim();
}

/**
 * Keep authenticated sessions across browser restarts. Browsers can cap the
 * lifetime of persistent cookies, so each successful refresh renews this
 * rolling window. Logout still clears the cookies immediately.
 */
export function sessionMaxAge(_remembered: boolean): number {
  return SESSION_MAX_AGE_SECONDS;
}

// This unverified claim can ONLY reject an expired/malformed token or shorten a
// cache entry. Every new identity still requires authoritative Supabase validation.
export function accessTokenExpiresAt(token: string): number {
  try {
    const parts=token.split(".");
    if(parts.length!==3||parts.some(part=>!part||!/^[A-Za-z0-9_-]+$/.test(part)))return 0;
    const payload=JSON.parse(Buffer.from(parts[1],"base64url").toString("utf8"));
    return typeof payload.exp==="number"&&Number.isSafeInteger(payload.exp)&&payload.exp>0?payload.exp*1000:0;
  } catch { return 0; }
}

function cacheKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function clearTokenCache(token: string) {
  const key = cacheKey(token);
  sessionReadCache.delete(key);
  sessionReadInflight.delete(key);
}

async function readSupabaseAuthUser(token: string, strict=false): Promise<WorkspaceUser | null> {
  // Opaque Cloudflare sessions have no local claims. Always check them at the authority.
  if (/^lvc[ac]_[a-f0-9]{64}$/.test(token)) {
    try {
      const data=await supabaseAuthGateway<{authenticated:boolean;user:WorkspaceUser}>("getUser",{accessToken:token});
      return data?.authenticated && data.user ? data.user : null;
    } catch(error) {
      if(strict && ![400,401,403].includes(Number((error as {status?:number})?.status))) throw error;
      return null;
    }
  }
  const expiry=accessTokenExpiresAt(token);
  if(expiry<=Date.now())return null;
  const key = cacheKey(token);
  const cached = sessionReadCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.user;
  if (cached) sessionReadCache.delete(key);

  const inflight = sessionReadInflight.get(key);
  if (inflight) {
    try { const user=await inflight; return expiry>Date.now()?user:null; }
    catch(error){if(strict)throw error;return null;}
  }

  const promise = (async () => {
    try {
      const data = await supabaseAuthGateway<{ authenticated: boolean; user: WorkspaceUser }>("getUser", { accessToken: token });
      if (!data?.authenticated || !data.user || expiry<=Date.now()) return null;
      const expiresAt=Math.min(expiry,Date.now()+SESSION_READ_CACHE_MS);
      if(sessionReadCache.size>=SESSION_READ_CACHE_MAX){
        for(const [entryKey,entry] of sessionReadCache)if(entry.expiresAt<=Date.now())sessionReadCache.delete(entryKey);
      }
      if(sessionReadCache.size<SESSION_READ_CACHE_MAX)sessionReadCache.set(key,{user:data.user,expiresAt});
      return data.user;
    } catch(error) {
      if([400,401,403].includes(Number((error as {status?:number})?.status))&&(error as {code?:string})?.code!=="gateway_auth")return null;
      throw error;
    }
  })();
  sessionReadInflight.set(key, promise);
  try {
    const user=await promise;
    return expiry>Date.now()?user:null;
  } catch(error){
    if(strict)throw error;
    return null;
  } finally {
    if (sessionReadInflight.get(key) === promise) sessionReadInflight.delete(key);
  }
}

export async function requireOriginalLocalSession(request: NextRequest, strict=false): Promise<WorkspaceUser | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value?.trim() || "";
  if (!token) return null;
  return readSupabaseAuthUser(token,strict);
}

export async function requireLocalSession(request: NextRequest, strict=false): Promise<WorkspaceUser | null> {
  const original = await requireOriginalLocalSession(request,strict);
  if (!original) return null;
  return original;
}

export async function revokeLocalSession(token: string) {
  if (!token) return null;
  clearTokenCache(token);
  return supabaseAuthGateway("logout", { accessToken: token }).catch(() => null);
}
