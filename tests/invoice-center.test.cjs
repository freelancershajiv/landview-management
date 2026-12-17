const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const model = read("lib/invoice-center.ts");
const helper = read("lib/invoice-reminders.ts");
const api = read("app/api/billing/invoice-center/route.ts");
const manual = read("app/api/billing/reminders/route.ts");
const cron = read("app/api/cron/invoice-reminders/route.ts");
const page = read("components/billing-invoice-center.tsx");

function compileFunction(source, functionName, nextFunctionName, deps = {}) {
  const start = source.indexOf("export function " + functionName + "(");
  const end = source.indexOf("export function " + nextFunctionName + "(", start);
  assert.ok(start >= 0 && end > start, functionName + " snippet is present");
  const js = ts.transpileModule(source.slice(start, end).replace(/^export /gm, ""), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  return new Function(...Object.keys(deps), js + "\nreturn " + functionName + ";")(...Object.values(deps));
}

test("status classification preserves historical settlement uncertainty", () => {
  const status = compileFunction(model, "invoiceCenterStatus", "invoiceCenterRow");
  assert.equal(status({ settledByBill: true, amount: 1000, allocated: 0, dueBeforeRelief: 0 }), "review");
  assert.equal(status({ settledByBill: false, amount: 1000, allocated: 400, dueBeforeRelief: 600 }), "partial");
  assert.equal(status({ settledByBill: false, amount: 1000, allocated: 0, dueBeforeRelief: 1000 }), "issued");
  assert.equal(status({ settledByBill: false, amount: 1000, allocated: 1000, dueBeforeRelief: 0 }), "paid");
  assert.equal(status({ settledByBill: true, amount: 1000, allocated: 1000, dueBeforeRelief: 0 }), "paid");
});

test("client reminder eligibility checks opt-in, number, inactive state and collectible due", () => {
  const txt = (value) => String(value ?? "").trim();
  const phone = compileFunction(helper, "bangladeshPhone", "invoiceReminderMonth", { text: txt });
  const eligible = compileFunction(helper, "invoiceReminderEligibility", "invoiceReminderMessage", { text: txt, bangladeshPhone: phone });
  const project = { whatsapp_updates_enabled: true, phone_number_snapshot: "01712345678", whatsapp_number_status: "active" };
  assert.equal(phone("+8801712345678"), "01712345678");
  assert.equal(phone("12345"), "");
  assert.equal(eligible(project, 50).eligible, true);
  assert.equal(eligible(project, 50, true).eligible, false);
  assert.equal(eligible({ ...project, whatsapp_updates_enabled: false }, 50).eligible, false);
  assert.equal(eligible(project, 0).eligible, false);
  assert.equal(eligible({ ...project, phone_number_snapshot: "none" }, 50).eligible, false);
  assert.equal(eligible({ ...project, whatsapp_number_status: "inactive", whatsapp_checked_phone: "01712345678" }, 50).eligible, false);
});

test("historically Paid but unallocated project is held back from client messaging", () => {
  const review = compileFunction(helper, "invoiceReminderReviewProjects", "invoiceReminderEligibility");
  const affected = review([
    { projectId: "P1", settled: true, effectiveAmount: 1200, allocated: 0 },
    { projectId: "P2", settled: false, effectiveAmount: 1200, allocated: 0 },
    { projectId: "P3", settled: true, effectiveAmount: 1200, allocated: 1200 },
  ]);
  assert.deepEqual([...affected], ["P1"]);
  assert.match(manual, /invoiceReminderReviewProjects\(authority\.bills\)/);
  assert.match(api, /invoiceReminderReviewProjects\(authority\.bills\)/);
  assert.match(cron, /invoiceReminderReviewProjects\(authority\.bills\)/);
  assert.match(api, /remindersEnabled/);
});

test("API reads canonical receivables and never writes financial records", () => {
  assert.match(api, /await requireLocalSession\(request\)/);
  assert.match(api, /\["admin", "manager", "accounts"\]/);
  assert.match(api, /loadReceivableAuthority\(\)/);
  assert.match(api, /invoiceCenterRow\(/);
  assert.doesNotMatch(api, /insertRows|updateRows|deleteRows|upsertRows/);
  assert.doesNotMatch(api, /export async function POST/);
});

test("project collectible due and invoice-level balance are independently identified", () => {
  assert.match(model, /projectCollectibleDue: round\(projectState\?\.totalDue \|\| 0\)/);
  assert.match(model, /invoiceUnallocatedBalance: round\(invoice\.dueBeforeRelief\)/);
  assert.match(page, /money\(project.projectCollectibleDue\)/);
  assert.doesNotMatch(page, /data-mobile-label="Project due"/);
  assert.match(page, /Historical review means a Paid marker/);
});

test("client messages can only be queued manually with explicit confirmation and fresh server due", () => {
  assert.match(manual, /if \(!sameOrigin\(request\)\)/);
  assert.match(manual, /body\.confirmed !== true/);
  assert.match(manual, /loadReceivableAuthority\(\{ projectId: String\(project\.id\) \}\)/);
  assert.match(manual, /\["admin", "manager"\]/);
  assert.match(manual, /invoiceReminderEligibility\(project, collectibleDue, needsReconciliation\)/);
  assert.match(manual, /VERCEL_ENV !== "production"/);
  assert.match(manual, /INVOICE_REMINDERS_MANUAL_ENABLED !== "true"/);
  assert.match(manual, /if \(!authority\.complete\)/);
  assert.match(page, /window\.confirm\(/);
});

test("durable WhatsApp outbox enforces monthly deduplication without overwrites", () => {
  assert.match(helper, /invoice-reminder:" \+ projectCode \+ ":" \+ invoiceReminderMonth\(date\)/);
  assert.match(helper, /selectRows\("whatsapp_client_outbox"/);
  assert.match(helper, /insertRows\("whatsapp_client_outbox"/);
  assert.doesNotMatch(helper, /upsertRows\(/);
  assert.match(helper, /source: "invoice-reminder"/);
  assert.match(helper, /recipient_group: "client"/);
});

test("scheduled reminders are off by default and authenticated", () => {
  assert.match(cron, /process\.env\.CRON_SECRET/);
  assert.match(cron, /process\.env\.INVOICE_REMINDERS_ENABLED !== "true"/);
  assert.match(cron, /invoiceReminderEligibility\(project, due, reviewProjects\.has\(String\(project\.id\)\)\)/);
  assert.match(cron, /VERCEL_ENV !== "production"/);
  assert.match(cron, /!authority\.complete/);
  assert.match(cron, /authority\.projects\.get\(String\(project\.id\)\)\?\.totalDue/);
  assert.match(cron, /await queueInvoiceReminder\(project, due, new Date\(\), reviewProjects\.has\(String\(project\.id\)\)\)/);
  assert.match(cron, /Incomplete financial snapshot; no reminders queued/);
});

test("Invoice Center supports search, status/category/date filters and safe CSV export", () => {
  assert.match(page, /setSearch\(/);
  assert.match(page, /setStatus\(/);
  assert.match(page, /setCategory\(/);
  assert.match(page, /setFromDate\(/);
  assert.match(page, /setToDate\(/);
  assert.match(page, /registerCsv\(rows\)/);
  const csv = read("lib/invoice-register.ts");
  assert.match(csv, /function csvCell/);
  assert.match(csv, /rows\.map|map\(csvCell\)/);
  assert.match(csv, /spreadsheet formula/i);
  assert.match(read("app/api/d1/route.ts"), /registerCsv\(filterRegister/);
  assert.match(read("app/api/d1/route.ts"), /Incomplete register cannot be exported/);
  assert.match(page, /\/admin\/billing\/project\?fileId=/);
});

test("automatic invoice reminders remain unscheduled and opt-in guarded", () => {
  const config = JSON.parse(read("vercel.json"));
  assert.ok(!(config.crons ?? []).some((job) => job.path === "/api/cron/invoice-reminders"));
  assert.ok(!config.env?.INVOICE_REMINDERS_ENABLED);
  assert.match(cron, /process\.env\.INVOICE_REMINDERS_ENABLED !== "true"/);
  assert.match(cron, /process\.env\.VERCEL_ENV !== "production"/);
});

test("canonical authority marks truncated financial reads incomplete", () => {
  const authority = read("lib/billing-receivable-authority.ts");
  assert.match(authority, /const complete = \[bills, invoices, payments, allocations, adjustments, writeoffs\]/);
  assert.match(authority, /return \{ complete, projects, bills:/);
  assert.match(api, /const complete = projects\.length < 5000 && authority\.complete/);
});
