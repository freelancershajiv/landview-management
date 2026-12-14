import { NextRequest, NextResponse } from "next/server";
import { managementCutoverRoute } from "@/lib/cloudflare-cutover-policy.mjs";

const COOKIE_NAME = "landview_session_v2";
const PROTECTED = ["/admin", "/employee", "/client", "/account", "/projectmanagement"];
const PUBLIC_PATHS = ["/services", "/projects", "/team", "/contact", "/accreditations", "/bn", "/feni", "/guides", "/case-studies"];

const RATE_LIMITED_POSTS: Record<string, { limit: number; windowMs: number }> = {
  "/api/login-fast": { limit: 12, windowMs: 5 * 60_000 },
  "/api/client-access": { limit: 30, windowMs: 5 * 60_000 },
  "/api/public/enquiry": { limit: 8, windowMs: 10 * 60_000 },
};

type RateBucket = { count: number; resetAt: number };
type RateLimitGlobal = typeof globalThis & { __landviewRateBuckets?: Map<string, RateBucket> };
const rateBuckets = ((globalThis as RateLimitGlobal).__landviewRateBuckets ??= new Map<string, RateBucket>());

function normalizeHost(value: string | null | undefined) {
  return String(value || "")
    .split(":")[0]
    .trim()
    .toLowerCase();
}

function trustedVercelHosts() {
  return new Set(
    [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]
      .map(normalizeHost)
      .filter(Boolean)
  );
}

function isAppHost(host: string) {
  return (
    host === "app.landview.com.bd" ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    trustedVercelHosts().has(host)
  );
}

function isProtectedPath(path: string) {
  return PROTECTED.some(
    (prefix) => path === prefix || path.startsWith(prefix + "/")
  );
}

function requestAddress(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

function rateLimitResponse(request: NextRequest, path: string) {
  if (request.method !== "POST") return null;
  const rule = RATE_LIMITED_POSTS[path];
  if (!rule) return null;

  const now = Date.now();
  const key = `${path}:${requestAddress(request)}`;
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + rule.windowMs };
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);

  // Opportunistic cleanup keeps warm edge instances from retaining stale keys.
  if (rateBuckets.size > 1500) {
    for (const [entryKey, entry] of rateBuckets) {
      if (entry.resetAt <= now) rateBuckets.delete(entryKey);
    }
  }

  if (bucket.count <= rule.limit) return null;
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  return NextResponse.json(
    { success: false, error: "Too many requests. Please wait and try again." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(rule.limit),
        "X-RateLimit-Reset": String(Math.ceil(bucket.resetAt / 1000)),
      },
    },
  );
}

function billingCompatibilityRewrite(request: NextRequest) {
  if (request.method !== "GET") return null;
  const url = request.nextUrl.clone();

  if (url.pathname !== "/api/landview") return null;
  const action = url.searchParams.get("action");

  if (action === "getBillingBook") {
    url.pathname = "/api/billing/book-compatible";
    url.searchParams.delete("action");
    return NextResponse.rewrite(url);
  }

  if (action === "getProjectBilling") {
    const projectId = url.searchParams.get("projectId") || url.searchParams.get("Project_ID") || "";
    url.pathname = "/api/project-billing";
    url.searchParams.delete("action");
    url.searchParams.set("response", "summary");
    if (projectId) url.searchParams.set("projectId", projectId);
    return NextResponse.rewrite(url);
  }

  return null;
}

export function proxy(request: NextRequest) {
  const host = normalizeHost(request.headers.get("host"));
  const path = request.nextUrl.pathname;

  // Rehearse the route isolation only on an explicitly configured preview.
  // Production must not activate this until client/employee and public paths
  // are migrated and the deployment gate has passed.
  if(process.env.VERCEL_ENV==="preview"&&process.env.LANDVIEW_CLOUDFLARE_STRICT_REHEARSAL==="true"&&isAppHost(host)){
    const decision=managementCutoverRoute(path,request.method);
    if(decision.action==="redirect"&&decision.destination)return NextResponse.redirect(new URL(decision.destination,request.url));
    if(decision.action==="block")return NextResponse.json({success:false,error:"Legacy route disabled in Cloudflare cutover rehearsal."},{status:503,headers:{"Cache-Control":"no-store","X-Robots-Tag":"noindex,nofollow"}});
  }
  const limited = rateLimitResponse(request, path);
  if (limited) return limited;

  const billingRewrite = billingCompatibilityRewrite(request);
  if (billingRewrite) return billingRewrite;

  // Public content has one production URL; keep workspaces on the app host.
  if (host === "app.landview.com.bd" && PUBLIC_PATHS.some(prefix => path === prefix || path.startsWith(prefix + "/"))) {
    return NextResponse.redirect(new URL(path + request.nextUrl.search, "https://www.landview.com.bd"), 308);
  }

  if (host === "app.landview.com.bd" && path === "/") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const localizedPath = path.startsWith("/bn/") ? path.slice(3) : "";
  if (localizedPath && PUBLIC_PATHS.some(prefix => prefix !== "/bn" && (localizedPath === prefix || localizedPath.startsWith(prefix + "/")))) {
    const target = request.nextUrl.clone();
    target.pathname = localizedPath;
    const headers = new Headers(request.headers);
    headers.set("x-public-language", "bn");
    return NextResponse.rewrite(target, { request: { headers } });
  }

  if (isProtectedPath(path)) {
    // Protected workspaces should never render on the public website host.
    // Redirect to the management app before doing any cookie checks.
    if (!isAppHost(host)) {
      return NextResponse.redirect(
        new URL(path + request.nextUrl.search, "https://app.landview.com.bd")
      );
    }

    // This is only an early UX gate. The server layouts and Supabase backend
    // perform authoritative session + role validation.
    if (!request.cookies.get(COOKIE_NAME)?.value) {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", path);
      const redirect = NextResponse.redirect(login);
      redirect.headers.set("X-Robots-Tag", "noindex, nofollow");
      return redirect;
    }
  }

  const response = NextResponse.next();
  if (host === "app.landview.com.bd" || isProtectedPath(path) || path === "/login" || path.startsWith("/verify/") || path.startsWith("/certificate/verify/")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|favicon.svg|icon-192.png|icon-512.png|manifest.json).*)",
  ],
};
