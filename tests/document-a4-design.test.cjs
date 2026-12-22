const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),vm=require("node:vm");
function load(file,deps={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,"..",file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:id=>{if(!(id in deps))throw Error(id);return deps[id]}});return exports}
const core=load("lib/document-a4.ts",{"@/lib/site-info":load("lib/site-info.ts"),"@/lib/developer-credit":{DEVELOPER_CREDIT_HTML:"Developed by LAND VIEW"}});
const preview=load("lib/document-design-preview.ts",{"@/lib/document-a4":core});
test("Phase 10 shared design escapes data and fails closed for missing production QR",()=>{assert.match(core.documentA4Css,/@page\{size:A4 portrait;margin:0\}/);assert.match(core.documentMeta([["<script>","&"]]),/&lt;script&gt;/);assert.throws(()=>core.documentPage({title:"Invoice",subtitle:"",ref:"",page:"1",bodyHtml:"",qrRequired:true}),/QR required/);assert.throws(()=>core.documentTable("x",[{label:"a",width:90}],[]),/dimensions/)});
test("invoice headers use six fixed paired rows and retain empty fields",()=>{const fields=core.invoiceHeaderFields({invoiceId:"INV-001",issueDate:"2026-12-17",owner:"Sample Owner",fileId:"LV-001",phone:"01700000000",projectType:"Residential",referredBy:"<sample>",floors:"G+6",refContact:"01800000000",area:"5 Decimal",address:"Feni",status:"Issued"});assert.equal(JSON.stringify(fields.map(x=>x[0])),JSON.stringify(["Invoice ID","Issue Date","Owner Name","File ID","Contact No","Project Type","Referred By","Floor/Story","Referral Contact No","Land Area","Address","Status"]));assert.equal(fields.length,12);assert.match(core.documentMeta(fields),/&lt;sample&gt;/);assert.ok(core.invoiceHeaderFields({}).every(x=>x[1]==="—"));});
test("Phase 10 gallery has nine marked synthetic samples and compact payment rows",()=>{const html=preview.renderDocumentDesignPreview();assert.equal((html.match(/class="lv-doc"/g)||[]).length,9);assert.equal((html.match(/NOT AN ISSUED DOCUMENT/g)||[]).length,9);assert.match(html,/PAYMENT DETAILS/);assert.doesNotMatch(html,/<th[^>]*>VERIFICATION<\/th>/);assert.match(html,/Not a valid QR/);assert.match(html,/Detailed estimate \/ BOQ/);assert.match(html,/RATE \(BDT\)/);assert.match(html,/Developed by LAND VIEW/)});

test("Phase 10 migration uses shared A4 palette for all discovered financial and technical print paths",()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
  const paths=["app/api/billing/receipt-print/route.ts","lib/project-statement-document-v43.ts","components/project-billing-document.tsx","components/project-billing-document-revamp.tsx","components/detailed-estimate-shell.tsx","components/detailed-estimate-workspace.tsx","components/summary-estimate-finance-workspace.tsx","app/admin/accounts/export/page.tsx","app/projectmanagement/report/page.tsx"];
  for(const p of paths) assert.match(read(p),/@\/lib\/document-a4/,p);
  assert.match(read("app/api/billing/receipt-print/route.ts"),/class="sheet"/);
  assert.match(read("app/api/billing/receipt-print/route.ts"),/class="bottom"/);
  assert.match(read("lib/project-statement-document-v43.ts"),/data-statement-page/);
  // Certificates retain the separately approved A4 layout and verification QR.
  assert.match(read("components/certificate-document.tsx"),/@page\{size:A4 portrait;margin:0\}/);
  assert.match(read("components/certificate-document.tsx"),/width:210mm!important/);
  assert.match(read("components/certificate-document.tsx"),/Certificate Bengali/);
  assert.match(read("components/certificate-document.tsx"),/issued\.qrUrl/);
  assert.match(read("components/project-billing-document.tsx"),/Service Proposal \/ Quotation/);
  assert.match(read("components/project-billing-document-revamp.tsx"),/data-billing-qr/);
  assert.match(read("components/project-billing-document-revamp.tsx"),/documentA4Css.split/);
  assert.match(read("components/detailed-estimate-workspace.tsx"),/Material Rate/);
  assert.match(read("components/summary-estimate-finance-workspace.tsx"),/data-estimate-qr/);
  assert.match(read("app/admin/finance/invoices/invoice.module.css"),/--lv-doc-navy/);
});

test("proposal output is labelled as a proposal, not a payment demand",()=>{const source=fs.readFileSync(path.join(__dirname,"..","components/project-billing-document.tsx"),"utf8");assert.match(source,/proposalDocument \? "Total Proposal \(BDT\)" : "Grand Total Due \(BDT\)"/);assert.match(source,/Not an issued invoice or receipt/);assert.match(source,/!proposalDocument && <><h2 className=\{styles.depositHeading\}/)});
