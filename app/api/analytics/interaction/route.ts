import {NextResponse} from "next/server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
// Retired endpoint: do not parse visitor data, persist logs or call the database.
export async function POST(){return NextResponse.json({success:true,trackingDisabled:true},{headers:{"Cache-Control":"no-store"}});}
