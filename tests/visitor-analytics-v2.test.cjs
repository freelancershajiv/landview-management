const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {DatabaseSync}=require("node:sqlite");
const read=p=>fs.readFileSync(p,"utf8");
test("mask IPs and only accept supported metadata",async()=>{
 const {maskVisitorIp,deviceInfo,safeGeo}=await import("../lib/visitor-analytics-metadata.ts");
 assert.equal(maskVisitorIp("192.0.2.123"),"192.0.2.0/24");
 assert.equal(maskVisitorIp("2001:db8:abcd:12::123"),"2001:db8:abcd::/48");
 assert.equal(maskVisitorIp("::ffff:192.0.2.123"),"192.0.2.0/24");
 assert.equal(maskVisitorIp("192.0.2.1, 10.0.0.1"),"");
 assert.equal(safeGeo("Chattogram"),"Chattogram");
 assert.equal(safeGeo("foo@example.com"),"");
 const d=deviceInfo("Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36","Pixel 8");
 assert.deepEqual(d,{device:"mobile",os:"Android",browser:"Chrome",browserVersion:"131",deviceModel:"Pixel 8"});
 assert.equal(deviceInfo("Mozilla/5.0 (Linux; Android 14; K) Chrome/131.0 Mobile","").deviceModel,"");
});
test("additive migration preserves historical totals and deduplicates consented page events",()=>{
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE daily_events(day TEXT,path TEXT,event TEXT,country TEXT,device TEXT,source TEXT,total INTEGER,PRIMARY KEY(day,path,event,country,device,source)); INSERT INTO daily_events VALUES('2026-12-16','/','page_view','BD','mobile','direct',5)");
 const migration=read("workers/visitor-analytics/migrations/0002_visit_details.sql");
 db.exec(migration); db.exec(migration);
 const insert=db.prepare("INSERT INTO visit_details(id,day,visited_at,path,country,device,source) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING");
 for(let i=0;i<2;i++)insert.run("id","2026-12-16","2026-12-16T12:30:00Z","/","BD","mobile","direct");
 const total=e=>db.prepare("SELECT total FROM daily_events WHERE event=?").get(e)?.total;
 assert.equal(total("page_view"),6);
 for(const e of ["phone","email","whatsapp","scroll50","scroll90","engaged30"]){
  db.exec("UPDATE visit_details SET "+e+"=1 WHERE id='id'");db.exec("UPDATE visit_details SET "+e+"=1 WHERE id='id'");
  assert.equal(total(e),1);
 }
 db.exec("DELETE FROM visit_details WHERE day<'2026-12-17'");
 assert.equal(total("page_view"),6);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM visit_details").get().n,0);
 db.close();
});
test("detailed consent, ephemeral page ID, admin-only reporting and no raw identifiers",()=>{
 const browser=read("components/public-visitor-analytics.tsx");
 const api=read("app/api/public/visitor-analytics/route.ts");
 const page=read("app/admin/website-analytics/page.tsx");
 const worker=read("workers/visitor-analytics/worker.mjs");
 assert.ok(browser.indexOf('selection !== "allow"')<browser.indexOf("crypto.randomUUID()"));
 assert.match(browser,/getHighEntropyValues\(\["model"\]\)/);
 assert.match(api,/b.consent===2/);
 assert.match(api,/maskedIp:maskVisitorIp/);
 assert.match(page,/role==="admin"/);
 assert.match(page,/detail:detailed/);
 assert.match(worker,/LIMIT 100/);
 assert.match(worker,/DELETE FROM visit_details WHERE day<\?/);
 assert.doesNotMatch(browser,/canvas|webgl|geolocation|fingerprintjs/i);
});

test("collector retries only transient failures, checks consent before every attempt, and stops on permanent failure",async()=>{
 const {deliverVisitorEvent}=await import("../lib/visitor-analytics-delivery.ts");
 let calls=0,waits=[];
 const success=await deliverVisitorEvent(async()=>{
   calls++;
   if(calls===1)throw new Error("offline");
   return {ok:calls===3,status:calls===3?204:503};
 },()=>true,async ms=>waits.push(ms));
 assert.equal(success,true);assert.equal(calls,3);assert.deepEqual(waits,[800,2200]);
 for(const status of [400,401,403,410,413,415,429]){
   calls=0;
   assert.equal(await deliverVisitorEvent(async()=>{calls++;return {ok:false,status};},()=>true,async()=>assert.fail("permanent response must not be retried")),false);
   assert.equal(calls,1);
 }
 calls=0;let permit=true;
 assert.equal(await deliverVisitorEvent(async()=>{calls++;return {ok:false,status:503};},()=>permit,async()=>{permit=false;}),false);
 assert.equal(calls,1);
 calls=0;
 assert.equal(await deliverVisitorEvent(async()=>{calls++;throw Error("unexpected");},()=>false,async()=>{}),false);
 assert.equal(calls,0);
});

