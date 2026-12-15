const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
function load(path,names,imports={}){
  const src=fs.readFileSync(path,"utf8").replace(/^import .*$/gm,"").replaceAll("export ","");
  const strip=require("node:module").stripTypeScriptTypes;
  const code=strip?strip(src):require("typescript").transpile(src,{target:8});
  return new Function(...Object.keys(imports),code+";return {"+names+"}")(...Object.values(imports));
}
const model=load("lib/project-register.ts","projectList,projectChanges,drive,pageSize,settingsFields");
test("register filters and numeric ordering",()=>{
  const rows=Array.from({length:156},(_,i)=>({project_code:"LV-"+String(i+1).padStart(3,"0"),lifecycle_phase:i<93?"Completed":"Design Stage",project_type:i===155?"Commercial":"Residential",phone_number_snapshot:i===155?"018 1234 5678":""}));
  const all=model.projectList(rows,"All","","","");
  assert.equal(all.length,156);assert.equal(all[0].project_code,"LV-156");assert.equal(all.slice(model.pageSize)[0].project_code,"LV-131");
  assert.equal(model.projectList(rows,"Ongoing","","","").length,63);
  assert.equal(model.projectList(rows,"Completed","","","").length,93);
  for(const q of ["lv156","LV-156","01812345678"])assert.equal(model.projectList(rows,"All",q,"Design Stage","Commercial").length,1);
  assert.equal(model.drive({drive_folder_url:"javascript:bad"}),"");
});
test("edits do not alter IDs, billing or workflow fields",()=>{
  assert.deepEqual(model.projectChanges({location:"  Feni  "}),{location:"Feni"});
  for(const k of ["project_code","design_bill","lifecycle_phase","public_display","client_user_id"])assert.throws(()=>model.projectChanges({[k]:"1"}));
  assert.throws(()=>model.projectChanges({site_latitude:"94"}));
  assert.equal(model.projectChanges({phone_number_snapshot:"01900000000"}).whatsapp_updates_enabled,false);
});
test("project register allows only management GET and PATCH",async()=>{
  const {managementRoute}=await import("../lib/management-routing.mjs");
  for(const method of ["GET","PATCH","POST","PUT","DELETE"]){
    assert.equal(managementRoute("/api/admin/project-register",method,true),["GET","PATCH"].includes(method)?"controller":"");
    assert.equal(managementRoute("/api/admin/project-register",method,false),"");
  }
});
test("scoped reads, role checks, optimistic updates and protected visit tasks",async()=>{
  const project={project_code:"LV-157",id:"p",updated_at:"v2"};
  let role="admin",reads=[],writes=[],visit=false;
  const {mergeRolePermissions}=load("lib/role-permissions.ts","mergeRolePermissions");
  const {GET,PATCH}=load("app/api/admin/project-register/route.ts","GET,PATCH",{
    ...model,mergeRolePermissions,NextResponse:{json:(body,opts)=>({...body,status:opts.status})},roleOf:u=>u.role,requireLocalSession:async()=>({role,userId:"x"}),
    selectRows:async(t,q)=>{reads.push([t,q]);return t==="projects"?[project]:t==="tasks"?[{task_code:"T",task_type:visit?"Site Visit":null,updated_at:"v1"}]:[]},
    updateRows:async(t,f,c)=>{writes.push([t,f,c]);return [project]}
  });
  const req=(query="",body={})=>({nextUrl:new URL("https://app.landview.com.bd/api/admin/project-register?"+query),headers:new Headers({origin:"https://app.landview.com.bd","content-type":"application/json"}),json:async()=>body});
  assert.equal((await GET(req())).status,200);assert.equal(reads.length,1);
  await GET(req("code=LV-157&view=visits"));assert.equal(reads.at(-1)[1].filters.project_id,"p");
  const edit={action:"edit",version:"v2",code:"LV-157",changes:{location:"Feni"}};
  role="employee";assert.equal((await GET(req())).status,403);
  role="manager";assert.equal((await PATCH(req("",edit))).status,403);
  role="admin";assert.equal((await PATCH(req("",{...edit,version:"v0"}))).status,409);
  assert.equal(writes.length,0);
  assert.equal((await PATCH(req("",edit))).status,200);
  assert.deepEqual(writes[0],["projects",{project_code:"LV-157",updated_at:"v2"},{location:"Feni"}]);
  const task={action:"task",code:"LV-157",employee:"",task:"T",version:"v1",changes:{status:"Completed",progress:70,start_date:"",due_date:"",description:"test"}};
  visit=true;assert.equal((await PATCH(req("",task))).status,409);
  visit=false;assert.equal((await PATCH(req("",task))).status,200);
  assert.equal(writes[1][1].project_id,"p");assert.equal(writes[1][2].progress,100);assert.equal(writes[1][2].task_title,undefined);
});
