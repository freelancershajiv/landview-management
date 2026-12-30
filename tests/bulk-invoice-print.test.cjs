const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=path=>fs.readFileSync(path,"utf8");
test("project-wide print uses a single authenticated snapshot, all nonempty category invoices and one printable document",()=>{const route=read("app/api/d1/statement/route.ts"),workspace=read("lib/d1-workspace.ts"),ui=read("components/billing-invoice-center.tsx");assert.match(route,/await requireReader\(request\)/);assert.match(route,/all\?\{code,category:"all"\}/);assert.equal((workspace.match(/await d1\("snapshot"/g)||[]).length,1);assert.match(workspace,/billCategories\.flatMap/);assert.match(workspace,/detail&&detail.charges.length/);assert.match(route,/details\.some\(detail=>detail\.charges\.some\(c=>c.review\)\)/);assert.match(route,/details\.map\(detail=>categoryPages\(detail,code,data.report.ageReferenceDate,verification\("\/verify\/"\+signMasterInvoiceVerification\(code,detail\.category\.key\)\),project,projectInvoices\)\)\.join\(""\)/);assert.match(ui,/kind=all&project=/);assert.match(ui,/Print All Invoices/);assert.doesNotMatch(route,/export async function POST/);});

const ts=require("typescript"),vm=require("node:vm");
function moduleFor(file,deps={}){const exports={};vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(!(id in deps))throw Error(id);return deps[id]},Buffer});return exports;}
const categories=moduleFor("lib/bill-categories.ts");
const identity=moduleFor("lib/site-info.ts");
const core=moduleFor("lib/document-a4.ts",{"@/lib/site-info":identity,"@/lib/developer-credit":{DEVELOPER_CREDIT_HTML:"LAND VIEW"}});
const labels=["Invoice ID","Issue Date","Owner Name","File ID","Contact No","Project Type","Referred By","Floor/Story","Referral Contact No","Land Area","Address","Status"];
const getLabels=html=>Array.from(html.matchAll(/<section class="lv-doc-meta">([\s\S]*?)<\/section>/g),m=>Array.from(m[1].matchAll(/<span>(.*?)<\/span>/g),v=>v[1]));
test("read-only project metadata populates exactly six pairs for individual and category invoices",async()=>{
 const fixture={project_code:"LV-123",client_name_snapshot:"Sample Owner",phone_number_snapshot:"01700000000",project_type:"Residential",referred_by:"Sample Referrer",ref_contact:"01800000000",number_of_stories_text:"G+5",floors:6,project_area_text:"5 Decimal",plot_area:"2000",location:"Feni",client_address_snapshot:"Alternate"};
 let query;
 const docs=moduleFor("lib/d1-documents.ts",{"next/server":{},"@/lib/d1-server":{d1:async(action,input)=>{query={action,input};return [fixture]}},"@/lib/document-a4":core,"@/lib/billing-qr":{}});
 const project=await docs.readInvoiceProjectHeader("LV-123");
 assert.equal(query.action,"read");assert.equal(query.input.read.table,"projects");assert.equal(query.input.read.filters.project_code,"LV-123");assert.equal(query.input.read.limit,2);
 assert.equal(project.phone,fixture.phone_number_snapshot);assert.equal(project.floors,"G+5");assert.equal(project.refContact,"01800000000");assert.equal(project.area,"5 Decimal");
 await assert.rejects(docs.readInvoiceProjectHeader("LV-OTHER"),/unavailable/);
 const route=moduleFor("app/api/d1/document/route.ts",{"@/lib/public-billing-verification":{loadPublicBillVerification:async()=>({invoiceId:"INV-123",fileId:"LV-123",totals:{paid:25},categories:[{payments:[{date:"2026-12-03",method:"Cash",amount:25}]}]})},"@/lib/receipt-pages":{receiptPages:()=>""},"next/server":{},"@/lib/d1-server":{d1:async()=>({invoiceCode:"INV-123",projectCode:"LV-123",billCode:"BILL-ABCDE",issueDate:"2026-12-01",status:"Issued",category:"Engineering Bill",amount:100,paid:25,due:75,items:[{service:"Design",gross:120,discount:20,net:100}]})},"@/lib/d1-documents":{...docs,requireReader:async()=>"fixture",verification:()=>"data:image/svg+xml;base64,AA==",printable:(title,html)=>html},"@/lib/document-a4":core,"@/lib/service-master.mjs":{masterRank:()=>0},"@/lib/billing-verification":{signBillVerification:()=>"fixture",signProjectVerification:()=>"fixture"}});
 const individual=await route.GET({nextUrl:{searchParams:new URLSearchParams("kind=invoice&id=11111111-1111-1111-1111-111111111111")}});
 assert.match(individual,/Total bill.*Total discount.*Total paid.*Total due.*Payment Details.*1 payment received.*2026-12-03.*Cash.*25\.00/s);
 assert.deepEqual(getLabels(individual),[labels]);assert.deepEqual(tableCells(individual,"th"),[["center","SL"],["center","DESCRIPTION"],["center","Amount (BDT)"]]);assert.deepEqual(tableCells(individual,"td"),[["center","1"],["","Design"],["num","120.00"]]);assert.match(individual,/INV-123/);assert.match(individual,/Sample Referrer/);assert.match(individual,/G\+5/);assert.deepEqual(summaryRows(individual),[["Total bill","BDT 120.00"],["Total discount","−BDT 20.00"],["Total paid","BDT 25.00"],["Total due (before project credits)","BDT 75.00"]]);
 const {categoryPages}=moduleFor("lib/engineering-invoice-a4.ts",{"@/lib/bill-categories":categories,"@/lib/document-a4":core,"@/lib/d1-documents":docs,"@/lib/service-master.mjs":{orderSelected:(_category,rows)=>rows}});
 const detail={category:{key:"engineering",name:"Engineering",label:"Engineering Bill"},owner:"Sample Owner",charges:[{service:"Design",amount:100,discount:0}],payments:[],due:75};
 const ref={invoiceCode:"INV-123",issueDate:"2026-12-01",category:"engineering"};
 const category=categoryPages(detail,"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",project,[ref]);
 assert.deepEqual(getLabels(category),[labels]);assert.match(category,/INV-LV-123-ENG/);assert.match(category,/2026-12-01/);
 const combined=categoryPages(detail,"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",project,[ref,{...ref,invoiceCode:"INV-124"}]);
 assert.match(combined,/INV-LV-123-ENG/);assert.doesNotMatch(combined,/INV-124/);assert.match(combined,/2026-12-17 \(generated\)/);
});

