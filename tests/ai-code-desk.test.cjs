const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
test("AI desk and proxy both require admin", () => {
  for (const path of ["app/admin/ai/page.tsx","app/api/admin/ai/route.ts"]) {
    assert.match(fs.readFileSync(path,"utf8"), /await requirePortalSession\(\["admin"\]\)/);
  }
});
test("Fixed bridge, no redirects or dynamic HTML", () => {
  const route = fs.readFileSync("app/api/admin/ai/route.ts","utf8");
  assert.match(route,/https:\/\/ai-bridge\.landview\.com\.bd\/ask/);
  assert.match(route,/redirect:"error"/);
  assert.doesNotMatch(fs.readFileSync("app/admin/ai/code-desk.tsx","utf8"),/dangerouslySetInnerHTML|localStorage|sessionStorage/);
});
