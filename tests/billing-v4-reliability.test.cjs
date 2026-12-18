const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = (path) => fs.readFileSync(path, "utf8");
const batch = read("app/api/billing/batch/route.ts");
const full = read("app/admin/finance/direct-bill/direct-full-bill-workspace.tsx");
const payment = read("app/admin/finance/service-payments/receive-payment.tsx");
const paymentApi = read("app/api/billing/write/route.ts");
const status = read("app/api/billing/submission-status/route.ts");
const nav = read("components/billing-navigation.tsx");
const home = read("app/admin/finance/page.tsx");
const layout = read("app/admin/finance/layout.tsx");
const config = read("next.config.ts");
const dock = read("components/admin-mobile-dock.tsx");
const jump = read("components/billing-project-jump.tsx");
const project = read("app/admin/finance/project/page.tsx");

test("billing V4 has a canonical /admin/billing route with legacy redirects and existing route handlers", () => {
  assert.match(config, /source: "\/admin\/billing\/:path\*", destination: "\/admin\/finance\/:path\*"/);
  assert.match(config, /source: "\/admin\/finance\/:path\*", destination: "\/admin\/billing\/:path\*"/);
  assert.match(layout, /<BillingNavigation \/>/);
  assert.match(project, /ManagePayment as ReceivePayment/);
  assert.match(project, /<ReceivePayment key=\{data.project.code\} fixedProjectId=\{data.project.code\}/);
  assert.match(read("components/management-billing.tsx"), /ManagePayment\(props:Scope\).*embedded="payment"/);
  assert.match(read("components/d1-payment.tsx"), /disabled=\{!!fixedProjectId\}/);
  assert.match(dock, /href: "\/admin\/billing"/);
  assert.match(home, /<BillingProjectJump \/>/);
  assert.match(jump, /\/admin\/billing\/project\?fileId=/);
  assert.match(project, /root\+"\/allocation-corrections\?projectId="\+encodeURIComponent\(data\.project\.code\)/);
  assert.match(project, /link\("\/payment-lifecycle"\)/);
});

