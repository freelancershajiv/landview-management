"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Analytics } from "@vercel/analytics/next";
import { track } from "@vercel/analytics";
import { publicServices } from "@/lib/public-services";

const hosts = new Set(["landview.com.bd", "www.landview.com.bd"]);
const paths = new Set(["/", "/services", "/projects", "/projects/map", "/team", "/contact", "/accreditations", "/feni", "/case-studies", "/guides/building-design-feni", ...publicServices.map(s => "/services/" + s.slug)]);
const preferenceKey = "landview-analytics-preference-v1";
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
    return value === "allow" || value === "deny" ? value : "ask";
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
export default function PublicVisitorAnalytics() {
  const pathname = usePathname();
  const selection = useSyncExternalStore(subscribe, preference, () => "unavailable" as const);
  useEffect(() => {
    if (selection !== "allow" || !permitted()) return;
    const sent = new Set<string>();
    function emit(name: string) {
      if (sent.has(name) || !permitted()) return;
      sent.add(name);
      track(name);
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
    const engagement = window.setTimeout(() => {
      if (document.visibilityState === "visible") emit("Page open 30 seconds");
    }, 30000);
    document.addEventListener("click", click);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      document.removeEventListener("click", click);
      window.removeEventListener("scroll", scroll);
      window.clearTimeout(engagement);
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
        <p>{bn ? "ওয়েবসাইট উন্নত করতে আমরা Vercel-এর মাধ্যমে পৃষ্ঠা পরিদর্শন, আনুমানিক অঞ্চল, ডিভাইসের ধরন, স্ক্রল এবং যোগাযোগের বাটনে ক্লিকের পরিসংখ্যান সংগ্রহ করতে পারি। ফর্মের তথ্য বা ব্যক্তিগত পোর্টালের কার্যকলাপ সংগ্রহ করা হয় না। আপনার অনুমতি ঐচ্ছিক।" : "With your permission, LAND VIEW uses Vercel Analytics to measure public page visits, approximate region, device type, scroll depth and contact clicks. We do not record form entries or private portal activity. Analytics is optional."} <a href="https://vercel.com/docs/analytics/privacy-policy" target="_blank" rel="noreferrer noopener">{bn ? "গোপনীয়তা" : "Analytics privacy"}</a></p>
        <button type="button" onClick={() => choose("allow")} style={{ margin: "0.5rem", padding: "0.5rem 1rem" }}>{bn ? "অনুমতি দিন" : "Allow analytics"}</button>
        <button type="button" onClick={() => choose("deny")} style={{ margin: "0.5rem", padding: "0.5rem 1rem" }}>{bn ? "অনুমতি নয়" : "Decline"}</button>
      </aside>
    ) : <div style={{ textAlign: "center", padding: "0.5rem", fontSize: "0.75rem" }}><button type="button" onClick={() => choose("ask")}>{bn ? "বিশ্লেষণ পছন্দ পরিবর্তন" : "Change analytics preference"}</button></div>}
  </>;
}
