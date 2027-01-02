const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("project creation and reclassification protect writes with a session, management role and origin", () => {
  for (const path of ["app/api/projects/new/route.ts","app/api/projects/reclassify/route.ts","app/api/projects/locations/route.ts"]) {
    const src = read(path);
    assert.match(src,/requireLocalSession\(request\)/, path);
    assert.match(src,/MANAGE_ROLES\.has\(roleOf\(user\)\)/,path);
    const post = src.split("export async function POST")[1] || "";
    assert.match(post,/sameOrigin\(request\)/,path);
    assert.match(post,/MANAGE_ROLES\.has\(roleOf\(user\)\)/,path);
  }
});

test("employee location endpoints reject other roles and old workflow data is unavailable", async () => {
  const { managementRoute } = await import("../lib/management-routing.mjs");
  const { liveRoute } = await import("../lib/d1-routing.mjs");
  assert.equal(managementRoute("/api/employee-workspace","GET",true),"");
  assert.equal(liveRoute("/api/employee-workspace","GET",true),"block");
  const location = read("app/api/employee/location-check/route.ts");
  assert.match(location,/roleOf\(user\) !== "employee"/);
  assert.match(location,/if \(!sameOrigin\(request\)\)/);
  const manager = read("app/api/admin/employee-location-check/route.ts");
  assert.match(manager,/MANAGE_ROLES\.has\(roleOf\(user\)\)/);
  assert.match(manager,/if \(!sameOrigin\(request\)\)/);
});

test("site-visit media processing is admin capability-gated, not merely UI-hidden", () => {
  const src=read("app/api/admin/site-visits/media-queue/route.ts");
  assert.match(src,/requireApiCapability\(request, "siteVisits\.media\.view"\)/);
  assert.match(src,/requireApiCapability\(request, "siteVisits\.media\.process"\)/);
  assert.match(src,/requireApiCapability\(request, "siteVisits\.media\.retry"\)/);
  assert.match(src,/if \(!validOrigin\(request\)\)/);
});

test("project reference image mutations require management roles and same-origin", () => {
  const src=read("app/api/admin/project-reference-images/route.ts");
  assert.match(src,/requireLocalSession\(request\)/);
  assert.match(src,/\["admin","manager"\]\.includes\(role\)/);
  for(const method of ["POST","DELETE"]){
    const handler=src.split("export async function "+method)[1]?.split("export async function ")[0]||"";
    assert.match(handler,/sameOrigin\(request\)/,method);
    assert.match(handler,/actor\(request,true\)/,method);
  }
});

test("employee WhatsApp control resolves employee identity from authenticated session", async () => {
  const ts=require("typescript");
  const {NextRequest,NextResponse}=require("next/server");
  const src=read("app/api/employee-whatsapp/route.ts");
  const output=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  let user=null;
  let identityCalls=0;
  const deps={
    "@/lib/whatsapp-host-backoff":{whatsappHostFetch:async()=>{throw Error("Unexpected outbound call")}},
    "next/server":{NextRequest,NextResponse},
    "@/lib/local-session":{requireLocalSession:async()=>user,roleOf:u=>u.role,userIdOf:u=>u.userId},
    "@/lib/employee-whatsapp-identity":{employeeWhatsAppIdentity:async()=>{identityCalls++;return {active:false}},normalizeWhatsAppPhone:x=>x},
    "@/lib/supabase-data":{selectRows:async()=>[]}
  };
  const exports={};
  new Function("exports","require",output)(exports,name=>{if(!(name in deps))throw Error(name);return deps[name]});
  const origin="https://app.landview.com.bd";
  const send=(body,from=origin)=>exports.POST(new NextRequest(origin+"/api/employee-whatsapp",{method:"POST",headers:{origin:from,"content-type":"application/json"},body:JSON.stringify(body)}));
  assert.equal((await send({action:"reset"})).status,401);
  user={role:"employee",employeeId:"EMP-0004"};
  assert.equal((await send({action:"reset",employeeId:"EMP-0001"})).status,403);
  assert.equal((await send({action:"reset"},"https://other.example")).status,403);
  assert.equal((await exports.GET(new NextRequest(origin+"/api/employee-whatsapp?employeeId=EMP-0001"))).status,403);
  user={role:"client",employeeId:"EMP-0004"};
  assert.equal((await send({action:"reset"})).status,403);
  user={role:"manager",employeeId:"EMP-0004"};
  assert.equal((await send({action:"reset",employeeId:"EMP-0001"})).status,403);
  assert.equal(identityCalls,0);
  user={role:"employee",employeeId:"EMP-0004"};
  assert.equal((await send({action:"reset"})).status,409);
  assert.equal(identityCalls,1);
  user={role:"admin"};
  assert.equal((await send({action:"reset",employeeId:"EMP-9999"})).status,400);
});
