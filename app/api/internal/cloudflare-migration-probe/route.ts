import { NextResponse } from "next/server";
import { cloudflareStagingGateway } from "@/lib/cloudflare-staging-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.VERCEL_ENV !== "preview" || process.env.LANDVIEW_CLOUDFLARE_PROBE !== "true") {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const data = await cloudflareStagingGateway("health");
    const ok = data?.backend === "cloudflare-d1" && data?.staging === true &&
      data?.readOnly === true && data?.databaseConnected === true && data?.coreCountsMatch === true;
    return NextResponse.json({ ok, migrationProbe: true }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, migrationProbe: true }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
