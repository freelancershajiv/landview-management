// Preserve the recorded precision, including fractional quantities and rates.
export function invoiceUnitPricing(rate: unknown, quantity: unknown) {
  const parts: string[] = [];
  if (rate != null && String(rate).trim()) parts.push("Rate (BDT) " + String(rate).trim());
  if (quantity != null && String(quantity).trim()) parts.push("Qty " + String(quantity).trim());
  return parts.join(" · ");
}
