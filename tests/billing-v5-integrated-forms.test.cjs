const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=path=>fs.readFileSync(path,"utf8");
const root="app/admin/finance/";
const project=read(root+"project/page.tsx");
const create=read(root+"direct-bill/direct-full-bill-workspace.tsx");
const edit=read(root+"full-bill-editor/full-bill-editor.tsx");
const payment=read(root+"service-payments/receive-payment.tsx");
test("project workspace reads canonical balances and passes the same locked file to every form",()=>{
  assert.match(project,/\/api\/billing\/project-statement\?projectId=/);
  assert.equal((project.match(/fixedProjectId=\{data\.project\.code\}/g)||[]).length,3);
  assert.match(project,/if\(actionBusy \|\| !data\)return/);
  assert.match(project,/setAction\(null\);void load\(data\.project\.code\)/);
  assert.match(project,/disabled=\{actionBusy\}/);
  assert.match(create,/fixedProjectId && normalizedId !== fixedProjectId/);
  assert.match(edit,/fixedProjectId && fileId !== fixedProjectId/);
  assert.match(payment,/fixedProjectId && projectId !== fixedProjectId/);
});
test("legacy forms remain reachable and use existing protected mutation paths",()=>{
  assert.match(read(root+"full-bill-editor/page.tsx"),/<FullBillEditor\/>/);
  assert.match(read(root+"service-payments/page.tsx"),/<ReceivePayment\/>/);
  assert.match(create,/batchFingerprint\(payload\)/);
  assert.match(create,/submitting\.current \|\| saving/);
  assert.match(edit,/request\(true\)/);
  assert.match(edit,/request\(false\)/);
  assert.match(payment,/Idempotency_Key: key/);
  assert.match(payment,/billAllocations\.reduce/);
});
test("cross-project recovery does not switch the selected project",()=>{
  assert.match(edit,/fixedProjectId && pending\.projectCode !== fixedProjectId/);
  assert.match(payment,/fixedProjectId && pending\.projectId !== fixedProjectId/);
});
test("engineering auto allocation is explicit, capped and reviewed before save",()=>{
  assert.match(payment,/function autoAllocate\(\)/);
  assert.match(payment,/category !== "Engineering Bill"/);
  assert.match(payment,/Math\.min\(available,remaining\)/);
  assert.match(payment,/if\(remaining!==0\)/);
  assert.match(payment,/onClick=\{autoAllocate\}/);
  assert.match(payment,/Review the service allocations before saving/);
});
