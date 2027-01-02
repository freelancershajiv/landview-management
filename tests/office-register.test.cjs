const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const src=require("node:fs").readFileSync(require.resolve("../lib/office-register.ts"),"utf8");
const rules={};
new Function("exports",ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(rules);
const {changes,stage}=rules;
const print={status:"In Printing",copies:"2",book_type:"Structural",sent_to_print_date:"2025-04-01"};
const ready={...print,status:"Ready for Delivery",ready_date:"2025-04-02"};
const delivered={...ready,status:"Delivered",delivered_date:"2025-04-03",delivered_by:"Staff",delivered_to:"Owner"};
test("Book printing, readiness and delivery",()=>{
  const start=changes(print,true);
  assert.equal(stage(start,true),print.status);
  const next=changes(ready,true,start);
  assert.equal(stage(next,true),ready.status);
  const end=changes(delivered,true,next);
  assert.equal(stage(end,true),delivered.status);
  assert.throws(()=>changes(ready,true,end));
  assert.throws(()=>changes({...delivered,delivered_to:" "},true));
  assert.throws(()=>changes({...ready,ready_date:"2025-03-31"},true));
  assert.throws(()=>changes({...print,copies:"1.2"},true));
});
test("Keep unknown historical print dates without allowing new omissions",()=>{
  const old={...changes(ready,true),sent_to_print_date:null,printing_status:"Collected from Printer"};
  const data={...delivered,sent_to_print_date:""};
  assert.throws(()=>changes(data,true));
  assert.equal(changes(data,true,old).sent_to_print_date,null);
  assert.equal(changes(data,true,old).printing_status,old.printing_status);
});
test("Receipt and return of originals",()=>{
  const doc={document_name:"Deed",document_form:"Original",received_by:"Staff",quantity:"1",received_date:"2025-01-01",status:"Held by LAND VIEW"};
  const held=changes(doc,false);
  assert.equal(held.returned_to,null);
  const returned={...doc,status:"Returned",returned_date:"2025-01-02",returned_to:"Client"};
  assert.equal(changes(returned,false,held).returned_to,"Client");
  assert.throws(()=>changes({...returned,returned_date:"2025-02-30"},false));
  assert.throws(()=>changes({...returned,returned_to:""},false));
  assert.throws(()=>changes({...doc,quantity:"0"},false));
});
test("Register routes limited to management host and GET/POST",async()=>{
  const {managementRoute}=await import("../lib/management-routing.mjs");
  const url="/api/admin/office-registers";
  for(const method of ["GET","POST"]){
    assert.equal(managementRoute(url,method,true),"controller");
    assert.equal(managementRoute(url,method,false),"");
  }
  assert.equal(managementRoute(url,"DELETE",true),"");
});
