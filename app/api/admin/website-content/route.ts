import { NextRequest, NextResponse } from "next/server";
import { requireLocalSession } from "@/lib/local-session";
import { hasCapability } from "@/lib/permissions";
import { roleOf, selectRows, updateRows } from "@/lib/supabase-data";
import { normalizeWebsiteContent } from "@/lib/website-content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MANAGE_ROLES = new Set(["admin", "manager"]);

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production" || request.headers.get("sec-fetch-site") === "same-origin";
  try { return new URL(origin).host === request.nextUrl.host; } catch { return false; }
}

async function manager(request: NextRequest, write = false) {
  const user = await requireLocalSession(request);
  if (!user) return { error: NextResponse.json({ success: false, error: "Session expired." }, { status: 401 }) };
  if (!MANAGE_ROLES.has(roleOf(user))) return { error: NextResponse.json({ success: false, error: "Admin or manager access is required." }, { status: 403 }) };
  // Read-only review remains available to managers. Website publishing is admin-only.
  if (write && !hasCapability(user, "website.manage")) return { error: NextResponse.json({ success: false, error: "Admin website management permission is required." }, { status: 403 }) };
  return { user };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await manager(request); if (auth.error) return auth.error;
    const [row] = await selectRows("website_content_settings", { filters: { id: "default" }, limit: 1 });
    if (!row) return NextResponse.json({ success: false, error: "Website content record is missing." }, { status: 404 });
    return NextResponse.json({ success: true, data: normalizeWebsiteContent(row.content), meta: { updatedAt: row.updated_at, updatedBy: row.updated_by, backend: "cloudflare-d1" } }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "Could not load website content." }, { status: 502 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return NextResponse.json({ success: false, error: "Invalid request origin." }, { status: 403 });
    const auth = await manager(request, true); if (auth.error) return auth.error;
    const body = await request.json() as Record<string, unknown>;
    if (roleOf(auth.user) !== "admin") return NextResponse.json({ success: false, error: "Admin website management permission is required." }, { status: 403 });
    if (!body.content || typeof body.content !== "object" || Array.isArray(body.content)) return NextResponse.json({ success: false, error: "Website content is required." }, { status: 400 });
    const content = normalizeWebsiteContent(body.content);
    const user = auth.user as Record<string, unknown>;
    const updatedBy = String(user.name || user.Name || user.username || user.Username || "LAND VIEW Admin");
    const [row] = await updateRows("website_content_settings", { id: "default" }, { content, updated_by: updatedBy });
    if (!row) return NextResponse.json({ success: false, error: "Website content record is missing." }, { status: 404 });
    return NextResponse.json({ success: true, data: normalizeWebsiteContent(row.content), meta: { updatedAt: row.updated_at, updatedBy: row.updated_by, backend: "cloudflare-d1" } }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "Could not save website content." }, { status: 502 });
  }
}
