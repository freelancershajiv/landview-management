import { NextRequest, NextResponse } from "next/server";
import { refreshAuthSession, isInvalidRefreshSession } from "@/lib/supabase-auth";
import {
  ACTING_USER_COOKIE,
  QUICK_USER_COOKIE,
  REFRESH_COOKIE,
  REMEMBER_COOKIE,
  SESSION_COOKIE,
  readSignedActingWorkspaceUser,
  requireLocalSession,
  roleOf,
  sessionMaxAge,
  signWorkspaceUser,
} from "@/lib/local-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function clearAuthCookies(response: NextResponse) {
  const options = cookieOptions(0);
  response.cookies.set(SESSION_COOKIE, "", options);
  response.cookies.set(REFRESH_COOKIE, "", options);
  response.cookies.set(QUICK_USER_COOKIE, "", options);
  response.cookies.set(REMEMBER_COOKIE, "", options);
  response.cookies.set(ACTING_USER_COOKIE, "", options);
}

function effectiveUser(request: NextRequest, originalUser: Record<string, unknown>) {
  if (roleOf(originalUser) !== "admin") return originalUser;
  return readSignedActingWorkspaceUser(request.cookies.get(ACTING_USER_COOKIE)?.value) || originalUser;
}

async function refreshPersistentSession(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value?.trim() || "";
  if (!refreshToken) return null;

  const remembered = request.cookies.get(REMEMBER_COOKIE)?.value === "1";

  try {
    const data = await refreshAuthSession(refreshToken);

    if (!data?.accessToken || !data?.refreshToken || !data?.user) {
      throw new Error("Supabase Auth returned an incomplete refresh session.");
    }

    const maxAge = sessionMaxAge(remembered);
    const user = effectiveUser(request, data.user);
    const response = NextResponse.json(
      {
        success: true,
        data: {
          authenticated: true,
          user,
          remembered,
          backend: "supabase-auth",
          refreshed: true,
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Landview-Auth": "supabase-refresh",
        },
      },
    );

    response.cookies.set(SESSION_COOKIE, data.accessToken, cookieOptions(maxAge));
    response.cookies.set(REFRESH_COOKIE, data.refreshToken, cookieOptions(maxAge));
    response.cookies.set(QUICK_USER_COOKIE, signWorkspaceUser(data.user), cookieOptions(maxAge));
    if (remembered) response.cookies.set(REMEMBER_COOKIE, "1", cookieOptions(maxAge));
    return response;
  } catch (error: any) {
    const invalidSession = isInvalidRefreshSession(error);

    if (invalidSession) {
      const response = NextResponse.json(
        { success: false, error: "Session expired." },
        { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } },
      );
      clearAuthCookies(response);
      return response;
    }

    console.warn("LAND VIEW persistent session refresh failed", {
      message: error instanceof Error ? error.message.slice(0, 180) : "Unknown error",
    });
    return NextResponse.json(
      { success: false, error: "Session refresh is temporarily unavailable. Your login has been preserved." },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireLocalSession(request,true);
    if (!user) {
      const refreshed = await refreshPersistentSession(request);
      if (refreshed) return refreshed;

      const response = NextResponse.json(
        { success: false, error: "Session expired." },
        { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } },
      );
      clearAuthCookies(response);
      return response;
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          authenticated: true,
          user,
          remembered: request.cookies.get(REMEMBER_COOKIE)?.value === "1",
          backend: "supabase",
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Landview-Data": "supabase",
        },
      },
    );
  } catch (error) {
    console.warn("LAND VIEW Supabase session validation failed", {
      message: error instanceof Error ? error.message.slice(0, 180) : "Unknown error",
    });

    // Transient validation errors must not rotate or clear a valid refresh token.
    return NextResponse.json(
      { success: false, error: "Could not validate session. Your login has been preserved." },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}