test("full bill submission inserts all service rows as one atomic server-side transaction", () => {
  assert.match(full, /fetch\("\/api\/billing\/batch"/);
  assert.doesNotMatch(full, /for \(const \[index, line\] of activeLines\.entries\(\)\)/);
  assert.match(batch, /await insertRows\("bills", rows\)/);
  assert.match(batch, /const rows = checked\.map/);
  assert.match(batch, /idempotencyKey: `billing-v4:/);
  assert.match(batch, /inFilters: \{ idempotency_key: keys \}/);
  assert.match(batch, /verifiedBatch\(matchingBills\)/);
  assert.match(batch, /verifiedBatch\(persisted\)/);
  assert.match(batch, /ROLES\.has\(roleOf\(user\)\)/);
  assert.match(batch, /if \(!sameOrigin\(request\)\)/);
  assert.doesNotMatch(batch, /deleteRows\(|updateRows\(|alter table|create table/i);
});

test("advance payments use canonical project/category safeguards and preserve pending submission key", () => {
  assert.match(payment, /Receive Advance \/ Extra Payment/);
  assert.match(payment, /Receive_Advance: advanceMode/);
  assert.match(payment, /Idempotency_Key: key/);
  assert.match(payment, /sessionStorage\.setItem\(pendingStorageKey/);
  assert.match(payment, /await fingerprint\(payload\)/);
  assert.match(payment, /checkPending\(\)/);
  assert.match(paymentApi, /const receiveAdvance = body\.Receive_Advance === true/);
  assert.match(paymentApi, /BILLING_CATEGORIES\.has\(paymentCategory\)/);
  assert.match(paymentApi, /idempotency_key: idempotencyKey/);
  assert.match(paymentApi, /prior && prior\.billing_request_fingerprint !== paymentFingerprint/);
  assert.match(read("lib/supabase-data.ts"), /supabaseGateway\("recordBillingPayment"/);
  assert.match(paymentApi, /resolvePaymentTargets\(snapshot, category, body.Amount, billRows/);
  assert.doesNotMatch(paymentApi, /OTHER_SERVICE_TYPES/);
  assert.match(status, /filters: \{ idempotency_key: key \}/);
  assert.match(status, /String\(payment\.project_id\) !== String\(project\.id\)/);
});

test("ledger and outsourcing remain separate and old financial data is not rewritten during navigation", () => {
  assert.match(nav, /href="\/admin\/accounts">Accounts & ledger/);
  assert.match(read("components/management-shell-v5.tsx"), /label: "Billing & Accounts"/);
  assert.match(read("app/admin/finance/billing-v4-accessibility.css"), /@media screen/);
  assert.doesNotMatch(read("app/admin/finance/billing-v4-accessibility.css"), /@media print|create table|alter table/i);
});

test("Invoice Center generation uses the same A4 renderer as export and keeps pagination bounded", () => {
  const invoice = read("app/api/d1/document/route.ts");
  const pdf = read("lib/billing-pdf-v4.ts");
  const print = read("components/project-billing-document.tsx");
  assert.match(invoice, /return printable\(d.invoiceCode,documentPage\(/);
  assert.match(invoice, /label:"Allocated payments",value:money\(d.paid\)/);
  assert.match(invoice, /label:"Invoice balance before project credits",value:money\(d.due\)/);
  assert.match(pdf, /await bounded\(waitForImages\(clone\)/);
  assert.match(pdf, /await paginate\(original, sheet, pages\)/);
  assert.match(print, /billingPrintPending = true;[\s\S]*?await import\("@\/lib\/billing-pdf-v4"\)/);
  assert.match(print, /if \(!launched\)/);
  // A competing title writer must never cause a self-sustaining observer loop.
  const handler = print.slice(print.indexOf("export async function printBillingPdf"), print.indexOf("type Props", print.indexOf("export async function printBillingPdf")));
  assert.doesNotMatch(handler, /new MutationObserver/);
  assert.match(handler, /document.title = pdfTitle;\s*window.print\(\)/);
  assert.match(handler, /addEventListener\("afterprint", restore, \{ once: true \}\)/);
  assert.match(read("tests/project-billing-route.test.cjs"), /"@\/lib\/invoice-project-details": loadTs\(/);
});

test("Phase 9 rejects incomplete or stale financial snapshots before any archive write", async () => {
  const ts = require("typescript");
  const { NextRequest } = require("next/server");
  const exports = {};
  let complete = false;
  let writes = 0;
  const balance = { billed: 705000, paid: 480000, totalDue: 225000 };
  const bill = { gross: 12000, debitAdjustment: 0, effectiveDiscount: 7000, effectiveAmount: 5000, paidForReceivable: 5000, dueBeforeRelief: 0 };
  const deps = {
    "@/lib/bill-categories": {masterInvoiceNumber:()=>"INV-LV-900-ENG"},
    "@/lib/billing-verification": { signBillVerification: () => "test", signProjectVerification: () => "test" },
    "@/lib/supabase-data": {
      selectRows: async table => table === "projects" ? [{ id: "p" }] : table === "bills" ? [{ status: "Paid" }] : [{ invoice_code: "INV-TEST" }],
      insertRows: async () => { writes++; },
    },
    "@/lib/billing-receivable-authority": { loadReceivableAuthority: async () => ({ complete, projects: new Map([["p", balance]]), billByCode: new Map([["BILL-TEST1", bill]]) }) },
    "@/lib/local-session": { readSignedWorkspaceUser: () => ({ role: "admin" }), roleOf: user => user.role },
  };
  const js = ts.transpileModule(read("app/api/billing-verification/route.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", js)(exports, name => Object.hasOwn(deps, name) ? deps[name] : require(name));
  const send = (extra) => exports.POST(new NextRequest("https://app.landview.com.bd/api/billing-verification", {
    method: "POST", headers: { origin: "https://app.landview.com.bd", "Content-Type": "application/json" },
    body: JSON.stringify({ fileId: "LV-178", ...extra }),
  }));
  const project = { documentKind: "project", expectedTotals: { net: 705000, paid: 480000, due: 225000 } };
  const single = { billCode: "BILL-TEST1", expectedTotals: { net: 5000, paid: 5000, due: 0 } };
  assert.equal((await send(project)).status, 503);
  assert.equal((await send(single)).status, 503);
  complete = true;
  assert.equal((await send({ ...project, expectedTotals: { ...project.expectedTotals, due: 0 } })).status, 409);
  assert.equal((await send({ ...single, expectedTotals: { ...single.expectedTotals, paid: 0 } })).status, 409);
  assert.equal(writes, 0);
  assert.equal((await send(project)).status, 200);
  assert.equal((await send(single)).status, 200);
  assert.equal(writes, 2);
});

test("Preview uses measured snapshots and current documents require fresh billing data", () => {
  const pdf = read("lib/billing-pdf-v4.ts");
  const page = read("app/api/d1/document/route.ts");
  assert.match(pdf, /downloadPreviewSnapshot\(snapshot, ready\.css, filename\)/);
  assert.match(pdf, /host = snapshot\.cloneNode\(true\)/);
  assert.match(pdf, /return await downloadMeasuredPages\(pages, filename\)/);
  assert.match(page, /await requireReader\(request\)/);
  assert.match(page, /await d1\("billingDocument",\{accessToken,payment:\{kind,id\}\}\)/);
  assert.match(page, /if\(!d\)return unavailable\(\{status:404\}\)/);
  assert.match(page, /catch\(e\)\{return unavailable\(e\);\}/);
  assert.match(read("lib/d1-documents.ts"), /"Cache-Control":"private, no-store"/);
});

test("engineering invoice rows show descriptions and amounts without rate or quantity subtext", () => {
  const original = read("components/project-billing-document.tsx");
  const revamp = read("components/project-billing-document-revamp.tsx");
  for (const source of [original, revamp]) {
    assert.doesNotMatch(source, /invoiceUnitPricing/);
    assert.match(source, /item\.price/);
    assert.match(source, /item\.quantity/);
  }
  assert.match(revamp, /<td>\{item\.service \|\| "—"\}<\/td>/);
  assert.match(original, /<td>\{standardServiceLabel\(item\.service\) \|\| item\.service \|\| "—"\}<\/td>/);
});


test("D1 allocation review preserves project scope and fails closed on unsupported financial writes", async () => {
  const {managementRoute}=await import("../lib/management-routing.mjs");
  const {liveRoute}=await import("../lib/d1-routing.mjs");
  const {compile}=await import("../cloudflare/production/management.mjs");
  const path="/api/billing/allocation-corrections";
  assert.equal(managementRoute(path,"GET",true),"controller");
  for(const method of ["POST","PATCH","DELETE"]){
    assert.equal(managementRoute(path,method,true),"");
    assert.equal(liveRoute(path,method,true),"block");
  }
  const page=read("app/admin/finance/allocation-corrections/page.tsx");
  assert.match(page,/get\("projectId"\)/);
  assert.match(page,/next\.projectCode !== normalized/);
  assert.match(page,/!loaded\?\.correctionsEnabled/);
  assert.match(page,/disabled=\{!loaded\.correctionsEnabled/);
  assert.match(read("app/api/billing/allocation-corrections/route.ts"),/correctionsEnabled: false/);
  assert.throws(()=>compile({table:"payment_invoice_allocations",action:"updateRows",filters:{id:"fixture"},changes:{invoice_id:"other"}},"admin"));
});
