const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

const css = read("app/admin/admin-mobile-v5.css");
const due = read("app/admin/finance/due-bills/page.tsx");
const projects = read("app/admin/projects/page.tsx");

test("Due Bills mobile cards use the same filtered invoice allocation data as desktop", () => {
  assert.match(due, /className="due-mobile-cards"/);
  assert.match(due, /visibleRows\.map\(\(row\) => <article className="due-mobile-card"/);
  assert.match(due, /className="due-table"/);
  assert.match(due, /<tbody>\{visibleRows\.map\(\(row\) => <tr/);
  assert.match(due, /money\(row\.totalDue\)/);
  for (const key of ["engineeringDue", "supervisionDue", "otherDue", "unallocatedAmount", "lastPaymentAmount", "lastPaymentDate"]) {
    assert.ok(due.includes("row." + key), "missing receivables field " + key);
  }
});

test("Mobile due actions navigate to unified project billing and retain follow-up", () => {
  const card = due.slice(due.indexOf('<div className="due-mobile-cards"'), due.indexOf('<div className="due-table-wrap">'));
  for (const href of [
    "/admin/billing/project?fileId="
  ]) {
    assert.ok(card.includes(href), "missing billing destination " + href);
  }
  assert.match(card, /encodeURIComponent\(row\.projectId\)/);
  assert.match(card, /LinkedWorkAction/);
  const followup=read("components/linked-work-action.tsx");
  assert.match(followup,/\/admin\/projects\/.*encodeURIComponent\(scope\.code\)/);
  assert.doesNotMatch(followup,/\/admin\/todo|workTaskHref|tab=workflow/);
  assert.doesNotMatch(card, /Service Discount|Write Off|\/admin\/finance\/service-payments/);
  assert.doesNotMatch(card, /\bfetch\(|\bpost\(|\bput\(/i);
});

test("Responsive project register preserves scoped access to lifecycle and WhatsApp controls", () => {
  const detail = read("app/admin/projects/[projectId]/page.tsx");
  const controls = read("app/admin/projects/[projectId]/project-controls.tsx");
  assert.match(projects, /className="pr-grid pr-head"/);
  assert.match(projects, /filtered\.slice\(start,start\+pageSize\)\.map/);
  assert.match(projects, /href="\/admin\/projects\/"\+encodeURIComponent\(code\)/);
  assert.match(projects, /aria-label=\{"Open "\+code\}/);
  assert.match(projects, /aria-label=\{"Actions for "\+code\}/);
  assert.match(projects, /dialog\.current\?\.showModal\(\)/);
  assert.match(projects, /rights\?\.admin&&<><Link href=\{base\+"\?tab=settings"\}/);
  assert.match(projects, /base\+"\?tab=settings#project-stage"/);
  assert.match(projects, /rights\?\.admin&&<Link href=\{"\/admin\/whatsapp\?fileId="\+encodeURIComponent\(id\)/);
  assert.match(detail, /rights\.admin\?<><div className="pr-tools">/);
  assert.match(detail, /"\/admin\/whatsapp\?fileId="\+code/);
  assert.match(controls, /rights\.admin&&<form/);
  assert.match(controls, /action:"setProjectPhase".*expectedVersion:p\.updated_at/);
  assert.match(controls, /rights\.admin\?<form/);
  assert.match(controls, /action:"task",task:t\.task_code,version:t\.updated_at/);
  assert.match(controls, /action:"member",employee:r\.id/);
});

test("Project register adapts to narrow screens and retains accessible controls", () => {
  const styles = read("app/admin/projects/register-v6.css");
  assert.match(styles, /container-type:inline-size/);
  assert.match(styles, /@container\(max-width:820px\)/);
  assert.match(styles, /\.pr6 \.pr-head\{display:none\}/);
  assert.match(styles, /article\.pr-grid\{grid-template-columns:minmax\(0,1fr\) auto/);
  assert.match(styles, /\.pr-grid \.pr-tools :is\(a,button\)\{min-height:44px\}/);
  assert.match(styles, /@container\(max-width:520px\)/);
  assert.match(styles, /:is\(input,textarea,select\)\{font-size:16px\}/);
  assert.match(styles, /@container\(max-width:340px\)/);
  assert.match(styles, /:focus-visible\{outline:3px solid/);
  assert.match(projects, /aria-label="Search projects"/);
  assert.match(projects, /aria-label="Filter by stage"/);
  assert.match(projects, /aria-label="Filter by type"/);
});

test("Due cards are mobile only; desktop table remains the original primary view", () => {
  assert.match(css, /@media screen\s*\{/);
  assert.match(css, /\.portal-admin \.due-mobile-cards \{ display: none; \}/);
  assert.match(css, /@media screen and \(max-width: 900px\)/);
  assert.match(css, /\.due-mobile-cards \{[\s\S]*?display: grid !important/);
  assert.match(css, /\.due-table-wrap:has\(> \.due-table\)/);
  assert.match(css, /\.due-mobile-actions \.due-link\.primary/);
  assert.match(css, /-webkit-text-fill-color: #fff !important/);
});

test("Project, finance and billing interactions stay phone-sized and scroll in their own panels", () => {
  for (const className of [
    ".projects-register .register-scroll",
    ".pc .pc-tabs",
    ".b2-shell .b2-kpis",
    ".bm-page .bm-btn",
    ".b2-shell .b2-table-wrap",
    ".bm-page .bm-table-wrap",
    ".pm-finance-summary .pm-stats"
  ]) {
    assert.ok(css.includes(className), "missing responsive treatment " + className);
  }
  assert.match(css, /min-height: 44px !important/);
  assert.match(css, /font-size: 16px !important/);
  assert.match(css, /overflow-x: auto !important/);
});

test("Mobile UX changes have no financial write logic or data schema edits", () => {
  const mobileMarkup = due.slice(due.indexOf("A compact read-only representation"), due.indexOf('<div className="due-table-wrap">'));
  assert.doesNotMatch(mobileMarkup, /onClick=\{\(\)\s*=>\s*(?:void\s+)?(?:save|post|delete|update|remove)/);
  assert.doesNotMatch(css, /\bfetch\s*\(|\bPOST\b|create table|alter table/i);
});
