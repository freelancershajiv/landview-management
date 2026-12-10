import { NextResponse } from "next/server";
import { renderDocumentDesignPreview } from "@/lib/document-design-preview";

// Design gallery is synthetic, read-only, and does not query customer data.
export const dynamic = "force-static";
export function GET() {
  return new NextResponse(renderDocumentDesignPreview(), { headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow, noarchive", "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" } });
}
