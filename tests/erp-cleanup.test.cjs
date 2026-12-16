const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { match } = require("next/dist/compiled/path-to-regexp");
const read = path => fs.readFileSync(path, "utf8");
function load(path) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function("exports", outputText)(exports);
  return exports;
}

test("retired pages keep working bookmarks without compiling another page", async () => {
  const rules = await load("next.config.ts").default.redirects();
  const redirects = [
    ["/admin/projects", ["admin/projects/legacy","admin/registers","admin/todo","admin/municipality-file-pass"]],
    ["/admin", ["admin/expenses","admin/management-analytics"]],
    ["/admin/certificates", ["admin/certificate-requests","admin/certificate-requests/[requestId]/issue"]],
    ["/admin/billing", ["admin/municipality-accounts","admin/municipality-accounts/[fileId]",
      ...["","/3d","/digital-survey","/electrical","/ledgers","/new","/soil-test"].map(p => "admin/finance/outsourcing"+p)]],
    ["/admin/billing/invoice-center", ["admin/finance/invoices","admin/cloudflare-invoice-preview"]],
    ["/billing", ["cloudflare-auth-preview","cloudflare-auth-preview/billing"]],
    ["/admin/billing/integrity", ["admin/action-center"]],
    ["/projectmanagement/expenses", ["projectmanagement/sattapur"]],
    ["/admin/public-portfolio", ["admin/projects/website-curation","admin/projects/website-readiness"]],
    ["/admin/website?section=testimonial", ["admin/public-testimonials"]],
  ];
  for (const [target, pages] of redirects) {
    for (const page of pages) {
      const path = "/" + page.replace(/\[\w+\]/, "LV-157");
      const rule = rules.find(r => !r.has && match(r.source)(path));
      assert.equal(rule?.destination, target, path);
      assert.equal(rule.permanent, false, path);
      assert.equal(fs.existsSync("app/" + page + "/page.tsx"), false, page);
    }
  }
  assert.equal(rules.some(r => !r.has && match(r.source)("/admin/website-analytics")), false, "restored analytics must not redirect");
  assert.ok(fs.existsSync("app/admin/website-analytics/page.tsx"));
  for (const path of ["app/admin/finance/invoices/invoice.module.css", "app/admin/finance/invoice-center/page.tsx",
    "app/admin/certificates/page.tsx","app/projectmanagement/expenses/page.tsx", "app/admin/public-portfolio/page.tsx"]) {
    assert.ok(fs.existsSync(path), path);
  }
});

test("retired permissions disappear even if prior grants remain in storage", () => {
  const roles = load("lib/role-permissions.ts");
  const retired = ["expenses.submit","expenses.view_all","expenses.approve","municipality.view","municipality.edit",
    "municipality.expense_add","municipality.send_main", "analytics.view"];
  const overrides = Object.fromEntries(retired.map(k => [k,true]));
  for (const role of ["admin","manager","employee","client"]) {
    const grants = roles.mergeRolePermissions(role,overrides);
    for (const key of retired) {
      assert.equal(Object.hasOwn(grants,key),false,role+" "+key);
      assert.equal(roles.canRoleOverridePermission(role,key),false);
    }
  }
  const manager = roles.mergeRolePermissions("manager", { "workflow.view":false, "ledger.delete":true });
  assert.equal(manager["workflow.view"],false);
  assert.equal(manager["ledger.delete"],false);
  for (const key of ["projects.view","finance.view","ledger.view","site.view","documents.view","certificates.view","public.view"]) {
    assert.equal(manager[key],true,key);
  }
  assert.equal(roles.roleDefaultPermissions("employee")["finance.view"],false);
});

test("obsolete shortcuts are removed while retained actions stay available", () => {
  const site = read("components/site-visits-admin.tsx");
  const review = read("components/project-finance-reconciliation-dashboard.tsx");
  const leads = read("app/admin/website-leads/page.tsx");
  const controls = read("components/system-control-center.tsx");
  const projects = read("app/admin/projects/new/page.tsx") + read("app/admin/projects/missing-serials/page.tsx");
  assert.doesNotMatch(projects,/\/admin\/projects\/legacy|Legacy Registration/);
  assert.doesNotMatch(leads,/Conversion Analytics|\/admin\/website-analytics/);
  assert.doesNotMatch(controls,/\/admin\/registers/);
  assert.doesNotMatch(site+review,/workTaskHref|\/admin\/todo|Assign month-end review|Create project task for this finding/);
  assert.match(site,/LinkedWorkAction projectCode=\{visit\.Project_ID\}/);
  assert.match(review,/Export current review CSV/);
  assert.match(controls,/Project Lifecycle Control/);
  assert.match(leads,/\/admin\/public-portfolio/);
});

test("website navigation points to the portfolio and shared directory with a testimonials tab", () => {
  const nav = read("components/management-shell-v5.tsx");
  const layout = read("app/admin/projects/layout.tsx");
  for (const source of [nav,layout]) {
    assert.equal((source.match(/href(?:=|: )"\/admin\/public-portfolio"/g) || []).length, 1);
    assert.doesNotMatch(source,/website-curation|website-readiness/);
  }
  assert.match(nav,/href: "\/admin\/website"/);
  assert.match(read("components/management-billing.tsx"), /params.get\("section"\)==="testimonial"\?"testimonial":"content"/);
  assert.match(read("components/d1-directory.tsx"), /\["testimonial","Testimonials"\]/);
});

test("mobile header keeps Refresh and the quick action is the only New Project button above the cards", () => {
  const css=read("app/admin/admin-mobile-v5.css");
  const quick=read("components/admin-dashboard-clean.tsx").match(/<nav className="lv-clean-mobile-quick"[\s\S]*?<\/nav>/)[0];
  assert.equal((quick.match(/href="\/admin\/projects\/new"/g) || []).length,1);
  assert.match(css,/\.lv-clean-head-actions a\[href="\/admin\/projects\/new"\]\s*\{\s*display: none !important/);
});

// Restored analytics checks run within the existing ERP-retirement quality gate.
require("./visitor-analytics-restoration.test.cjs");
