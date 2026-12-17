const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {ageing,registerPage,registerCsv,filterRegister,dateOnly}=require("../lib/invoice-register.ts");
const invoice=(projectCode,invoiceCode,extra={})=>({projectCode,invoiceCode,projectName:"Project",clientName:"Client",billCode:"BILL-"+invoiceCode,service:"Digital Survey",category:"other",issueDate:"2026-10-01",dueDate:"2026-12-01",status:"issued",projectCollectibleDue:100,invoiceUnallocatedBalance:100,amount:100,allocated:0,discount:0,...extra});
test("register paging preserves full project rows for category printing without inflating matching count",()=>{
 const rows=[invoice("LV-001","A"),invoice("LV-001","B",{category:"engineering"}),...Array.from({length:21},(_,i)=>invoice("LV-"+(i+2),"X"+i))];
 const first=registerPage(rows,{category:"other"},1);
 assert.equal(first.matchingRows,22);assert.equal(first.matchingProjects,22);assert.equal(first.pageCount,2);
 assert.equal(first.rows.length,21);assert.ok(first.rows.some(r=>r.invoiceCode==="B"));
 assert.equal(filterRegister(first.rows,{category:"other"}).length,20);
 assert.equal(registerPage(rows,{category:"other"},99).page,2);
 assert.equal(registerPage(rows,{project:"LV-001"},1).matchingRows,2);
});
test("ageing uses only explicit valid dates; review and paid records never become debt",()=>{
 const rows=[invoice("LV-1","A",{dueDate:"2026-12-17"}),invoice("LV-1","B",{dueDate:"2026-12-16"}),invoice("LV-2","C",{dueDate:"2026-11-16",invoiceUnallocatedBalance:50}),invoice("LV-3","D",{dueDate:"2026-10-01"}),invoice("LV-3","E",{dueDate:"2026-08-01"}),invoice("LV-4","F",{dueDate:""}),invoice("LV-4","G",{dueDate:"2026-02-30"}),invoice("LV-4","H",{status:"review"}),invoice("LV-4","I",{status:"paid"})];
 const a=ageing(rows,"2026-12-17");
 assert.deepEqual(a.buckets.map(x=>x.amount),[100,100,50,100,100,200]);
 assert.equal(a.overdue,350);assert.equal(a.review,1);assert.equal(dateOnly("2026-02-30"),"");
});
test("CSV protects formulas and lists a project balance only once",()=>{
 const rows=[invoice("LV-001","A",{clientName:"=1+1"}),invoice("LV-001","B")];
 const csv=registerCsv(rows);
 assert.ok(csv.includes("\"'=1+1\""));
 assert.ok(csv.split("\r\n")[1].endsWith('"100"'));
 assert.ok(csv.split("\r\n")[2].endsWith('""'));
});
test("invoice register is finance-scoped, blocks incomplete exports, and QR is data-minimized",()=>{
 const route=readFileSync("app/api/d1/route.ts","utf8"),qr=readFileSync("lib/public-billing-verification.ts","utf8");
 assert.match(route,/if\(!user\.finance\|\|user\.role==="client"\)/);
 assert.match(route,/if\(!report\.complete\)return fail/);
 assert.match(qr,/phone:maskContact\(project\.phone_number_snapshot\)/);
 assert.match(qr,/billUpdatedAt=text\(state\.row\.updated_at\)/);
 assert.match(readFileSync("app/verify/[token]/page.tsx","utf8"),/invoice\$\{bn \? "\?lang=bn" : ""\}/);
});
