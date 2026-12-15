"use client";

import { useEffect, useState } from "react";
import { Analytics } from "@vercel/analytics/next";
import { track } from "@vercel/analytics";
import { publicServices } from "@/lib/public-services";

// Deliberately allow only known public marketing routes, never ERP or verification.
const hosts = new Set(["landview.com.bd", "www.landview.com.bd"]);
const paths = new Set(["/", "/services", "/projects", "/projects/map", "/team", "/contact", "/accreditations", "/feni", "/case-studies", "/guides/building-design-feni", ...publicServices.map(s => "/services/" + s.slug)]);
function publicUrl(value: string) {
  try {
    const u = new URL(value, window.location.origin);
    if (u.protocol !== "https:" || !hosts.has(u.hostname)) return null;
    const path = u.pathname.replace(/\/$/, "") || "/";
    const base = path === "/bn" ? "/" : path.startsWith("/bn/") ? path.slice(3) : path;
    if (!paths.has(base)) return null;
    return u.origin + path; // Strip search, fragment and any user-supplied identifiers.
  } catch { return null; }
}
function permitted() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return !nav.globalPrivacyControl && nav.doNotTrack !== "1" && Boolean(publicUrl(location.href));
}

export default function PublicVisitorAnalytics() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!hosts.has(location.hostname) || !permitted()) return;
    setEnabled(true);
    function click(e: MouseEvent) {
      if (!permitted() || !(e.target instanceof Element)) return;
      const link = e.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = link.getAttribute("href") || "";
      let event = "";
      if (/^tel:/i.test(href)) event = "Contact phone click";
      else if (/^mailto:/i.test(href)) event = "Contact email click";
      else {
        try {
          const url = new URL(href, location.origin);
          if (url.protocol === "https:" && ["wa.me", "api.whatsapp.com", "web.whatsapp.com"].includes(url.hostname)) event = "WhatsApp inquiry click";
        } catch { return; }
      }
      // Fixed event names only; no destination, form values, or message text.
      if (event) track(event);
    }
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, []);
  if (!enabled) return null;
  return <Analytics beforeSend={event => {
    if (!permitted()) return null;
    const url = publicUrl(event.url);
    if (!url) return null;
    // Same-site referrals from a private route must never be reported.
    if (document.referrer) {
      try {
        const ref = new URL(document.referrer);
        if ((hosts.has(ref.hostname) && !publicUrl(ref.href)) || ref.hostname === "app.landview.com.bd") return null;
      } catch { return null; }
    }
    return { ...event, url };
  }} />;
}
