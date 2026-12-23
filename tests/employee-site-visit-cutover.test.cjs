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
 await employeeSiteVisitQuery(db,{action:"selectRows",table:"projects",filters:{id:"p"},limit:1},{role:"employee",employee_code:"EMP-0004"});
 assert.match(calls.at(-1),/AND id=\? ORDER BY project_code/);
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
 assert.throws(()=>compile({...q,rows:[{...row,inspection_data:"{}"}]},"admin"));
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
 db.exec(fs.readFileSync("cloudflare/production/site-visit-inspection.sql","utf8"));
 const inspection={version:1,checks:{structure:"issue_observed"},findings:"Synthetic finding",followUp:"Request review"};
 await assert.rejects(employeeSiteVisitQuery(d1,{action:"insertRows",table:"site_visits",rows:[{...row,inspection_data:{...inspection,followUp:""}}]},actor));
 assert.equal(db.prepare("SELECT count(*) AS n FROM site_visits").get().n,0);
 const submit=()=>employeeSiteVisitQuery(d1,{action:"insertRows",table:"site_visits",rows:[{...row,inspection_data:inspection}]},actor);
 const [a,b]=await Promise.all([submit(),submit()]);
 assert.ok(a[0]);assert.equal(a[0].id,b[0].id);
 const retry=await employeeSiteVisitQuery(d1,{action:"insertRows",table:"site_visits",rows:[{...row,inspection_data:{...inspection,findings:"Changed retry"}}]},actor);
 assert.equal(JSON.parse(retry[0].inspection_data).findings,"Synthetic finding");
 assert.equal(JSON.parse(a[0].inspection_data).checks.safety,"not_observed");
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

