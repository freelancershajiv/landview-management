// Cloudflare pure receivable authority; the caller supplies the bounded D1 reader.


const CATEGORY_KEYS = ["engineering", "supervision", "other"];
const INACTIVE = new Set(["draft", "cancelled", "canceled", "void", "voided", "rejected", "returned"]);
const PAYMENT_OK = new Set(["approved", "received", "paid", "verified", "complete", "completed", "full paid", "fully paid", "posted"]);
const SETTLED = new Set(["paid", "full paid", "fully paid", "settled", "complete", "completed"]);

export function receivableText(value) {
  return String(value ?? "").trim();
}
export function receivableNumber(value) {
  const n = Number(receivableText(value).replace(/,/g, "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}
export function receivableStatus(value) {
  return receivableText(value).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}
export function receivableCategory(value) {
  const raw = receivableStatus(value);
  if (raw.includes("supervision")) return "supervision";
  if (/other|soil|survey|municipality|file pass/.test(raw)) return "other";
  return "engineering";
}
export function emptyReceivableAmounts() {
  return { engineering: 0, supervision: 0, other: 0 };
}
export function receivableBillIsActive(row) {
  return !!row && !INACTIVE.has(receivableStatus(row.status));
}
export function receivableInvoiceIsActive(row) {
  return !!row && !INACTIVE.has(receivableStatus(row.status));
}
export function receivableBillIsSettled(row) {
  return !!row && SETTLED.has(receivableStatus(row.status));
}
export function receivableAdjustmentMirror(row) {
  const source = receivableText(row?.created_via).toLowerCase();
  return source.includes("credit note") || source.includes("debit note");
}
export function receivablePaymentIsEffective(row) {
  if (!row) return false;
  if (receivableStatus(row.transaction_type) === "personal income") return false;
  // Historical manual receipts are real client payments even though they were
  // intentionally excluded from the current cash ledger during migration.
  // Keep the non-ledger exclusion for every other kind of payment.
  if (row.affects_business_balance === false && row.is_legacy_manual !== true) return false;
  const rowStatus = receivableStatus(row.status);
  const approvalStatus = receivableStatus(row.approval_status);
  // A terminal transaction status always wins over an older approval snapshot.
  if (INACTIVE.has(rowStatus) || INACTIVE.has(approvalStatus)) return false;
  const status = approvalStatus || rowStatus;
  return !status || PAYMENT_OK.has(status);
}
export function receivableStoredBillNet(row) {
  if (!row) return 0;
  if (row.net_amount !== undefined && row.net_amount !== null && receivableText(row.net_amount) !== "") {
    return Math.max(0, receivableNumber(row.net_amount));
  }
  return Math.max(0, receivableNumber(row.amount) - receivableNumber(row.discount));
}
export function reduceReceivableAmounts(
  amounts,
  reduction,
  preferred = emptyReceivableAmounts(),
) {
  let remaining = Math.max(0, reduction);
  for (const key of CATEGORY_KEYS) {
    if (remaining <= 0.009) break;
    const applied = Math.min(amounts[key], preferred[key], remaining);
    amounts[key] -= applied;
    remaining -= applied;
  }
  if (remaining > 0.009) {
    const byLargest = [...CATEGORY_KEYS].sort((a, b) => amounts[b] - amounts[a]);
    for (const key of byLargest) {
      if (remaining <= 0.009) break;
      const applied = Math.min(amounts[key], remaining);
      amounts[key] -= applied;
      remaining -= applied;
    }
  }
  return Math.max(0, reduction - remaining);
}






function scopedOptions(projectId, select, limit = 10000) {
  return projectId
    ? { select, filters: { project_id: projectId }, limit }
    : { select, limit };
}

export async function loadReceivableAuthority(options = {}, readRows) {
  const projectId = receivableText(options.projectId) || undefined;
  const [bills, invoices, payments, allocations, adjustments, writeoffs] = await Promise.all([
    readRows("bills", scopedOptions(projectId, "id,project_id,bill_code,billing_category,category,description,unit_price,quantity,amount,discount,net_amount,status,created_via,bill_date,created_at")),
    readRows("invoices", scopedOptions(projectId, "id,project_id,invoice_code,invoice_no,bill_code,category,amount,status,issue_date,due_date,created_at")),
    readRows("payments", scopedOptions(projectId, "id,project_id,payment_code,payment_date,amount,status,approval_status,transaction_type,affects_business_balance,payment_for,income_category,service_type,finance_scope,is_legacy_manual,receipt_url,payment_method,reference_no,created_at,billing_service_targeted")),
    readRows("payment_invoice_allocations", scopedOptions(projectId, "id,payment_id,invoice_id,project_id,allocated_amount", 20000)),
    readRows("billing_adjustments", scopedOptions(projectId, "id,project_id,bill_id,bill_code,adjustment_type,amount,status", 10000)),
    readRows("billing_writeoff_log", scopedOptions(projectId, "id,project_id,billing_category,event_type,amount,effective_date,created_at", 10000)),
  ]);

  const sourceBillById = new Map();
  const sourceBillByCode = new Map();
  for (const bill of bills) {
    if (receivableText(bill.id)) sourceBillById.set(receivableText(bill.id), bill);
    if (receivableText(bill.bill_code)) sourceBillByCode.set(receivableText(bill.bill_code), bill);
  }

  const adjustmentByBill = new Map();
  for (const adjustment of adjustments) {
    if (INACTIVE.has(receivableStatus(adjustment.status))) continue;
    const original = sourceBillById.get(receivableText(adjustment.bill_id));
    const code = receivableText(adjustment.bill_code || original?.bill_code);
    if (!code) continue;
    const current = adjustmentByBill.get(code) || { debit: 0, credit: 0 };
    const amount = Math.max(0, receivableNumber(adjustment.amount));
    const type = receivableStatus(adjustment.adjustment_type);
    if (type === "debit note") current.debit += amount;
    if (type === "credit note") current.credit += amount;
    adjustmentByBill.set(code, current);
  }

  const activeInvoices = invoices.filter(receivableInvoiceIsActive);
  const invoiceById = new Map(activeInvoices.map((row) => [receivableText(row.id), row]));
  const invoicesByBill = new Map();
  for (const invoice of activeInvoices) {
    const code = receivableText(invoice.bill_code);
    if (!code) continue;
    const list = invoicesByBill.get(code) || [];
    list.push(invoice);
    invoicesByBill.set(code, list);
  }

  const paymentRowById = new Map(payments.map((row) => [receivableText(row.id), row]));
  const allocationByInvoice = new Map();
  const allocationByPayment = new Map();
  for (const allocation of allocations) {
    const payment = paymentRowById.get(receivableText(allocation.payment_id));
    if (payment && !receivablePaymentIsEffective(payment)) continue;
    const invoice = invoiceById.get(receivableText(allocation.invoice_id));
    if (!invoice) continue;
    const amount = Math.max(0, receivableNumber(allocation.allocated_amount));
    const invoiceId = receivableText(invoice.id);
    allocationByInvoice.set(invoiceId, (allocationByInvoice.get(invoiceId) || 0) + amount);
    const paymentId = receivableText(allocation.payment_id);
    if (paymentId) allocationByPayment.set(paymentId, (allocationByPayment.get(paymentId) || 0) + amount);
  }

  const billStates = [];
  const billByCode = new Map();
  const billById = new Map();
  for (const bill of bills) {
    if (!receivableBillIsActive(bill) || receivableAdjustmentMirror(bill)) continue;
    const billCode = receivableText(bill.bill_code);
    const billId = receivableText(bill.id);
    const adjustment = adjustmentByBill.get(billCode) || { debit: 0, credit: 0 };
    const gross = Math.max(0, receivableNumber(bill.amount));
    const storedDiscount = Math.max(0, receivableNumber(bill.discount));
    const effectiveAmount = Math.max(0, receivableStoredBillNet(bill) + adjustment.debit - adjustment.credit);
    const invoiceRows = invoicesByBill.get(billCode) || [];
    const allocated = invoiceRows.reduce((sum, invoice) => sum + (allocationByInvoice.get(receivableText(invoice.id)) || 0), 0);
    const settled = receivableBillIsSettled(bill);
    const paidForReceivable = settled ? effectiveAmount : Math.min(effectiveAmount, allocated);
    const dueBeforeRelief = settled ? 0 : Math.max(0, effectiveAmount - paidForReceivable);
    const state = {
      billId,
      billCode,
      projectId: receivableText(bill.project_id),
      category: receivableCategory(bill.billing_category || bill.category),
      gross,
      storedDiscount,
      creditAdjustment: adjustment.credit,
      debitAdjustment: adjustment.debit,
      effectiveDiscount: Math.max(0, storedDiscount + adjustment.credit),
      effectiveAmount,
      allocated,
      paidForReceivable,
      dueBeforeRelief,
      settled,
      invoiceIds: invoiceRows.map((row) => receivableText(row.id)).filter(Boolean),
      row: bill,
    };
    billStates.push(state);
    if (billCode) billByCode.set(billCode, state);
    if (billId) billById.set(billId, state);
  }

  const invoiceStates = activeInvoices
    .filter((invoice) => {
      const bill = sourceBillByCode.get(receivableText(invoice.bill_code));
      return !bill || (receivableBillIsActive(bill) && !receivableAdjustmentMirror(bill));
    })
    .map((invoice) => {
      const billState = billByCode.get(receivableText(invoice.bill_code));
      const amount = billState?.effectiveAmount ?? Math.max(0, receivableNumber(invoice.amount));
      const allocated = Math.min(amount, allocationByInvoice.get(receivableText(invoice.id)) || 0);
      const settledByBill = !!billState?.settled;
      return {
        invoiceId: receivableText(invoice.id),
        invoiceCode: receivableText(invoice.invoice_code || invoice.invoice_no),
        billCode: receivableText(invoice.bill_code),
        projectId: receivableText(invoice.project_id),
        category: billState?.category || receivableCategory(invoice.category),
        amount,
        allocated,
        dueBeforeRelief: settledByBill ? 0 : Math.max(0, amount - allocated),
        settledByBill,
        status: receivableText(invoice.status),
        row: invoice,
      };
    });

  const paymentStates = payments.map((payment) => {
    const effective = receivablePaymentIsEffective(payment);
    const amount = Math.max(0, receivableNumber(payment.amount));
    const allocated = effective ? Math.min(amount, allocationByPayment.get(receivableText(payment.id)) || 0) : 0;
    return {
      paymentId: receivableText(payment.id),
      paymentCode: receivableText(payment.payment_code),
      projectId: receivableText(payment.project_id),
      category: receivableCategory(payment.income_category || payment.payment_for),
      amount,
      allocated,
      unallocated: effective ? Math.max(0, amount - allocated) : 0,
      effective,
      row: payment,
    };
  });

  const writeoffSignedByProject = new Map();
  for (const event of writeoffs) {
    const id = receivableText(event.project_id);
    if (!id) continue;
    const current = writeoffSignedByProject.get(id) || emptyReceivableAmounts();
    const category = receivableCategory(event.billing_category);
    const amount = Math.abs(receivableNumber(event.amount));
    const type = receivableStatus(event.event_type).replace(/\s+/g, "_");
    if (type === "write_off") current[category] += amount;
    if (type === "recovery") current[category] -= amount;
    writeoffSignedByProject.set(id, current);
  }

  const projectIds = new Set();
  for (const bill of billStates) if (bill.projectId) projectIds.add(bill.projectId);
  for (const payment of paymentStates) if (payment.projectId) projectIds.add(payment.projectId);
  for (const invoice of invoiceStates) if (invoice.projectId) projectIds.add(invoice.projectId);
  for (const id of writeoffSignedByProject.keys()) projectIds.add(id);

  const projects = new Map();
  for (const id of projectIds) {
    const projectBills = billStates.filter((row) => row.projectId === id);
    const projectPayments = paymentStates.filter((row) => row.projectId === id && row.effective);
    const categoryDue = emptyReceivableAmounts();
    let openInvoiceCount = 0;
    for (const bill of projectBills) {
      if (bill.dueBeforeRelief <= 0.009) continue;
      categoryDue[bill.category] += bill.dueBeforeRelief;
      openInvoiceCount += 1;
    }
    const invoiceDueTotal = CATEGORY_KEYS.reduce((sum, key) => sum + categoryDue[key], 0);
    const signedWriteoff = writeoffSignedByProject.get(id) || emptyReceivableAmounts();
    const writeoffByCategory = {
      engineering: Math.max(0, signedWriteoff.engineering),
      supervision: Math.max(0, signedWriteoff.supervision),
      other: Math.max(0, signedWriteoff.other),
    };
    const collectible = {
      engineering: Math.max(0, categoryDue.engineering - writeoffByCategory.engineering),
      supervision: Math.max(0, categoryDue.supervision - writeoffByCategory.supervision),
      other: Math.max(0, categoryDue.other - writeoffByCategory.other),
    };

    const unallocatedByCategory = emptyReceivableAmounts();
    let rawUnallocated = 0;
    let targetedUnallocated = 0;
    let paid = 0;
    let lastPaymentDate = "";
    let lastPaymentAmount = 0;
    let lastStamp = -1;
    for (const payment of projectPayments) {
      paid += payment.amount;
      rawUnallocated += payment.unallocated;
      if (payment.row.billing_service_targeted === true) targetedUnallocated += payment.unallocated;
      else unallocatedByCategory[payment.category] += payment.unallocated;
      const value = receivableText(payment.row.payment_date || payment.row.created_at);
      const stamp = value ? new Date(value).getTime() : 0;
      if (Number.isFinite(stamp) && stamp >= lastStamp) {
        lastStamp = stamp;
        lastPaymentDate = value;
        lastPaymentAmount = payment.amount;
      }
    }

    const billed = projectBills.reduce((sum, row) => sum + row.effectiveAmount, 0);
    const writeoffTotal = CATEGORY_KEYS.reduce((sum, key) => sum + writeoffByCategory[key], 0);
    const projectBalanceDue = Math.max(0, billed - (paid - targetedUnallocated) - writeoffTotal);
    const beforeCap = CATEGORY_KEYS.reduce((sum, key) => sum + collectible[key], 0);
    const requiredReduction = Math.max(0, beforeCap - projectBalanceDue);
    const appliedUnallocated = requiredReduction > 0.009
      ? reduceReceivableAmounts(collectible, requiredReduction, unallocatedByCategory)
      : 0;
    const remainingUnallocated = Math.max(0, rawUnallocated - Math.min(rawUnallocated - targetedUnallocated, appliedUnallocated));
    const totalDue = CATEGORY_KEYS.reduce((sum, key) => sum + collectible[key], 0);

    projects.set(id, {
      projectId: id,
      billed,
      paid,
      invoiceDueTotal,
      engineeringDue: collectible.engineering,
      supervisionDue: collectible.supervision,
      otherDue: collectible.other,
      totalDue,
      writeoffByCategory,
      writeoffTotal,
      rawUnallocated,
      remainingUnallocated,
      openInvoiceCount,
      lastPaymentDate,
      lastPaymentAmount,
    });
  }

  const totals = [...projects.values()].reduce((sum, row) => ({
    billed: sum.billed + row.billed,
    paid: sum.paid + row.paid,
    due: sum.due + row.totalDue,
    engineeringDue: sum.engineeringDue + row.engineeringDue,
    supervisionDue: sum.supervisionDue + row.supervisionDue,
    otherDue: sum.otherDue + row.otherDue,
    writeoff: sum.writeoff + row.writeoffTotal,
    rawUnallocated: sum.rawUnallocated + row.rawUnallocated,
    remainingUnallocated: sum.remainingUnallocated + row.remainingUnallocated,
  }), {
    billed: 0,
    paid: 0,
    due: 0,
    engineeringDue: 0,
    supervisionDue: 0,
    otherDue: 0,
    writeoff: 0,
    rawUnallocated: 0,
    remainingUnallocated: 0,
  });

  // A capped query must not silently certify a partial financial dataset.
  // All limits mirror the source-query limits in loadReceivableAuthority.
  const complete = [bills, invoices, payments, allocations, adjustments, writeoffs]
    .every((rows, index) => rows.length < [10000, 10000, 10000, 20000, 10000, 10000][index]);
  return { complete, projects, bills: billStates, billByCode, billById, invoices: invoiceStates, payments: paymentStates, totals };
}
