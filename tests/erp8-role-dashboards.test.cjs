const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = (path) => fs.readFileSync(path, "utf8");
test("shared brand uses the actual local logo and correct firm name in each dashboard", () => {
  const brand = read("components/dashboard-brand.tsx");
  assert.match(brand, /src="\/land-view-logo\.svg"/);
  assert.match(brand, /Architects &amp; Engineers/);
  assert.ok(fs.existsSync("public/land-view-logo.svg"));
  for (const path of ["components/admin-dashboard-clean.tsx", "components/employee-command-center.tsx", "app/client/page.tsx"]) assert.match(read(path), /<DashboardBrand workspace=/);
});
test("server role gates and existing role-scoped data remain in use", () => {
  for (const [role, gate] of [["admin", '["admin", "manager"]'], ["employee", '["employee"]'], ["client", '["client"]']]) {
    const layout = read("app/"+role+"/layout.tsx");
    assert.ok(layout.includes("requirePortalSession("+gate+")"));
    assert.ok(layout.includes('import "../private-theme.css"'));
    assert.ok(!layout.includes("erp8-workspace.css"), "use the single private theme entrypoint");
  }
  const employee = read("components/employee-portal-shell.tsx");
  assert.ok(employee.indexOf('<EmployeeCommandCenter view="dashboard" />') < employee.indexOf('<EmployeeSiteVisitAssignments showRecordButton />'));
  const client = read("app/client/page.tsx");
  assert.ok(client.includes("/api/client-access"));
  assert.ok(client.includes("ProjectReceiptHistory"));
  assert.ok(client.includes("ClientCertificateCenter"));
  assert.ok(client.indexOf("className={styles.middleGrid}") < client.indexOf('id="finance-update"'));
  const management = read("components/admin-dashboard-clean.tsx");
  assert.ok(management.includes("/api/management-dashboard"));
  assert.ok(management.includes("Object.entries(counts)"));
});
test("workspace styling is screen only and does not introduce external requests", () => {
  const theme = read("app/private-theme.css");
  const marker = "/* ERP 8.0 — screen-only workspace design.";
  assert.ok(theme.includes(marker));
  const css = theme.slice(theme.indexOf(marker));
  assert.match(css, /@media screen/);
  assert.doesNotMatch(css, /https?:|@import|fetch\(/);
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(css, /@media\(max-width:760px\)/);
});
