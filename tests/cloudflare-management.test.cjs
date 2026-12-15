const test = require("node:test");
const assert = require("node:assert/strict");
const gateway = import("../cloudflare/production/management.mjs");

test("management keeps financial mutations, identity and raw SQL out of the table gateway", async () => {
  const {compile} = await gateway;
  const read = {action:"selectRows",table:"projects"};
  for (const role of ["client","employee",null]) assert.throws(()=>compile(read,role));
  for (const table of ["auth_credentials","wa_outbox","app_users","constructor","__proto__"])
    assert.throws(()=>compile({...read,table},"admin"));
  for (const table of ["payments","invoices","bills","transactions","payment_receipts"])
    assert.throws(()=>compile({table,action:"insertRows",rows:[{}]},"admin"));
  for (const options of [{select:"*,password"},{order:"id:desc;drop"},{filters:{unknown:"x"}},{action:"deleteRows"}])
    assert.throws(()=>compile({...read,...options},"admin"));
  const [q] = compile({...read,filters:{project_code:"LV-157"},inFilters:{id:["one","two"]}},"admin");
  assert.deepEqual(q.args.slice(0,2),["LV-157",'["one","two"]']);
  assert.doesNotMatch(q.sql,/LV-157/);
});

test("project income is independent of invoice payments and has an atomic serial", async () => {
  const {compile} = await gateway;
  const input={action:"insertRows",table:"project_management_ledger",rows:[{details:"Sample",project_id:"fixture",project_code_snapshot:"LV-000",debit:200000,credit:0}]};
  const [q]=compile(input,"admin");
  assert.match(q.sql,/MAX\(CAST\(serial_no AS INTEGER\)\)/);
  assert.doesNotMatch(q.sql,/payments|wa_outbox/);
  assert.throws(()=>compile({...input,rows:[{...input.rows[0],credit:1}]},"admin"));
  assert.throws(()=>compile({...input,action:"deleteRows",filters:{}},"admin"));
});
