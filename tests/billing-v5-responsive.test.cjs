const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
const root="app/admin/finance/";
const css=read(root+"billing-v5-screen.css");
test("screen-only styling and centralized white foreground for primary controls",()=>{
  assert.match(read(root+"layout.tsx"),/billing-v5-screen\.css/);
  assert.match(css,/@media screen/);
  assert.doesNotMatch(css,/@media print|@page/);
  assert.match(css,/-webkit-text-fill-color:#fff!important/);
  assert.match(css,/var\(--lv-brand-primary\)/);
  assert.match(css,/:focus-visible/);
});
test("mobile reflows original editable rows without cloning financial inputs",()=>{
  for(const p of ["direct-bill/direct-full-bill-workspace.tsx","full-bill-editor/full-bill-editor.tsx","service-payments/receive-payment.tsx"]){
    const src=read(root+p);
    assert.match(src,/lvb5-edit-table/);
    assert.match(src,/data-label=/);
  }
  assert.match(css,/max-width:680px/);
  assert.match(css,/content:attr\(data-label\)/);
  assert.match(css,/font-size:16px!important/);
  assert.match(css,/min-height:44px/);
});
test("mobile project balances and actions remain visible",()=>{
  const project=read(root+"project/page.tsx");
  assert.match(project,/lvb5-responsive-table/);
  assert.match(project,/data-label="Invoice due\*"/);
  assert.match(project,/data-label="Receipt"/);
  assert.match(css,/\.lvb5-kpi:last-child \{grid-column:1\/-1\}/);
  assert.match(project,/t\.amountDue/);
});
