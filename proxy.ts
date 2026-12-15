import { NextRequest, NextResponse } from "next/server";
import {managementRoute} from "@/lib/management-routing.mjs";
import {liveRoute} from "@/lib/d1-routing.mjs";

const PUBLIC_PATHS = ["/services", "/projects", "/team", "/contact", "/accreditations", "/bn", "/feni", "/guides", "/case-studies"];

const RATE_LIMITED_POSTS: Record<string, { limit: number; windowMs: number }> = {
  "/api/d1": { limit: 120, windowMs: 5 * 60_000 },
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

export function proxy(request: NextRequest) {
  const host = normalizeHost(request.headers.get("host"));
  const path = request.nextUrl.pathname;
  // This dedicated review branch never serves authenticated production APIs.
  if(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="erp-8-visual-review"){
    const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow, noarchive"};
    if(!trustedVercelHosts().has(host))return new NextResponse(null,{status:404,headers});
    if(path.startsWith("/api/")||!["GET","HEAD"].includes(request.method))return NextResponse.json({success:false,error:"Visual review only."},{status:403,headers});
    if(path==="/"||path==="/login"||/^\/(?:admin|employee|client|account|projectmanagement|billing)(?:\/|$)/.test(path))return NextResponse.redirect(new URL("/erp8-preview",request.url),{headers});
    if(path==="/erp8-preview")return NextResponse.next({headers});
  }


  const limited=rateLimitResponse(request,path);
  if(limited)return limited;
  const appHost=isAppHost(host)&&(host==="app.landview.com.bd"||process.env.VERCEL_ENV!=="production");
  const management=managementRoute(path,request.method,appHost);
  const access=request.cookies.get("__Host-landview_access")?.value;
  const read=request.method==="GET"||request.method==="HEAD";
  if(management==="entry"&&path==="/")return privateRedirect(new URL(access?"/admin":"/login",request.url));
  if(management==="page"&&!access){
    const login=new URL("/login",request.url);
    login.searchParams.set("next",path+request.nextUrl.search);
    return privateRedirect(login);
  }
  if(management==="controller"){
    if(!access)return NextResponse.json({success:false,error:"Session expired."},{status:401,headers:{"Cache-Control":"no-store"}});
    if(!read&&(host!=="app.landview.com.bd"||request.headers.get("origin")!=="https://app.landview.com.bd"))
      return NextResponse.json({success:false,error:"Invalid request origin."},{status:403});
  }
  if(management){
    const headers=new Headers(request.headers);
    headers.set("x-landview-management","1");
    const response=NextResponse.next({request:{headers}});
    response.headers.set("X-Robots-Tag","noindex, nofollow, noarchive");
    response.headers.set("Cache-Control","private, no-store");
    response.headers.set("X-Landview-Data","cloudflare-d1");
    return response;
  }
  const route=liveRoute(path,request.method,appHost);
  if(route==="ignore")return new NextResponse(null,{status:204,headers:{"Cache-Control":"no-store"}});
  if(route==="block")return NextResponse.json({success:false,error:"This endpoint is retired. Reopen LAND VIEW to continue."},{status:410,headers:{"Cache-Control":"no-store"}});
  if(route==="management")return NextResponse.redirect(new URL(path+request.nextUrl.search,"https://app.landview.com.bd"));
  function privateRedirect(target:URL){
    const response=NextResponse.redirect(target);
    response.headers.set("X-Robots-Tag","noindex, nofollow");
    response.headers.set("Cache-Control","private, no-store");
    return response;
  }
  if(route==="billing"){
    const response=NextResponse.next();
    response.headers.set("X-Robots-Tag","noindex, nofollow, noarchive");
    response.headers.set("Cache-Control","private, no-store");
    response.headers.set("X-Landview-Data","cloudflare-d1");
    return response;
  }
  if(route!=="pass"){
    if(/^\/(admin|client|employee|account|projectmanagement)(?:\/|$)/.test(path)&&!request.cookies.get("__Host-landview_access")?.value&&!request.cookies.get("__Host-landview_refresh")?.value){
      const login=new URL("/login",request.url);
      login.searchParams.set("next",path);
      return privateRedirect(login);
    }
    const target=new URL("/billing",request.url);
    if(path.startsWith("/client")||request.nextUrl.searchParams.get("next")?.startsWith("/client"))target.searchParams.set("portal","client");
    if(route!=="invoices")target.searchParams.set("tab",route);
    const file=request.nextUrl.searchParams.get("fileId");
    if(file&&/^LV-\d+$/i.test(file))target.searchParams.set("q",file);
    return privateRedirect(target);
  }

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
    headers.delete("x-landview-management");
    headers.set("x-public-language", "bn");
    return NextResponse.rewrite(target, { request: { headers } });
  }

  const publicHeaders=new Headers(request.headers);
  publicHeaders.delete("x-landview-management");
  const response = NextResponse.next({request:{headers:publicHeaders}});
  if (host === "app.landview.com.bd" || path === "/login" || path.startsWith("/verify/") || path.startsWith("/certificate/verify/")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|favicon.svg|icon-192.png|icon-512.png|manifest.json).*)",
  ],
};
