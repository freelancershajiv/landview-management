const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=path=>fs.readFileSync(path,"utf8");

test("separate invoice tools and D1 document links",()=>{
  const shell=read("components/management-shell-v5.tsx");
  const routes=read("components/management-billing.tsx");
  const classic=read("components/classic-invoices.tsx");
  assert.match(shell,/href: "\/admin\/billing\/invoices"/);
  assert.match(routes,/"invoice-center":"invoices","invoices":"classic","bills":"bill"/);
  assert.match(routes,/useSearchParams\(\)/);
  assert.match(classic,/r.projectCode===code/);
  assert.match(classic,/project.collectibleDue>0.009/);
  assert.match(classic,/r.status==="review"/);
  for(const url of ["/api/d1/statement?project=","&due=1","/api/d1/document?kind=invoice&id=","/api/d1/document?kind=receipt&id="])assert.ok(classic.includes(url));
  assert.doesNotMatch(classic,/billing-verification|localStorage|fetch\(/);
  assert.doesNotMatch(shell,/role-switch|quickPinStatus|\/admin\/todo|Document Registry/);
});
test("management routes preserve host and method restrictions",async()=>{
  const {managementRoute:route}=await import("../lib/management-routing.mjs");
  assert.equal(route("/api/site-visit-assignments","POST",true),"controller");
  assert.equal(route("/api/site-visits/media","GET",true),"controller");
  assert.equal(route("/api/admin/site-visits/media-queue","POST",true),"");
  assert.equal(route("/api/admin/site-visits/retry-whatsapp","POST",true),"");
  for(const suffix of ["convert-proposal","convert-project"]){
    const path="/api/admin/website-leads/"+suffix;
    for(const method of ["GET","POST","PUT","DELETE","PATCH"]){
      assert.equal(route(path,method,true),method==="POST"?"controller":"");
      assert.equal(route(path,method,false),"");
    }
    assert.match(read("app"+path+"/route.ts"),/new Set\(\["admin"\]\)/);
  }
  for(const path of ["/api/billing/bills","/api/billing/adjustments","/api/admin/role-switch","/api/admin/user-role","/api/expenses/approval"]){
    for(const method of ["POST","PATCH","DELETE"])assert.equal(route(path,method,true),"");
  }
});
