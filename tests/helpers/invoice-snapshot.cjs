const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// Load the same invoice calculations as the D1 workspace without a network or database.
const cache = new Map();
function load(name) {
  if (name === "server-only" || name === "@/lib/supabase-data") return {};
  if (name === "node:crypto") return require(name);
  if (name === "./service-order") name = "@/lib/service-order";
  if (name === "./service-master.mjs") return require("../../lib/service-master.mjs");
  if (!name.startsWith("@/lib/")) throw Error("Unexpected dependency " + name);
  if (cache.has(name)) return cache.get(name);
  const source = fs.readFileSync(path.join(__dirname, "../..", name.slice(2) + ".ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", "require", outputText)(exports, load);
  cache.set(name, exports);
  return exports;
}

function fixture() {
  return {
    projects: [{id:"p",project_code:"LV-209",project_name:"Sample project"}],
    bills: ["A","B"].map(id => ({
      id, bill_code:"BILL-"+id, project_id:"p", description:"Structural Design",
      amount:20000, status:"Issued", billing_category:"Engineering Bill",
    })),
    invoices: ["A","B"].map(id => ({
      id:"i"+id, project_id:"p", bill_code:"BILL-"+id, invoice_code:"INV-"+id,
      amount:20000, status:"Issued", issue_date:"2026-12-01", category:"Engineering Bill",
    })),
    payments: [], payment_invoice_allocations: [], payment_receipts: [],
    billing_adjustments: [], billing_writeoff_log: [],
  };
}

function pay(data, amount, invoiceId, status = "Approved") {
  const id = "payment-" + data.payments.length;
  data.payments.push({id, project_id:"p", amount, status, payment_for:"Engineering Bill"});
  if (invoiceId) data.payment_invoice_allocations.push({
    payment_id:id, invoice_id:invoiceId, project_id:"p", allocated_amount:amount,
  });
}

async function snapshot(data) {
  const { loadReceivableAuthority } = load("@/lib/billing-receivable-authority");
  const { compileCloudflareInvoiceSnapshot } = load("@/lib/cloudflare-invoice-preview");
  const authority = await loadReceivableAuthority({}, async name => {
    assert.ok(Array.isArray(data[name]), "Missing test table " + name);
    return data[name];
  });
  return compileCloudflareInvoiceSnapshot(data, authority);
}

module.exports = { fixture, load, pay, snapshot };
