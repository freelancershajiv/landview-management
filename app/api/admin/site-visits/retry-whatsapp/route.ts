import { NextRequest, NextResponse } from "next/server";
import { requireLocalSession, roleOf } from "@/lib/local-session";
import { getSiteVisitMediaUrl, selectRows, updateRows } from "@/lib/supabase-data";
import { isR2FileId, readSiteVisitMediaFromR2 } from "@/lib/cloudflare-r2";
import { publishSiteVisitToWhatsApp, queueClientSiteVisitUpdate } from "@/lib/whatsapp-site-visits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
type Row = Record<string, any>;
type Photo = { kind: "visit" | "problem"; mimeType: string; base64: string };
const eligible = new Set(["failed", "skipped"]);
const claimReason = "Admin WhatsApp retry in progress.";
const clean = (value: unknown) => String(value ?? "").trim();
function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
function fail(error: string, status: number) { return reply({ success: false, error }, status); }
function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production" || request.headers.get("sec-fetch-site") === "same-origin";
  try { return new URL(origin).host === request.nextUrl.host; } catch { return false; }
}
function photo(kind: Photo["kind"], mimeType: string, bytes: Buffer): Photo {
  const mime = mimeType.toLowerCase().split(";")[0].trim();
  if (!["image/jpeg","image/png","image/webp"].includes(mime) || !bytes.length || bytes.length > 4*1024*1024) {
    throw new Error("Stored Site Visit photo is invalid or exceeds 4 MB. Nothing was sent.");
  }
  return { kind, mimeType: mime, base64: bytes.toString("base64") };
}
async function readPhoto(kind: Photo["kind"], fileId: string, path: string): Promise<Photo> {
  if (fileId && isR2FileId(fileId)) {
    const media = await readSiteVisitMediaFromR2(fileId);
    return photo(kind, media.contentType, Buffer.from(media.bytes));
  }
  if (fileId) {
    const url = clean(process.env.LAND_VIEW_API_URL);
    const secret = clean(process.env.LAND_VIEW_PROXY_SECRET);
    if (!url || !secret) throw new Error("Google Drive photo backend is not configured.");
    const response = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ action: "getSiteVisitMedia", proxySecret: secret, fileId }),
      signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success || !result?.data?.base64) throw new Error("Could not retrieve original Google Drive photo.");
    return photo(kind, clean(result.data.mimeType) || "image/jpeg", Buffer.from(result.data.base64, "base64"));
  }
  const signed = await getSiteVisitMediaUrl(path, 900);
  const response = await fetch(signed.url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error("Could not retrieve original stored photo.");
  return photo(kind, response.headers.get("content-type") || "image/jpeg", Buffer.from(await response.arrayBuffer()));
}
async function originalPhotos(visit: Row) {
  const items = Array.isArray(visit.media_items) ? visit.media_items : [];
  if (items.length > 2) throw new Error("This visit contains more than two photos. Review its attachments before retrying; no partial notification was sent.");
  if (items.length) return Promise.all(items.map((item: Row) => {
    const kind = item.kind === "problem" ? "problem" : "visit";
    const fileId = clean(item.fileId);
    const path = clean(item.path);
    if (!fileId && !path) throw new Error("A recorded attachment is unavailable. Nothing was sent.");
    return readPhoto(kind, fileId, path);
  }));
  const media: Promise<Photo>[] = [];
  for (const kind of ["visit", "problem"] as const) {
    const fileId = clean(visit[kind + "_photo_drive_file_id"]);
    const path = clean(visit[kind + "_photo_path"]);
    if (fileId || path) media.push(readPhoto(kind, fileId, path));
    else if (visit[kind + "_photo_drive_url"]) throw new Error("A recorded photo has no retrievable storage reference. Nothing was sent.");
  }
  return Promise.all(media);
}
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Invalid request origin.", 403);
  let claimed: Row | undefined;
  try {
    const user = await requireLocalSession(request);
    if (!user) return fail("Session expired.", 401);
    if (roleOf(user) !== "admin") return fail("Only Admin can retry Site Visit WhatsApp delivery.", 403);
    const body = await request.json().catch(() => ({}));
    const destination = clean(body.destination || "both");
    if (!["group", "client", "both"].includes(destination)) return fail("Invalid retry destination.", 400);
    const visitId = clean(body.visitId).slice(0, 120);
    if (!visitId) return fail("Site Visit ID is required.", 400);
    const [visit] = await selectRows("site_visits", { filters: { visit_code: visitId }, limit: 1 });
    if (!visit) return fail("Site Visit not found.", 404);
    const groupSent = Boolean(visit.whatsapp_sent_at || visit.whatsapp_message_id || visit.whatsapp_publish_status === "sent");
    const retryGroup = destination !== "client" && !groupSent && eligible.has(clean(visit.whatsapp_publish_status));
    if (destination === "group" && !retryGroup) return fail("Group has already been sent or has no confirmed failure.", 409);
    if (destination === "both" && !groupSent && !retryGroup) return fail("Group delivery is unverified. Review it before retrying.", 409);
    const lastAttempt = Date.parse(clean(visit.whatsapp_last_attempt_at));
    if (retryGroup && visit.whatsapp_publish_reason === claimReason && Date.now() - lastAttempt < 360_000) {
      return fail("A WhatsApp retry is already running for this visit.", 409);
    }
    const [[employee], [project]] = await Promise.all([
      selectRows("employees", { filters: { id: visit.employee_id }, limit: 1 }),
      selectRows("projects", { filters: { id: visit.project_id }, limit: 1 }),
    ]);
    const employeeCode = clean(employee?.employee_code).toUpperCase();
    if (!project?.project_code || (retryGroup && !employeeCode)) return fail("The original employee or project is missing. No alternative sender will be used.", 409);
    if (retryGroup) {
    const now = new Date().toISOString();
    const rows = await updateRows("site_visits", { id: visit.id, updated_at: visit.updated_at, whatsapp_publish_status: visit.whatsapp_publish_status }, {
      whatsapp_publish_reason: claimReason, whatsapp_last_attempt_at: now, updated_at: now,
    });
    if (!rows.length) return fail("Visit changed while preparing retry. Refresh and try again.", 409);
    claimed = rows[0];
    }
    const media = await originalPhotos(visit);
    const payload = {
      visitId, projectId: project.project_code, projectName: project.project_name || project.client_name_snapshot,
      projectLocation: project.location, employeeId: employeeCode, senderEmployeeId: employeeCode,
      employeeName: employee?.name || visit.visited_by, visitDate: visit.visit_date,
      purpose: visit.visit_purpose || visit.purpose, problemDetails: visit.observations || "",
      actionRequired: visit.action_required, notes: visit.notes,
      locationLatitude: visit.location_latitude, locationLongitude: visit.location_longitude,
      locationAccuracyM: visit.location_accuracy_m, locationDistanceM: visit.location_distance_m,
      locationVerificationStatus: visit.location_verification_status,
      mediaItems: media,
    };
    if (!retryGroup) {
      const client = await queueClientSiteVisitUpdate(payload, { retryFailed: true });
      return reply({ success: client.status === "sent" || client.status === "queued", data: { status: groupSent ? "sent" : visit.whatsapp_publish_status, client, senderEmployeeId: employeeCode }, error: client.reason }, client.status === "sent" || client.status === "queued" ? 200 : 409);
    }
    const result = await publishSiteVisitToWhatsApp(payload, { groupOnly: destination === "group", retryClient: true });
    return reply({ success: true, data: { ...result, senderEmployeeId: employeeCode } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "WhatsApp retry failed.";
    if (claimed) {
      await updateRows("site_visits", { id: claimed.id, updated_at: claimed.updated_at }, {
        whatsapp_publish_reason: message.slice(0, 1000),
        whatsapp_attempt_count: Number(claimed.whatsapp_attempt_count || 0) + 1,
        updated_at: new Date().toISOString(),
      }).catch(() => null);
    }
    return fail(message, 500);
  }
}
