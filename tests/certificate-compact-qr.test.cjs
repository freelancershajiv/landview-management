const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
function load(file) {
  const source = fs.readFileSync(path.join(__dirname,"..",file),"utf8");
  const output = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={exports:{}};
  new Function("require","module","exports",output)(require,m,m.exports);
  return m.exports;
}
const {signCertificate,verifyCertificate,signCertificateReference,verifyCertificateReference}=load("lib/certificate-verification.ts");
const {billingQrSvg}=load("lib/billing-qr.ts");
const base="https://app.landview.com.bd/certificate/verify/";
const fixture={id:"LVC-EMP-20261215-ABC123",t:"employee",n:"Sample Employee",a:"Feni, Bangladesh",p:"Site Engineer",s:"Experience Certificate",r:"EMP-0000",d:"Sample statement. ".repeat(100),i:"2026-12-15T00:00:00.000Z"};
const size=url=>Number(billingQrSvg(url).match(/viewBox="0 0 (\d+) \d+"/)[1])-8;
test("short signed QR is deterministic, private and smaller than prior QR",()=>{
  process.env.LAND_VIEW_VERIFICATION_SECRET="fixture-only-key";
  const short=signCertificateReference(fixture.id);
  const full=signCertificate(fixture);
  const oldQR=signCertificate({...fixture,a:"",p:"",s:"",r:"",d:""});
  assert.equal(verifyCertificateReference(short),fixture.id);
  assert.equal(signCertificateReference(fixture.id),short);
  assert.equal(verifyCertificate(full).d,fixture.d.trim());
  assert.equal(verifyCertificate(oldQR).id,fixture.id);
  assert.ok((base+short).length<=100);
  assert.ok(size(base+short)<size(base+oldQR));
  assert.ok(!short.includes("Sample"));
  console.log("certificate QR", {oldLength:(base+oldQR).length,newLength:(base+short).length,oldModules:size(base+oldQR),newModules:size(base+short)});
});
test("all certificate categories, altered IDs, signatures and wrong keys",()=>{
  process.env.LAND_VIEW_VERIFICATION_SECRET="fixture-only-key";
  for(const type of ["EMP","INT","PRJ","BLD"]){
    const id="LVC-"+type+"-20261215-ABC123";
    const signed=signCertificateReference(id);
    assert.equal(verifyCertificateReference(signed),id);
    assert.equal(verifyCertificateReference(signed.replace("ABC123","ABC124")),null);
    const parts=signed.split(".");
    assert.equal(verifyCertificateReference(parts.slice(0,2).join(".")+"."+(parts[2][0]==="a"?"b":"a")+parts[2].slice(1)),null);
    assert.equal(verifyCertificateReference(id),null);
    assert.equal(verifyCertificateReference(signed+".extra"),null);
  }
  const signed=signCertificateReference(fixture.id);
  process.env.LAND_VIEW_VERIFICATION_SECRET="wrong-key";
  assert.equal(verifyCertificateReference(signed),null);
});
test("short links require the matching original signed registry record",()=>{
  const page=fs.readFileSync(path.join(__dirname,"../app/certificate/verify/[token]/page.tsx"),"utf8");
  assert.match(page,/compactId && shortRegistry\?\.found && storedToken \? verifyCertificate\(storedToken\) : null/);
  assert.match(page,/isCompact && certificate\?\.id !== compactId/);
  assert.match(page,/!isCompact && !certificate && shortRegistry\?\.found/);
  assert.match(page,/shortRegistry && !shortRegistry\.available/);
});

test("legacy bullets and new plain responsibility lines render identically",()=>{
  const {certificateContent,normalizeCertificateCompanyName}=load("lib/certificate-content.ts");
  const prefix="Major duties and responsibilities included:\n";
  const tasks=["Managing daily site activities.","Supervising concrete work.","Coordinating with contractors.","Maintaining daily records."];
  const closing="\n\nThroughout the service period, the employee performed well.";
  const old=prefix+tasks.map(x=>"• "+x).join("\n")+closing;
  const newer=prefix+"\n"+tasks.join("\n\n")+closing;
  assert.deepEqual(certificateContent({description:old}),certificateContent({description:newer}));
  assert.equal(certificateContent({description:newer}).lines.filter(x=>x.startsWith("• ")).length,4);
  assert.ok(certificateContent({description:newer}).lines.includes(closing.trim()));
  assert.equal(certificateContent({description:"Managing projects is a professional duty."}).lines[0],"Managing projects is a professional duty.");
  for(const name of ["LAND VIEW — Engineering & Architectural Consultancy","LAND VIEW — Engineers and Architects","Land View Engineer & Architects","LAND VIEW Architects & Engineers"]){
    assert.equal(normalizeCertificateCompanyName(name),"LAND VIEW Architects & Engineers");
  }
  const renderer=fs.readFileSync(path.join(__dirname,"../components/certificate-document.tsx"),"utf8");
  assert.match(renderer,/ARCHITECTS &amp; ENGINEERS/);
  assert.match(renderer,/<svg className="lv-cert-accent"/);
  assert.match(renderer,/src=\{issued.qrUrl\}/);
});
