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

test("other service hierarchy distinguishes depth-specific testing from incidental charges without merging entries",async()=>{
 const {masterRank,masterIdentityRank,masterGroup,orderLibrary,orderSelected,SERVICE_MASTER}=await import("../lib/service-master.mjs");
 const input=["Soil Test Vehicle Fair","Municipality Approval","Engineer Visit - Soil Test Day","Soil Test - 80 Feet","Digital Survey","Soil Test - 60 Feet","Submission Fees","Consultancy Fees","Fire Service Approval","Municipality Land NOC","District Vetting Committee Approval"];
 const expected=["Digital Survey","Soil Test - 80 Feet","Soil Test - 60 Feet","Engineer Visit - Soil Test Day","Municipality Land NOC","Fire Service Approval","Municipality Approval","District Vetting Committee Approval","Consultancy Fees","Submission Fees","Soil Test Vehicle Fair"];
 const charges=input.map((service,i)=>Object.freeze({service,amount:100+i,id:i}));
 assert.deepEqual(orderSelected("Other Services Bill",charges).map(r=>r.service),expected);
 assert.deepEqual(charges.map(r=>r.service),input);
 assert.equal(masterRank("other","[Other Services Bill] Soil Test (60 ft)"),masterRank("other","Soil Test"));
 assert.equal(masterRank("other","Soil Test Transport Fare"),SERVICE_MASTER.length);
 assert.equal(masterIdentityRank("other","Soil Test - 60 Feet"),SERVICE_MASTER.length);
 assert.equal(masterIdentityRank("other","Soil Test - 80 Feet"),SERVICE_MASTER.length);
 assert.equal(masterGroup("other","Soil Test - 60 Feet"),masterGroup("other","Soil Test"));
 const library=input.map((name,i)=>({category:"Other Services Bill",name,sort_order:i}));
 assert.deepEqual(orderLibrary(library).map(r=>r.name),expected);
 assert.deepEqual(orderSelected("Engineering Bill",[{service:"Design Books"},{service:"Structural Design"},{service:"Architectural Design"}]).map(r=>r.service),["Architectural Design","Structural Design","Design Books"]);
 assert.equal(masterRank("Engineering Bill","Soil Test - 60 Feet"),SERVICE_MASTER.length);
 const rows=charges.map((r,i)=>invoice("LV-286","I"+i,{service:r.service,amount:r.amount}));
 const eng=invoice("LV-286","ENG",{category:"engineering",service:"Architectural Design"});
 const otherProject=invoice("LV-290","OTHER",{service:"Soil Test Vehicle Fair"});
 rows.splice(2,0,eng,otherProject);
 const ordered=filterRegister(rows,{});
 assert.equal(ordered[2],eng);assert.equal(ordered[3],otherProject);
 assert.deepEqual(ordered.filter(r=>r.projectCode==="LV-286"&&r.category==="other").map(r=>r.service),expected);
 assert.equal(ordered.reduce((n,r)=>n+r.amount,0),rows.reduce((n,r)=>n+r.amount,0));
 assert.deepEqual(registerPage(rows,{project:"LV-286"},1).rows.filter(r=>r.category==="other").map(r=>r.service),expected);
 assert.match(readFileSync("app/api/d1/statement/route.ts","utf8"),/orderOtherServiceRows\(data\.invoiceCenter\.rows\.filter/);
 assert.match(readFileSync("components/d1-edit.tsx","utf8"),/masterIdentityRank\(x\.category,x\.name\)/);
});