test("shared route allowlist covers published guide pages in both languages without admitting private URLs or IDs",()=>{
 const ts=require("typescript"),vm=require("node:vm");
 const exports={};
 const js=ts.transpileModule(read("lib/visitor-analytics-shared.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(js,{exports,require:()=>({publicServices:[{slug:"architectural-design"}]})});
 const pages=["/","/guides","/guides/budget-planner","/guides/building-design-feni","/services/architectural-design",...Array.from(read("lib/knowledge-articles.ts").matchAll(/slug:\s*"([^"]+)"/g),m=>"/guides/"+m[1])];
 assert.ok(pages.length>=11);
 for(const p of pages){
  assert.equal(exports.safePath(p),p);
  const bn=p==="/"?"/bn":"/bn"+p;
  assert.equal(exports.safePath(bn),bn);
 }
 for(const p of ["/login","/admin","/bn/admin","/client","/employee","/account","/projects/LV-157","/guides/unknown-private-id","/guides/budget-planner?x=personal","/contact#form"]){
   assert.equal(exports.safePath(p),null);
 }
 const browser=read("components/public-visitor-analytics.tsx");
 assert.match(browser,/const path = safePath\(u.pathname\)/);
 assert.match(browser,/className=\{styles.notice\}/);
 assert.match(read("components/public-visitor-analytics.module.css"),/position: fixed/);
 assert.match(browser,/window.addEventListener\("online",recover\)/);
 assert.match(browser,/if\(!await startPage\(\)\|\|stopped\)return/);
 const dashboard=read("app/admin/website-analytics/page.tsx");
 assert.match(dashboard,/Analytics service connected/);
 assert.match(dashboard,/Latest recorded visit:/);
 assert.match(dashboard,/Refresh report/);
});
test("public collector admits older browsers with same-origin proof but rejects cross-site and malformed submissions",async()=>{
 const ts=require("typescript"),vm=require("node:vm");
 const exports={};let records=0;
 class FakeResponse{constructor(_body,{status}){this.status=status;}}
 const requireStub=name=>{
  if(name==="next/server")return {NextResponse:FakeResponse};
  if(name.endsWith("visitor-analytics-shared"))return {publicHosts:new Set(["www.landview.com.bd"]),safePath:p=>["/","/guides"].includes(p)?p:null,eventNames:["page_view"],sourceNames:["direct"]};
  if(name.endsWith("visitor-analytics-metadata"))return {deviceInfo:()=>({device:"desktop"}),safeGeo:()=>"",maskVisitorIp:()=>""};
  if(name.endsWith("visitor-analytics-server"))return {visitorAnalytics:async()=>{records++;},VisitorAnalyticsError:Error};
  throw Error(name);
 };
 const js=ts.transpileModule(read("app/api/public/visitor-analytics/route.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(js,{exports,require:requireStub,URL,console});
 const host="www.landview.com.bd",origin="https://"+host;
 const body=JSON.stringify({event:"page_view",path:"/guides",source:"direct",consent:2,pageId:"12345678-1234-4234-8234-123456789abc"});
 function run(overrides={},input=body){
  const headers=new Headers({host,origin,referer:origin+"/guides","content-type":"application/json","user-agent":"Mozilla/5.0",...overrides});
  return exports.POST({headers,nextUrl:{hostname:host},text:async()=>input});
 }
 assert.equal((await run()).status,204);assert.equal(records,1);
 assert.equal((await run({"sec-fetch-site":"same-origin"})).status,204);assert.equal(records,2);
 for(const headers of [{"sec-fetch-site":"cross-site"},{origin:"https://elsewhere.invalid"},{referer:origin+"/admin"},{referer:origin+"/"},{referer:"invalid-url"}])assert.equal((await run(headers)).status,403);
 assert.equal((await run({"sec-gpc":"1"})).status,204);assert.equal(records,2);
 for(const invalid of ["{", "null", "[]"])assert.equal((await run({},invalid)).status,400);
 assert.equal(records,2);
});
