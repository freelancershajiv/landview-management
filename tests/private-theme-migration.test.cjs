const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");
const theme = read("app/private-theme.css");

test("high-traffic Admin screens use scoped CSS files instead of inline style injection", () => {
  for (const [page, stylesheet, root] of [
    ["app/admin/projects/layout.tsx","app/admin/projects/projects-navigation.css",".projects-section-nav"],
    ["app/admin/finance/due-bills/page.tsx","app/admin/finance/due-bills/due-bills.css",".due-page"],
    ["app/admin/finance/workspace/page.tsx","app/admin/finance/workspace/billing-workspace.css",".b2-shell"],
    ["app/admin/finance/bills/page.tsx","app/admin/finance/bills/bill-manager.css",".bm-page"]
  ]) {
    const markup = read(page);
    const css = read(stylesheet);
    assert.ok(markup.includes('import "./' + stylesheet.split("/").at(-1) + '";'), page + " must import its stylesheet");
    assert.doesNotMatch(markup, /<style\b/);
    assert.ok(css.includes(root), stylesheet + " must retain route geometry");
    assert.match(css, /\.portal-admin/);
    assert.doesNotMatch(css, /\bfetch\s*\(|@media print|@page|create table|alter table/i);
  }
});

test("V6 project register and dashboard share one scoped token-based stylesheet", () => {
  const index = read("app/admin/projects/page.tsx");
  const detail = read("app/admin/projects/[projectId]/page.tsx");
  const shared = read("app/admin/projects/register-ui.tsx");
  const css = read("app/admin/projects/register-v6.css");
  assert.match(index, /from "\.\/register-ui"/);
  assert.match(detail, /from "\.\.\/register-ui"/);
  assert.match(shared, /import "\.\/register-v6\.css";/);
  for (const page of [index, detail, shared]) assert.doesNotMatch(page, /<style\b/);
  for (const page of [index, detail]) assert.match(page, /className="pr6"/);
  assert.match(css, /^\.pr6\{/);
  for (const token of ["--lv-border-default","--lv-text-primary","--lv-surface-panel","--lv-text-secondary","--lv-brand-text","--lv-brand-primary","--lv-text-inverse"])
    assert.ok(css.includes("var(" + token), "missing central theme token " + token);
  assert.match(css, /@container\(max-width:820px\)/);
  assert.match(css, /:focus-visible\{outline:3px solid/);
  assert.doesNotMatch(css, /\bfetch\s*\(|@media print|@page|create table|alter table/i);
});

test("Admin shortcut links adopt the explicit shared button variant", () => {
  const page = read("app/admin/page.tsx");
  assert.match(page, /LVButtonLink/);
  assert.match(page, /variant="soft"/);
  assert.doesNotMatch(page, /shortcutStyle|style=\{shortcutStyle\}/);
});

test("finance aliases and high-traffic palettes have one central owner", () => {
  const pf = read("app/projectmanagement/project-finance-theme-authority.css");
  const pmx = read("app/projectmanagement/project-management-workspace-v2.css");
  assert.doesNotMatch(pf, /--pf-bg\s*:/);
  assert.doesNotMatch(pmx, /--pmx-surface\s*:/);
  for (const token of [
    "--pf-bg:", "--pf-surface:", "--pf-brand:", "--pmx-surface:", "--pmx-red:",
    "--pmx-warning:", "--lv-surface-input:", "--lv-border-subtle:"
  ]) assert.ok(theme.includes(token), "missing semantic alias " + token);
  for (const selector of [
    ".lv-clean-dashboard", ".projects-register", ".projects-section-nav",
    ".due-page", ".b2-shell", ".bm-page", ".pc", ".pf-redesign"
  ]) assert.ok(theme.includes(selector), "missing centralized module " + selector);
  assert.doesNotMatch(theme, /\bfetch\s*\(|@media print|@page/);
});

test("WhatsApp pages inherit the central private theme without changing delivery APIs", () => {
  const layout = read("app/admin/whatsapp/layout.tsx");
  const pairing = read("components/whatsapp-account-inbox.tsx");
  const operations = read("components/whatsapp-operations-panel.tsx");
  assert.match(layout, /lv-wa-workspace/);
  assert.match(read("components/whatsapp-dashboard.tsx"), /lv-wa-center-nav/);
  assert.match(layout, /whatsapp-center.css/);
  for (const selector of [".lv-wa-workspace",".lv-wa-card",".lv-wa-badge",".lv-wa-conversation",".lv-wa-qr-row",".lv-wa-inbox-grid",".lv-wa-operations-page",".lv-wa-tab",".lv-wa-table"]) {
    assert.ok(theme.includes(selector), "Central WhatsApp theme is missing " + selector);
  }
  for (const screen of [pairing,operations]) {
    assert.match(screen, /className="lv-wa-page/);
    assert.match(screen, /data-lv-button=/);
    assert.doesNotMatch(screen, /<style\b|@media print/);
  }
  assert.match(pairing, /EmployeeWhatsAppConnect/);
  assert.match(read("components/employee-whatsapp-connect.tsx"), /\/api\/employee-whatsapp/);
  assert.match(pairing, /\/api\/admin\/whatsapp\/client\?mode=conversations/);
  assert.match(pairing, /\/api\/admin\/whatsapp/);
  assert.match(operations, /\/api\/admin\/whatsapp\?mode=ops/);
  assert.match(operations, /post\("retry_all_failed"/);
  assert.match(pairing, /sendReply/);
});
