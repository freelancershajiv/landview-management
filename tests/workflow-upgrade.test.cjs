const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { match, compile } = require("next/dist/compiled/path-to-regexp");
const { matchHas } = require("next/dist/shared/lib/router/utils/prepare-destination");

const read = (file) => fs.readFileSync(file,"utf8");
const origin = "https://app.landview.com.bd";

// Exercise the actual handlers against local records. No database or transport.
function load(path, modules = {}) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("require", "exports", outputText)(name => {
    if (name === "next/server") return require(name);
    if (Object.hasOwn(modules,name)) return modules[name];
    throw new Error("Unexpected import " + name);
  }, exports);
  return exports;
}

test("old bookmarks go directly to Projects and preserve only valid IDs as destinations", async () => {
  const rules = await load("next.config.ts").default.redirects();
  // Next's experimental config tester drops named captures from query conditions.
  // Use the same path and condition matchers as the server, retaining both sets.
  function redirectFor(path) {
    const { pathname, searchParams } = new URL(path,origin);
    for (const rule of rules) {
      const found = match(rule.source)(pathname);
      if (!found) continue;
      const params = matchHas({headers:{host:"app.landview.com.bd"}}, Object.fromEntries(searchParams),rule.has,rule.missing);
      if (!params) continue;
      assert.equal(rule.permanent,false);
      return compile(rule.destination)({...found.params,...params});
    }
    return null;
  }
  for (const [path, target] of [
    ["/admin/workflow", "/admin/projects"],
    ["/admin/project-operations", "/admin/projects"],
    ["/admin/project-operations/overview", "/admin/projects"],
    ["/admin/project-operations/project-workflow", "/admin/projects"],
    ["/admin/project-operations/proposal-workflow", "/admin/projects"],
    ["/admin/project-operations/document-register", "/admin/projects"],
    ["/admin/project-operations/by-service?project=LV-157", "/admin/projects/LV-157"],
    ["/admin/project-operations/by-project?projectId=LV-072", "/admin/projects/LV-072"],
    ["/admin/workflow?fileId=LV-1000", "/admin/projects/LV-1000"],
    ["/admin/workflow?fileId=LV-002%2Fsettings", "/admin/projects"],
    ["/admin/workflow?project=https://example.org/", "/admin/projects"],
    ["/admin/todo", "/admin/projects"],
    ["/admin/municipality-file-pass", "/admin/projects"],
  ]) {
    assert.equal(redirectFor(path),target,path);
  }
  for (const path of ["/admin/projects", "/admin/projects/LV-157", "/admin/proposals", "/projectmanagement"]) {
    assert.equal(redirectFor(path),null,path);
  }
});

