const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=path=>fs.readFileSync(path,"utf8");
test("project-wide print uses a single authenticated snapshot, all nonempty category invoices and one printable document",()=>{const route=read("app/api/d1/statement/route.ts"),workspace=read("lib/d1-workspace.ts"),ui=read("components/billing-invoice-center.tsx");assert.match(route,/await requireReader\(request\)/);assert.match(route,/all\?\{code,category:"all"\}/);assert.equal((workspace.match(/await d1\("snapshot"/g)||[]).length,1);assert.match(workspace,/billCategories\.flatMap/);assert.match(workspace,/detail&&detail.charges.length/);assert.match(route,/details\.some\(detail=>detail\.charges\.some\(c=>c.review\)\)/);assert.match(route,/details\.map\(detail=>categoryPages\(detail,code,data.report.ageReferenceDate,qrSrc,project,projectInvoices\)\)\.join\(""\)/);assert.match(ui,/kind=all&project=/);assert.match(ui,/Print All Invoices/);assert.doesNotMatch(route,/export async function POST/);});

const ts=require("typescript"),vm=require("node:vm");
function moduleFor(file,deps={}){const exports={};vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(!(id in deps))throw Error(id);return deps[id]},Buffer});return exports;}
const core=moduleFor("lib/document-a4.ts",{"@/lib/developer-credit":{DEVELOPER_CREDIT_HTML:"LAND VIEW"}});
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
 const route=moduleFor("app/api/d1/document/route.ts",{"next/server":{},"@/lib/d1-server":{d1:async()=>({invoiceCode:"INV-123",projectCode:"LV-123",billCode:"BILL-ABCDE",issueDate:"2026-12-01",status:"Issued",category:"Engineering Bill",amount:100,paid:25,due:75,items:[{service:"Design",gross:100,discount:0,net:100}]})},"@/lib/d1-documents":{...docs,requireReader:async()=>"fixture",verification:()=>"data:image/svg+xml;base64,AA==",printable:(title,html)=>html},"@/lib/document-a4":core,"@/lib/billing-verification":{signBillVerification:()=>"fixture",signProjectVerification:()=>"fixture"}});
 const individual=await route.GET({nextUrl:{searchParams:new URLSearchParams("kind=invoice&id=11111111-1111-1111-1111-111111111111")}});
 assert.deepEqual(getLabels(individual),[labels]);assert.match(individual,/INV-123/);assert.match(individual,/Sample Referrer/);assert.match(individual,/G\+5/);
 const {categoryPages}=moduleFor("lib/engineering-invoice-a4.ts",{"@/lib/document-a4":core,"@/lib/d1-documents":docs,"@/lib/service-master.mjs":{orderSelected:(_category,rows)=>rows}});
 const detail={category:{key:"engineering",name:"Engineering",label:"Engineering Bill"},owner:"Sample Owner",charges:[{service:"Design",amount:100,discount:0}],payments:[],due:75};
 const ref={invoiceCode:"INV-123",issueDate:"2026-12-01",category:"engineering"};
 const category=categoryPages(detail,"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",project,[ref]);
 assert.deepEqual(getLabels(category),[labels]);assert.match(category,/INV-123/);assert.match(category,/2026-12-01/);
 const combined=categoryPages(detail,"LV-123","2026-12-17","data:image/svg+xml;base64,AA==",project,[ref,{...ref,invoiceCode:"INV-124"}]);
 assert.match(combined,/Multiple invoices \(2\)/);assert.match(combined,/2026-12-17 \(generated\)/);
});