function deliveryFixture(){
 const {DatabaseSync}=require("node:sqlite");
 const db=new DatabaseSync(":memory:");
 db.exec(`
 CREATE TABLE wa_controls(singleton INTEGER PRIMARY KEY,enabled INTEGER);
 INSERT INTO wa_controls VALUES(1,1);
 CREATE TABLE employees(id TEXT PRIMARY KEY,employee_code TEXT,name TEXT,phone_number TEXT,status TEXT);
 INSERT INTO employees VALUES('e','EMP-0004','Engineer','01812345678','Active'),('a','EMP-0002','Admin','01912345678','Active');
 CREATE TABLE projects(id TEXT PRIMARY KEY,project_code TEXT,project_name TEXT,client_name_snapshot TEXT,location TEXT,phone_number_snapshot TEXT,whatsapp_updates_enabled INTEGER,whatsapp_number_status TEXT,whatsapp_checked_phone TEXT,whatsapp_number_checked_at TEXT);
 INSERT INTO projects VALUES('p','LV-001','Project','Client','Feni','01712345678',1,'active','8801712345678','2026-01-01T00:00:00.000Z');
 CREATE TABLE site_visits(visit_code TEXT PRIMARY KEY,employee_id TEXT,project_id TEXT,created_at TEXT,updated_at TEXT,whatsapp_publish_status TEXT,whatsapp_publish_reason TEXT,whatsapp_lease_token TEXT,whatsapp_lease_expires_at TEXT,whatsapp_message_id TEXT,whatsapp_sent_at TEXT,whatsapp_media_count INTEGER,whatsapp_last_attempt_at TEXT,whatsapp_attempt_count INTEGER DEFAULT 0);
 CREATE TABLE wa_site_visit_client(visit_code TEXT PRIMARY KEY,project_id TEXT,recipient TEXT,status TEXT,lease TEXT,attempts INTEGER,updated_at TEXT,reason TEXT,message_id TEXT,media_count INTEGER,sent_at TEXT);
 `);
 db.exec(fs.readFileSync("cloudflare/production/site-visit-queue.sql","utf8"));
 const statement=(sql,args=[])=>({
   bind(...a){return statement(sql,a);},
   first:async()=>db.prepare(sql).get(...args),
   all:async()=>({results:db.prepare(sql).all(...args)}),
   run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),
   syncRun:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})
 });
 const d1={prepare:sql=>statement(sql),batch:async steps=>{
   db.exec("BEGIN");try{const out=steps.map(s=>s.syncRun());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}
 }};
 const start=()=>db.prepare("INSERT INTO site_visits(visit_code,employee_id,project_id,created_at,updated_at,whatsapp_publish_status,whatsapp_publish_reason) VALUES('new','e','p',?,?,'queued','D1 delivery queue v1')").run(new Date().toISOString(),new Date().toISOString());
 start();
 return {db,d1};
}
const groupTimeout="Group connection timed out before sending. No message was posted.";
const clientTimeout="Client connection timed out before sending. No message was posted.";
function finishJob(queue,d1,claimed,result){
 return queue(d1,{action:"finish",visitId:claimed.job.visit_code,destination:claimed.job.destination,jobLease:claimed.job.lease,lease:claimed.claim.lease,...result});
}
test("site-visit retries are destination-specific, explicitly pre-send, bounded and time limited",async()=>{
 const {siteVisitRetryAt}=await import("../cloudflare/production/site-visit-retry.mjs");
 const now=Date.now(),created=new Date(now-1000).toISOString();
 const result={status:"failed",reason:groupTimeout,preSendTimeout:true};
 assert.equal(siteVisitRetryAt({destination:"group",attempts:1},result,created,now),Math.floor(now/1000)+180);
 assert.equal(siteVisitRetryAt({destination:"group",attempts:2},result,created,now),Math.floor(now/1000)+600);
 for(const attempts of [0,3,4])assert.equal(siteVisitRetryAt({destination:"group",attempts},result,created,now),null);
 for(const bad of [{...result,preSendTimeout:false},{...result,status:"review"},{...result,messageId:"receipt"},{...result,mediaCount:1},{...result,reason:clientTimeout}])assert.equal(siteVisitRetryAt({destination:"group",attempts:1},bad,created,now),null);
 assert.equal(siteVisitRetryAt({destination:"client",attempts:1},{...result,reason:clientTimeout},new Date(now-6*3600*1000).toISOString(),now),null);
});
test("a failed group preflight schedules a durable retry and does not block or resend the client",async()=>{
 const {siteVisitQueue}=await import("../cloudflare/production/site-visit-queue.mjs");
 const {siteVisitDelivery}=await import("../cloudflare/production/site-visit-delivery.mjs");
 const {db,d1}=deliveryFixture();
 try{
   const group=await siteVisitQueue(d1,{action:"claim"});
   assert.equal(group.job.destination,"group");
   assert.equal(group.claim.status,"claimed");
   const check={action:"check",destination:"group",visitId:"new",jobLease:group.job.lease,lease:group.claim.lease,employeeId:"e",projectId:"p",phoneNumber:"01812345678"};
   assert.equal((await siteVisitQueue(d1,check)).allowed,true);
   db.exec("UPDATE employees SET phone_number='01812345679' WHERE id='e'");
   assert.equal((await siteVisitQueue(d1,check)).allowed,false);
   db.exec("UPDATE employees SET phone_number='01812345678' WHERE id='e'; UPDATE wa_controls SET enabled=0");
   assert.equal((await siteVisitQueue(d1,check)).allowed,false);
   db.exec("UPDATE wa_controls SET enabled=1");
   const result=await finishJob(siteVisitQueue,d1,group,{status:"failed",reason:groupTimeout,preSendTimeout:true});
   assert.equal(result.retryScheduled,true);
   assert.equal(db.prepare("SELECT whatsapp_publish_status status FROM site_visits").get().status,"queued");
   assert.equal((await siteVisitDelivery(d1,{action:"siteVisitDeliveryClaim",visitId:"new"},{role:"admin"})).status,"review");
   const client=await siteVisitQueue(d1,{action:"claim"});
   assert.equal(client.job.destination,"client");
   assert.equal(client.claim.status,"claimed");
   const ccheck={action:"check",destination:"client",visitId:"new",jobLease:client.job.lease,lease:client.claim.lease,expectedPhone:client.claim.expectedPhone};
   assert.equal((await siteVisitQueue(d1,ccheck)).allowed,true);
   db.exec("UPDATE employees SET phone_number='01912345679' WHERE id='a'");
   assert.equal((await siteVisitQueue(d1,ccheck)).allowed,false);
   db.exec("UPDATE employees SET phone_number='01912345678' WHERE id='a'");
   assert.equal((await finishJob(siteVisitQueue,d1,client,{status:"sent",messageId:"provider-receipt",mediaCount:1})).confirmed,true);
   assert.equal((await siteVisitQueue(d1,{action:"claim"})).idle,true);
   for(let attempt=2;attempt<=3;attempt++){
     db.exec("UPDATE site_visit_delivery_jobs SET next_try=unixepoch()-1 WHERE destination='group'");
     const retry=await siteVisitQueue(d1,{action:"claim"});
     assert.equal(retry.job.attempts,attempt);
     const finished=await finishJob(siteVisitQueue,d1,retry,{status:"failed",reason:groupTimeout,preSendTimeout:true});
     assert.equal(Boolean(finished.retryScheduled),attempt===2);
   }
   assert.equal(db.prepare("SELECT status FROM site_visit_delivery_jobs WHERE destination='group'").get().status,"failed");
   assert.equal(db.prepare("SELECT status FROM wa_site_visit_client").get().status,"sent");
   assert.equal((await siteVisitQueue(d1,{action:"claim"})).idle,true);
 }finally{db.close();}
});
test("client retry stays queued in the dashboard; ambiguous results never retry",async()=>{
 const {siteVisitQueue}=await import("../cloudflare/production/site-visit-queue.mjs");
 const {clientSiteVisitDelivery}=await import("../cloudflare/production/site-visit-client-delivery.mjs");
 const {db,d1}=deliveryFixture();
 try{
   const group=await siteVisitQueue(d1,{action:"claim"});
   await finishJob(siteVisitQueue,d1,group,{status:"review",reason:groupTimeout,preSendTimeout:true});
   const client=await siteVisitQueue(d1,{action:"claim"});
   const result=await finishJob(siteVisitQueue,d1,client,{status:"failed",reason:clientTimeout,preSendTimeout:true});
   assert.equal(result.retryScheduled,true);
   const statuses=await clientSiteVisitDelivery(d1,{action:"siteVisitClientStatuses",visitIds:["new"]},{role:"admin"});
   assert.equal(statuses[0].status,"pending");
   assert.equal((await clientSiteVisitDelivery(d1,{action:"siteVisitClientClaim",visitId:"new"},{role:"admin"})).status,"review");
   db.exec("UPDATE site_visit_delivery_jobs SET next_try=unixepoch()-1 WHERE destination='client'");
   db.exec("UPDATE wa_controls SET enabled=0");
   assert.equal((await siteVisitQueue(d1,{action:"claim"})).idle,true);
   db.exec("UPDATE wa_controls SET enabled=1; UPDATE site_visits SET created_at='2026-12-16T00:00:00.000Z'");
   const expired=await siteVisitQueue(d1,{action:"claim"});
   assert.equal(expired.status,"failed");
   const expiredStatuses=await clientSiteVisitDelivery(d1,{action:"siteVisitClientStatuses",visitIds:["new"]},{role:"admin"});
   assert.match(expiredStatuses[0].last_error,/retry window expired/);
   assert.equal(db.prepare("SELECT status FROM site_visit_delivery_jobs WHERE destination='group'").get().status,"review");
   assert.equal(db.prepare("SELECT status FROM site_visit_delivery_jobs WHERE destination='client'").get().status,"failed");
   assert.equal((await siteVisitQueue(d1,{action:"claim"})).idle,true);
 }finally{db.close();}
});

