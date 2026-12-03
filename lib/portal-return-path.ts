type Portal = "admin" | "employee" | "client";
const roots = ["/admin", "/employee", "/client", "/account", "/projectmanagement"];
const within = (path: string, root: string) => path === root || path.startsWith(root + "/");

/** Accept only a local, protected workspace URL. Never redirect to an external origin. */
export function safePortalReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const target = new URL(value, "https://app.landview.com.bd");
    if (target.origin !== "https://app.landview.com.bd" || /%(?:2f|5c)/i.test(target.pathname)) return null;
    if (!roots.some(root => within(target.pathname, root))) return null;
    return target.pathname + target.search + target.hash;
  } catch { return null; }
}

export function portalDestination(portal: Portal, requested: string | null | undefined): string {
  const fallback = "/" + portal;
  const safe = safePortalReturnPath(requested);
  if (!safe) return fallback;
  const path = new URL(safe, "https://app.landview.com.bd").pathname;
  const allowed = portal === "admin" ? ["/admin", "/account", "/projectmanagement"]
    : portal === "employee" ? ["/employee", "/account"] : ["/client", "/projectmanagement"];
  return allowed.some(root => within(path, root)) ? safe : fallback;
}
