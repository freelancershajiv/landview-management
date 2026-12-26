"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Analytics } from "@vercel/analytics/next";
import { track } from "@vercel/analytics";
import { deliverVisitorEvent } from "@/lib/visitor-analytics-delivery";
import styles from "./public-visitor-analytics.module.css";
import { publicHosts, safePath, type AnalyticsEvent } from "@/lib/visitor-analytics-shared";

const preferenceKey = "landview-analytics-detailed-consent-v3";
const previousPreferenceKey = "landview-analytics-preference-v2";
const preferenceEvent = "landview-analytics-preference-change";

function publicUrl(value: string) {
  try {
    const u = new URL(value, window.location.origin);
    if (u.protocol !== "https:" || !publicHosts.has(u.hostname)) return null;
    const path = safePath(u.pathname);
    if (!path) return null;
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
      if ((publicHosts.has(ref.hostname) && !publicUrl(ref.href)) || ref.hostname === "app.landview.com.bd") return false;
    }
    return true;
  } catch { return false; }
}
function trafficSource() {
  try {
    if (!document.referrer) return "direct";
    const h = new URL(document.referrer).hostname.toLowerCase();
    if (publicHosts.has(h)) return "internal";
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
async function record(event: AnalyticsEvent,pageId:string,path:string,model="",active=()=>true) {
  const canSend=()=>active()&&permitted()&&safePath(location.pathname)===path;
  const body=JSON.stringify({event,path,source:trafficSource(),pageId,consent:2,...(event==="page_view"?{model}:{})});
  const ok=await deliverVisitorEvent(()=>fetch("/api/public/visitor-analytics", {
    method:"POST",headers:{"content-type":"application/json"},
    body,credentials: "omit", keepalive: true, cache: "no-store", referrerPolicy: "same-origin"
  }),canSend,ms=>new Promise(resolve=>window.setTimeout(resolve,ms)));
  if(!ok&&canSend())console.warn("[visitor-analytics] Event delivery unavailable");
  return ok;
}
export default function PublicVisitorAnalytics() {
  const pathname = usePathname();
  const selection = useSyncExternalStore(subscribe, preference, () => "unavailable" as const);
  useEffect(() => {
    if (selection !== "allow" || !permitted()) return;
    const path=safePath(location.pathname)||"";
    if(!path)return;
    // One in-memory ID per page/consent lifetime. Replays are idempotent in D1.
    const pageId=crypto.randomUUID();
    let stopped=false;
    let connected=false;
    let starting:Promise<boolean>|null=null;
    const active=()=>!stopped;
    const sent = new Set<string>();
    const pending = new Set<AnalyticsEvent>();
    let flushing=false;
    function startPage(){
      if(connected)return Promise.resolve(true);
      if(starting)return starting;
      starting=modelHint().then(model=>record("page_view",pageId,path,model,active)).then(ok=>{
        connected=ok;
        return ok;
      }).finally(()=>{starting=null;});
      return starting;
    }
    async function flush(){
      if(flushing||stopped||!permitted())return;
      flushing=true;
      try{
        if(!await startPage()||stopped)return;
        for(const event of pending){
          if(stopped||!permitted())return;
          if(await record(event,pageId,path,"",active))pending.delete(event);
        }
      }finally{flushing=false;}
    }
    // Start immediately after consent; an online event can recover a lost connection.
    void flush();
    const recover=()=>{void flush();};
    function emit(name: string) {
      if (sent.has(name) || !permitted()) return;
      sent.add(name);
      const events: Record<string, AnalyticsEvent> = {"Contact phone click":"phone","Contact email click":"email","WhatsApp inquiry click":"whatsapp","Scrolled 50 percent":"scroll50","Scrolled 90 percent":"scroll90","Page open 30 seconds":"engaged30"};
      if(events[name]){pending.add(events[name]);void flush();}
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
    window.addEventListener("online",recover);
    document.addEventListener("click", click);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      stopped=true;
      pending.clear();
      window.removeEventListener("online",recover);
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
      <aside aria-label={bn ? "ওয়েবসাইট বিশ্লেষণ" : "Website analytics preferences"} className={styles.notice}>
        <h2 className={styles.title}>{bn ? "ওয়েবসাইট বিশ্লেষণ" : "Website analytics"}</h2>
        <p>{bn ? "আপনার অনুমতিতে আমরা ওয়েবসাইটের ব্যবহার ও ভিজিটের তথ্য বিশ্লেষণ করি। অনুমতি ঐচ্ছিক এবং যেকোনো সময় পরিবর্তনযোগ্য।" : "Allow optional analytics to help us understand how our public website is used. Your choice does not affect access to the website."}</p>
        <details className={styles.details}>
          <summary>{bn ? "কী তথ্য সংগ্রহ করা হয়?" : "What is collected?"}</summary>
          <p>{bn ? "LAND VIEW ও Vercel পৃষ্ঠা, ভিজিটের সময়, আনুমানিক দেশ/অঞ্চল/শহর, আংশিক আইপি, ডিভাইসের ধরন ও মডেল (যদি পাওয়া যায়), ব্রাউজার, অপারেটিং সিস্টেম, ট্রাফিক উৎস, স্ক্রল ও যোগাযোগ ক্লিক বিশ্লেষণ করে। বিস্তারিত রেকর্ড ৩০ দিন এবং সমষ্টিগত হিসাব ৯০ দিন রাখা হয়। সম্পূর্ণ আইপি, GPS, MAC, স্থায়ী পরিচয়, ব্যক্তিগত পোর্টাল বা ফর্মের তথ্য সংগ্রহ করা হয় না।" : "LAND VIEW and Vercel measure public page visits, visit time, approximate country/region/city, masked IP, device category/model (where exposed), browser, operating system, source, scroll and contact clicks. LAND VIEW keeps detailed records for 30 days and aggregates for 90. No full IP, GPS, MAC, persistent visitor ID, private portal activity or form values are stored."} <a href="https://vercel.com/docs/analytics/privacy-policy" target="_blank" rel="noreferrer noopener">{bn ? "গোপনীয়তা" : "Analytics privacy"}</a></p>
        </details>
        <div className={styles.actions}>
          <button type="button" onClick={() => choose("deny")}>{bn ? "অনুমতি নয়" : "Decline"}</button>
          <button type="button" onClick={() => choose("allow")}>{bn ? "অনুমতি দিন" : "Allow analytics"}</button>
        </div>
      </aside>
    ) : <div style={{ textAlign: "center", padding: "0.5rem", fontSize: "0.75rem" }}><button type="button" onClick={() => choose("ask")}>{bn ? "বিশ্লেষণ পছন্দ পরিবর্তন" : "Change analytics preference"}</button></div>}
  </>;
}
