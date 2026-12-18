const test = require("node:test");
const assert = require("node:assert/strict");
const gateway = import("../cloudflare/production/management.mjs");

test("management keeps financial mutations, identity and raw SQL out of the table gateway", async () => {
  const {compile} = await gateway;
  const read = {action:"selectRows",table:"projects"};
  for (const role of ["client","employee",null]) assert.throws(()=>compile(read,role));
  for (const table of ["auth_credentials","wa_outbox","app_users","constructor","__proto__"])
    assert.throws(()=>compile({...read,table},"admin"));
  for (const table of ["payments","invoices","bills","transactions","payment_receipts"])
    assert.throws(()=>compile({table,action:"insertRows",rows:[{}]},"admin"));
  for (const options of [{select:"*,password"},{order:"id:desc;drop"},{filters:{unknown:"x"}},{action:"deleteRows"}])
    assert.throws(()=>compile({...read,...options},"admin"));
  const [q] = compile({...read,filters:{project_code:"LV-157"},inFilters:{id:["one","two"]}},"admin");
  assert.deepEqual(q.args.slice(0,2),["LV-157",'["one","two"]']);
  assert.doesNotMatch(q.sql,/LV-157/);
});

test("project income is independent of invoice payments and has an atomic serial", async () => {
  const {compile} = await gateway;
  const input={action:"insertRows",table:"project_management_ledger",rows:[{details:"Sample",project_id:"fixture",project_code_snapshot:"LV-000",debit:200000,credit:0}]};
  const [q]=compile(input,"admin");
  assert.match(q.sql,/MAX\(CAST\(serial_no AS INTEGER\)\)/);
  assert.doesNotMatch(q.sql,/payments|wa_outbox/);
  assert.throws(()=>compile({...input,rows:[{...input.rows[0],credit:1}]},"admin"));
  assert.throws(()=>compile({...input,action:"deleteRows",filters:{}},"admin"));
});

test("the cheque selector updates both representations in the same D1 statement", async () => {
  const {compile}=await gateway;
  const table="project_management_ledger";
  const row={project_id:"fixture",project_code_snapshot:"LV-000",details:"Sample cheque",
    category:"Cheque",debit:200000,credit:0,memo:"CHEQUE_STATUS:ON_HOLD\nKeep this note"};
  const [insert]=compile({table,action:"insertRows",rows:[row]},"admin");
  assert.ok(insert.args.includes("on_hold"));
  assert.ok(insert.args.includes("cheque"));
  assert.ok(insert.args.includes(row.memo));
  assert.match(insert.sql,/"cheque_status"/);
  for(const [marker,status] of [["CASHED","cashed"],["ON_HOLD","on_hold"]]){
    const memo="CHEQUE_STATUS:"+marker+"\r\nKeep this note";
    const changes={debit:200000,credit:0,category:"Cheque",memo};
    const statements=compile({table,action:"updateRows",filters:{id:"sample",project_id:"fixture"},changes},"manager");
    assert.equal(statements.length,1);
    const [q]=statements;
    assert.match(q.sql,/"cheque_status"=\?/);
    assert.match(q.sql,/WHERE "id" = \? AND "project_id" = \?/);
    assert.deepEqual(q.args.slice(-2),["sample","fixture"]);
    assert.ok(q.args.includes(memo));
    assert.ok(q.args.includes(status));
    assert.doesNotMatch(q.sql,/wa_outbox|billing_commands|INSERT INTO/);
  }
});

test("ordinary memos, non-cheques, incomplete updates and conflicting flags cannot cash cheques", async()=>{
  const {compile}=await gateway;
  const edit=changes=>compile({table:"project_management_ledger",action:"updateRows",filters:{id:"sample"},changes},"admin")[0];
  const base={category:"Cheque",debit:200000,credit:0,memo:"CHEQUE_STATUS:CASHED"};
  for(const changes of [{...base,category:"Cash"},{...base,memo:"Note\nCHEQUE_STATUS:CASHED"},
      {...base,memo:"CHEQUE_STATUS:CASHED-LATER"},{...base,debit:0,credit:400},{memo:base.memo}]){
    assert.doesNotMatch(edit(changes).sql,/"cheque_status"|"payment_method"/);
  }
  assert.throws(()=>edit({...base,cheque_status:"on_hold"}));
});


