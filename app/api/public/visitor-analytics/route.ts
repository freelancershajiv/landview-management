import { NextRequest, NextResponse } from "next/server";
import { eventNames, publicHosts, safePath, sourceNames } from "@/lib/visitor-analytics-shared";
import { deviceInfo, maskVisitorIp, safeGeo } from "@/lib/visitor-analytics-metadata";
import { visitorAnalytics, VisitorAnalyticsError } from "@/lib/visitor-analytics-server";
export const runtime = "nodejs";
const reply=(status:number)=>new NextResponse(null,{status,headers:{"cache-control":"no-store"}});
export async function POST(request:NextRequest){
 const origin=request.headers.get("origin");
 // Vercel/Next may normalize nextUrl to the function host; validate the actual public Host.
 const host=(request.headers.get("host")||request.nextUrl.hostname).toLowerCase();
 const fetchSite=request.headers.get("sec-fetch-site");
 if(!publicHosts.has(host)||origin!=="https://"+host||(fetchSite!==null&&fetchSite!=="same-origin"))return reply(403);
 if(request.headers.get("sec-gpc")==="1"||request.headers.get("dnt")==="1")return reply(204);
 if(!request.headers.get("content-type")?.startsWith("application/json"))return reply(415);
 try{
 const raw=await request.text();if(raw.length>1024)return reply(413);
 let b;try{b=JSON.parse(raw);}catch{return reply(400);}
 if(!b||typeof b!=="object"||Array.isArray(b))return reply(400);
 const path=safePath(b.path);
 if(!path||!eventNames.some(e=>e===b.event)||!sourceNames.some(s=>s===b.source))return reply(400);
 const referer=request.headers.get("referer");
 if(!referer)return reply(403);
 let ref:URL;try{ref=new URL(referer);}catch{return reply(403);}
 if(ref.origin!==origin||safePath(ref.pathname)!==path)return reply(403);
 const ua=request.headers.get("user-agent")||"";
 if(/bot|crawler|spider|headless/i.test(ua))return reply(204);
 const details=deviceInfo(ua,b.model);
 const {device}=details;
 const cc=(request.headers.get("x-vercel-ip-country")||"ZZ").toUpperCase();
 const country=/^[A-Z]{2}$/.test(cc)?cc:"ZZ";
 // The previous consent version authorizes aggregate events only.
 if(b.consent===2){
  if(typeof b.pageId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.pageId))return reply(400);
  // Vercel-derived request metadata only; never forward full IP, raw UA, URL queries or form values.
  await visitorAnalytics("record",{path,event:b.event,source:b.source,device,country,version:2,pageId:b.pageId,
   ...(b.event==="page_view"?{region:safeGeo(request.headers.get("x-vercel-ip-country-region")),city:safeGeo(request.headers.get("x-vercel-ip-city")),
    maskedIp:maskVisitorIp(request.headers.get("x-vercel-forwarded-for")),model:details.deviceModel,browser:details.browser,browserVersion:details.browserVersion,os:details.os}:{}),
  });
 }else await visitorAnalytics("record",{path,event:b.event,source:b.source,device,country});
 return reply(204);
 }catch(error){
  console.warn("[visitor-analytics] Event delivery failed",error instanceof VisitorAnalyticsError?error.code:"unexpected-error");
  return reply(503);
 }
}
