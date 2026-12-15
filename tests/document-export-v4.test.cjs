const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const read = (file) => fs.readFileSync(file, "utf8");
const exportCode = read("lib/billing-pdf-v4.ts");
const livePrint = read("lib/d1-documents.ts");
const printDocument = read("components/project-billing-document.tsx");
const printCss = read("app/admin/finance/invoices/invoice-revamp-print-fix.css");
const receipt = read("components/receipt-print-actions.tsx");
const receiptPrint = read("app/api/billing/receipt-print/route.ts");

function pdfWriter() {
  const from = exportCode.indexOf("function jpegDimensions(");
  const to = exportCode.indexOf("export async function downloadBillingPdfV4(", from);
  assert.ok(from >= 0 && to > from);
  const snippet = exportCode.slice(from, to);
  const compiled = ts.transpileModule(snippet, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    reportDiagnostics: true,
  });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    module, exports: module.exports, Uint8Array, TextEncoder, Blob, Error, String, Number,
  });
  return module.exports.createA4Pdf;
}

// Actual 16x24 RGB baseline and progressive JPEG fixtures, generated with Pillow.
const jpeg = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAYABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCugFUgAH//2Q==", "base64"));
const progressiveJpeg = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wgARCAAYABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAVAQEBAAAAAAAAAAAAAAAAAAAAAv/aAAwDAQACEAMQAAABroqAP//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAQUCX//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQMBAT8BP//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQIBAT8BP//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEABj8CX//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8hX//aAAwDAQACAAMAAAAQDD//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAEDAQE/ED//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAECAQE/ED//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAE/EF//2Q==", "base64"));

test("V4 writes a structurally paginated A4 PDF without a new dependency", async () => {
  const makePdf = pdfWriter();
  const pdf = makePdf([jpeg, progressiveJpeg]);
  assert.equal(pdf.type, "application/pdf");
  const data = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
  assert.match(data, /^%PDF-1\.4/);
  assert.match(data, /\/Count 2\b/);
  assert.match(data, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.equal((data.match(/\/Type \/Page\b/g) || []).length, 2);
  assert.match(data, /startxref\n\d+\n%%EOF/);
  const offset = Number(data.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(data.slice(offset, offset + 4), "xref");
  assert.equal((data.match(/\/Width 16 \/Height 24\b/g) || []).length, 2);
  for (const entry of data.slice(offset).split("\n").filter(line => /^\d{10} 00000 n $/.test(line))) {
    assert.match(data.slice(Number(entry.slice(0, 10))), /^\d+ 0 obj\n/);
  }
});

test("V4 invoice export uses one measured print collection and preserves financial source", () => {
  assert.match(exportCode, /function paginate\(/);
  assert.match(exportCode, /function fits\(/);
  assert.match(exportCode, /cloneNode\(true\)/);
  assert.match(exportCode, /Page " \+ \(index \+ 1\) \+ " of "/);
  assert.match(exportCode, /getScopedPrintCss\(HOST\)/);
  assert.doesNotMatch(exportCode, /insertRows|updateRows|deleteRows|fetch\("\/api\/billing\/write/);
  assert.match(printDocument, /prepareBillingV4\(result\)/);
  assert.match(printCss, /body:has\(\[data-lv-v4-print\]\)/);
  assert.match(livePrint, /documentA4Css/);
  assert.match(livePrint, /window\.print\(\)">Print \/ Save PDF/);
});

test("V4 verified receipts reuse the issued read-only token validation", () => {
  assert.match(receipt, /downloadReceiptPdfV4\(receiptToken\)/);
  assert.match(receipt, /A4 Preview/);
  assert.match(receiptPrint, /verification_token: token/);
  assert.match(receiptPrint, /receipt\.voided_at/);
  assert.match(receiptPrint, /text\(payment\.receipt_url\) !== path/);
  assert.match(read("lib/receipt-pdf-v4.ts"), /receipt-print\?token=/);
  assert.doesNotMatch(read("lib/receipt-pdf-v4.ts"), /insertRows|updateRows|deleteRows/);
});

test("PDF generator rejects missing, truncated and zero-dimension JPEG headers", () => {
  const makePdf = pdfWriter();
  assert.throws(() => makePdf([]), /no pages/i);
  assert.throws(() => makePdf([Uint8Array.from([0, 1, 2])]), /requires JPEG/i);
  assert.throws(() => makePdf([Uint8Array.from([255,216,255,192,0,17,8,0,24,0,16])]), /Invalid JPEG image dimensions/);
  const invalid = jpeg.slice();
  const sof = invalid.findIndex((v,i) => v === 255 && invalid[i+1] === 192);
  assert.ok(sof >= 0);
  invalid[sof+5] = 0; invalid[sof+6] = 0;
  assert.throws(() => makePdf([invalid]), /Invalid JPEG image dimensions/);
});
