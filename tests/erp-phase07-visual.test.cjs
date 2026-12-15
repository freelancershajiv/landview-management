const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("Phase 07 navigation has nine groups while retaining all supported destinations and access rules",()=>{
 const s=read("components/management-shell-v5.tsx"),nav=s.slice(s.indexOf("const SIDEBAR:"),s.indexOf("const ALL_NAV_ITEMS"));
 assert.equal((nav.match(/kind: "(?:link|group)"/g)||[]).length,9);
 const links=[...nav.matchAll(/href: "([^"]+)"/g)].map(m=>m[1]);
 assert.equal(links.length,new Set(links).size);
 for(const p of ["/admin","/admin/projects","/projectmanagement","/admin/estimate","/admin/billing","/admin/accounts","/admin/proposals","/admin/certificates","/admin/employees","/admin/site-visits","/admin/website-leads","/admin/access","/admin/security","/admin/audit-log","/admin/whatsapp"])assert.ok(links.includes(p),p);
 assert.doesNotMatch(nav,/\/admin\/(?:workflow|project-operations)/);
 assert.match(nav,/href: "\/admin\/audit-log", label: "Audit Log", icon: "≣", adminOnly: true/);
 assert.match(s,/if \(item.adminOnly\) return isAdmin/);
 assert.match(s,/routeAllowed/);
 assert.doesNotMatch(s,/navStyles|dangerouslySetInnerHTML/);
});
test("Screen-only shared theme owns navigation focus and WhatsApp uses semantic states",()=>{
 const theme=read("app/private-theme.css"),wa=read("components/whatsapp-erp.css");
 assert.match(theme,/Phase 07: shared Admin navigation/);
 assert.match(theme,/\.portal-admin :is\(\.lv-nav-direct,\.lv-nav-group-button,\.lv-nav-children>a\):focus-visible/);
 assert.doesNotMatch(theme,/@media print|@page/);
 assert.match(wa,/\.we-side a\.we-active\{background:var\(--lv-brand-primary\);color:#fff/);
 assert.match(wa,/\.we-state\.we-failed,\.we-state\.we-paused\{background:var\(--lv-danger-solid\);color:#fff/);
 assert.match(wa,/min-height:var\(--lv-ui-touch-height,44px\)/);
 assert.match(wa,/font-size:16px/);
 assert.doesNotMatch(wa,/#[bB]62732|#16835c|#fff0d1/);
 assert.doesNotMatch(wa,/@media print|@page/);
});