test("D1 certificate issuance is host scoped and does not revive certificate requests",async()=>{
 const {managementRoute:m}=await import("../lib/management-routing.mjs");
 const {liveRoute:r}=await import("../lib/d1-routing.mjs");
 for(const [path,methods] of [["/api/certificates",["POST","PATCH"]],["/api/certificates/templates",["PATCH"]]]){
  for(const method of ["POST","PATCH","PUT","DELETE"]){
   assert.equal(m(path,method,true),methods.includes(method)?"controller":"");
   assert.equal(m(path,method,false),"");
   assert.equal(r(path,method,false),"block");
  }
 }
 for(const method of ["POST","PATCH","DELETE"])assert.equal(m("/api/certificate-requests",method,true),"");
 const source=require("node:fs").readFileSync("app/api/certificates/route.ts","utf8");
 assert.doesNotMatch(source,/selectRows\("certificate_requests"|updateRows\("certificate_requests"/);
});
test("certificate storage permits issuance only by admin, scoped lifecycle changes and append-only audit",async()=>{
 const {compile}=await gateway;
 const insert={table:"certificates",action:"insertRows",rows:[{certificate_code:"LVC-PRJ-20261215-ABC123",type:"project",status:"Active",name:"Fixture"}]};
 assert.match(compile(insert,"admin")[0].sql,/INSERT INTO "certificates"/);
 assert.throws(()=>compile(insert,"manager"));
 const edit={table:"certificates",action:"updateRows",filters:{certificate_code:"LVC-PRJ-20261215-ABC123"},changes:{status:"Revoked",revoked_reason:"Fixture"}};
 for(const role of ["admin","manager"]){
  assert.match(compile(edit,role)[0].sql,/UPDATE "certificates"/);
  assert.throws(()=>compile({...edit,filters:{}},role));
  assert.throws(()=>compile({...edit,changes:{status:"Active"}},role));
  assert.throws(()=>compile({...edit,changes:{status:"Revoked",name:"Altered"}},role));
  assert.throws(()=>compile({...edit,action:"deleteRows"},role));
  assert.match(compile({table:"certificate_audit",action:"insertRows",rows:[{certificate_code:"fixture",action:"issued",actor:"fixture",details:{}}]},role)[0].sql,/INSERT INTO "certificate_audit"/);
  assert.throws(()=>compile({table:"certificate_audit",action:"deleteRows",filters:{id:"fixture"}},role));
  assert.throws(()=>compile({table:"certificate_requests",action:"updateRows",filters:{request_code:"fixture"},changes:{status:"Issued"}},role));
  assert.match(compile({table:"certificate_templates",action:"updateRows",filters:{template_key:"experience"},changes:{label:"Fixture"}},role)[0].sql,/UPDATE "certificate_templates"/);
 }
});


test("phase 7.0.1 restores only supported D1 content and proposal read routes",async()=>{
 const {managementRoute:m}=await import("../lib/management-routing.mjs");
 const {liveRoute:r}=await import("../lib/d1-routing.mjs");
 for(const path of ["/api/admin/website-content","/api/proposal-item-discounts"]){
  for(const method of ["GET","HEAD","POST","PUT","PATCH","DELETE"]){
   const allowed=["GET","HEAD"].includes(method)||(path==="/api/admin/website-content"&&method==="PUT");
   assert.equal(m(path,method,true),allowed?"controller":"");
   assert.equal(m(path,method,false),"");
   assert.equal(r(path,method,false),"block");
  }
 }
 assert.equal(m("/api/proposal-conversion","POST",true),"controller");
 assert.equal(m("/api/proposal-conversion","GET",true),"controller");
 assert.equal(m("/api/proposal-conversion","DELETE",true),"");
 assert.equal(m("/api/proposal-conversion","POST",false),"");
 assert.equal(m("/api/admin/whatsapp","POST",true),"");
 const source=require("node:fs").readFileSync("app/api/admin/website-content/route.ts","utf8");
 assert.doesNotMatch(source,/supabase\.co|callContent\(/);
 assert.match(source,/updateRows\("website_content_settings", \{ id: "default" \}/);
});
test("website content updates are singleton-scoped, admin-only and cannot insert or delete",async()=>{
 const {compile}=await gateway;
 const q={table:"website_content_settings",action:"updateRows",filters:{id:"default"},changes:{content:{headline:"Fixture"},updated_by:"Fixture admin"}};
 const [s]=compile(q,"admin");
 assert.match(s.sql,/UPDATE "website_content_settings" SET/);
 assert.equal(s.args.at(-1),"default");
 for(const role of ["manager","employee","client"])assert.throws(()=>compile(q,role));
 for(const invalid of [{...q,filters:{}},{...q,filters:{id:"other"}},{...q,inFilters:{id:["other"]}},{...q,changes:{...q.changes,id:"other"}},{...q,changes:{content:"raw",updated_by:"Fixture"}},{...q,changes:{content:{},updated_by:"Fixture"}},{...q,action:"deleteRows"},{...q,action:"insertRows",rows:[{id:"default"}]}])assert.throws(()=>compile(invalid,"admin"));
});

test("native PM snapshot batches six scoped reads with unchanged compiler semantics", async () => {
  const {projectManagementSnapshot,compile}=await gateway;
  const projectId="fixture-pm";
  const calls=[];
  const db={
    prepare(sql){return {bind(...args){const item={sql,args};calls.push(item);return item;}}},
    async batch(stmts){assert.equal(stmts.length,6);return stmts.map((_,i)=>({success:true,results:[{id:"fixture-"+i}]}));}
  };
  const data=await projectManagementSnapshot(db,{projectId},"manager");
  assert.deepEqual(Object.keys(data),["ledger","transactions","expenses","summary","contracts","bills"]);
  const filters={project_id:projectId};
  const queries=[
    {table:"project_management_ledger",filters,order:"entry_date:asc",limit:10000},
    {table:"transactions",filters,order:"transaction_date:asc",limit:5000},
    {table:"expenses",filters,order:"expense_date:asc",limit:5000},
    {table:"project_management_summary",filters,limit:1},
    {table:"project_contractor_contracts",filters:{...filters,active:true},order:"category:asc",limit:500},
    {table:"project_contractor_bills",filters,order:"bill_date:asc",limit:5000}
  ];
  assert.deepEqual(calls,queries.map(q=>compile({...q,action:"selectRows"},"manager")[0]));
  assert.equal(data.ledger[0].id,"fixture-0");
  assert.ok(calls.every(q=>/^SELECT /.test(q.sql)&&q.args[0]===projectId));
});
test("native PM snapshot rejects unprivileged roles and arbitrary query input", async()=>{
  const {projectManagementSnapshot}=await gateway;
  const db={prepare(){throw Error("unexpected database access");}};
  for(const role of ["client","employee",null])await assert.rejects(projectManagementSnapshot(db,{projectId:"p"} ,role),/Invalid operation/);
  for(const input of [null,{}, {projectId:""},{projectId:"p",table:"payments"},{projectId:"p",limit:1},{projectId:1}])
    await assert.rejects(projectManagementSnapshot(db,input,"admin"),/Invalid operation/);
});
test("native PM snapshot cannot accept partial batch results",async()=>{
  const {projectManagementSnapshot}=await gateway;
  const db={prepare(){return {bind(){return {};}}},async batch(){return []}};
  await assert.rejects(projectManagementSnapshot(db,{projectId:"p"},"admin"),/Invalid operation/);
});
test("native PM snapshot rollout is explicitly gated and keeps legacy accounting",()=>{
  const fs=require("node:fs");
  const helper=fs.readFileSync("lib/d1-management.ts","utf8");
  const legacy=fs.readFileSync("app/api/project-management/legacy.ts","utf8");
  assert.match(helper,/LANDVIEW_PM_NATIVE_READ !== "1"/);
  assert.match(helper,/managementData\("projectManagementSnapshot", \{input:\{projectId\}\}\)/);
  assert.match(legacy,/isManagement\(user\) \? await projectManagementSnapshot\(selected.id\) : null/);
  assert.match(legacy,/snapshot\?\.ledger \?\? await selectRows/);
  assert.match(legacy,/const entries = calculate\(rows\)/);
});

test("PM parity reports only diagnostics and detects mismatch or concurrent changes",async()=>{
 const {projectManagementParity}=await gateway;
 for(const mode of ["match","mismatch","changed"]){
  let batched=false, reads=0;
  const db={prepare(sql){assert.match(sql,/^SELECT /);return {bind(...args){assert.equal(args[0],"fixture");return {async all(){reads++;return {success:true,results:[{id:mode==="changed"&&batched?"changed":"fixture"}]}}}}}},async batch(stmts){batched=true;assert.equal(stmts.length,6);return stmts.map(()=>({success:true,results:[{id:mode==="mismatch"?"different":"fixture"}]}))}};
  const result=await projectManagementParity(db,{projectId:"fixture"},"admin");
  assert.equal(reads,12);
  assert.equal(result.stable,mode!=="changed");
  assert.equal(result.match,mode==="match");
  assert.deepEqual(Object.keys(result).sort(),["batchMs","checked","match","stable"]);
  assert.equal(result.checked.length,6);
 }
});
test("PM parity rejects unauthorized roles before any database read",async()=>{
 const {projectManagementParity}=await gateway;
 const db={prepare(){throw Error("unexpected database access")}};
 for(const role of ["client","employee",null])await assert.rejects(projectManagementParity(db,{projectId:"fixture"},role),/Invalid operation/);
});
