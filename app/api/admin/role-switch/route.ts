import { NextResponse } from "next/server";

// Legacy impersonation is retired. Use ordinary role-verified sign-in instead.
export async function POST() {
  return NextResponse.json({ success: false, error: "Workspace switching is retired. Sign out and sign in using your own account." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
