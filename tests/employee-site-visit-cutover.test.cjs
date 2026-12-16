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
