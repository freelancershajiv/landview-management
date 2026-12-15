const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("executive UI uses scoped D1 records and never imports preview data or switches roles",()=>{
 const ui=read("components/executive-role-workspace.tsx"),ws=read("app/billing/workspace.tsx");
 assert.ok(ws.includes('if(!embedded&&(user.role==="client"||(user.role==="employee"&&Array.isArray(data.assigned))))'));
 assert.match(ws,/certificates=\{<IssuedCertificates/);
 assert.match(ui,/data.assigned/);assert.match(ui,/data.invoices/);assert.match(ui,/data.receipts/);assert.match(ui,/data.due/);
 assert.doesNotMatch(ui,/fetch\(|setRole\(|DEMO-|erp8-review|api\/d1/);
 assert.match(ui,/src="\/land-view-logo\.svg"/);
 assert.match(ui,/Architects &amp; Engineers/);
});
test("production sign-in, data source, role routing and mutations remain authoritative",()=>{
 assert.match(read("app/api/d1/route.ts"),/host!=="app.landview.com.bd"/);
 assert.match(read("app/api/d1/route.ts"),/process.env.VERCEL_ENV!=="production"/);
 assert.match(read("lib/d1-server.ts"),/LANDVIEW_D1_SERVICE_KEY/);
 assert.doesNotMatch(read("proxy.ts"),/erp8-visual-review|erp8-preview/);
 assert.doesNotMatch(read("components/admin-dashboard-clean.tsx"),/DEMO-|erp8-review/);
 assert.match(read("components/admin-dashboard-clean.tsx"),/stageTotal/);
});

test("employee dashboard selects narrower scope while finance grants remain available",()=>{const api=read("app/api/d1/route.ts"),ws=read("app/billing/workspace.tsx");assert.ok(api.includes('user.role==="employee"&&r.nextUrl.searchParams.get("portal")==="1"'));assert.ok(api.includes('user.finance&&!ownWorkspace?await liveWorkspace'));assert.ok(ws.includes('ownLanding=!embedded&&!new URLSearchParams(location.search).has("tab")'));assert.ok(read("components/executive-role-workspace.tsx").includes('user.finance===true&&<a href="/billing?tab=invoices"'));});
