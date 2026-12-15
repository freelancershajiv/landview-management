import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "X-Download-Options", value: "noopen" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Origin-Agent-Cluster", value: "?1" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "manifest-src 'self'",
      "media-src 'self' blob:",
      "img-src 'self' data: blob: https://drive.google.com https://*.googleusercontent.com https://lh3.googleusercontent.com https://tiles.openfreemap.org https://*.openfreemap.org https://*.tile.openstreetmap.org https://*.arcgisonline.com",
      "font-src 'self' data:",
      "connect-src 'self' https://tiles.openfreemap.org https://*.openfreemap.org",
      "style-src 'self' 'unsafe-inline' https://unpkg.com",
      "script-src 'self' 'unsafe-inline' https://unpkg.com",
      "worker-src 'self' blob:",
      "upgrade-insecure-requests",
    ].join("; "),
  },
];

const privateRobotsHeaders = [
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
];

const privateNoStoreHeaders = [
  { key: "Cache-Control", value: "private, no-store, max-age=0" },
];

// Avoid caching authenticated page/API responses at shared proxies or in browsers.
// Leave /api/public and Next.js immutable /_next/static assets cacheable.
const sensitiveApiRoutePatterns = [
  "/api/admin/:path*",
  "/api/site-visits/:path*",
  "/api/project-management/:path*",
  "/api/session-refresh",
  "/api/whatsapp/:path*",
];

const siteVisitCameraHeaders = [
  // Mobile site visits require the browser camera, but all access still needs
  // user permission and existing server-side role/session authorization.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=(), usb=()" },
];

const privateRoutePatterns = [
  "/account/:path*",
  "/admin/:path*",
  "/api/:path*",
  "/certificate/:path*",
  "/client/:path*",
  "/employee/:path*",
  "/login",
  "/login/:path*",
  "/owner-access/:path*",
  "/projectmanagement/:path*",
  "/verify/:path*",
];

const nextConfig: NextConfig = {
  turbopack: { root: process.cwd() },
  async rewrites() {
    return [
      { source: "/api/landview", destination: "/api/landview-hybrid" },
      { source: "/api/project-management", destination: "/api/project-management-ledger" },
      // Billing V4 public-facing admin URL; all existing route implementations
      // remain in one place and preserve their original permission guards.
      { source: "/admin/billing/:path*", destination: "/admin/finance/:path*" },
    ];
  },
  async redirects() {
    return [
      // Retired ERP pages redirect to retained workspaces; no data deletion.
      // Keep an explicit project from old links. Never use arbitrary query values as paths.
      ...["/admin/workflow/:path*", "/admin/project-operations/:path*"].flatMap((source) => [
        ...["projectId", "project", "fileId"].map((key) => ({
          source,
          has: [{ type: "query" as const, key, value: "(?<file>LV-[0-9]{3,10})" }],
          destination: "/admin/projects/:file",
          permanent: false as const,
        })),
        { source, destination: "/admin/projects", permanent: false as const },
      ]),
      { source: "/admin/todo/:path*", destination: "/admin/projects", permanent: false },
      { source: "/admin/expenses/:path*", destination: "/admin", permanent: false },
      { source: "/admin/municipality-accounts/:path*", destination: "/admin/billing", permanent: false },
      { source: "/admin/registers/:path*", destination: "/admin/projects", permanent: false },
      { source: "/admin/projects/website-readiness", destination: "/admin/public-portfolio", permanent: false },
      { source: "/admin/projects/website-curation", destination: "/admin/public-portfolio", permanent: false },
      { source: "/admin/public-testimonials", destination: "/admin/website?section=testimonial", permanent: false },
      { source: "/admin/website-analytics/:path*", destination: "/admin/website-leads", permanent: false },
      { source: "/admin/certificate-requests/:path*", destination: "/admin/certificates", permanent: false },
      { source: "/admin/management-analytics/:path*", destination: "/admin", permanent: false },
      { source: "/admin/action-center/:path*", destination: "/admin/billing/integrity", permanent: false },
      { source: "/admin/projects/legacy/:path*", destination: "/admin/projects", permanent: false },
      { source: "/admin/billing/invoices", destination: "/admin/billing/invoice-center", permanent: false },
      { source: "/admin/finance/invoices", destination: "/admin/billing/invoice-center", permanent: false },
      { source: "/admin/billing/outsourcing/:path*", destination: "/admin/billing", permanent: false },
      { source: "/admin/finance/outsourcing/:path*", destination: "/admin/billing", permanent: false },
      { source: "/admin/cloudflare-invoice-preview/:path*", destination: "/admin/billing/invoice-center", permanent: false },
      { source: "/cloudflare-auth-preview/:path*", destination: "/billing", permanent: false },
      { source: "/projectmanagement/sattapur/:path*", destination: "/projectmanagement/expenses", permanent: false },
      { source: "/admin/municipality-file-pass/:path*", destination: "/admin/projects", permanent: false },
      // Temporary compatibility redirect (not a permanent browser cache)
      // preserves old links, project query params and bookmarks.
      { source: "/admin/finance/:path*", destination: "/admin/billing/:path*", permanent: false },
      { source: "/", has: [{ type: "host", value: "app.landview.com.bd" }], destination: "/login", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      {
        source: "/:path*",
        has: [{ type: "host", value: "app.landview.com.bd" }],
        headers: privateRobotsHeaders,
      },
      ...privateRoutePatterns.map((source) => ({
        source,
        headers: source.startsWith("/api/") ? privateRobotsHeaders : [...privateRobotsHeaders, ...privateNoStoreHeaders],
      })),
      ...sensitiveApiRoutePatterns.map((source) => ({ source, headers: privateNoStoreHeaders })),
      // Specific rules follow the global camera=() policy so only fieldwork
      // pages can request the camera.
      { source: "/admin/site-visits/:path*", headers: siteVisitCameraHeaders },
      { source: "/employee/:path*", headers: siteVisitCameraHeaders },
    ];
  },
};
export default nextConfig;
