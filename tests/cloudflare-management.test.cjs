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

test("the cheque selector updates both representations in the same D1 statement", async () => {
  const {compile}=await gateway;
  const table="project_management_ledger";
  const row={project_id:"fixture",project_code_snapshot:"LV-000",details:"Sample cheque",
    category:"Cheque",debit:200000,credit:0,memo:"CHEQUE_STATUS:ON_HOLD\nKeep this note"};
  const [insert]=compile({table,action:"insertRows",rows:[row]},"admin");
  assert.ok(insert.args.includes("on_hold"));
  assert.ok(insert.args.includes("cheque"));
  assert.ok(insert.args.includes(row.memo));
  assert.match(insert.sql,/"cheque_status"/);
  for(const [marker,status] of [["CASHED","cashed"],["ON_HOLD","on_hold"]]){
    const memo="CHEQUE_STATUS:"+marker+"\r\nKeep this note";
    const changes={debit:200000,credit:0,category:"Cheque",memo};
    const statements=compile({table,action:"updateRows",filters:{id:"sample",project_id:"fixture"},changes},"manager");
    assert.equal(statements.length,1);
    const [q]=statements;
    assert.match(q.sql,/"cheque_status"=\?/);
    assert.match(q.sql,/WHERE "id" = \? AND "project_id" = \?/);
    assert.deepEqual(q.args.slice(-2),["sample","fixture"]);
    assert.ok(q.args.includes(memo));
    assert.ok(q.args.includes(status));
    assert.doesNotMatch(q.sql,/wa_outbox|billing_commands|INSERT INTO/);
  }
});

test("ordinary memos, non-cheques, incomplete updates and conflicting flags cannot cash cheques", async()=>{
  const {compile}=await gateway;
  const edit=changes=>compile({table:"project_management_ledger",action:"updateRows",filters:{id:"sample"},changes},"admin")[0];
  const base={category:"Cheque",debit:200000,credit:0,memo:"CHEQUE_STATUS:CASHED"};
  for(const changes of [{...base,category:"Cash"},{...base,memo:"Note\nCHEQUE_STATUS:CASHED"},
      {...base,memo:"CHEQUE_STATUS:CASHED-LATER"},{...base,debit:0,credit:400},{memo:base.memo}]){
    assert.doesNotMatch(edit(changes).sql,/"cheque_status"|"payment_method"/);
  }
  assert.throws(()=>edit({...base,cheque_status:"on_hold"}));
});
