const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture, load, pay, snapshot } = require("./helpers/invoice-snapshot.cjs");

test("same-priced services match their own permanent bill and allocation IDs", async () => {
  const data = fixture();
  data.invoices.reverse();
  pay(data, 6500, "iB");
  const { rows } = await snapshot(data);
  const a = rows.find(r => r.invoiceId === "iA");
  const b = rows.find(r => r.invoiceId === "iB");
  assert.deepEqual([a.billCode, a.allocated, a.invoiceUnallocatedBalance], ["BILL-A", 0, 20000]);
  assert.deepEqual([b.billCode, b.allocated, b.invoiceUnallocatedBalance], ["BILL-B", 6500, 13500]);
});

test("unknown bill IDs do not acquire another bill's paid values or print eligibility", async () => {
  const data = fixture();
  data.invoices[0].bill_code = "BILL-UNKNOWN";
  pay(data, 20000, "iB");
  const row = (await snapshot(data)).rows.find(r => r.invoiceId === "iA");
  assert.deepEqual([row.printable, row.allocated, row.billed], [false, 0, null]);
});

function merge(existing, incoming) {
  const { mergeBillingWorkspaceBills } = load("@/lib/sheet-invoices");
  const items = existing.map(billId => ({ billId, service:"Structural Design", amount:20000 }));
  const bill = { Bill_ID:incoming, Description:"Structural Design", Amount:20000, Billing_Category:"Engineering Bill", Quantity:2 };
  const state = { invoices:[{ name:"Engineering", items, discount:0, payments:[] }], totals:{} };
  return mergeBillingWorkspaceBills(state, [bill]).invoices[0].items;
}

test("legacy description matching is used only when neither item nor row has an ID", () => {
  assert.equal(merge([""], "").length, 1);
  assert.equal(merge(["BILL-A"], "").length, 2);
  assert.equal(merge([""], "BILL-A").length, 2);
});

test("merging and sorting keep separate same-priced services and update the matching bill", () => {
  const items = merge(["BILL-A", "BILL-B"], "bill-b");
  assert.equal(items.length, 2);
  assert.equal(items.find(item => item.billId === "BILL-B").quantity, "2");
  assert.equal(items.find(item => item.billId === "BILL-A").quantity, undefined);
});

test("the current invoice center excludes draft and voided bills and invoices", async () => {
  for (const status of ["Draft", "Void", "Voided", "Cancelled", "Canceled", "Rejected"]) {
    const data = fixture();
    data.bills[0].status = status;
    data.invoices[1].status = status;
    assert.deepEqual((await snapshot(data)).rows, [], status);
  }
});
