import { NextRequest, NextResponse } from "next/server";
import { requireLocalSession, roleOf } from "@/lib/local-session";
import { selectRows } from "@/lib/supabase-data";
import { hostRetryAfterMs, whatsappHostFetch } from "@/lib/whatsapp-host-backoff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

type Row = Record<string, any>;

const DEFAULT_WHATSAPP_OPS_URL = "https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-ops";

function deny(message: string, status = 403) {
  return NextResponse.json(
    { success: false, error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production" || request.headers.get("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).host === request.nextUrl.host;
  } catch {
    return false;
  }
}

async function requireAdminOrManager(request: NextRequest) {
  const user = (await requireLocalSession(request)) as Row | null;
  if (!user) throw new Error("Session expired.");
  const role = roleOf(user);
  if (role !== "admin" && role !== "manager") throw new Error("Admin or Manager access is required.");
  return user;
}

function botConfig() {
  const base = String(process.env.WHATSAPP_BOT_URL || "").trim().replace(/\/+$/, "");
  const token = String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim();
  if (!base || !token) throw new Error("WhatsApp bot is not configured.");
  return { base, token };
}

function opsConfig() {
  const token = String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim();
  const url = String(process.env.WHATSAPP_OPS_URL || DEFAULT_WHATSAPP_OPS_URL).trim();
  if (!url || !token) throw new Error("WhatsApp operations service is not configured.");
  return { url, token };
}

function retriableBotStatus(status: number) {
  return status === 408 || status === 425 || status === 429 || status === 502 || status === 503 || status === 504;
}

function retryDelay(attempt: number) {
  return Math.min(4_000, 1_000 * (attempt + 1));
}

async function opsRequest(action: string, input: Row = {}) {
  const { url, token } = opsConfig();
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-land-view-bot-token": token,
    },
    body: JSON.stringify({ action, ...input }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const json = await response.json().catch(() => null) as any;
  if (!response.ok || !json?.success) {
    const error = new Error(String(json?.error || `WhatsApp operations returned HTTP ${response.status}.`));
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return json.data;
}

async function wakeQueue(queue: string) {
  const { base, token } = botConfig();
  const path = queue === "finance" ? "/finance/wake" : queue === "client" ? "/client/wake" : "/wake";
  await whatsappHostFetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-land-view-bot-token": token },
    body: "{}",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

async function pairingState() {
  const { base, token } = botConfig();
  let lastMessage = "WhatsApp server is starting or temporarily unreachable.";

  // Keep status checks within Vercel's request timeout, even during a Render cold start.
  // A failed health check is NOT evidence that stored WhatsApp pairing is lost.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await whatsappHostFetch(`${base}/health`, {
        method: "GET",
        headers: { "x-land-view-bot-token": token },
        cache: "no-store",
        signal: AbortSignal.timeout(9_000),
      });
      const json = await response.json().catch(() => null) as any;
      if (response.ok && json?.ok) {
        const connection = String(json.connection || "connecting").toLowerCase();
        return {
          connection,
          paired: Boolean(json.paired),
          sendingPaused: json.sendingPaused !== false,
          qrAvailable: Boolean(json.qrAvailable),
          qrDataUrl: json.qrDataUrl || null,
          qrExpiresAt: json.qrExpiresAt || null,
          resetStage: json.resetStage || null,
          resetRequestId: json.resetRequestId || null,
          phoneNumber: json.phoneNumber || null,
          lastError: json.lastError || null,
          retryAfterMs: Number(json.retryAfterMs) || 0,
          temporary: ["starting", "connecting", "disconnected", "resetting", "conflict_backoff", "error"].includes(connection),
        };
      }

      if (response.status === 429) {
        return { connection: "service_waking", paired: false, qrAvailable: false, qrDataUrl: null,
          temporary: true, retryAfterMs: hostRetryAfterMs(response.headers.get("retry-after")),
          lastError: "Render is temporarily rate limiting the WhatsApp service. Saved pairing has not been checked; wait before retrying." };
      }
      lastMessage = String(json?.error || `WhatsApp bot returned HTTP ${response.status}.`);
      // Bad configuration is not a sleeping Render instance. Do not hide it behind endless retries.
      if (response.status === 401 || response.status === 403) {
        return { connection: "service_error", paired: false, qrAvailable: false, qrDataUrl: null,
          temporary: false, lastError: "WhatsApp service authorization failed. Check the bot token configuration." };
      }
      if (!retriableBotStatus(response.status)) {
        return { connection: "service_error", paired: false, qrAvailable: false, qrDataUrl: null,
          temporary: false, lastError: lastMessage };
      }
    } catch (error: any) {
      lastMessage = String(error?.message || "WhatsApp service cannot be reached.");
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 1_000 * (attempt + 1)));
    }
  }

  return {
    connection: "service_waking",
    paired: false,
    qrAvailable: false,
    qrDataUrl: null,
    temporary: true,
    retryAfterMs: 15_000,
    lastError: `WhatsApp server may be waking up or temporarily unreachable. ${lastMessage.slice(0, 200)}`,
  };
}

