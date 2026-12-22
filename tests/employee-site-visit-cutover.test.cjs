const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
test("employee visit submission and private media routes are explicitly enabled",async()=>{
 const {managementRoute}=await import("../lib/management-routing.mjs");
 assert.equal(managementRoute("/api/site-visits","POST",true),"controller");
 assert.equal(managementRoute("/api/site-visits/media","GET",true),"controller");
 assert.equal(managementRoute("/api/site-visits","POST",false),"");
 assert.equal(managementRoute("/api/site-visits","DELETE",true),"");
});
test("employee queries cannot access arbitrary tables or mutate management rows",async()=>{
 const {employeeSiteVisitQuery}=await import("../cloudflare/production/employee-site-visits.mjs");
 const actor={role:"employee",employee_code:"EMP-0004"};
 await assert.rejects(employeeSiteVisitQuery(null,{action:"selectRows",table:"payments"},actor));
 await assert.rejects(employeeSiteVisitQuery(null,{action:"updateRows",table:"employees"},actor));
 await assert.rejects(employeeSiteVisitQuery(null,{action:"selectRows",table:"site_visits"},{role:"client"}));
 const calls=[];
 const db={prepare(sql){calls.push(sql);return {bind(){return {first:async()=>({id:"own",employee_code:"EMP-0004",status:"Active"}),all:async()=>({results:[]})}}}}};
 await employeeSiteVisitQuery(db,{action:"selectRows",table:"site_visits",filters:{visit_code:"x"}},actor);
 assert.match(calls.at(-1),/WHERE employee_id=\? AND visit_code=\?/);
 await assert.rejects(employeeSiteVisitQuery(db,{action:"selectRows",table:"site_visits",filters:{employee_id:"other"}},actor));
 await assert.rejects(employeeSiteVisitQuery(db,{action:"insertRows",table:"site_visits",rows:[{employee_id:"other"}]},actor));
});
test("password mutation rejects the authoritative employee role and guards concurrent role changes",()=>{
 const code=fs.readFileSync("cloudflare/migration-staging/auth-worker.mjs","utf8");
 assert.match(code,/if\(row\.role==="employee"\)return respond\(403/);
 assert.match(code,/role<>'employee' RETURNING user_key/);
 assert.match(fs.readFileSync("components/executive-role-workspace.tsx","utf8"),/<EmployeeSiteVisitCenter key=\{text\(user\.employeeId\)\} draftScope=\{text\(user\.employeeId\)\} \/>/);
});

test("employee project lookup matches the deployed D1 schema",async()=>{
 const {employeeSiteVisitQuery}=await import("../cloudflare/production/employee-site-visits.mjs");
 const calls=[];const db={prepare(sql){calls.push(sql);return {bind(){return {first:async()=>({id:"own"}),all:async()=>({results:[]})}}}}};
 await employeeSiteVisitQuery(db,{action:"selectRows",table:"projects"},{role:"employee",employee_code:"EMP-0004"});
 assert.match(calls.at(-1),/supervision_stage_status AS status/);
 assert.doesNotMatch(calls.at(-1),/location,status,site_latitude/);
});
test("employee project and history loads are independent and mobile layout is scoped",()=>{
 const source=fs.readFileSync("components/employee-site-visit-center.tsx","utf8");
 assert.match(source,/Promise\.allSettled/);
 assert.match(source,/projectResult\.status === "fulfilled"/);
 assert.match(source,/visitResult\.status === "fulfilled"/);
 assert.match(fs.readFileSync("app/billing/billing.css","utf8"),/lv8-employee-shell #assigned \.p8-table td:before/);
});

test("manual site visit is enabled for management but cannot mutate existing visits",async()=>{
 const {managementRoute}=await import("../lib/management-routing.mjs");
 const {compile}=await import("../cloudflare/production/management.mjs");
 assert.equal(managementRoute("/api/admin/site-visits","POST",true),"controller");
 const row={visit_code:"SV-TEST",project_id:"project",employee_id:"employee",status:"Completed",location_source:"admin_manual",location_verification_status:"ADMIN_NOT_REQUIRED",location_latitude:null,location_longitude:null,whatsapp_publish_status:"skipped"};
 const q={action:"insertRows",table:"site_visits",rows:[row]};
 for(const role of ["admin","manager"])assert.match(compile(q,role)[0].sql,/INSERT INTO "site_visits"/);
 assert.throws(()=>compile(q,"employee"));
 assert.throws(()=>compile({...q,rows:[{...row,whatsapp_publish_status:"sent"}]},"admin"));
 assert.throws(()=>compile({action:"deleteRows",table:"site_visits",filters:{id:"x"}},"admin"));
 assert.match(fs.readFileSync("app/admin/site-visits/page.tsx","utf8"),/<AdminSiteVisitEntry \/>/);
});

test("D1 delivery uses scoped claims and never allows uncertain sends to be retried",()=>{const code=fs.readFileSync("cloudflare/production/site-visit-delivery.mjs","utf8");assert.match(code,/whatsapp_publish_status IN \('skipped','failed'\)/);assert.match(code,/whatsapp_lease_token=\?/);assert.match(code,/employee_id=\?/);assert.match(code,/wa_controls/);const helper=fs.readFileSync("lib/d1-site-visit-delivery.ts","utf8");assert.match(helper,/attemptQueuedGroupDelivery/);assert.match(helper,/senderEmployeeId:employee.employee_code/);assert.match(helper,/originalPhotos\(visit\)/);});

test("client site visit notification checks original consent and avoids historic duplicates",async()=>{
 const {recipientFor,CLIENT_CUTOVER}=await import("../cloudflare/production/site-visit-client-delivery.mjs");
 const p={whatsapp_updates_enabled:1,whatsapp_number_status:"active",whatsapp_number_checked_at:"2026-12-01T00:00:00Z",phone_number_snapshot:"01700000000",whatsapp_checked_phone:"8801700000000"};
 assert.equal(recipientFor(p,{created_at:CLIENT_CUTOVER}),"8801700000000");
 assert.equal(recipientFor({...p,whatsapp_updates_enabled:0},{created_at:CLIENT_CUTOVER}),"");
 assert.equal(recipientFor({...p,whatsapp_checked_phone:"8801800000000"},{created_at:CLIENT_CUTOVER}),"");
 assert.equal(recipientFor({...p,whatsapp_number_checked_at:"2026-12-17T00:00:00Z"},{created_at:CLIENT_CUTOVER}),"");
 const source=fs.readFileSync("cloudflare/production/site-visit-client-delivery.mjs","utf8");assert.match(source,/prior\?\.status==="sent"/);assert.match(source,/wa_site_visit_client\.status='failed'/);assert.match(source,/Date\.parse\(CLIENT_CUTOVER\)/);
 assert.match(fs.readFileSync("app/api/admin/site-visits/route.ts","utf8"),/after\(wakeSiteVisitQueue\)/);
});

test("durable queue is created atomically only for new marked site visits",async()=>{
 const migration=fs.readFileSync("cloudflare/production/site-visit-queue.sql","utf8");
 const {DatabaseSync}=require("node:sqlite");
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE site_visits(visit_code TEXT PRIMARY KEY, whatsapp_publish_status TEXT, whatsapp_publish_reason TEXT)");
 db.exec("INSERT INTO site_visits VALUES('old','sent',NULL)");
 db.exec(migration);
 db.exec("INSERT INTO site_visits VALUES('new','queued','D1 delivery queue v1')");
 db.exec("INSERT INTO site_visits VALUES('manual','skipped',NULL)");
 assert.deepEqual(db.prepare("SELECT visit_code,destination,status FROM site_visit_delivery_jobs ORDER BY destination").all().map(r=>[r.visit_code,r.destination,r.status]),[["new","client","pending"],["new","group","pending"]]);
 db.exec("BEGIN; INSERT INTO site_visits VALUES('rollback','queued','D1 delivery queue v1'); ROLLBACK;");
 assert.equal(db.prepare("SELECT count(*) AS n FROM site_visit_delivery_jobs").get().n,2);
 db.close();
 const {liveRoute}=await import("../lib/d1-routing.mjs");
 assert.equal(liveRoute("/api/internal/site-visit-whatsapp-drain","POST",true),"pass");
 assert.equal(liveRoute("/api/internal/site-visit-whatsapp-drain","GET",true),"block");
 assert.equal(liveRoute("/api/internal/site-visit-whatsapp-drain","POST",false),"block");
 const worker=fs.readFileSync("cloudflare/production/management.mjs","utf8");
 assert.match(worker,/landview-site-visit-queue\/v1/);
 for(const p of ["app/api/site-visits/route.ts","app/api/admin/site-visits/route.ts"]){
 const code=fs.readFileSync(p,"utf8");
 assert.match(code,/whatsapp_publish_status: "queued"/);
 assert.match(code,/after\(wakeSiteVisitQueue\)/);
 assert.doesNotMatch(code,/await Promise\.all\(\[deliverSavedSiteVisit/);
 }
});

test("concurrent employee retries retain only the first visit and one job per destination",async()=>{
 const {DatabaseSync}=require("node:sqlite");
 const {employeeSiteVisitQuery}=await import("../cloudflare/production/employee-site-visits.mjs");
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE employees(id TEXT, employee_code TEXT, name TEXT, status TEXT, phone_number TEXT); INSERT INTO employees VALUES('e','EMP-0004','Engineer','Active',''); CREATE TABLE projects(id TEXT, project_code TEXT, supervision_stage_status TEXT, site_latitude REAL, site_longitude REAL, site_geofence_radius_m REAL); INSERT INTO projects VALUES('p','LV-001','Active',23,91,150); CREATE TABLE site_visits(id TEXT PRIMARY KEY, visit_code TEXT UNIQUE, project_id TEXT, employee_id TEXT, status TEXT, location_verification_status TEXT, location_source TEXT, location_latitude REAL, location_longitude REAL, location_accuracy_m REAL, location_captured_at TEXT, location_distance_m REAL, whatsapp_publish_status TEXT, whatsapp_publish_reason TEXT, media_items TEXT, visited_by TEXT, visit_date TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, source_created_at TEXT, whatsapp_media_count INTEGER, whatsapp_attempt_count INTEGER)");
 db.exec(fs.readFileSync("cloudflare/production/site-visit-queue.sql","utf8"));
 const d1={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args)}}}}};
 const actor={role:"employee",employee_code:"EMP-0004"};
 const row={visit_code:"SV-20261223-1234567890ABCDEF1234567890ABCDEF",project_id:"p",employee_id:"e",status:"Completed",location_verification_status:"VERIFIED",location_source:"device_gps",location_latitude:23,location_longitude:91,location_accuracy_m:10,location_captured_at:new Date().toISOString(),whatsapp_publish_status:"queued",media_items:[]};
 const submit=()=>employeeSiteVisitQuery(d1,{action:"insertRows",table:"site_visits",rows:[row]},actor);
 const [a,b]=await Promise.all([submit(),submit()]);
 assert.ok(a[0]);assert.equal(a[0].id,b[0].id);
 assert.equal(db.prepare("SELECT count(*) AS n FROM site_visits").get().n,1);
 assert.equal(db.prepare("SELECT count(*) AS n FROM site_visit_delivery_jobs").get().n,2);
 db.close();
});

