const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const React=require("react");
const {renderToStaticMarkup}=require("react-dom/server");

function load(path,imports={}){
  const source=fs.readFileSync(path,"utf8");
  const {outputText}=ts.transpileModule(source,{fileName:path,compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
  }});
  const exports={};
  new Function("exports","require",outputText)(exports,key=>imports[key]??require(key));
  return exports;
}
const dir="app/admin/projects/[projectId]/";
const {Cover,disciplines}=load(dir+"design-books.tsx",{"@/lib/billing-qr":load("lib/billing-qr.ts")});

test("all six covers render project fields safely, with a local website QR and no signing area",()=>{
  assert.equal(new Set(disciplines.map(([name])=>name)).size,6);
  assert.equal(new Set(disciplines.map(([,color])=>color)).size,6);
  const details={client:"<script>Example</script>",project:"Office",address:"Feni",mobile:"0123456789",date:"2026-12-31",revision:"02",copy:"Site"};
  for(const discipline of disciplines){
    const html=renderToStaticMarkup(React.createElement(Cover,{code:"LV-999",details,discipline}));
    for(const value of ["LV-999","&lt;script&gt;","Office","Feni","0123456789","31/12/2026","Site",discipline[0].toUpperCase().replace("&","&amp;"),discipline[1],"https://www.landview.com.bd/","data:image/svg+xml","Chief Consultant"])assert.ok(html.includes(value),value);
    assert.match(html,/viewBox="0 0 2970 2100"/);
    assert.match(html,/<rect x="202" y="62" width="2706" height="1976" fill="none" stroke="#09192f" stroke-width="4"/);
    assert.match(html,/<svg x="259" y="84" width="2592" height="1932"/);
    assert.match(html,/FILE NO\.<\/text>.*>LV-999<\/text>.*>Copy<\/text>/);
    assert.equal(html.split(">LV-999</text>").length,2);
    assert.match(html,/LAND VIEW<\/text>.*ARCHITECTS &amp; ENGINEERS/);
    assert.equal(html.match(/height="181" rx="6"/g)?.length,2);
    assert.match(html,/width="97" height="97"/);
    assert.ok(html.includes("mailto:landviewcivil@gmail.com") && html.includes("tel:+8801902500400"));
    assert.ok(html.includes('width="565" height="102" rx="6" fill="'+discipline[2]+'"'));
    assert.match(html,/text-anchor="middle".*>WEBSITE<.*>CONTACT<.*>LAND VIEW</);
    assert.doesNotMatch(html,/signature|<script>/i);
  }
});
test("the project document permission guards both tab and direct navigation",()=>{
  const page=fs.readFileSync(dir+"page.tsx","utf8");
  assert.match(page,/rights\?\.documents\?\[\["design-books"/);
  assert.match(page,/tab==="design-books"&&rights.documents&&p.project_code===code/);
});
