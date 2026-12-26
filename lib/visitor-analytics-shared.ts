import { publicServices } from "@/lib/public-services";
export const publicHosts = new Set(["landview.com.bd", "www.landview.com.bd"]);
const publicPaths = new Set(["/", "/services", "/projects", "/projects/map", "/team", "/contact", "/accreditations", "/feni", "/case-studies", "/guides", "/guides/budget-planner", "/guides/building-design-feni",
 "/guides/earthquake-resistant-building-design", "/guides/footing-vs-pile-foundation", "/guides/soil-testing-before-building",
 "/guides/construction-quality-checklist", "/guides/residential-building-planning", "/guides/building-construction-budget", ...publicServices.map(s => "/services/" + s.slug)]);
export const eventNames = ["page_view", "phone", "email", "whatsapp", "scroll50", "scroll90", "engaged30"] as const;
export type AnalyticsEvent = typeof eventNames[number];
export const sourceNames = ["direct", "google", "facebook", "instagram", "bing", "youtube", "other", "internal"] as const;
export function safePath(value: unknown) {
 if(typeof value !== "string" || value.length > 180 || !value.startsWith("/") || /[?#]/.test(value)) return null;
 const path = value.replace(/\/$/, "") || "/";
 const base = path === "/bn" ? "/" : path.startsWith("/bn/") ? path.slice(3) : path;
 return publicPaths.has(base) ? path : null;
}
