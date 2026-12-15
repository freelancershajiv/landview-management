const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("Issued-only certificate list uses the existing D1 GET API while request endpoints stay retired",async()=>{
 const {liveRoute}=await import("../lib/d1-routing.mjs"),{managementRoute}=await import("../lib/management-routing.mjs");
 for(const method of ["GET","POST","PATCH","DELETE"]){
  assert.equal(liveRoute("/api/certificate-portal",method,true),"block");
  assert.equal(managementRoute("/api/certificate-portal",method,true),"");
 }
 assert.equal(liveRoute("/api/d1","GET",true),"pass");
 assert.equal(liveRoute("/api/d1","GET",false),"block");
 for(const path of ["components/client-certificate-center.tsx","components/employee-certificate-center.tsx"]){
  assert.match(read(path),/\/api\/d1\?view=certificates/);
  assert.doesNotMatch(read(path),/\/api\/certificate-portal/);
 }
 const api=read("app/api/d1/route.ts");
 assert.match(api,/d1\("myCertificates",\{accessToken\}\)/);
 assert.match(api,/signCertificateReference\(record.certificateId\)/);
 assert.match(read("app/billing/workspace.tsx"),/<IssuedCertificates key=/);
 const worker=read("cloudflare/production/ledger.mjs");
 assert.match(worker,/if\(!actor\)return fail\(401,[^\n]+\n[^\n]+\n[^\n]+\n if\(action==="myCertificates"\)return ok\(await myCertificates\(actor,db\)\)/);
 assert.match(worker,/WHERE p.id=\? AND lower\(c.type\)/);
 assert.match(worker,/WHERE e.employee_code=\? AND e.status='Active'/);
});
