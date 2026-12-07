const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("lib/billing-v5-allocation.ts","utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const context={module:{exports:{}}};context.exports=context.module.exports;
vm.runInNewContext(compiled,context);
const allocate=context.module.exports.proposeBillingAllocation;
const plain=o=>JSON.parse(JSON.stringify(o));
const bill=(billId,available)=>({billId,available});
test("part payment follows listed bill order without crossing its balance",()=>{
 assert.deepEqual(plain(allocate(5000,10000,[bill("A",3000),bill("B",7000)])),{A:"3000.00",B:"2000.00"});
});
test("discounted 12000 bill less 7000 discount accepts 5000 exactly",()=>{
 assert.deepEqual(plain(allocate(5000,5000,[bill("A",5000)])),{A:"5000.00"});
 assert.throws(()=>allocate(5001,5000,[bill("A",12000)]),/collectible/);
});
test("writeoff and advance relief cap total collection even with larger invoice balances",()=>{
 assert.throws(()=>allocate(8001,8000,[bill("A",40000)]),/collectible/);
 assert.deepEqual(plain(allocate(8000,8000,[bill("A",40000)])),{A:"8000.00"});
});
test("no collection against other category or insufficient selected bills",()=>{
 assert.throws(()=>allocate(50000,50000,[bill("A",30000)]),/do not cover/);
 assert.throws(()=>allocate(1,0,[bill("A",50000)]),/collectible/);
});
test("fractional paisa arithmetic does not under or over allocate",()=>{
 assert.deepEqual(plain(allocate(0.3,0.3,[bill("A",0.1),bill("B",0.2)])),{A:"0.10",B:"0.20"});
});
test("invalid amounts and duplicated identities fail closed",()=>{
 for(const amount of [0,-1,NaN,Infinity])assert.throws(()=>allocate(amount,100,[bill("A",100)]));
 assert.throws(()=>allocate(100,100,[bill("A",100),bill("A",100)]),/identifiers/);
 assert.throws(()=>allocate(100,100,[bill("A",NaN)]),/invalid/);
});
test("zero balance bills skipped, exact maximum allowed",()=>{
 assert.deepEqual(plain(allocate(100,100,[bill("A",0),bill("B",100)])),{B:"100.00"});
});
