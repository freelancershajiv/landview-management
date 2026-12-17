const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");

test("Feni aliases group first, blank districts last, and project order is preserved", async () => {
  const {groupPublicCaseStudies} = await import("../lib/public-case-study-groups.mjs");
  const rows = Object.freeze([
    {projectId:"A",district:"Dhaka"},
    {projectId:"B",district:" ফেনী "},
    {projectId:"C",district:"",location:"Feni"},
    {projectId:"D",district:"FENI"},
    {projectId:"E",district:"feni district"},
    {projectId:"F",district:"dhaka"},
    {projectId:"G",district:"Cumilla"},
    {projectId:"H",district:null},
    {projectId:"I",district:"ফেনি"},
    {projectId:"J",district:"—"}
  ].map(Object.freeze));
  const groups = groupPublicCaseStudies(rows);
  assert.deepEqual(groups.map(g=>g.key), ["feni","cumilla","dhaka",null]);
  assert.deepEqual(groups.map(g=>g.studies.map(p=>p.projectId)), [["B","D","E","I"],["G"],["A","F"],["C","H","J"]]);
  assert.equal(groups.flatMap(g=>g.studies).length, rows.length);
  assert.equal(groups[0].studies[0],rows[1]);
  assert.deepEqual(groupPublicCaseStudies([]),[]);
});

test("district headings localize Feni and unavailable status without inventing locality data", async () => {
  const {districtLabel,groupPublicCaseStudies} = await import("../lib/public-case-study-groups.mjs");
  const groups=groupPublicCaseStudies([{district:"ফেনী জেলা"},{district:"Noakhali"},{district:""}]);
  assert.deepEqual(groups.map(g=>districtLabel(g,"en")),["Feni","Noakhali","Location not published"]);
  assert.deepEqual(groups.map(g=>districtLabel(g,"bn")),["ফেনী","Noakhali","অবস্থান প্রকাশিত নয়"]);
});

test("case-study page and structured list use identical grouping from the public-only data source", () => {
  const read=(path)=>readFileSync(join(__dirname,"..",path),"utf8");
  const page=read("app/case-studies/page.tsx");
  const server=read("lib/public-case-studies-server.ts");
  assert.match(server,/filters:\s*\{\s*public_display:\s*true,\s*website_featured:\s*true\s*\}/);
  assert.match(page,/const groupedStudies = groupPublicCaseStudies\(studies\)/);
  assert.match(page,/itemListElement: groupedStudies\.flatMap\(\(group\) => group\.studies\)/);
  assert.match(page,/groupedStudies\.map\(\(group\) => <section/);
  assert.match(page,/group\.studies\.map\(\(study\) =>/);
  assert.match(page,/districtLabel\(group, locale\)/);
  assert.match(page,/publicRequestLocale\(\)/);
});
