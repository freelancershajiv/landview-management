import { createHash } from "node:crypto";
import { d1 } from "@/lib/d1-server";
export type LandviewAuthUser = Record<string, unknown>;

// The name is retained for the existing route imports. Only the D1 identity service can validate a session.
export async function supabaseAuthGateway<T = any>(action: string, input: Record<string, unknown> = {}): Promise<T> {
  if (!["getUser","logout","refresh"].includes(action)) throw Error("This account action is unavailable.");
  return d1(action,input);
}

// Refresh tokens rotate. Share only concurrent refreshes for the same token
// within this process; never persist a refresh token or cache completed results.
type RefreshResult={accessToken:string;refreshToken:string;expiresIn?:number;refreshExpiresIn?:number;user:Record<string,unknown>};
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
