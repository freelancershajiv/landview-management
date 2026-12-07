import { randomUUID } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { supabaseAuthGateway } from "@/lib/supabase-auth";
import {
  ACTING_USER_COOKIE,
  DEVICE_COOKIE,
  QUICK_USER_COOKIE,
  REFRESH_COOKIE,
  REMEMBER_COOKIE,
  SESSION_COOKIE,
  sessionMaxAge,
  signWorkspaceUser,
} from "@/lib/local-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEVICE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    priority: "high" as const,
  };
}

function allowedOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production" || request.headers.get("sec-fetch-site") === "same-origin";
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === "app.landview.com.bd" || host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app");
  } catch {
    return false;
  }
}

function normalizeUserId(value: unknown) {
  const raw = String(value || "").trim();
  if (/^admin$/i.test(raw)) return "admin";
  const employee = raw.match(/^emp[\s_-]*0*(\d+)$/i);
  if (employee) return `EMP-${String(Number(employee[1])).padStart(4, "0")}`;
  return raw;
}

export async function POST(request: NextRequest) {
  if (!allowedOrigin(request)) {
    return NextResponse.json({ success: false, error: "Invalid request origin." }, { status: 403 });
  }

  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid login request." }, { status: 400 });
  }

  const userId = normalizeUserId(input.userId || input.username || "");
  const password = String(input.password || "");
  const rememberRequested = input.rememberDevice === true || String(input.rememberDevice || "").toLowerCase() === "true";
  if (!userId || !password) {
    return NextResponse.json({ success: false, error: "Enter your User ID and password." }, { status: 400 });
  }

  try {
    const data = await supabaseAuthGateway<{
      accessToken: string;
      refreshToken: string;
      expiresIn?: number;
      user: Record<string, unknown>;
    }>("signIn", { userId, password });

    if (!data?.accessToken || !data?.refreshToken || !data?.user) throw new Error("Supabase Auth returned an incomplete session.");
    const role = String(data.user.role || data.user.Role || "").trim().toLowerCase();
    const remembered = rememberRequested && (role === "admin" || role === "manager");
    const maxAge = sessionMaxAge(remembered);
    const existingDeviceId = request.cookies.get(DEVICE_COOKIE)?.value?.trim();

    const response = NextResponse.json(
      { success: true, data: { user: data.user, remembered, backend: "supabase-auth" } },
      { headers: { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache", "X-Landview-Auth": "supabase" } },
    );
    response.cookies.set(SESSION_COOKIE, data.accessToken, cookieOptions(maxAge));
    response.cookies.set(REFRESH_COOKIE, data.refreshToken, cookieOptions(maxAge));
    response.cookies.set(QUICK_USER_COOKIE, signWorkspaceUser(data.user), cookieOptions(maxAge));
    response.cookies.set(ACTING_USER_COOKIE, "", cookieOptions(0));
    response.cookies.set(REMEMBER_COOKIE, remembered ? "1" : "", cookieOptions(remembered ? maxAge : 0));
    if (!existingDeviceId) response.cookies.set(DEVICE_COOKIE, `LVD-${randomUUID()}`, cookieOptions(DEVICE_MAX_AGE_SECONDS));
    // This is a real authenticated login, not a page-load or session refresh.
    // Keep service credentials server-side and never delay/fail the login on WhatsApp.
    const employeeId = String(data.user.employeeId || data.user.Employee_ID || "").trim().toUpperCase();
    if (process.env.WHATSAPP_LOGIN_RESTORE_ENABLED === "true" &&
        role === "employee" && /^EMP-\d{4,8}$/.test(employeeId)) {
      const base = String(process.env.WHATSAPP_BOT_URL || "").trim().replace(/\/+$/, "");
      const token = String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim();
      if (base && token) {
        after(async () => {
          try {
            const result = await fetch(`${base}/employee/restore`, {
              method: "POST",
              headers: { "content-type": "application/json", "x-land-view-bot-token": token },
              body: JSON.stringify({ employeeId }),
              cache: "no-store",
              signal: AbortSignal.timeout(8_000),
            });
            await result.body?.cancel();
          } catch { /* Startup/reconnect remains authoritative; no login retry loop. */ }
        });
      }
    }
    return response;
  } catch (error: any) {
    const message = String(error?.message || "Invalid User ID or password.");
    const safe = /invalid login credentials|invalid.*password|credentials/i.test(message)
      ? "Invalid User ID or password."
      : /not been activated/i.test(message)
        ? "Unknown User ID. Use admin or your EMP-#### ID."
        : message;
    return NextResponse.json(
      { success: false, error: safe },
      { status: Number(error?.status) === 401 ? 401 : 503, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}
