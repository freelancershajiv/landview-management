const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function loadSource(file, dependencies) {
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", "require", compiled.outputText)(exports, name => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name));
  return exports;
}

test("due export selects the live due document among multiple statements for the same file", () => {
  const { findBillingPrintRoot } = loadSource("lib/billing-pdf-v4.ts", { "@/lib/save-document-jpg": {} });
  const root = (kind, clone = false) => ({ dataset: { billingId: "LV-001", documentKind: kind }, closest: () => clone });
  const due = root("due");
  let roots = [root("project"), root("due", true), due];
  globalThis.document = { querySelectorAll: () => roots };
  try {
    const request = { id: "LV-001", document: { kind: "due" } };
    assert.equal(findBillingPrintRoot(request), due);
    roots = roots.slice(0, 2);
    assert.equal(findBillingPrintRoot(request), undefined);
  } finally {
    delete globalThis.document;
  }
});

test("printed due bill includes only the outstanding portion of partially paid services", () => {
  const { default: Document } = loadSource("components/project-billing-document-revamp.tsx", {
    "@/components/developer-credit-link": { default: () => null },
    "@/app/admin/finance/invoices/invoice.module.css": { default: {} },
    "@/lib/billing-qr": {},
    "@/lib/invoice-unit-pricing": loadSource("lib/invoice-unit-pricing.ts", {}),
    "./project-billing-document": { default: () => null, billingIssueDate: () => "2026-12-08", hasBillingData: () => true, hasInvoiceDiscount: () => false },
  });
  const item = (service, amount, billDueAmount) => ({ service, amount, billDueAmount, price: 32.75, quantity: 1.5 });
  const result = {
    id: "LV-001", client: {}, document: { kind: "due" }, totals: { due: 4500 },
    invoices: [
      { name: "Engineering", due: 4500, items: [item("Structural Design", 12000, 4500), item("Paid design", 7000, 0)] },
      { name: "Others", due: 0, items: [item("Paid approval", 3000, 0)] },
    ],
  };
  const html = renderToStaticMarkup(React.createElement(Document, { result, dueOnly: true }));
  assert.match(html, /DUE BILL/);
  assert.match(html, /Structural Design/);
  assert.match(html, /Rate \(BDT\) 32\.75 · Qty 1\.5/);
  assert.match(html, /4,500/);
  assert.doesNotMatch(html, /Paid design|Paid approval|12,000|Total Recorded Received/);
});