function schedulingFixture(){
 const {DatabaseSync}=require("node:sqlite");const db=new DatabaseSync(":memory:");
 // Schema-only fixture captured from the deployed D1 management database.
 db.exec(`CREATE TABLE "tasks" ("id" TEXT NOT NULL, "task_code" TEXT NOT NULL, "project_id" TEXT, "task_title" TEXT NOT NULL, "description" TEXT, "assigned_employee_id" TEXT, "priority" TEXT, "status" TEXT, "start_date" TEXT, "due_date" TEXT, "completed_at" TEXT, "source_created_at" TEXT, "source_created_by" TEXT, "progress" TEXT, "project_name_snapshot" TEXT, "source_updated_at" TEXT, "created_at" TEXT NOT NULL, "updated_at" TEXT NOT NULL, "automation_generated" INTEGER NOT NULL, "automation_source" TEXT, "automation_key" TEXT, "lifecycle_stage" TEXT, "task_type" TEXT, "is_required" INTEGER NOT NULL, "dependency_task_code" TEXT, "blocker_reason" TEXT, "source_service" TEXT, "sort_order" INTEGER, "client_visible" INTEGER NOT NULL, "work_notes" TEXT, "assigned_by" TEXT, "assigned_at" TEXT, PRIMARY KEY (id), UNIQUE (task_code));
CREATE TABLE "site_visits" ("id" TEXT NOT NULL, "visit_code" TEXT NOT NULL, "project_id" TEXT NOT NULL, "employee_id" TEXT, "visit_date" TEXT NOT NULL, "purpose" TEXT, "notes" TEXT, "created_by" TEXT, "created_at" TEXT NOT NULL, "updated_at" TEXT NOT NULL, "visited_by" TEXT, "visit_purpose" TEXT, "observations" TEXT, "action_required" TEXT, "status" TEXT, "source_created_at" TEXT, "visit_photo_path" TEXT, "problem_photo_path" TEXT, "location_latitude" REAL, "location_longitude" REAL, "location_accuracy_m" REAL, "location_captured_at" TEXT, "location_verification_status" TEXT, "location_distance_m" REAL, "location_source" TEXT, "visit_photo_drive_file_id" TEXT, "visit_photo_drive_url" TEXT, "problem_photo_drive_file_id" TEXT, "problem_photo_drive_url" TEXT, "whatsapp_publish_status" TEXT, "whatsapp_publish_reason" TEXT, "whatsapp_message_id" TEXT, "whatsapp_media_count" INTEGER NOT NULL, "whatsapp_last_attempt_at" TEXT, "whatsapp_sent_at" TEXT, "whatsapp_attempt_count" INTEGER NOT NULL, "media_items" TEXT NOT NULL, "whatsapp_queue_requested_at" TEXT, "whatsapp_next_attempt_at" TEXT, "whatsapp_lease_token" TEXT, "whatsapp_lease_expires_at" TEXT, "whatsapp_client_queue_error" TEXT, PRIMARY KEY (id), UNIQUE (visit_code));

 CREATE TABLE employees(id TEXT PRIMARY KEY,employee_code TEXT,name TEXT,designation TEXT,status TEXT);
 INSERT INTO employees VALUES('e1','EMP-0004','Engineer 1','Engineer','Active'),('e2','EMP-0005','Engineer 2','Engineer','Active'),('off','EMP-0006','Former','Engineer','Inactive');
 CREATE TABLE projects(id TEXT PRIMARY KEY,project_code TEXT,project_name TEXT,client_name_snapshot TEXT,location TEXT,supervision_stage_status TEXT);
 INSERT INTO projects VALUES('p1','LV-001','Project 1','Owner','Feni','In Progress'),('p2','LV-002','Project 2','Owner','Feni','Completed');
 `);
 const d1={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
 const visit=(code,employee,project,date,source="device_gps",verification="VERIFIED")=>db.prepare("INSERT INTO site_visits(id,visit_code,project_id,employee_id,visit_date,created_at,updated_at,location_source,location_verification_status,whatsapp_media_count,whatsapp_attempt_count,media_items) VALUES(?,?,?,?,?,?,?,?,?,0,0,'[]')").run(code,code,project,employee,date,new Date().toISOString(),new Date().toISOString(),source,verification);
 return {db,d1,visit};
}
test("schedule commands are scoped to active employees and prevent concurrent duplicate assignments",async()=>{
 const {siteVisitSchedule,dhakaScheduleDate,validScheduleDate}=await import("../cloudflare/production/site-visit-schedule.mjs");
 const {db,d1}=schedulingFixture();
 const admin={role:"admin",user_key:"admin-key"},manager={role:"manager"},employee={role:"employee",employee_code:"EMP-0004"};
 const date=dhakaScheduleDate(),future=dhakaScheduleDate(1);
 const create={operation:"create",employeeId:"e1",projectId:"p1",visitDate:date,priority:"High",instructions:"Inspect foundations"};
 try{
   assert.equal(validScheduleDate("2026-02-30"),false);
   assert.equal(dhakaScheduleDate(0,Date.parse("2026-12-22T18:01:00Z")),"2026-12-23");
   assert.equal((await siteVisitSchedule(d1,create,employee)).status,403);
   assert.equal((await siteVisitSchedule(d1,create,manager)).status,403);
   assert.equal((await siteVisitSchedule(d1,{...create,employeeId:"off"},admin)).status,409);
   assert.equal((await siteVisitSchedule(d1,{...create,projectId:"p2"},admin)).status,409);
   assert.equal((await siteVisitSchedule(d1,{...create,visitDate:dhakaScheduleDate(-1)},admin)).status,400);
   const attempts=await Promise.all([siteVisitSchedule(d1,create,admin),siteVisitSchedule(d1,create,admin)]);
   assert.equal(attempts.filter(x=>x.ok).length,1);
   assert.equal(attempts.filter(x=>x.status===409).length,1);
   const code=attempts.find(x=>x.ok).data.task_code;
   assert.equal((await siteVisitSchedule(d1,{...create,employeeId:"e2"},admin)).ok,true);
   assert.equal((await siteVisitSchedule(d1,{...create,visitDate:future},admin)).ok,true);
   const mine=await siteVisitSchedule(d1,{operation:"read",open:true},employee);
   assert.equal(mine.data.assignments.length,2);
   assert.deepEqual(mine.data.employees,[]);assert.deepEqual(mine.data.projects,[]);
   assert.ok(mine.data.assignments.every(x=>x.Employee_ID==="EMP-0004"));
   const view=await siteVisitSchedule(d1,{operation:"read",date},manager);
   assert.equal(view.data.assignments.length,2);
   assert.equal(view.data.employees.length,2);
   assert.equal(view.data.projects.length,1);
   assert.equal((await siteVisitSchedule(d1,{operation:"cancel",taskCode:code},employee)).status,403);
   assert.equal((await siteVisitSchedule(d1,{operation:"cancel",taskCode:code},admin)).ok,true);
   assert.equal((await siteVisitSchedule(d1,{operation:"cancel",taskCode:code},admin)).status,409);
   assert.equal((await siteVisitSchedule(d1,create,admin)).ok,true);
 }finally{db.close();}
});
test("only new GPS-verified visits complete the unique matching same-day schedule",async()=>{
 const {siteVisitSchedule,dhakaScheduleDate}=await import("../cloudflare/production/site-visit-schedule.mjs");
 const {db,d1,visit}=schedulingFixture();
 const admin={role:"admin",user_key:"a"},date=dhakaScheduleDate(),future=dhakaScheduleDate(1);
 const create={operation:"create",employeeId:"e1",projectId:"p1",visitDate:date};
 try{
   const schedule=await siteVisitSchedule(d1,create,admin);
   const code=schedule.data.task_code;
   const status=()=>db.prepare("SELECT status,work_notes FROM tasks WHERE task_code=?").get(code);
   visit("historical","e1","p1",date);
   db.exec(fs.readFileSync("cloudflare/production/site-visit-schedule.sql","utf8"));
   db.exec(fs.readFileSync("cloudflare/production/site-visit-schedule.sql","utf8")); // idempotent migration
   db.exec(fs.readFileSync("cloudflare/production/site-visit-queue.sql","utf8"));
   assert.equal(status().status,"Pending");
   visit("admin-manual","e1","p1",date,"admin_manual");
   visit("other-employee","e2","p1",date);
   visit("wrong-date","e1","p1",future);
   visit("not-verified","e1","p1",date,"device_gps","UNVERIFIED");
   assert.equal(status().status,"Pending");
   db.prepare("INSERT INTO site_visits(id,visit_code,project_id,employee_id,visit_date,created_at,updated_at,location_source,location_verification_status,whatsapp_media_count,whatsapp_attempt_count,media_items,whatsapp_publish_status,whatsapp_publish_reason) VALUES(?,?,?,?,?,?,?,'device_gps','VERIFIED',0,0,'[]','queued','D1 delivery queue v1')").run("verified","verified","p1","e1",date,new Date().toISOString(),new Date().toISOString());
   assert.equal(db.prepare("SELECT count(*) n FROM site_visit_delivery_jobs WHERE visit_code='verified'").get().n,2);
   assert.equal(status().status,"Completed");
   assert.match(status().work_notes,/Verified Site Visit: verified/);
   assert.equal((await siteVisitSchedule(d1,{operation:"cancel",taskCode:code},admin)).status,409);
   const another=await siteVisitSchedule(d1,create,admin);
   assert.equal(another.ok,true);
   db.prepare("INSERT INTO tasks(id,task_code,project_id,task_title,assigned_employee_id,status,due_date,created_at,updated_at,automation_generated,is_required,client_visible,task_type) VALUES('legacy-duplicate','legacy-duplicate','p1','Site Visit','e1','Pending',?,?,?,0,1,0,'Site Visit')").run(date,new Date().toISOString(),new Date().toISOString());
   visit("ambiguous","e1","p1",date);
   assert.equal(db.prepare("SELECT count(*) n FROM tasks WHERE status='Pending'").get().n,2);
 }finally{db.close();}
});

test("engineering inspections record observations, never implicit passes or unbounded input",async()=>{
 const {normalizeInspection,readInspection}=await import("../lib/site-visit-inspection.mjs");
 assert.equal(normalizeInspection(null),null);
 assert.equal(normalizeInspection({version:1,checks:{}}),null);
 const v=normalizeInspection({version:1,checks:{structure:"no_issue_observed"}});
 assert.equal(v.checks.structure,"no_issue_observed");
 assert.equal(v.checks.safety,"not_observed");
 assert.equal(v.checks.services,"not_observed");
 assert.throws(()=>normalizeInspection({version:1,checks:{structure:"certified"}}));
 assert.throws(()=>normalizeInspection({version:1,checks:{alien:"not_observed"}}));
 assert.throws(()=>normalizeInspection({version:1,checks:{structure:"issue_observed"},findings:"Issue"}));
 assert.throws(()=>normalizeInspection({version:1,checks:{},findings:"x".repeat(2001)}));
 assert.throws(()=>normalizeInspection({version:1,checks:{},extra:"value"}));
 assert.equal(readInspection("{broken"),null);
 assert.deepEqual(normalizeInspection(JSON.stringify(v)),v);
});
test("migration leaves historical visits unchanged and internal inspections are absent from delivery",()=>{
 const {DatabaseSync}=require("node:sqlite");
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE site_visits(visit_code TEXT PRIMARY KEY); INSERT INTO site_visits VALUES('legacy')");
  db.exec(fs.readFileSync("cloudflare/production/site-visit-inspection.sql","utf8"));
  assert.equal(db.prepare("SELECT inspection_data FROM site_visits").get().inspection_data,null);
  assert.throws(()=>db.prepare("UPDATE site_visits SET inspection_data=?").run("invalid"));
 }finally{db.close();}
 const route=fs.readFileSync("app/api/site-visits/route.ts","utf8");
 assert.match(route,/\["admin","manager","employee"\]\.includes\(roleOf\(user\)\)\?\{Inspection:readInspection\(row.inspection_data\)\}:\{\}/);
 for(const file of ["lib/d1-site-visit-delivery.ts","lib/d1-site-visit-client-delivery.ts","lib/whatsapp-site-visits.ts"]){
  assert.doesNotMatch(fs.readFileSync(file,"utf8"),/inspection_data|inspection\.findings|Inspection:/);
 }
});

