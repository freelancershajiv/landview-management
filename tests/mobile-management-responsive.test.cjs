const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const read = (path) => fs.readFileSync(path, "utf8");
const shell = read("components/management-shell-v5.tsx");
// The original geometry remains in the base file; V4/V5 refinements moved to the final cascade layer.
const mobile = read("app/admin/admin-mobile-authority.css") + "\n" + read("app/admin/admin-mobile-v5.css");
const finance = read("app/projectmanagement/project-finance-mobile-authority.css");

test("Management mobile header has real branding and a working page finder", () => {
  assert.match(shell, /className="lv-mobile-brand"/);
  assert.match(shell, /aria-controls="lv-mobile-page-finder"/);
  assert.match(shell, /ref=\{mobileFindInputRef\}/);
  assert.match(shell, /setPageQuery\(event\.target\.value\)/);
  assert.match(shell, /searchablePages[\s\S]*visibleSidebar\.flatMap/);
  assert.match(shell, /router\.push\(href\)/);
  assert.doesNotMatch(shell, /<b>3<\/b>/, "never show a hard-coded unread notification count");
});

test("One authoritative mobile drawer replaces the conflicting inline fullscreen drawer", () => {
  assert.doesNotMatch(shell, /primary-nav\.open\{display:block!important;position:fixed/);
  assert.match(mobile, /width: min\(88vw, 360px\) !important/);
  assert.match(mobile, /body:has\(\.portal-admin\.portal-admin \.primary-nav\.open\)/);
  assert.match(mobile, /\.portal-admin\.portal-admin \.admin-mobile-account \{/);
  assert.match(mobile, /max-height:\s*min\(36dvh,\s*285px\)/);
});

test("Mobile screen keeps search, safe-area, touch targets and dock usable", () => {
  assert.match(mobile, /\.portal-admin\.portal-admin \.global-search \{\s*display:\s*none !important/);
  assert.match(mobile, /content: none !important/);
  assert.match(mobile, /lv-mobile-find-panel/);
  assert.match(mobile, /min-height: 44px !important/);
  assert.match(mobile, /\.lv-mobile-dock \{[\s\S]*?position:fixed !important/);
  assert.match(mobile, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,1fr\)\)/);
  assert.match(mobile, /body:has\(\.portal-admin\) \.lv-theme-switch/);
  assert.match(mobile, /@media screen and \(min-width:\s*901px\)/);
});

test("Finance tables swipe inside cards and summary adapts at phone widths", () => {
  assert.match(finance, /\.pmr-table-scroll/);
  assert.match(finance, /\.pmx-table-scroll/);
  assert.match(finance, /overflow-x: auto !important/);
  assert.match(finance, /@media screen and \(max-width: 560px\)/);
  assert.match(finance, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important/);
  assert.match(finance, /@media screen and \(max-width: 370px\)/);
});


test("Mobile form geometry excludes native toggles and modal descendants", () => {
  const authority = read("app/admin/admin-mobile-authority.css");
  const privateTheme = read("app/private-theme.css");
  assert.ok(authority.includes('input:not([type="checkbox"]):not([type="radio"])'));
  assert.ok(finance.includes('input:not([type="checkbox"]):not([type="radio"])'));
  assert.ok(!authority.includes('[class*="modal" i]'));
  assert.ok(!finance.includes('[class*="modal" i]'));
  assert.ok(authority.includes('padding-bottom: 0 !important;'));
  assert.ok(mobile.includes('visibility:hidden !important;'));
  assert.ok(privateTheme.includes('font-size:16px !important;'));
});


test("Phone discipline board, site visit uploads and narrow records stay usable", () => {
  const board = read("components/admin-todo-discipline-progress.module.css");
  const records = read("app/admin/mobile-record-tables.css");
  const foundation = read("app/mobile-foundation.css");
  assert.ok(board.includes("max-height:none"));
  assert.ok(board.includes("overflow:visible;overscroll-behavior:auto"));
  assert.ok(records.includes("max-width:380px"));
  assert.ok(mobile.includes("input.ase-file-input"));
  assert.ok(foundation.includes("max-width:980px"));
});
