const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const read = path => fs.readFileSync(path,"utf8");
function load(path, requireFn = require) {
  const m = { exports: {} };
  const js = ts.transpileModule(read(path), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(js, {module:m,exports:m.exports,require:requireFn});
  return m.exports;
}
test("public identity and contact schema use approved brand",()=>{
  const { business, businessSchema } = load("lib/site-info.ts");
  assert.equal(business.name, "LAND VIEW Architects & Engineers");
  assert.equal(businessSchema.name,business.name);
  assert.equal(business.telephone,"+8801408080400");
  assert.equal(business.architecturePhone,"+8801902500400");
  for(const file of ["app/layout.tsx","app/page.tsx","app/feni/page.tsx","app/contact/page.tsx","app/services/page.tsx","app/services/[slug]/page.tsx","app/bn/page.tsx","app/projects/page.tsx","app/projects/map/page.tsx"]) assert.doesNotMatch(read(file),/LAND VIEW Engineers &(?:amp;)? Architects/);
});
test("legacy stored public brand spelling is updated without overwriting custom settings",()=>{
  const identity=load("lib/site-info.ts");
  const {normalizeWebsiteContent}=load("lib/website-content.ts",name=>name==="./site-info"?identity:require(name));
  const legacy=normalizeWebsiteContent({general:{businessName:"LAND VIEW Engineers & Architects",engineeringPhone:"custom-phone"},homepage:{eyebrow:"LAND VIEW ENGINEERS & ARCHITECTS"}});
  assert.equal(legacy.general.businessName,identity.business.name);
  assert.equal(legacy.homepage.eyebrow,identity.business.name.toUpperCase());
  assert.equal(legacy.general.engineeringPhone,"custom-phone");
  const custom=normalizeWebsiteContent({general:{businessName:"Custom business"},homepage:{eyebrow:"Custom heading"}});
  assert.equal(custom.general.businessName,"Custom business");
  assert.equal(custom.homepage.eyebrow,"Custom heading");
});
test("local office and guide are discoverable from the shared footer",()=>{
  const {footerGroups,publicHref}=load("lib/public-navigation.ts");
  for(const href of ["/feni","/guides/building-design-feni"]){
    assert.ok(footerGroups.flatMap(g=>g.links).some(l=>l.href===href));
    assert.equal(publicHref(href,"bn"),"/bn"+href);
    assert.ok(read("app/sitemap.ts").includes(href));
  }
  assert.match(read("components/public-site-shell.tsx"),/footerGroups\.map/);
});
test("service directory uses the root canonical business identity",()=>{
  assert.doesNotMatch(read("app/services/page.tsx"),/const businessSchema =/);
  assert.match(read("app/layout.tsx"),/businessSchema/);
});
