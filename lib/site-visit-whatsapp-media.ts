import { getSiteVisitMediaUrl } from "@/lib/supabase-data";
import { isR2FileId, readSiteVisitMediaFromR2 } from "@/lib/cloudflare-r2";
type Row = Record<string, any>;
type Photo = { kind: "visit" | "problem"; mimeType: string; base64: string };
const clean = (value: unknown) => String(value ?? "").trim();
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
export async function originalPhotos(visit: Row) {
  const items = Array.isArray(visit.media_items) ? [...visit.media_items].sort((a,b)=>Number(a.sortOrder ?? a.sort_order ?? 0)-Number(b.sortOrder ?? b.sort_order ?? 0)) : [];
  if (items.length > 8) throw new Error("This visit contains more than eight photos. Review its attachments before retrying; no partial notification was sent.");
  if (items.length) return Promise.all(items.map((item: Row) => {
    const kind = item.kind === "problem" ? "problem" : "visit";
    const fileId = clean(item.fileId || item.file_id);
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