test("A4 site visit report escapes user input and excludes internal fields from client copies",async()=>{
 const {renderSiteVisitReport}=await import("../lib/site-visit-report.mjs");
 const visit={Visit_ID:"SV-TEST",Project_ID:"LV-001",Project_Name:'<script>alert("x")</script>',Visit_Date:"2026-12-23",Observations:"Observed field work",Notes:"private staff notes",Location_Verification_Status:"VERIFIED",Visit_Photo_Count:2,Problem_Photo_Count:9,Inspection:{version:1,checks:{structure:"issue_observed"},findings:"private engineering finding",followUp:"private follow up"},WhatsApp_Publish_Reason:"private delivery reason"};
 const nonce="a".repeat(32),internal=renderSiteVisitReport(visit,"internal",nonce),client=renderSiteVisitReport(visit,"client",nonce);
 assert.match(internal,/private engineering finding/);
 assert.match(internal,/private staff notes/);
 assert.match(internal,/size:A4/);
 assert.match(internal,/\/land-view-logo.svg/);
 assert.match(client,/Observed field work/);
 assert.match(client,/&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
 assert.doesNotMatch(client,/private engineering finding|private staff notes|private follow up|private delivery reason|GPS status|<script>alert/);
 assert.equal((client.match(/<figure>/g)||[]).length,8);
 assert.match(client,/visitId=SV-TEST&amp;kind=visit&amp;index=0/);
 assert.throws(()=>renderSiteVisitReport(visit,"internal","malicious"));
});
test("site visit reports require a current staff session and are read-only with private caching",()=>{
 const route=fs.readFileSync("app/api/site-visits/route.ts","utf8");
 assert.match(route,/if\(!\["admin","manager","employee"\]\.includes\(role\)\)return deny\("Staff access is required\.",403\)/);
 assert.match(route,/filters:\{visit_code:visitId,\.\.\.\(own\?\{employee_id:own.id\}:\{\}\)\}/);
 assert.match(route,/if\(!visit\|\|\(own&&visit.employee_id!==own.id\)\)/);
 assert.match(route,/"Content-Security-Policy":"default-src 'none'/);
 assert.match(route,/"Cache-Control":"private, no-store, max-age=0"/);
 const report=route.slice(route.indexOf("async function reportFor"),route.indexOf("export async function GET"));
 assert.doesNotMatch(report,/insertRows|updateRows|deleteRows|wakeSiteVisitQueue/);
});

test("management analytics are bounded, role-restricted and distinguish visits, assignments and delivery destinations",async()=>{
 const {siteVisitAnalytics}=await import("../cloudflare/production/site-visit-analytics.mjs");
 const {db,visit}=schedulingFixture();
 const now=Date.parse("2026-12-23T10:00:00Z"),admin={role:"admin"},manager={role:"manager"};
 try{
  assert.equal((await siteVisitAnalytics(null,{days:30},{role:"employee"},now)).status,403);
  assert.equal((await siteVisitAnalytics(null,{days:365},admin,now)).status,400);
  db.exec(fs.readFileSync("cloudflare/production/site-visit-inspection.sql","utf8"));
  db.exec(fs.readFileSync("cloudflare/production/site-visit-analytics.sql","utf8"));
  db.exec(fs.readFileSync("cloudflare/production/site-visit-analytics.sql","utf8"));
  db.exec(fs.readFileSync("cloudflare/production/site-visit-queue.sql","utf8"));
  visit("recent","e1","p1","2026-12-23");
  visit("manual","e1","p1","2026-12-23","admin_manual","ADMIN_NOT_REQUIRED");
  visit("unverified","e2","p2","2026-12-20","device_gps","UNVERIFIED");
  visit("out-of-range","e2","p2","2026-12-01");
  db.prepare("UPDATE site_visits SET inspection_data=? WHERE visit_code='recent'").run(JSON.stringify({version:1,checks:{structure:"issue_observed"},findings:"synthetic",followUp:"synthetic"}));
  db.exec("INSERT INTO site_visit_delivery_jobs(visit_code,destination,status) VALUES('recent','group','sent'),('recent','client','pending'),('out-of-range','group','failed')");
  const task=db.prepare("INSERT INTO tasks(id,task_code,project_id,task_title,assigned_employee_id,status,due_date,created_at,updated_at,automation_generated,is_required,client_visible,task_type) VALUES(?,?,?,?,?,?,?, ?,?,0,1,0,'Site Visit')");
  for(const [id,state,date] of [["a","Pending","2026-12-22"],["b","Completed","2026-12-23"],["c","Cancelled","2026-12-23"],["d","Pending","2026-12-23"],["e","Pending","2026-12-01"]])task.run(id,id,"p1","Schedule","e1",state,date,"2026-12-01","2026-12-01");
  const d1={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){return stmts.map(({sql,args})=>({success:true,results:db.prepare(sql).all(...args)}))}};
  const result=await siteVisitAnalytics(d1,{days:7},manager,now);
  assert.equal(result.ok,true);const d=result.data;
  assert.equal(d.start,"2026-12-17");assert.equal(d.end,"2026-12-23");
  assert.deepEqual(d.summary,{visits:3,projects:2,employees:2,verified:1,manual:1,inspected:1,issue_visits:1,other:1});
  assert.equal(d.daily.length,7);assert.equal(d.daily[0].visits,0);assert.equal(d.daily.at(-1).visits,2);
  assert.deepEqual(d.schedule,{scheduled:4,completed:1,cancelled:1,open:2,overdue:1});
  assert.equal(d.delivery.group.sent,1);assert.equal(d.delivery.group.failed,0);assert.equal(d.delivery.client.pending,1);
  assert.equal(d.employees[0].visits,2);
  assert.doesNotMatch(JSON.stringify(d),/synthetic|latitude|phone_number|photo_path/);
  const zero=(await siteVisitAnalytics(d1,{days:7},admin,Date.parse("2027-02-01T08:00:00Z"))).data;
  assert.equal(zero.summary.visits,0);assert.equal(zero.summary.issue_visits,0);assert.equal(zero.schedule.scheduled,0);
 }finally{db.close();}
});

test("consolidated additive migrations preserve history and integrate schedule, inspection, queue, report and analytics",async()=>{
 const {siteVisitSchedule,dhakaScheduleDate}=await import("../cloudflare/production/site-visit-schedule.mjs");
 const {siteVisitAnalytics}=await import("../cloudflare/production/site-visit-analytics.mjs");
 const {normalizeInspection}=await import("../lib/site-visit-inspection.mjs");
 const {renderSiteVisitReport}=await import("../lib/site-visit-report.mjs");
 const {db,d1,visit}=schedulingFixture(),admin={role:"admin",user_key:"qa"},date=dhakaScheduleDate();
 try{
  visit("history","e1","p1",date);
  const historic=db.prepare("SELECT * FROM site_visits WHERE visit_code='history'").get();
  const assigned=await siteVisitSchedule(d1,{operation:"create",employeeId:"e1",projectId:"p1",visitDate:date},admin);
  assert.equal(assigned.ok,true);
  for(const file of ["site-visit-queue.sql","site-visit-schedule.sql","site-visit-inspection.sql","site-visit-analytics.sql"])db.exec(fs.readFileSync("cloudflare/production/"+file,"utf8"));
  const migrated=db.prepare("SELECT * FROM site_visits WHERE visit_code='history'").get();
  assert.equal(migrated.inspection_data,null);
  delete migrated.inspection_data;assert.deepEqual(migrated,historic);
  assert.equal(db.prepare("SELECT count(*) AS n FROM site_visit_delivery_jobs").get().n,0);
  assert.equal(db.prepare("SELECT status FROM tasks WHERE task_code=?").get(assigned.data.task_code).status,"Pending");
  const inspection=normalizeInspection({version:1,checks:{safety:"issue_observed"},findings:"Synthetic private finding",followUp:"Synthetic review"});
  db.prepare("INSERT INTO site_visits(id,visit_code,project_id,employee_id,visit_date,created_at,updated_at,location_source,location_verification_status,whatsapp_media_count,whatsapp_attempt_count,media_items,whatsapp_publish_status,whatsapp_publish_reason,inspection_data) VALUES(?,?,?,?,?,?,?,'device_gps','VERIFIED',0,0,'[]','queued','D1 delivery queue v1',?)").run("fresh","fresh","p1","e1",date,new Date().toISOString(),new Date().toISOString(),JSON.stringify(inspection));
  assert.equal(db.prepare("SELECT status FROM tasks WHERE task_code=?").get(assigned.data.task_code).status,"Completed");
  assert.equal(db.prepare("SELECT count(*) AS n FROM site_visit_delivery_jobs WHERE visit_code='fresh'").get().n,2);
  const report={Visit_ID:"fresh",Visit_Date:date,Inspection:inspection};
  assert.match(renderSiteVisitReport(report,"internal","b".repeat(32)),/Synthetic private finding/);
  assert.doesNotMatch(renderSiteVisitReport(report,"client","b".repeat(32)),/Synthetic private finding/);
  const analyticsDb={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){return stmts.map(({sql,args})=>({success:true,results:db.prepare(sql).all(...args)}))}};
  const counts=(await siteVisitAnalytics(analyticsDb,{days:7},admin)).data;
  assert.equal(counts.summary.visits,2);assert.equal(counts.summary.inspected,1);assert.equal(counts.summary.issue_visits,1);assert.equal(counts.schedule.completed,1);assert.equal(counts.delivery.group.pending,1);assert.equal(counts.delivery.client.pending,1);
 }finally{db.close();}
});
