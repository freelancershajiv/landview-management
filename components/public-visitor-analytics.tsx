"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Analytics } from "@vercel/analytics/next";
import { track } from "@vercel/analytics";
import { publicServices } from "@/lib/public-services";
import { safePath, type AnalyticsEvent } from "@/lib/visitor-analytics-shared";

const hosts = new Set(["landview.com.bd", "www.landview.com.bd"]);
const paths = new Set(["/", "/services", "/projects", "/projects/map", "/team", "/contact", "/accreditations", "/feni", "/case-studies", "/guides/building-design-feni", ...publicServices.map(s => "/services/" + s.slug)]);
const preferenceKey = "landview-analytics-detailed-consent-v3";
const previousPreferenceKey = "landview-analytics-preference-v2";
const preferenceEvent = "landview-analytics-preference-change";

function publicUrl(value: string) {
  try {
    const u = new URL(value, window.location.origin);
    if (u.protocol !== "https:" || !hosts.has(u.hostname)) return null;
    const path = u.pathname.replace(/\/$/, "") || "/";
    const base = path === "/bn" ? "/" : path.startsWith("/bn/") ? path.slice(3) : path;
    if (!paths.has(base)) return null;
    return u.origin + path;
  } catch { return null; }
}
function preference(): "unavailable" | "ask" | "allow" | "deny" {
  if (typeof window === "undefined" || !publicUrl(location.href)) return "unavailable";
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.globalPrivacyControl || nav.doNotTrack === "1") return "unavailable";
  try {
    const value = localStorage.getItem(preferenceKey);
    return value === "allow" || value === "deny" ? value : localStorage.getItem(previousPreferenceKey)==="deny" ? "deny" : "ask";
  } catch { return "unavailable"; }
}
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(preferenceEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(preferenceEvent, callback);
  };
}
function choose(value: "allow" | "deny" | "ask") {
  try {
    localStorage.removeItem(previousPreferenceKey);
    if (value === "ask") localStorage.removeItem(preferenceKey);
    else localStorage.setItem(preferenceKey, value);
    window.dispatchEvent(new Event(preferenceEvent));
  } catch { /* analytics remains disabled when storage is unavailable */ }
}
function permitted() {
  if (preference() !== "allow") return false;
  try {
    if (document.referrer) {
      const ref = new URL(document.referrer);
      if ((hosts.has(ref.hostname) && !publicUrl(ref.href)) || ref.hostname === "app.landview.com.bd") return false;
    }
    return true;
  } catch { return false; }
}
function trafficSource() {
  try {
    if (!document.referrer) return "direct";
    const h = new URL(document.referrer).hostname.toLowerCase();
    if (hosts.has(h)) return "internal";
    if (/(^|\.)google\.(com|com\.bd|co\.uk)$/.test(h)) return "google";
    if (/(^|\.)facebook\.com$/.test(h)) return "facebook";
    if (/(^|\.)instagram\.com$/.test(h)) return "instagram";
    if (/(^|\.)bing\.com$/.test(h)) return "bing";
    if (/(^|\.)youtube\.com$/.test(h)) return "youtube";
    return "other";
  } catch { return "other"; }
}
async function modelHint():Promise<string> {
  // Ask for the single model hint only after explicit detailed consent; no fingerprint or persistent ID.
  const nav=navigator as Navigator & {userAgentData?:{getHighEntropyValues?:(hints:string[])=>Promise<{model?:string}>}};
  if(!permitted()||!nav.userAgentData?.getHighEntropyValues)return "";
  try {
    return (await Promise.race([nav.userAgentData.getHighEntropyValues(["model"]),new Promise<{model?:string}>(resolve=>window.setTimeout(()=>resolve({}),750))])).model?.slice(0,60)||"";
  } catch { return ""; }
}
async function record(event: AnalyticsEvent,pageId:string,path:string,model="") {
  if (!permitted()||safePath(location.pathname)!==path) return;
  try {
    const response=await fetch("/api/public/visitor-analytics", {
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({event,path,source:trafficSource(),pageId,consent:2,...(event==="page_view"?{model}:{})}),
      credentials: "omit", keepalive: true, cache: "no-store", referrerPolicy: "same-origin"
    });
    if(!response.ok)console.warn("[visitor-analytics] Event delivery failed",response.status);
  }catch{console.warn("[visitor-analytics] Event delivery unavailable");}
}
export default function PublicVisitorAnalytics() {
  const pathname = usePathname();
  const selection = useSyncExternalStore(subscribe, preference, () => "unavailable" as const);
  useEffect(() => {
    if (selection !== "allow" || !permitted()) return;
    const path=safePath(location.pathname)||"";
    if(!path)return;
    const pageId=crypto.randomUUID();
    let stopped=false;
    const sent = new Set<string>();
    const start=modelHint().then(model=>{if(!stopped)return record("page_view",pageId,path,model);});
    function emit(name: string) {
      if (sent.has(name) || !permitted()) return;
      sent.add(name);
      const events: Record<string, AnalyticsEvent> = {"Contact phone click":"phone","Contact email click":"email","WhatsApp inquiry click":"whatsapp","Scrolled 50 percent":"scroll50","Scrolled 90 percent":"scroll90","Page open 30 seconds":"engaged30"};
      if (events[name]) void start.then(()=>{if(!stopped)return record(events[name],pageId,path);});
      try { track(name); } catch { /* independent Vercel analytics must not block first-party recording */ }
    }
    function click(e: MouseEvent) {
      if (!permitted() || !(e.target instanceof Element)) return;
      const link = e.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = link.getAttribute("href") || "";
      if (/^tel:/i.test(href)) emit("Contact phone click");
      else if (/^mailto:/i.test(href)) emit("Contact email click");
      else {
        try {
          const url = new URL(href, location.origin);
          if (url.protocol === "https:" && ["wa.me", "api.whatsapp.com", "web.whatsapp.com"].includes(url.hostname)) emit("WhatsApp inquiry click");
        } catch { return; }
      }
    }
    function scroll() {
      const total = document.documentElement.scrollHeight - innerHeight;
      if (total <= 0 || document.visibilityState !== "visible") return;
      const depth = scrollY / total;
      if (depth >= 0.5) emit("Scrolled 50 percent");
      if (depth >= 0.9) emit("Scrolled 90 percent");
    }
    let visibleMs=0,lastTick=performance.now();
    const engagement = window.setInterval(() => {
      const now=performance.now();
      if(document.visibilityState==="visible")visibleMs+=Math.min(now-lastTick,1000);
      lastTick=now;
      if(visibleMs>=30000){emit("Page open 30 seconds");window.clearInterval(engagement);}
    },1000);
    document.addEventListener("click", click);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      stopped=true;
      document.removeEventListener("click", click);
      window.removeEventListener("scroll", scroll);
      window.clearInterval(engagement);
    };
  }, [selection, pathname]);

  if (selection === "unavailable") return null;
  const bn = pathname === "/bn" || pathname.startsWith("/bn/");
  return <>
    {selection === "allow" && <Analytics beforeSend={event => {
      if (!permitted()) return null;
      const url = publicUrl(event.url);
      return url ? { ...event, url } : null;
    }} />}
    {selection === "ask" ? (
      <aside aria-label={bn ? "ওয়েবসাইট বিশ্লেষণ" : "Website analytics preferences"} style={{ padding: "1rem", borderTop: "1px solid currentColor", textAlign: "center", fontSize: "0.875rem" }}>
        <p>{bn ? "আপনার অনুমতিতে LAND VIEW ও Vercel ওয়েবসাইটের পৃষ্ঠা, ভিজিটের সময়, আনুমানিক দেশ/অঞ্চল/শহর, আংশিক আইপি, ডিভাইসের ধরন ও মডেল (যদি পাওয়া যায়), ব্রাউজার, অপারেটিং সিস্টেম, ট্রাফিক উৎস ও স্ক্রল/যোগাযোগ ক্লিকের তথ্য বিশ্লেষণ করে। বিস্তারিত রেকর্ড ৩০ দিন রাখা হয়। সম্পূর্ণ আইপি, GPS, MAC, ব্যক্তিগত পোর্টাল বা ফর্মের তথ্য সংগ্রহ করা হয় না। অনুমতি ঐচ্ছিক এবং পরিবর্তনযোগ্য।" : "With your permission, LAND VIEW and Vercel measure public page visits. LAND VIEW stores visit time, approximate country/region/city, masked IP, device category/model (when exposed), browser, operating system, source, scroll and contact clicks. Detailed records are deleted after 30 days; aggregate counts after 90. No full IP, GPS, MAC, persistent visitor ID, form contents or private portal activity is stored. Analytics is optional and you can change your choice."} <a href="https://vercel.com/docs/analytics/privacy-policy" target="_blank" rel="noreferrer noopener">{bn ? "গোপনীয়তা" : "Analytics privacy"}</a></p>
        <button type="button" onClick={() => choose("allow")} style={{ margin: "0.5rem", padding: "0.5rem 1rem" }}>{bn ? "অনুমতি দিন" : "Allow analytics"}</button>
        <button type="button" onClick={() => choose("deny")} style={{ margin: "0.5rem", padding: "0.5rem 1rem" }}>{bn ? "অনুমতি নয়" : "Decline"}</button>
      </aside>
    ) : <div style={{ textAlign: "center", padding: "0.5rem", fontSize: "0.75rem" }}><button type="button" onClick={() => choose("ask")}>{bn ? "বিশ্লেষণ পছন্দ পরিবর্তন" : "Change analytics preference"}</button></div>}
  </>;
}
