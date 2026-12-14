import { getVercelOidcToken } from "@vercel/oidc";

const AUDIENCE = "https://cloudflare.landview.internal";
const READ_ACTIONS = new Set(["health", "selectRows", "countRows"]);

/** Explicit opt-in only; never fall back to a different snapshot on error. */
export function cloudflareStagingSelected() {
  return process.env.LANDVIEW_DATA_BACKEND === "cloudflare-staging";
}

export async function cloudflareStagingGateway(
  action: string,
  input: Record<string, unknown> = {},
  timeoutMs = 15_000,
) {
  if (process.env.VERCEL_ENV !== "preview") {
    throw new Error("Cloudflare migration gateway is restricted to Vercel preview.");
  }
  if (!READ_ACTIONS.has(action)) {
    throw new Error("Writes and business RPCs are disabled in Cloudflare migration staging.");
  }
  const url = new URL(process.env.LANDVIEW_CLOUDFLARE_STAGING_URL || "");
  if (url.protocol !== "https:" ||
      !/^landview-data-migration-staging\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname) ||
      url.port || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Invalid Cloudflare migration gateway URL.");
  }
  const oidc = await getVercelOidcToken({ audience: AUDIENCE });
  if (!oidc) throw new Error("Vercel OIDC token is unavailable.");
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${oidc}`, "content-type": "application/json" },
    body: JSON.stringify({ ...input, action }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true) {
    throw new Error(String(payload?.error || `Cloudflare staging service returned HTTP ${response.status}.`));
  }
  return payload.data;
}