async function groupsState() {
  const { base, token } = botConfig();
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await whatsappHostFetch(`${base}/groups`, {
        headers: { "x-land-view-bot-token": token },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      const json = await response.json().catch(() => null) as any;
      if (!response.ok || !json?.ok) {
        const error = new Error(String(json?.error || `WhatsApp bot returned HTTP ${response.status}.`));
        (error as Error & { status?: number }).status = response.status;
        if (response.status !== 429 && retriableBotStatus(response.status) && attempt < 3) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, retryDelay(attempt)));
          continue;
        }
        throw error;
      }
      return Array.isArray(json.groups) ? json.groups : [];
    } catch (error: any) {
      lastError = error;
      const status = Number(error?.status) || 0;
      if (status !== 429 && (!status || retriableBotStatus(status)) && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay(attempt)));
        continue;
      }
      throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Could not load WhatsApp groups.");
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAdminOrManager(request);
    const mode = String(request.nextUrl.searchParams.get("mode") || "status").trim().toLowerCase();
    if(mode==="dashboard"){
      const {token}=botConfig();
      const response=await fetch("https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-session-control",{method:"POST",headers:{"content-type":"application/json","x-land-view-bot-token":token},body:JSON.stringify({action:"dashboard"}),cache:"no-store",signal:AbortSignal.timeout(20000)});
      const result=await response.json().catch(()=>null);
      if(!response.ok||!result?.success)return deny("Dashboard statistics temporarily unavailable.",503);
      return NextResponse.json({success:true,data:result.data},{headers:{"Cache-Control":"no-store"}});
    }
    if (mode === "connection_health") {
      if (roleOf(user) !== "admin") return deny("Admin access is required.",403);
      const {token}=botConfig();
      const response=await fetch("https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-session-control",{method:"POST",headers:{"content-type":"application/json","x-land-view-bot-token":token},body:JSON.stringify({action:"diagnostics"}),cache:"no-store",signal:AbortSignal.timeout(20000)});
      const result=await response.json().catch(()=>null);
      if(!response.ok||!result?.success)return deny("Connection health temporarily unavailable.",503);
      return NextResponse.json({success:true,data:result.data},{headers:{"Cache-Control":"no-store"}});
    }
    if (mode === "employees") {
      if (roleOf(user) !== "admin") return deny("Admin access is required.",403);
      const rows = await selectRows("employees", {select:"employee_code,name,status",filters:{status:"Active"},order:"employee_code:asc",limit:500});
      return NextResponse.json({success:true,data:rows.filter(row=>row.employee_code!=="EMP-0002").map(row=>({employeeId:row.employee_code,name:row.name}))},{headers:{"Cache-Control":"no-store"}});
    }
    if (mode === "groups") {
      const groups = await groupsState();
      return NextResponse.json({ success: true, data: groups }, { headers: { "Cache-Control": "no-store" } });
    }
    if (mode === "ops" || mode === "operations") {
      const data = await opsRequest("state");
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    const state = await pairingState();
    return NextResponse.json(
      { success: true, data: state },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error: any) {
    const message = String(error?.message || "Could not load WhatsApp status.");
    const status = /session expired/i.test(message) ? 401 : /Admin or Manager/i.test(message) ? 403 : Number(error?.status) || 500;
    return deny(message, status);
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return deny("Invalid request origin.", 403);
  try {
    const user = await requireAdminOrManager(request);
    const body = (await request.json().catch(() => ({}))) as Row;
    const action = String(body?.action || "").trim().toLowerCase();

    if (action === "retry") {
      if(roleOf(user)!=="admin")return deny("Only Admin can retry deliveries.",403);
      const queue = String(body?.queue || "").trim().toLowerCase();
      const data = await opsRequest("retry", { queue, id: body?.id });
      await wakeQueue(queue);
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "retry_all_failed") {
      if(roleOf(user)!=="admin")return deny("Only Admin can retry deliveries.",403);
      const data = await opsRequest("retryAll");
      await Promise.all([wakeQueue("finance"), wakeQueue("site"), wakeQueue("client")]);
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "update_rule") {
      const data = await opsRequest("updateRule", {
        eventKey: body?.eventKey,
        enabled: body?.enabled,
        priority: body?.priority,
        recipientGroupSlug: body?.recipientGroupSlug,
        templateKey: body?.templateKey,
      });
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "update_template") {
      const data = await opsRequest("updateTemplate", {
        templateKey: body?.templateKey,
        body: body?.body,
        enabled: body?.enabled,
      });
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "update_group") {
      const data = await opsRequest("updateGroup", {
        slug: body?.slug,
        target: body?.target,
        enabled: body?.enabled,
        senderEmployeeId: body?.senderEmployeeId,
      });
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action !== "reset") return deny("Unsupported action.", 400);
    if (roleOf(user) !== "admin") return deny("Only Admin can reset the shared WhatsApp session.",403);

    const { base, token } = botConfig();
    const response = await fetch(`${base}/admin/reset`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-land-view-bot-token": token,
      },
      body: JSON.stringify({requestId:String(body?.requestId||"").slice(0,100)}),
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
    const json = await response.json().catch(() => null) as any;
    if (!response.ok || !json?.ok) {
      throw new Error(String(json?.error || `WhatsApp bot returned HTTP ${response.status}.`));
    }

    return NextResponse.json(
      { success: true, data: { connection: json.connection || "resetting", paired: Boolean(json.paired), qrAvailable: Boolean(json.qrAvailable), qrDataUrl: json.qrDataUrl || null, qrExpiresAt: json.qrExpiresAt || null, resetStage: json.resetStage || null, resetRequestId: json.resetRequestId || null, sendingPaused: json.sendingPaused !== false, lastError: json.lastError || null, retryAfterMs: Number(json.retryAfterMs) || 0 } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: any) {
    const message = String(error?.message || "Could not update WhatsApp.");
    const status = /session expired/i.test(message) ? 401 : /Admin or Manager/i.test(message) ? 403 : Number(error?.status) || 500;
    return deny(message, status);
  }
}
