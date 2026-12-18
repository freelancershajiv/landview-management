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
