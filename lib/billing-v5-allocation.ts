/** Pure, deterministic allocation proposal. All amounts are integer paisa.
 * Never changes the authoritative balance or writes a payment. */
export function proposeBillingAllocation(
  amount: number, collectible: number,
  bills: ReadonlyArray<{ billId: string; available: number }>,
): Record<string,string> {
  const cents = Math.round(amount * 100);
  const cap = Math.round(collectible * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0 ||
      !Number.isSafeInteger(cap) || cap < cents)
    throw new Error("Enter a payment within the selected category's collectible balance first.");
  let remaining = cents;
  const result: Record<string,string> = Object.create(null);
  const seen = new Set<string>();
  for (const bill of bills) {
    if (!bill.billId || seen.has(bill.billId))
      throw new Error("Bill identifiers need review before allocation.");
    seen.add(bill.billId);
    const available = Math.round(bill.available * 100);
    if (!Number.isSafeInteger(available) || available < 0)
      throw new Error("Bill balance is invalid. Refresh and review the balance.");
    const applied = Math.min(available, remaining);
    if (applied > 0) result[bill.billId] = (applied / 100).toFixed(2);
    remaining -= applied;
  }
  if (remaining !== 0)
    throw new Error("The available bills do not cover this payment. Refresh and review the balance.");
  return result;
}
