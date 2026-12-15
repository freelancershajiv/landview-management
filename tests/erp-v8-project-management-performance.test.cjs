const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

const legacy = fs.readFileSync("app/api/project-management/legacy.ts", "utf8");
const route = fs.readFileSync("app/api/project-management/route.ts", "utf8");
const master = legacy.slice(legacy.indexOf("async function masterLedgerFor("), legacy.indexOf("async function workspace("));
function masterWith(selectRows, isManagement = () => true) {
  return new Function("selectRows", "isManagement", "num", "guessExpenseCategory",
    ts.transpile(master, { target: ts.ScriptTarget.ES2020 }) + ";return masterLedgerFor;")(
    selectRows, isManagement, v => Number(v || 0), () => "Other Expenses");
}

test("complete request-local ledger avoids repeat reads and retains pulled state", async () => {
  const calls = [];
  const fn = masterWith(async (table, options) => {
    calls.push({ table, options });
    return table === "transactions" ? [{id:"t1", debit:100}] : [{id:"e1", amount:50}];
  });
  const result = await fn({}, {id:"p1"}, [{memo:"MASTER_LEDGER:transaction:t1"}]);
  assert.deepEqual(calls.map(x=>x.table), ["transactions","expenses"]);
  assert.ok(calls.every(x => x.options.filters.project_id === "p1"));
  assert.deepEqual(result.map(x=>[x.sourceId,x.pulled]), [["t1",true],["e1",false]]);
});

test("at the legacy cap, retain original master-ledger selection", async () => {
  const calls = [];
  const fn = masterWith(async (table) => {
    calls.push(table);
    if (table === "transactions") return [{id:"t1",debit:100}];
    if (table === "project_management_ledger") return [{memo:"MASTER_LEDGER:transaction:t1"}];
    return [];
  });
  const result = await fn({}, {id:"p1"}, Array.from({length:10000},()=>({})));
  assert.ok(calls.includes("project_management_ledger"));
  assert.equal(result[0].pulled,true);
});

test("client master ledger stays empty without database reads", async () => {
  const fn = masterWith(async () => {throw Error("unexpected read");}, () => false);
  assert.deepEqual(await fn({}, {id:"p1"}, []), []);
});

test("eligibility only retrieves the project relationship and preserves its cap", () => {
  assert.match(legacy, /selectRows\("project_management_ledger", \{ select: "project_id", limit: 20000 \}\)/);
  assert.match(legacy, /projects = allProjects\.filter/);
});

test("LV-157 uses request-local raw ledger before any legacy filtering", () => {
  assert.match(legacy, /captureLedger\?\.\(rows\);\s*const sattapurBricks/);
  assert.match(route, /legacyGET\(request, rows => \{ requestLedger = rows; \}\)/);
  assert.match(route, /const rows = requestLedger \?\? await selectRows/);
  assert.match(route, /const entries = cleanLv157Entries\(rows\)/);
});
