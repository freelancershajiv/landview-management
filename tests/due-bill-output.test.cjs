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
  new Function("exports", "require", compiled.outputText)(exports, name => Object.hasOwn(dependencies, name) ? dependencies[name] : name === "@/lib/document-a4" ? loadSource("lib/document-a4.ts", {"@/lib/developer-credit":{DEVELOPER_CREDIT_HTML:"Developed by LAND VIEW"}}) : require(name));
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
  assert.doesNotMatch(html, /Rate \(BDT\)|Qty 1\.5|32\.75/);
  assert.match(html, /4,500/);
  assert.doesNotMatch(html, /Paid design|Paid approval|12,000|Total Recorded Received/);
});

test("project statement retains canonical zero due after settlement, while individual invoice cannot hide unproved debt", () => {
  const { default: Document } = loadSource("components/project-billing-document-revamp.tsx", {
    "@/components/developer-credit-link": { default: () => null },
    "@/app/admin/finance/invoices/invoice.module.css": { default: {} },
    "@/lib/billing-qr": {},
    "@/lib/invoice-unit-pricing": loadSource("lib/invoice-unit-pricing.ts", {}),
    "./project-billing-document": { default: () => null, billingIssueDate: () => "2026-12-08", hasBillingData: () => true, hasInvoiceDiscount: () => false },
  });
  const result = {
    id: "LV-178", client: { floor: "G+7 Story", area: "5 Decimal", status: "Settled" },
    document: { kind: "project" }, totals: { due: 0 },
    invoices: [{ name: "Engineering", gross: 18000, discount: 0, paid: 10000, due: 0, items: [{ service: "Architectural Design", amount: 18000 }], payments: [] }],
  };
  const html = renderToStaticMarkup(React.createElement(Document, { result }));
  assert.match(html, /G\+7 Story/);
  assert.match(html, /5 Decimal/);
  assert.match(html, /Net settlement adjustment/);
  assert.match(html, /Balance Due \(BDT\)<\/span><strong>0<\/strong>/);
  assert.match(html, /<b>SETTLED<\/b>/);
  const single = renderToStaticMarkup(React.createElement(Document, { result: { ...result, document: { kind: "single", allocationReview: true } } }));
  assert.match(single, /PAYMENT ALLOCATION REVIEW REQUIRED/);
  assert.match(single, /Balance Due \(BDT\)<\/span><strong>8,000<\/strong>/);
  assert.doesNotMatch(single, /<b>PAID IN FULL<\/b>/);
});