function summaryRows(html){const section=Array.from(html.matchAll(/<section class="lv-doc-totals">([\s\S]*?)<\/section>/g),m=>m[1]).join("");return Array.from(section.matchAll(/<span>(.*?)<\/span><strong>(.*?)<\/strong>/g),m=>[m[1],m[2]]);}
function tableCells(html,tag){
 const table=html.match(/<table class="lv-doc-table">([\s\S]*?)<\/table>/)?.[1]||"";
 const section=tag==="th"?table.match(/<thead>([\s\S]*?)<\/thead>/)?.[1]:table.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1];
 return Array.from((section||"").matchAll(new RegExp("<"+tag+' class="([^"]*)">([^<]*)<\\/'+tag+">","g")),m=>[m[1],m[2]]);
}
test("invoice service columns are centered, category-specific and have numeric-only financial cells",()=>{
 const docs={money:n=>"BDT "+Number(n).toFixed(2)};
 const {categoryPages}=moduleFor("lib/engineering-invoice-a4.ts",{"@/lib/bill-categories":categories,"@/lib/document-a4":core,"@/lib/d1-documents":docs,"@/lib/service-master.mjs":{orderSelected:(_category,rows)=>rows}});
 const charge={service:"Architectural Design",quantity:"2.50",rate:"10000.00",amount:25000,discount:0};
 for(const key of ["engineering","other","supervision"]){
  const detail={category:{key,label:key+" Bill",name:key},owner:"Sample",charges:[charge],payments:[],due:25000};
  const html=categoryPages(detail,"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",{},[]);
  const eng=key==="engineering";
  assert.deepEqual(tableCells(html,"th"),(eng?["SL","DESCRIPTION","Amount (BDT)"]:["SL","DESCRIPTION","Quantity","Rate","Amount (BDT)"]).map(x=>["center",x]));
  assert.deepEqual(tableCells(html,"td"),[["center","1"],["","Architectural Design"],...(!eng?[["center","2.50"],["num","10,000.00"]]:[]),["num","25,000.00"]]);
  const line=html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
  assert.doesNotMatch(line,/×|BDT/);
 }
 const discounted={...charge,service:"Design <special>",discount:500};
 assert.equal(core.invoiceDiscountTotal([{discount:500},{discount:"12.34"},{discount:null}]),512.34);
 assert.equal(core.invoiceAmountBeforeDiscount(25000,500),25500);
 for(const key of ["engineering","other","supervision"]){
  const detail={category:{key,label:key+" Bill",name:key},owner:"Sample",charges:[discounted,{...charge,service:"Other",amount:1000,discount:100}],payments:[{date:"2026-12-17",details:"Receipt",amount:10000}],due:16000};
  const html=categoryPages(detail,"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",{},[]);
  assert.match(html,/Total bill.*Total discount.*Total paid.*Total due.*Payment Details.*Receipt/s);
  assert.match(html,/Design &lt;special&gt;<\/td>/);
  assert.doesNotMatch(html,/lv-doc-service-discount|<special>/);
  assert.match(html,/<td class="num">25,500\.00<\/td>/);
  assert.match(html,/<td class="num">1,100\.00<\/td>/);
  assert.deepEqual(summaryRows(html),[["Total bill","BDT 26600.00"],["Total discount","−BDT 600.00"],["Total paid","BDT 10000.00"],["Total due","BDT 16000.00"]]);
  const without=categoryPages({...detail,charges:[charge],payments:[],due:25000},"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",{},[]);
  assert.deepEqual(summaryRows(without),[["Total bill","BDT 25000.00"],["Total paid","BDT 0.00"],["Total due","BDT 25000.00"]]);
 }
 assert.equal(core.invoiceNumber(null),"—");
 assert.equal(core.invoiceNumber(0),"0.00");
 assert.equal(core.invoiceNumber(1250.75),"1,250.75");
 assert.ok(core.isEngineeringInvoice("Engineering Bill"));assert.ok(!core.isEngineeringInvoice("Supervision Bill"));assert.ok(!core.isEngineeringInvoice("Other Services Bill"));
});

