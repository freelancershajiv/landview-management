const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadSource(file, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", "require", compiled.outputText)(exports, name => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name));
  return exports;
}
const { invoiceProjectDetails } = loadSource("lib/invoice-project-details.ts");

test("legacy LV-178 project values retain floor notation and land units", () => {
  assert.deepEqual(invoiceProjectDetails({ Floors: null, Plot_Area: null, Number_of_Stories: "G+7 Story", Project_Area: "5 Decimal" }), { floor: "G+7 Story", area: "5 Decimal" });
});
test("valid canonical values take precedence", () => {
  assert.deepEqual(invoiceProjectDetails({ Floors: 6, Plot_Area: "2560.00", Number_of_Stories: "G+7 Story", Project_Area: "5 Decimal" }), { floor: "6", area: "2560.00" });
});
test("zero and blank fields fall back without rewriting legacy text", () => {
  assert.deepEqual(invoiceProjectDetails({ Floors: 0, Plot_Area: "", Number_of_Stories: "Duplex", Project_Area: "1960 Sqft - 4.5 Decimal" }), { floor: "Duplex", area: "1960 Sqft - 4.5 Decimal" });
  assert.deepEqual(invoiceProjectDetails({ Number_of_Stories: "6 Storeid", Project_Area: "9 Deimal" }), { floor: "6 Storeid", area: "9 Deimal" });
});
test("non-measurements and ambiguous building areas are not printed as land or floors", () => {
  for (const input of [{ Number_of_Stories: "Re-Design", Project_Area: "4 Storied" }, { Number_of_Stories: "0", Project_Area: "0 Decimal" }, { Number_of_Stories: "-", Project_Area: "1200 Sqft" }, {}]) {
    assert.deepEqual(invoiceProjectDetails(input), { floor: "", area: "" });
  }
});
test("the billing API sends the resolved fields and invoice parsing preserves both", () => {
  const route = fs.readFileSync(path.join(__dirname, "../app/api/project-billing/route.ts"), "utf8");
  assert.match(route, /const projectDetails = invoiceProjectDetails\(project\)/);
  assert.match(route, /projectDetails\.floor, project\.Project_Type \|\| "", projectDetails\.area/);
  const { buildSheetInvoices, invoiceTabs } = loadSource("lib/sheet-invoices.ts", { "./service-order": { sortServicesByStandardOrder: rows => rows } });
  const details = invoiceProjectDetails({ Number_of_Stories: "G+7 Story", Project_Area: "5 Decimal" });
  const sheets = invoiceTabs.map(tab => ({ tab, headers: [], rows: tab === "File List" ? [["LV-178", "", "", "", details.floor, "", details.area]] : [] }));
  const result = buildSheetInvoices(sheets, "LV-178");
  assert.equal(result.client.floor, "G+7 Story");
  assert.equal(result.client.area, "5 Decimal");
});