test("no standalone Workflow route, board, employee tab, dashboard card or active shortcut", () => {
  const surfaces = [
    "app/login/page.tsx", "app/client/page.tsx", "components/billing-invoice-center.tsx",
    "components/management-shell-v5.tsx", "components/admin-dashboard-clean.tsx",
    "components/project-management-redesign.tsx", "components/linked-work-action.tsx",
    "components/proposal-status-controls.tsx", "components/employee-portal-shell.tsx",
    "components/employee-command-center.tsx", "components/role-portal-shell.tsx",
    "app/admin/projects/page.tsx", "app/admin/projects/[projectId]/page.tsx",
    "app/admin/finance/workspace/page.tsx", "app/admin/finance/service-payments/receive-payment.tsx",
  ];
  for (const file of surfaces) {
    assert.doesNotMatch(read(file), /\/admin\/(?:workflow|project-operations)|\/employee#workflow|\?tab=workflow|\/api\/(?:service-workflow|workflow|employee-workspace)|"Workflow"|>Project Workflow<|>Workflow\b|No workflow services|Project workflow"/,file);
  }
  for (const path of ["app/admin/projects/[projectId]/layout.tsx", "app/admin/proposals/[proposalId]/page.tsx", "app/admin/projects/[projectId]/lifecycle/page.tsx"]) {
    assert.doesNotMatch(read(path),/LinkedWorkPanel|ProjectTaskCenter|ProjectLifecycleAutoAdvance/);
  }
  assert.doesNotMatch(read("components/employee-command-center.tsx"), /workflow|workbook/i);
  assert.doesNotMatch(read("lib/role-permissions.ts"), /label: "Workflow|group: "Workflow/);
  assert.match(read("app/admin/projects/[projectId]/page.tsx"), /workflow:"overview"/);
  assert.match(read("components/proposal-status-controls.tsx"), /\/admin\/projects\/\$\{encodeURIComponent\(result\.projectId\)\}/);
  for (const path of ["admin/workflow/page.tsx","admin/project-operations/overview/page.tsx","api/workflow/route.ts","api/admin/workflow/overview/route.ts","api/service-workflow/route.ts"]) {
    assert.equal(fs.existsSync("app/"+path),false,path);
  }
});

test("all old Workflow methods stop before reaching a controller on either host", async () => {
  const { managementRoute } = await import("../lib/management-routing.mjs");
  const { liveRoute } = await import("../lib/d1-routing.mjs");
  for (const id of ["workflow","service-workflow","admin/workflow/overview","admin/todo/workflow","employee-workspace"]) {
    for (const method of ["GET","HEAD","POST","PUT","PATCH","DELETE"]) {
      for (const app of [true,false]) {
        assert.equal(managementRoute("/api/"+id,method,app),"");
        assert.equal(liveRoute("/api/"+id,method,app),"block");
      }
    }
  }
});

test("stale sheet reads, workflow edits and generic task commands do not reach a data source", async () => {
  const { GET, POST } = load("app/api/landview-hybrid/route.ts", {
    "../landview/route": {}, "@/lib/local-session": {}, "@/lib/supabase-data": {},
  });
  for (const query of ["action=getFinanceSheet&tab=Workflow", "action=getErpRecords&module=%20TASKS%20"]) {
    const r = await GET(new NextRequest(origin+"/api/landview?"+query));
    assert.equal(r.status,410);
    assert.equal(r.headers.get("cache-control"),"no-store");
  }
  for (const action of ["createErpRecord","updateErpRecord","getFinanceSheet"]) {
    const body = action==="getFinanceSheet" ? {action,tab:"Workflow",workflowOp:"update"} : {action,module:"tasks"};
    const r = await POST(new NextRequest(origin+"/api/landview", {
      method:"POST", headers: {origin,"Content-Type":"application/json"}, body:JSON.stringify(body),
    }));
    assert.equal(r.status,410);
  }
});

test("project handover remains scoped, uses existing role denials and excludes visits", async () => {
  let role = "manager", revoked = true;
  const reads = [];
  const { GET } = load("app/api/admin/project-register/route.ts", {
    "@/lib/project-register":load("lib/project-register.ts"),
    "@/lib/role-permissions":load("lib/role-permissions.ts"),
    "@/lib/local-session": {roleOf:u=>u.role, requireLocalSession:async()=>({role,userId:"user"})},
    "@/lib/supabase-data": {selectRows:async (table, options)=>{
      reads.push(table);
      if (table==="app_permissions") return revoked ? [{permission:"workflow.view",status:"Inactive"}] : [];
      if (table==="projects") return [{id:"p",project_code:"LV-157"}];
      if (table==="tasks" || table==="project_employees") assert.deepEqual(options.filters,{project_id:"p"});
      if (table==="tasks") return [{task_type:"Site Visit"},{task_type:"Design"}];
      return [];
    }},
  });
  const get = view => GET(new NextRequest(origin+"/api/admin/project-register?code=LV-157&view="+view));
  assert.equal((await get("workflow")).status,410);
  assert.equal((await get("handover")).status,403);
  assert.equal(reads.includes("tasks"),false);
  role="employee";
  assert.equal((await get("handover")).status,403);
  role="manager";
  revoked=false;
  const result = await get("handover");
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).data.tasks,[{task_type:"Design"}]);
  assert.match(read("app/admin/projects/[projectId]/project-controls.tsx"),/expanded \? endpoint.*view=handover/);
});

test("payment selection still lists billed projects only, with no Workflow call", async () => {
  const tables = {
    projects:[1,2,3,4].map(id=>({id,project_code:"LV-00"+id,project_name:"Project "+id})),
    bills:[{project_id:1,status:"Issued",amount:"1,000"},{project_id:2,status:"Void",amount:1500},
      {project_id:3,status:"Paid",amount:"0",discount:"100"},{project_id:4,status:"Issued",amount:0}],
  };
  let role="client";
  const reads = [];
  const { GET } = load("app/api/billing/project-workspace/route.ts", {
    "@/lib/local-session":{requireLocalSession:async()=>({role}), roleOf:u=>u.role},
    "@/lib/supabase-data":{selectRows:async t=>{reads.push(t);return tables[t];}},
    "@/lib/billing-v2":{}, "@/lib/billing-adjusted-financials":{},
  });
  const get = () => GET(new NextRequest(origin+"/api/billing/project-workspace?mode=billed-projects"));
  assert.equal((await get()).status,403);
  assert.deepEqual(reads,[]);
  role="admin";
  const r=await get();
  assert.equal(r.status,200);
  assert.deepEqual((await r.json()).data.projects.map(p=>p.projectId),["LV-001","LV-003"]);
  assert.deepEqual(reads,["projects","bills"]);
});
