// Render can throttle wake-ups before the application receives a request.
// Share the cooldown within each server runtime; never retry a provider 429 immediately.
const blockedUntil = new Map<string, number>();
const fallbackDelayMs = 60_000;

export function hostRetryAfterMs(value: string | null, now = Date.now()) {
  if (!value) return fallbackDelayMs;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(fallbackDelayMs, delay) : fallbackDelayMs;
}

export async function whatsappHostFetch(url: string, init?: RequestInit): Promise<Response> {
  const host = new URL(url).origin;
  const remaining = (blockedUntil.get(host) || 0) - Date.now();
  if (remaining > 0) {
    return Response.json({ok:false,error:"WhatsApp hosting is temporarily rate limited. Wait before checking again."}, {
      status:429,headers:{"retry-after":String(Math.ceil(remaining / 1000)),"cache-control":"no-store"},
    });
  }
  const result = await fetch(url, init);
  if (result.status === 429) {
    const until = Date.now() + hostRetryAfterMs(result.headers.get("retry-after"));
    blockedUntil.set(host, Math.max(blockedUntil.get(host) || 0, until));
  }
  return result;
}
