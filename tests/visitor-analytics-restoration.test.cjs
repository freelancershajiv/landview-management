const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = p => fs.readFileSync(p,"utf8");

test("public analytics accepts POST only on the public website", async () => {
  const {liveRoute} = await import("../lib/d1-routing.mjs");
  assert.equal(liveRoute("/api/public/visitor-analytics","POST",false),"pass");
  for(const method of ["GET","HEAD","PUT","PATCH","DELETE"]) assert.equal(liveRoute("/api/public/visitor-analytics",method,false),"block");
  assert.equal(liveRoute("/api/public/visitor-analytics","POST",true),"block");
  assert.match(read("proxy.ts"), /"\/api\/public\/visitor-analytics":\s*\{\s*limit:\s*60,/);
});
test("restored dashboard is restricted server-side to management and never shows invented counts", () => {
  const page = read("app/admin/website-analytics/page.tsx");
  assert.match(page,/requirePortalSession\(\["admin", "manager"\]\)/);
  assert.match(page,/Analytics connection unavailable/);
  assert.match(page,/Counts represent events, not unique people/);
});
test("public tracking respects visitor choice and excludes private paths and URL identifiers", () => {
  const browser = read("components/public-visitor-analytics.tsx");
  const server = read("app/api/public/visitor-analytics/route.ts");
  assert.match(browser,/preference\(\) !== "allow"/);
  assert.match(browser,/globalPrivacyControl/);
  assert.match(browser,/credentials: "omit"/);
  assert.match(server,/sec-gpc/);
  assert.match(server,/safePath\(b.path\)/);
  assert.match(server,/safePath\(ref.pathname\)!==path/);
  assert.match(server,/visitorAnalytics\("record",\{path,event:b.event,source:b.source,device,country\}\)/);
});
test("analytics Worker refuses unauthenticated requests and does not write on invalid input", async () => {
  const {default:worker}=await import("../workers/visitor-analytics/worker.mjs");
  let writes=0;
  const env={SERVICE_KEY:"test-only",DB:{prepare(){writes++;throw Error("unexpected database call");}}};
  const req=(body,auth)=>new Request("https://example.invalid/record",{method:"POST",headers:auth?{authorization:"Bearer test-only"}:{},body:JSON.stringify(body)});
  assert.equal((await worker.fetch(req({},false),env)).status,401);
  assert.equal((await worker.fetch(req({event:"secret_input",path:"/"},true),env)).status,400);
  assert.equal(writes,0);
});
