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
 assert.match(fs.readFileSync("components/executive-role-workspace.tsx","utf8"),/<EmployeeSiteVisitCenter \/>/);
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
