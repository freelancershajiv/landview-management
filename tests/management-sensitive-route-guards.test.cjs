const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
const read = path => fs.readFileSync(path, "utf8");
const moduleRef = {exports:{}};
vm.runInNewContext(ts.transpileModule(read("lib/permissions.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:moduleRef,exports:moduleRef.exports});
const {hasCapability} = moduleRef.exports;
test("sensitive workspaces are guarded on the server and retain existing role policy",()=>{
  for(const [route,cap] of [["access","access.manage"],["security","security.manage"],["whatsapp","whatsapp.manage"]]) {
    assert.ok(read("app/admin/"+route+"/layout.tsx").includes('await requirePortalCapability("'+cap+'")'));
    assert.equal(hasCapability("admin",cap),true);
    assert.equal(hasCapability("manager",cap),route==="whatsapp");
    assert.equal(hasCapability("employee",cap),false);
    assert.equal(hasCapability("client",cap),false);
  }
  assert.match(read("app/admin/accounts/entry/layout.tsx"),/requirePortalSession\(\["admin"\]\)/);
  assert.doesNotMatch(read("components/management-role-policy-enforcer.tsx"),/router\.replace/);
  assert.match(read("components/management-shell-v5.tsx"),/capability: "whatsapp.manage"/);
});
