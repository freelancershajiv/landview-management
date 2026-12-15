const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");const src=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
test("WhatsApp ERP has eleven dedicated sections and retains old Operations URL",()=>{const s=src("components/whatsapp-dashboard.tsx");for(const id of ["overview","accounts","delivery","inbox","groups","rules","templates","reports","logs","diagnostics","settings"])assert.ok(s.includes('["'+id+'",'));assert.match(src("app/admin/whatsapp/operations/page.tsx"),/redirect\("\/admin\/whatsapp\/delivery"\)/);});
test("WhatsApp ERP dashboard uses only authenticated read commands",()=>{const s=src("components/whatsapp-dashboard.tsx");assert.match(s,/fetch\("\/api\/d1"/);assert.doesNotMatch(s,/erpRetry|erpPause|erpGroupToggle|erpAccount|\/employee\/reset|\/admin\/reset|supabase\.co/);assert.match(src("app/api/d1/route.ts"),/user.role!=="admin"\|\|!user.edit/);const api=src("lib/d1-notifications.ts");assert.match(api,/if\(\["erpOverview","erpList","erpGroups","erpAudit","erpDetail"\]\.includes\(action\)\)return request/);assert.match(src("cloudflare/production/notify.mjs"),/Delivery controls are locked in this workspace/);});
test("ERP theme inherits private palette",()=>{const s=src("components/whatsapp-erp.css");for(const v of ["--lv-surface-panel","--lv-surface-muted","--lv-text-primary","--lv-text-muted","--lv-border-default"])assert.ok(s.includes(v));assert.match(s,/@media\(max-width:800px\)/);});

test("Admin WhatsApp pages reach the ERP instead of the legacy billing notification panel",async()=>{
  const layout=src("app/admin/layout.tsx"),wrapper=src("components/management-billing.tsx");
  assert.match(layout,/<ManagementBilling>\{children\}<\/ManagementBilling>/);
  assert.match(wrapper,/if\(!tool\)return <>\{children\}<\/>/);
  assert.doesNotMatch(wrapper.split("\n").filter(l=>!l.trim().startsWith("//")).join("\n"),/whatsapp/i, "The billing selector must not capture any WhatsApp path");
  assert.match(src("app/admin/whatsapp/page.tsx"),/<WhatsAppDashboard view="overview"\/>/);
  assert.match(src("app/admin/whatsapp/\x5bsection\x5d/page.tsx"),/<WhatsAppDashboard key=\{view\} view=\{view\}\/>/);
  const {managementRoute}=await import("../lib/management-routing.mjs");
  for(const route of ["","/accounts","/delivery","/inbox","/groups","/rules","/templates","/reports","/logs","/diagnostics","/settings","/routing","/operations"]){
    assert.equal(managementRoute("/admin/whatsapp"+route,"GET",true),"page");
  }
});
