const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture, pay, snapshot } = require("./helpers/invoice-snapshot.cjs");

async function balance(data) {
  const row = (await snapshot(data)).rows.find(r => r.invoiceId === "iA");
  return [row.status, row.allocated, row.invoiceUnallocatedBalance];
}

test("LV-209 newly issued bill remains due despite a stale zero due snapshot", async () => {
  const data = fixture();
  data.invoices[0].due_amount_snapshot = 0;
  assert.deepEqual(await balance(data), ["issued", 0, 20000]);
});

test("only effective payments allocated to the selected bill reduce its balance", async () => {
  const data = fixture();
  pay(data, 20000, "iB");
  pay(data, 5000, "iA", "Voided");
  pay(data, 5000);
  assert.deepEqual(await balance(data), ["issued", 0, 20000]);
  pay(data, 10000, "iA");
  assert.deepEqual(await balance(data), ["partial", 10000, 10000]);
  pay(data, 10000, "iA");
  assert.deepEqual(await balance(data), ["paid", 20000, 0]);
});

test("an old Paid flag without payment proof requires review", async () => {
  const data = fixture();
  data.bills[0].status = "Paid";
  assert.deepEqual(await balance(data), ["review", 0, 0]);
});

test("a mismatched historical invoice snapshot cannot generate a paid invoice", async () => {
  const { loadInvoiceDocument } = await import("../cloudflare/migration-staging/billing-documents.mjs");
  const id = "12345678-1234-1234-1234-123456789abc";
  const row = {...fixture().invoices[0], id, due_amount_snapshot:0};
  const item = {project_id:"p", bill_code:"BILL-A", net_amount:20000, gross_amount:20000, discount_amount:0};
  const query = async ({batch}) => {
    assert.deepEqual(batch.map(q => q.params), [[id], [id]]);
    return [row,item].map(record => ({success:true, results:[record]}));
  };
  const render = () => loadInvoiceDocument(query, id, {role:"admin"});
  await assert.rejects(render, /totals require reconciliation/);
  row.due_amount_snapshot = 5000;
  row.paid_amount_snapshot = 15000;
  const invoice = await render();
  assert.deepEqual([invoice.invoiceCode, invoice.issueDate, Number(invoice.paid), Number(invoice.due)],
    ["INV-A", "2026-12-01", 15000, 5000]);
  item.bill_code = "BILL-B";
  assert.equal(await render(), null);
});
