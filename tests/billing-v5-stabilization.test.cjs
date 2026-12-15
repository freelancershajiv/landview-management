const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs"), vm=require("node:vm"), ts=require("typescript");
const read=p=>fs.readFileSync(p,"utf8");
test("review findings preserve receivable balances and separate historical evidence",()=>{
 const source=ts.transpileModule(read("lib/billing-v5-review.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={module:{exports:{}}};context.exports=context.module.exports;vm.runInNewContext(source,context);
 const authority={bills:[{projectId:"a",storedDiscount:38000,gross:30000,effectiveAmount:0,allocated:0,settled:true,row:{}},{projectId:"b",storedDiscount:0,gross:190000,effectiveAmount:190000,allocated:0,settled:true,row:{created_via:"legacy_project_import"}}],projects:new Map([["a",{billed:205000,paid:170000,writeoffTotal:0,totalDue:27000}],["b",{billed:190000,paid:190000,writeoffTotal:0,totalDue:0}]])};
 const result=context.module.exports.billingReview(authority,[{id:"a",project_code:"LV-181"},{id:"b",project_code:"LV-121"}]);
 assert.equal(result[0].historicalAllocationGap,190000);assert.equal(result[1].discountExcess,8000);assert.equal(result[1].balanceDifference,8000);assert.equal(authority.projects.get("a").totalDue,27000);
});
test("locked create-bill loads only project scoped data and preserves padded IDs",()=>{
 const form=read("app/admin/finance/direct-bill/direct-full-bill-workspace.tsx");
 assert.match(form,/padStart\(3,"0"\)/);assert.match(form,/if \(fixedProjectId\) \{\s*setScopedSnapshot\(null\);\s*loadScopedBillSnapshot/);
 assert.match(form,/json\.data\?\.project\?\.code !== code/);assert.match(form,/disabled=\{saving \|\| loading \|\| !selectedProject\}/);
});
test("incomplete ledger and inconsistent receipt fail closed",()=>{
 assert.match(read("app/api/billing/due-bills/route.ts"),/!authority\.complete/);
 assert.match(read("app/api/billing/receipt-print/route.ts"),/!receivablePaymentIsEffective\(payment\)/);
 assert.match(read("app/api/billing/receipt-print/route.ts"),/num\(payment\.amount\)-num\(receipt\.amount\)/);
 assert.match(read("lib/project-statement-v43.ts"),/money\(receipt\.amount\)-money\(payment\.amount\)/);
});
test("project dashboard opens selected billing and overview uses compact response",()=>{
 const dashboard=read("app/admin/projects/[projectId]/page.tsx");
 const helper=read("app/admin/projects/register-ui.tsx").match(/^export const billingPath=.*$/m);
 assert.ok(helper,"shared project billing URL helper must exist");
 const js=ts.transpileModule(helper[0],{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const ctx={module:{exports:{}}};ctx.exports=ctx.module.exports;vm.runInNewContext(js,ctx);
 const {billingPath}=ctx.module.exports;
 assert.equal(billingPath("LV-007"),"/admin/billing/project?fileId=LV-007");
 assert.equal(billingPath("LV-157","invoice-center"),"/admin/billing/invoice-center?fileId=LV-157");
 assert.equal(billingPath("LV-007&fileId=LV-999"),"/admin/billing/project?fileId=LV-007%26fileId%3DLV-999");
 assert.match(dashboard,/const id=p\.project_code;/);
 assert.match(dashboard,/href=\{billingPath\(id\)\}/);
 assert.match(dashboard,/href=\{billingPath\(id,"invoice-center"\)\}/);
 assert.match(dashboard,/data\.project\.code===id/);
 assert.match(read("components/billing-project-jump.tsx"),/reports-v44\?view=summary/);
 assert.match(read("app/api/billing/reports-v44/route.ts"),/get\("view"\) === "summary"/);
});