test("GPS freshness rejects stale, invalid and implausibly future device readings",async()=>{
 const {freshVisitGps,validVisitCoordinates,VISIT_GPS_MAX_AGE_MS,VISIT_GPS_WRITE_MAX_AGE_MS}=await import("../lib/site-visit-gps.mjs");
 const now=Date.parse("2026-12-23T06:00:00.000Z");
 const iso=x=>new Date(x).toISOString();
 assert.equal(freshVisitGps(iso(now),now),true);
 assert.equal(freshVisitGps(iso(now-VISIT_GPS_MAX_AGE_MS),now),true);
 assert.equal(freshVisitGps(iso(now-VISIT_GPS_MAX_AGE_MS-1),now),false);
 assert.equal(freshVisitGps(iso(now-VISIT_GPS_WRITE_MAX_AGE_MS),now,VISIT_GPS_WRITE_MAX_AGE_MS),true);
 assert.equal(freshVisitGps(iso(now+60001),now),false);
 for(const timestamp of ["",null,"not a date","2026-02-30T06:00:00.000Z"])assert.equal(freshVisitGps(timestamp,now),false);
 assert.equal(validVisitCoordinates(23,91),true);
 for(const coords of [[91,0],[0,181],[null,91],[NaN,91]])assert.equal(validVisitCoordinates(...coords),false);
 const route=fs.readFileSync("app/api/site-visits/route.ts","utf8");
 const worker=fs.readFileSync("cloudflare/production/employee-site-visits.mjs","utf8");
 assert.match(route,/freshVisitGps\(locationCapturedAt\)/);
 assert.match(worker,/freshVisitGps\(row.location_captured_at,Date.now\(\),VISIT_GPS_WRITE_MAX_AGE_MS\)/);
});