test("actual invoice pages use invoice-only A4 header/footer; receipt layout is unchanged",async()=>{const m=await import("../lib/service-master.mjs");const {categoryPages}=moduleFor("lib/engineering-invoice-a4.ts",{"@/lib/bill-categories":categories,"@/lib/document-a4":core,"@/lib/d1-documents":{money:n=>"BDT "+n},"@/lib/service-master.mjs":m});const html=categoryPages({category:{key:"other",name:"Other Services",label:"Other Services Bill"},owner:"Sample",charges:["Soil Test Vehicle Fair","Municipality Approval","Engineer Visit Soil Test Day","Soil Test - 60 Feet","Digital Survey"].map(service=>({service,quantity:1,rate:100,amount:100})),payments:[],due:500},"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",{},[]);assert.match(html,/class="lv-doc lv-invoice-doc"/);assert.match(html,/ARCHITECTS &amp; ENGINEERS/);assert.match(html,/Digital Survey[\s\S]*Soil Test - 60 Feet[\s\S]*Engineer Visit Soil Test Day[\s\S]*Municipality Approval[\s\S]*Soil Test Vehicle Fair/);assert.match(html,/class="lv-doc-footer"/);assert.match(core.documentA4Css,/\.lv-doc\.lv-invoice-doc\{min-height:297mm/);assert.match(core.documentA4Css,/@media print\{\.lv-doc\.lv-invoice-doc\{min-height:296mm/);assert.doesNotMatch(core.documentPage({title:"RECEIPT",subtitle:"",ref:"",page:"",bodyHtml:""}),/lv-invoice-doc/);});

test("valid invoice QR reads only its project from the signed D1 gateway without staff login",async()=>{
 const p="11111111-1111-1111-1111-111111111111",q="22222222-2222-2222-2222-222222222222";
 const bill=(id,code,category,amount,project_id=p)=>({id,bill_code:code,project_id,amount:String(amount),discount:"0",net_amount:String(amount),billing_category:category,description:"["+category+"] "+id,unit_price:amount,quantity:"1",bill_date:"2026-12-10",status:"Issued"});
 const fixture={projects:[{id:p,project_code:"LV-286",client_name_snapshot:"Fixture"},{id:q,project_code:"LV-999"}],bills:[bill("Digital Survey","BILL-11111","Other Services Bill",7000),bill("Architecture","BILL-22222","Engineering Bill",10000),bill("Another project","BILL-33333","Engineering Bill",40000,q)],invoices:[{id:"i1",project_id:p,bill_code:"BILL-11111",invoice_code:"INV-1",issue_date:"2026-12-10",status:"Issued"},{id:"i2",project_id:p,bill_code:"BILL-22222",invoice_code:"INV-2",status:"Issued"}],payments:[{id:"pay",project_id:p,payment_code:"PAY-1",payment_date:"2026-12-12",amount:"4000",status:"Approved",payment_for:"Engineering Bill",affects_business_balance:true},{id:"pay2",project_id:p,payment_code:"PAY-2",payment_date:"2026-12-13",amount:"2000",status:"Approved",payment_for:"Engineering Bill",affects_business_balance:true}],payment_invoice_allocations:[{id:"a",project_id:p,payment_id:"pay",invoice_id:"i1",allocated_amount:"3000"},{id:"a2",project_id:p,payment_id:"pay2",invoice_id:"i2",allocated_amount:"2000"}],billing_adjustments:[],billing_writeoff_log:[]};
 const {compileRead}=await import("../cloudflare/migration-staging/worker.mjs");
 const calls=[];
 const authority=moduleFor("lib/billing-receivable-authority.ts",{"@/lib/supabase-data":{selectRows:async()=>{throw Error("Legacy staff billing access denied")}}});
 const verification=moduleFor("lib/public-billing-verification.ts",{"@/lib/bill-categories":categories,"server-only":{},"@/lib/billing-receivable-authority":authority,"@/lib/service-master.mjs":await import("../lib/service-master.mjs"),"@/lib/d1-server":{d1:async(action,{read})=>{assert.equal(action,"read");compileRead({action:"selectRows",...read,limit:Math.min(read.limit,5000)});calls.push(read);return fixture[read.table].filter(row=>Object.entries(read.filters).every(([key,value])=>row[key]===value));}}});
 const project=await verification.loadPublicBillingVerification("LV-286");
 assert.equal(project.totals.gross,17000);assert.equal(project.totals.paid,6000);assert.equal(project.totals.due,11000);assert.equal(project.categories.find(x=>x.name==="Other Services Bill").paid,3000);assert.equal(project.categories.find(x=>x.name==="Engineering Bill").paid,3000);
 assert.equal(calls.length,7);assert.ok(calls.slice(1).every(r=>r.filters.project_id===p));
 const one=await verification.loadPublicBillVerification("LV-286","BILL-11111");assert.equal(one.invoiceId,"INV-1");assert.equal(one.totals.paid,3000);assert.equal(one.totals.due,4000);assert.equal(one.categories[0].items.length,1);
 await assert.rejects(verification.loadPublicBillVerification("LV-286","BILL-33333"),/not available/);
 const master=await verification.loadPublicBillingVerification("LV-286","other");assert.equal(master.invoiceId,"INV-LV-286-OTH");assert.equal(master.categories.length,1);assert.equal(master.totals.gross,7000);assert.equal(master.totals.paid,3000);assert.equal(master.totals.due,4000);
 const count=calls.length;await assert.rejects(verification.loadPublicBillingVerification("invalid"),/Invalid File ID/);assert.equal(calls.length,count);
 for(const path of ["app/verify/[token]/page.tsx","app/verify/[token]/invoice/page.tsx"]){const source=read(path);assert.ok(source.indexOf("verifyProjectVerification(decodedToken)")<source.lastIndexOf("await loadPublic"));assert.match(source,/if \(!verified\)/);}
});


test("Due Bill signed QR is distinct from project QR and rejects tampering",async()=>{
 const {stripTypeScriptTypes}=require("node:module");
 const {readFileSync}=require("node:fs");
 const mod=await import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(readFileSync("lib/billing-verification.ts","utf8"),{mode:"strip"})).toString("base64"));
 const original=process.env.LAND_VIEW_VERIFICATION_SECRET;
 process.env.LAND_VIEW_VERIFICATION_SECRET="test-signature-secret";
 try{
  const id="59d4a050-1153-4600-8605-55ded55cfc32",token=mod.signDueBillVerification(id);
  assert.equal(mod.verifyDueBillVerification(token),id);
  assert.equal(mod.verifyDueBillVerification(token+"x"),null);
  assert.equal(mod.verifyDueBillVerification(mod.signProjectVerification("LV-900")),null);
  assert.equal(mod.verifyProjectVerification(token),null);
  const tokens=["engineering","other","supervision"].map(c=>mod.signMasterInvoiceVerification("LV-900",c));
  assert.equal(new Set(tokens).size,3);assert.deepEqual(mod.verifyProjectVerification(tokens[1]),{version:6,fileId:"LV-900",category:"other"});
  assert.equal(mod.verifyProjectVerification(tokens[1]+"x"),null);
  assert.equal(mod.verifyProjectVerification(mod.signBillVerification("LV-900","BILL-ABCDE")).version,5);
  assert.equal(mod.verifyProjectVerification(mod.signProjectVerification("LV-900")).version,4);
 }finally{if(original===undefined)delete process.env.LAND_VIEW_VERIFICATION_SECRET;else process.env.LAND_VIEW_VERIFICATION_SECRET=original;}
});

test("Due Bill uses master references and source quantity/rate without charging the original value",async()=>{
 const {duePages}=moduleFor("lib/due-bill-document.ts",{"@/lib/bill-categories":categories,"@/lib/document-a4":core,"@/lib/d1-documents":{money:n=>"BDT "+n,verification:()=>"data:image/svg+xml;base64,AA=="},"@/lib/billing-verification":{signDueBillVerification:()=>"token"},"@/lib/service-master.mjs":await import("../lib/service-master.mjs")});
 const line={category:"Other Services Bill",service:"Soil Test - 60 Feet",invoiceCode:"INV-PRIVATE-ITEM",quantity:2,rate:3000,discount:500,amount:"2000.00",paid:"500.00",remaining:"1500.00"};
 const d={id:"59d4a050-1153-4600-8605-55ded55cfc32",reference:"INV-LV-178-DUE",projectCode:"LV-178",issuedAt:"2026-12-17T00:00:00Z",current:true,superseded:false,amount:"2000.00",paid:"500.00",remaining:"1500.00",lines:[line],payments:[]};
 const html=duePages(d,{});
 assert.match(html,/INV-LV-178-DUE/);assert.doesNotMatch(html,/59d4a050-1153-4600-8605-55ded55cfc32/);assert.match(html,/INV-LV-178-OTH/);assert.match(html,/Soil Test - 60 Feet/);assert.match(html,/Quantity/);assert.match(html,/Rate/);assert.match(html,/3,000.00/);assert.match(html,/Soil Test - 60 Feet<\/td>/);assert.deepEqual(summaryRows(html),[["Due Bill amount at issue","BDT 2000.00"],["Total service discount (already applied)","BDT 500"],["Paid against this Due Bill","BDT 500.00"],["Remaining on this Due Bill","BDT 1500.00"]]);assert.match(html,/2,000.00/);assert.doesNotMatch(html,/INV-PRIVATE-ITEM/);assert.match(html,/Paid against this Due Bill/);
 const paidCopy=duePages({...d,payments:[{date:"2026-12-18",receiptCode:"RC-123",amount:"500.00"}]},{});
 assert.match(paidCopy,/Total service discount.*Paid against this Due Bill.*Remaining on this Due Bill.*Payment Details.*RC-123/s);
 const legacy=duePages({...d,lines:[{...line,legacyDetails:true}]},{});
 assert.deepEqual(summaryRows(legacy),[["Due Bill amount at issue","BDT 2000.00"],["Paid against this Due Bill","BDT 500.00"],["Remaining on this Due Bill","BDT 1500.00"]]);
 for(const output of [html,legacy]){assert.doesNotMatch(output,/lv-doc-note/);assert.doesNotMatch(output,/Only payments specifically allocated|Quantity, rate and discount describe|For earlier Due Bills/);}
 const historical=duePages({...d,superseded:true,current:false,lines:[{...line,legacyDetails:true}]},{});
 assert.match(historical,/This document is historical/);assert.doesNotMatch(historical,/Quantity, rate and discount describe|For earlier Due Bills/);
 const engineering=duePages({...d,lines:[{...line,category:"Engineering Bill"}]},{});
 assert.match(engineering,/INV-LV-178-ENG/);assert.doesNotMatch(engineering,/<th[^>]*>Rate<\/th>/);
 assert.equal(categories.masterInvoiceNumber("LV-178","Supervision Bill"),"INV-LV-178-SUP");
});

test("one-click Due Bill forms POST once, then redirect to read-only printing",async()=>{
 const button=read("components/due-bill-button.tsx");
 assert.match(button,/<form action="\/api\/d1\/due-bill" method="post" target="_blank" rel="noopener"/);
 assert.match(button,/<input type="hidden" name="project" value=\{projectCode\}/);
 assert.match(button,/<button type="submit"/);
 assert.match(read("components/billing-invoice-center.tsx"),/<DueBillButton projectCode=\{code\}/);
 assert.match(read("app/admin/projects/[projectId]/page.tsx"),/<DueBillButton projectCode=\{id\}/);
 const {liveRoute}=await import("../lib/d1-routing.mjs");
 assert.equal(liveRoute("/api/d1/due-bill","POST",true),"pass");
 for(const method of ["GET","HEAD","DELETE","PATCH","PUT"])assert.equal(liveRoute("/api/d1/due-bill",method,true),"block");
 assert.equal(liveRoute("/api/d1/due-bill","POST",false),"block");
 const calls=[],id="36349715-bdfe-4cf2-b148-db402a84fbe8";
 let denied=false,documentProject="LV-178",documentId=id,mode="production";
 const exports={};
 class Response {constructor(body,options){this.body=body;Object.assign(this,options);}static redirect(url,options){return {url:String(url),...options};}}
 vm.runInNewContext(ts.transpileModule(read("app/api/d1/due-bill/route.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  exports,URL,URLSearchParams,process:{env:{get VERCEL_ENV(){return mode;}}},
  require(name){if(name==="next/server")return {NextResponse:Response};if(name==="@/lib/d1-documents")return {headers:{cache:"no-store"},requireReader:async()=>{if(denied)throw Object.assign(Error("Denied"),{status:401});return "staff";},unavailable:e=>({status:e.status||503})};if(name==="@/lib/d1-server")return {d1:async(action,input)=>{calls.push({action,input});return {projectCode:documentProject,id:documentId};}};throw Error(name);}
 });
 assert.equal(exports.GET,undefined);
 const request=(body="project=LV-178",overrides={})=>({headers:{get:k=>({...{"host":"app.landview.com.bd","origin":"https://app.landview.com.bd","content-type":"application/x-www-form-urlencoded"},...overrides})[k]??null},text:async()=>body});
 const first=await exports.POST(request());
 assert.equal(first.status,303);assert.equal(first.url,"https://app.landview.com.bd/api/d1/statement?due=1&project=LV-178&id="+id);
 assert.equal(calls.length,1);assert.equal(calls[0].action,"dueBillIssue");assert.equal(calls[0].input.payment.project,"LV-178");assert.equal(calls[0].input.accessToken,"staff");
 for(const override of [{origin:"https://evil.example"},{origin:null},{host:"evil.example"},{ "content-type":"application/json"}])assert.ok([400,403].includes((await exports.POST(request(undefined,override))).status));
 for(const body of ["project=oops","project=LV-178&project=LV-179","project=LV-178&ignored=1","project="+("x".repeat(200))])assert.equal((await exports.POST(request(body))).status,400);
 denied=true;assert.equal((await exports.POST(request())).status,401);denied=false;
 mode="preview";assert.equal((await exports.POST(request())).status,403);mode="production";
 assert.equal(calls.length,1);
 documentProject="LV-179";assert.equal((await exports.POST(request())).status,503);documentProject="LV-178";
 documentId="https://evil.example";assert.equal((await exports.POST(request())).status,503);
});

test("Bulk receipt packet uses validated canonical documents and refuses cross-project or duplicate selection",async()=>{
 const receiptPages=moduleFor("lib/receipt-pages.ts",{"@/lib/bill-categories":categories,"@/lib/document-a4":core,"@/lib/d1-documents":{money:v=>"BDT "+v,verification:()=>"data:image/svg+xml;base64,AA=="}});
 let calls=0,other=false;
 const route=moduleFor("app/api/d1/statement/route.ts",{
 "next/server":{},"@/lib/d1-documents":{requireReader:async()=>"staff",unavailable:e=>e.status,printable:(_title,html)=>html},
 "@/lib/document-a4":core,"@/lib/billing-verification":{},"@/lib/service-master.mjs":{},"@/lib/bill-categories":categories,"@/lib/engineering-invoice-a4":{},"@/lib/due-bill-document":{},"@/lib/d1-workspace":{},"@/lib/receipt-pages":receiptPages,
 "@/lib/d1-server":{d1:async(_action,{payment})=>{calls++;return {projectCode:other?"LV-999":"LV-123",receiptCode:"REC-"+payment.id,amount:"100.00",allocated:"100.00",advance:"0.00",paymentCode:"PAY-1",verificationPath:"/verify/receipt/token",allocations:[{service:"Design",category:"Engineering Bill",amount:"100.00"}]};}}
 });
 const id1="11111111-1111-1111-1111-111111111111",id2="22222222-2222-2222-2222-222222222222";
 const run=ids=>route.GET({nextUrl:{searchParams:new URLSearchParams("kind=receipts&project=LV-123"+ids.map(id=>"&receipt="+id).join(""))}});
 const result=await run([id1,id2]);assert.match(result,new RegExp(id1));assert.match(result,new RegExp(id2));assert.match(result,/INV-LV-123-ENG/);assert.equal(calls,2);
 assert.equal(await run([id1,id1]),409);assert.equal(calls,2);
 other=true;assert.equal(await run([id1]),404);
});


test("official Feni address is identical across website, structured data and A4 documents",()=>{
 const expected="LAND VIEW, 2nd Floor of F.Rahman AC Market, SSK Road, Feni Sadar, Feni-3900, Bangladesh";
 assert.equal(identity.officeAddress,expected);
 assert.equal(identity.businessSchema.address.streetAddress,"2nd Floor of F.Rahman AC Market, SSK Road");
 assert.equal(identity.businessSchema.address.postalCode,"3900");
 const {normalizeWebsiteContent,defaultWebsiteContent}=moduleFor("lib/website-content.ts",{"./site-info":identity});
 assert.equal(defaultWebsiteContent.general.officeAddress,expected);
 const stored=normalizeWebsiteContent({general:{officeAddress:"Old address",email:"custom@example.test"}});
 assert.equal(stored.general.officeAddress,expected);
 assert.equal(stored.general.email,"custom@example.test");
 const {officeLocations}=moduleFor("lib/office-locations.ts",{"@/lib/site-info":identity});
 assert.equal(officeLocations.find(o=>o.id==="feni-office").address,expected);
 assert.match(officeLocations.find(o=>o.id==="dhaka-office").address,/Dhaka-1000/);
 assert.match(officeLocations.find(o=>o.id==="chattagram-office").address,/Chattogram/);
 const html=core.documentPage({title:"Invoice",subtitle:"Test",ref:"DEMO",page:"1",bodyHtml:"",fields:[["Project address","Sample project location"]]});
 assert.ok(html.includes(expected));
 assert.ok(html.includes("Sample project location"));
});

test("Open invoice uses the row ID while category print stays grouped",()=>{
 const ui=read("components/billing-invoice-center.tsx");
 assert.ok(ui.includes('href={preview.live?"/api/d1/document?kind=invoice&id="+encodeURIComponent(row.invoiceId):'));
 assert.ok(ui.includes('"/api/d1/statement?kind="+key+"&project="+encodeURIComponent(code)'));
});

test("full summary precedes multi-page payment details without duplicate totals",()=>{
 const payments=Array.from({length:11},(_,i)=>[String(i+1),"2026-12-17","Entry "+(i+1),"10.00"]);
 const pages=core.invoicePaymentPages([["1","Design","110.00"]],"Service charges",true,
  [{label:"Total bill",value:"110.00"}],payments,
  [{label:"Total paid",value:"110.00"},{label:"Total due",value:"0.00"}],"");
 assert.equal(pages.length,3);
 assert.doesNotMatch(pages.slice(1).join(""),/Total paid|Total due|Total discount/);
 assert.match(pages[0],/Total paid.*110\.00.*Total due.*0\.00/s);
 assert.match(pages[1],/Payment Details.*1–10 of 11 payments received.*Entry 10/s);
 assert.match(pages[2],/Payment Details.*Entry 11/s);
 const fallback=[""];
 core.appendPaymentDetails(fallback,[["—","—","Unavailable","10.00"]],1,"Payment method");
 assert.match(fallback[0],/Recorded total/);
 assert.doesNotMatch(fallback[0],/1 payment received/);
});
