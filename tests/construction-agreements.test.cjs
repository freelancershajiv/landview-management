const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = () => import("../lib/construction-agreements.mjs");
const form = overrides => new URLSearchParams({ project:"157",party:"owner",packageType:"construction",kind:"slab",print:"both",source:"B1",unit:"Second floor slab",start:"2026-12-01",end:"2026-12-22",scope:"Concrete work\r\nCuring",exclusions:"None",materials:"engaging",counterpartyAddress:"Feni",reference:"LV-157/CW/01",retention:"5",dueDays:"7",defects:"30",confirmed:"yes",quantity:"1",...overrides});
test("owner deed uses the effective selected bill, not an outstanding balance or supplied amount",async()=>{
 const {parseAgreement,resolveAgreement}=await load();
 const input=parseAgreement(form({proposedAmount:"999999"}));
 assert.equal(input.project,"LV-157");assert.equal(input.scope,"Concrete work\nCuring");
 const result=resolveAgreement(input,[{id:"B1",party:"owner",amount:200000,reference:"B1 / INV-1",label:"Slab work",due:15}]);
 assert.equal(result.amount,200000);assert.equal(result.reference,"B1 / INV-1");
 assert.throws(()=>resolveAgreement(input,[{id:"B2",party:"owner",amount:200000}]),/unavailable/);
 assert.throws(()=>resolveAgreement(input,[{id:"B1",party:"contractor",amount:200000}]),/different party/);
});
test("contractor deed covers the named scope quantity at the registered rate, not the entire contract",async()=>{
 const {parseAgreement,resolveAgreement}=await load();
 const input=parseAgreement(form({party:"contractor",source:"C1",quantity:"2.5"}));
 const source={id:"C1",party:"contractor",rate:25000,quantity:10,unit:"MONTH",counterparty:"Example Contractor",reference:"Contract C1",label:"Finishing"};
 assert.equal(resolveAgreement(input,[source]).amount,62500);
 assert.throws(()=>resolveAgreement({...input,quantity:11},[source]),/exceeds/);
 assert.throws(()=>resolveAgreement(input,[{...source,rate:0}]),/missing/);
});
test("monthly agreement dates remain in the selected month",async()=>{
 const {parseAgreement}=await load();
 const input=parseAgreement(form({kind:"finishing",unit:"2026-12",start:"2026-12-01",end:"2026-12-31"}));
 assert.equal(input.unit,"2026-12");
 assert.throws(()=>parseAgreement(form({kind:"finishing",unit:"2026-12",end:"2027-01-01"})),/within/);
 assert.throws(()=>parseAgreement(form({start:"2026-02-31"})),/valid/);
});
test("unbilled proposals do not become linked deeds",async()=>{
 const {parseAgreement,resolveAgreement}=await load();
 const input=parseAgreement(form({source:"unbilled",print:"proposal",proposedAmount:"12345.65"}));
 assert.equal(resolveAgreement(input,[]).amount,12345.65);
 assert.throws(()=>parseAgreement(form({source:"unbilled",print:"deed",proposedAmount:"12345.65"})),/registered/);
 assert.throws(()=>resolveAgreement({...input,print:"both"},[]),/registered/);
});
test("bad input and unconfirmed work is rejected",async()=>{
 const {parseAgreement}=await load();
 assert.throws(()=>parseAgreement(form({confirmed:"no"})),/Confirm/);
 assert.throws(()=>parseAgreement(form({retention:"101"})),/retention/);
 assert.throws(()=>parseAgreement(form({materials:"split"})),/material/i);
 assert.throws(()=>parseAgreement(form({party:"client"})),/parties/);
});
test("print endpoint is available only through management routing",async()=>{
 const {managementRoute}=await import("../lib/management-routing.mjs");
 const path="/api/billing/construction-agreements";
 assert.equal(managementRoute(path,"GET",true),"controller");
 assert.equal(managementRoute(path,"POST",true),"controller");
 assert.equal(managementRoute(path,"DELETE",true),"");
 assert.equal(managementRoute(path,"GET",false),"");
 assert.equal(managementRoute(path,"POST",false),"");
});

test("the two client packages are distinct from the slab-wise and monthly billing basis",async()=>{
 const {parseAgreement,ownerPackage}=await load();
 for (const kind of ["slab","finishing"]) {
   const period=kind==="finishing"?{kind,unit:"2026-12",start:"2026-12-01",end:"2026-12-31"}:{kind};
   const labour=parseAgreement(form({...period,packageType:"construction",materials:"engaging"}));
   const complete=parseAgreement(form({...period,packageType:"complete",materials:"executing",materialDetails:"Approved BOQ 01"}));
   assert.equal(ownerPackage(labour.packageType).materialSupplier,"Owner");
   assert.equal(ownerPackage(complete.packageType).materialSupplier,"LAND VIEW");
   assert.match(ownerPackage(labour.packageType).title,/Engineering Supervision/);
   assert.match(ownerPackage(complete.packageType).title,/Material Supply/);
   assert.equal(labour.kind,kind);assert.equal(complete.kind,kind);
 }
});
test("owner package material responsibility is enforced server side",async()=>{
 const {parseAgreement}=await load();
 assert.throws(()=>parseAgreement(form({packageType:""})),/two owner contract packages/);
 assert.throws(()=>parseAgreement(form({packageType:"other"})),/two owner contract packages/);
 assert.throws(()=>parseAgreement(form({packageType:"construction",materials:"executing"})),/material supplier/);
 assert.throws(()=>parseAgreement(form({packageType:"complete",materials:"engaging",materialDetails:"Signed BOQ"})),/material supplier/);
 assert.throws(()=>parseAgreement(form({packageType:"complete",materials:"executing",materialDetails:""})),/specification/);
 assert.equal(parseAgreement(form({party:"contractor",packageType:"complete",materials:"split",materialDetails:"Agreed allocation"})).packageType,"subcontract");
});
test("both packages have consistent included-material terms with no duplicate charge",async()=>{
 const {ownerPackage}=await load();
 assert.match(ownerPackage("construction").terms,/procurement is excluded/);
 assert.match(ownerPackage("complete").terms,/cost is included/);
 assert.match(ownerPackage("complete").terms,/No separate charge/);
 assert.match(ownerPackage("complete").terms,/written variation/);
});
