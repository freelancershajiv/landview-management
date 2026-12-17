const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=path=>fs.readFileSync(path,"utf8");

test("one invoice center preserves project links and all D1 document actions",()=>{
  const shell=read("components/management-shell-v5.tsx");
  const routes=read("components/management-billing.tsx");
  const center=read("components/billing-invoice-center.tsx");
  assert.doesNotMatch(shell+routes+center+read("app/billing/workspace.tsx"),/Classic Invoices|ClassicInvoices|embedded="classic"/i);
  assert.match(routes,/"invoice-center":"invoices","invoices":"invoices"/);
  assert.match(routes,/fixedProjectId=\{file\}/);
  for(const url of ["/api/d1/statement?project=","?kind=","?kind=invoice&id=","?kind=receipt&id="])assert.ok(center.includes(url),url);
  assert.match(center,/<DueBillButton projectCode=\{code\}/);
  const categories=read("lib/bill-categories.ts");
  for(const label of ["Engineering Bill","Other Services Bill","Supervision Bill"])assert.ok(categories.includes(label));
  assert.ok(center.includes("billCategories.map"));
  assert.match(center,/projectCollectibleDue>0.009/);
  assert.match(center,/row.status==="review"/);
  assert.doesNotMatch(shell,/role-switch|quickPinStatus|\/admin\/todo|Document Registry/);
});
test("management routes preserve host and method restrictions",async()=>{
  const {managementRoute:route}=await import("../lib/management-routing.mjs");
  assert.equal(route("/api/site-visit-assignments","POST",true),"controller");
  assert.equal(route("/api/site-visits/media","GET",true),"controller");
  assert.equal(route("/api/admin/site-visits/media-queue","POST",true),"");
  // Restored admin retry is intentionally POST-only on the management host.
  const retry="/api/admin/site-visits/retry-whatsapp";
  for(const method of ["GET","HEAD","POST","PUT","PATCH","DELETE"]){
    assert.equal(route(retry,method,true),method==="POST"?"controller":"");
    assert.equal(route(retry,method,false),"");
  }
  const retryController=read("app"+retry+"/route.ts");
  assert.match(retryController,/requireLocalSession\(request\)/);
  assert.match(retryController,/roleOf\(user\)!=="admin"/);
  assert.match(retryController,/origin!==request\.nextUrl\.origin/);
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