test("invoice print locks immediately, rejects duplicates, and cleans up a failed preparation", async () => {
  let finishPreparation;
  let prepareCalls = 0;
  let missing = false;
  const alerts = [];
  const originalWindow = globalThis.window;
  globalThis.window = { alert: message => alerts.push(message) };
  try {
    const { printBillingPdf } = loadSource("components/project-billing-document.tsx", {
      "@/components/developer-credit-link": { default: () => null },
      "@/app/admin/finance/invoices/invoice.module.css": { default: {} },
      "@/lib/billing-qr": {},
      "@/lib/service-order": {},
      "@/lib/invoice-unit-pricing": loadSource("lib/invoice-unit-pricing.ts", {}),
      "@/lib/billing-pdf-v4": {
        findBillingPrintRoot: () => missing ? null : { querySelector: () => ({}) },
        prepareBillingV4: () => { prepareCalls++; return new Promise((_, reject) => { finishPreparation = reject; }); },
      },
    });
    const result = { id: "LV-178" };
    const first = printBillingPdf(result);
    assert.equal(await printBillingPdf(result), false);
    await Promise.resolve();
    assert.equal(prepareCalls, 1);
    finishPreparation(new Error("Image timeout"));
    assert.equal(await first, false);
    missing = true;
    assert.equal(await printBillingPdf(result), false);
    assert.equal(alerts.length, 2);
    assert.match(alerts[1], /selected invoice/);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("document generator and measured A4 export use the same renderer, including JPEGs", () => {
  const page = fs.readFileSync(path.join(__dirname, "../app/admin/finance/invoices/page.tsx"), "utf8");
  const pdf = fs.readFileSync(path.join(__dirname, "../lib/billing-pdf-v4.ts"), "utf8");
  assert.match(page, /import ProjectBillingDocument from "@\/components\/project-billing-document-revamp"/);
  assert.match(page, /downloadBillingJpgV4\(result, billingPdfTitle\(result\)\)/);
  assert.match(pdf, /await paginate\(original, sheet, pages\)/);
  assert.match(pdf, /cloneWithEmpty\(source, contents!/);
});

test("engineering documents omit unit pricing while supervision retains rate and quantity", () => {
  const { default: Document } = loadSource("components/project-billing-document-revamp.tsx", {
    "@/components/developer-credit-link": { default: () => null },
    "@/app/admin/finance/invoices/invoice.module.css": { default: {} },
    "@/lib/billing-qr": {},
    "./project-billing-document": { default: () => null, billingIssueDate: () => "2026-12-10", hasBillingData: () => true, hasInvoiceDiscount: () => true },
  });
  const category = { name: "Engineering", gross: 30000, discount: 1000, paid: 0, due: 29000, items: [{ service: "Architectural Design", price: 123.45, quantity: 6.78, amount: 30000, billDiscount: 1000, billNetAmount: 29000 }], payments: [] };
  const result = { id: "LV-177", client: {}, totals: { due: 29000 }, invoices: [category] };
  for (const document of [{ kind: "project" }, { kind: "single", category: "Engineering" }]) {
    const html = renderToStaticMarkup(React.createElement(Document, { result: { ...result, document } }));
    assert.match(html, /<td>Architectural Design<\/td>/);
    assert.doesNotMatch(html, /123\.45|6\.78|RATE \(BDT\)|>QTY</);
    assert.match(html, /DISCOUNT/);
    assert.match(html, /29,000/);
  }
  const html = renderToStaticMarkup(React.createElement(Document, { result: { ...result, document: { kind: "project" }, invoices: [{ ...category, name: "Supervision" }] } }));
  assert.match(html, /RATE \(BDT\)/);
  assert.match(html, />QTY</);
  assert.match(html, /<td>123\.45<\/td>/);
  assert.match(html, /<td>6\.78<\/td>/);
});

test("invoice payment tables show four columns and preserve the actual total without reference or verification labels", () => {
  const { default: Document } = loadSource("components/project-billing-document-revamp.tsx", {
    "@/components/developer-credit-link": { default: () => null },
    "@/app/admin/finance/invoices/invoice.module.css": { default: {} },
    "@/lib/billing-qr": {},
    "./project-billing-document": { default: () => null, billingIssueDate: () => "2026-12-10", hasBillingData: () => true, hasInvoiceDiscount: () => false },
  });
  const payments = [87000, 6000, 1000, 6000].map((amount, index) => ({ amount, date: "2026-12-10", details: index === 3 ? "Cash · Hand Cash" : "Cash", incomeId: "PAY-HIDDEN-" + index, verification: "Verified" }));
  const category = { name: "Others", gross: 121000, discount: 0, paid: 100000, due: 21000, items: [{ service: "Municipality File Pass", amount: 121000 }], payments };
  for (const name of ["Engineering", "Design Books", "Supervision", "Others"]) {
    const result = { id: "LV-177", client: {}, totals: { due: 21000 }, invoices: [{ ...category, name }] };
    const html = renderToStaticMarkup(React.createElement(Document, { result }));
    const table = html.match(/<table class="lvInvoiceTable lvDepositTable">([\s\S]*?)<\/table>/)[1];
    assert.equal([...table.matchAll(/<th>/g)].length, 4);
    assert.doesNotMatch(table, /PAY-HIDDEN|VERIFICATION|Verified|Unverified/);
    assert.match(table, /Cash · Hand Cash/);
    assert.match(table, /87,000/);
    assert.match(html, /Total Received \(BDT\)<\/span><strong>100,000<\/strong>/);
    assert.match(html, /Balance Due \(BDT\)<\/span><strong>21,000<\/strong>/);
  }
});


test("restored invoice renderer retains the pre-10.3 layout and the proposal remains A4 v10.3",()=>{
  const dependencies={
    "@/components/developer-credit-link":{default:()=>null},
    "@/app/admin/finance/invoices/invoice.module.css":{default:{printPage:"printPage",printSheets:"printSheets"}},
    "@/lib/billing-qr":{billingQrSvg:()=>'<svg xmlns="http://www.w3.org/2000/svg"/>'},
    "./project-billing-document":{default:()=>null,billingIssueDate:()=>"2026-12-10",hasBillingData:()=>true,hasInvoiceDiscount:()=>false}
  };
  const {default:Invoice}=loadSource("components/project-billing-document-revamp.tsx",dependencies);
  const {default:Proposal}=loadSource("components/proposal-a4-document.tsx",dependencies);
  const result={id:"LV-177",client:{name:"<Client>",floor:"G+7 Story"},totals:{gross:30000,discount:0,paid:5000,due:25000},invoices:[{name:"Engineering",gross:30000,discount:0,paid:5000,due:25000,items:[{service:"Architectural Design",amount:30000,billDueAmount:25000}],payments:[{date:"2026-12-10",details:"Cash",amount:5000}]}]};
  for(const kind of ["project","single","due"]){
    const html=renderToStaticMarkup(React.createElement(Invoice,{result:{...result,document:{kind,category:"Engineering"}},dueOnly:kind==="due",verificationUrl:"https://example.test/verify"}));
    assert.match(html,/data-document-template="invoice-pre-10.3"/);
    assert.match(html,/class="lvInvoiceHeader"/);
    assert.match(html,/class="lvInfoBoard"/);
    assert.match(html,/class="lvInvoiceTable lvBillTable/);
    assert.match(html,/class="lvInvoiceFooter"/);
    assert.match(html,/data-billing-qr="true"/);
    assert.match(html,/&lt;Client&gt;/);
    assert.doesNotMatch(html,/data-document-template="a4-v10.3"/);
    assert.match(html,/25,000/);
  }
  const proposal=renderToStaticMarkup(React.createElement(Proposal,{result:{...result,id:"PROP-DEMO",invoices:[{...result.invoices[0],paid:0,due:30000,payments:[]}]}}));
  assert.match(proposal,/data-document-template="a4-v10.3"/);
  assert.match(proposal,/Service proposal \/ quotation/);
  assert.match(proposal,/lv-doc-signatures/);
  assert.doesNotMatch(proposal,/class="lv-doc-qr"|class="lv-doc-table lv-a4-deposit"/);
  assert.doesNotMatch(proposal,/data-document-template="invoice-pre-10.3"/);
  const pdf=fs.readFileSync(path.join(__dirname,"..","lib/billing-pdf-v4.ts"),"utf8");
  assert.match(pdf,/expectedTemplate = .*"a4-v10.3" : "invoice-pre-10.3"/);
  assert.match(pdf,/root\.dataset\.documentTemplate !== expectedTemplate/);
  assert.match(pdf,/page\.getAttribute\("data-document-template"\) !== expectedTemplate/);
});
