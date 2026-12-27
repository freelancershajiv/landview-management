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
test("English remains the default and Bangla is an explicit validated document language",async()=>{
 const {parseAgreement}=await load();
 assert.equal(parseAgreement(form({})).language,"en");
 const bn=parseAgreement(form({language:"bn",scope:"রড বাঁধাই, ঢালাই ও কিউরিং",unit:"দ্বিতীয় তলার ছাদ"}));
 assert.equal(bn.language,"bn");assert.equal(bn.scope,"রড বাঁধাই, ঢালাই ও কিউরিং");
 assert.throws(()=>parseAgreement(form({language:"invalid"})),/English or বাংলা/);
 assert.throws(()=>parseAgreement(form({language:"bn",source:"unbilled",print:"deed",proposedAmount:"100"})),/registered/);
});
test("Bangla owner agreements preserve source value and reference for both packages and billing bases",async()=>{
 const {parseAgreement,resolveAgreement}=await load();
 const {buildBanglaAgreement}=await import("../lib/construction-agreements-bangla.mjs");
 const project={code:"LV-157",name:"Registered Project",client:"Registered Client",location:"Feni"};
 const source={id:"B1",party:"owner",amount:200000,reference:"B1 / INV-1",label:"Exact Registered Bill"};
 for(const packageType of ["construction","complete"])for(const kind of ["slab","finishing"]){
   const period=kind==="finishing"?{kind,unit:"2026-12",start:"2026-12-01",end:"2026-12-31"}:{kind,unit:"দ্বিতীয় তলার ছাদ"};
   const input=parseAgreement(form({...period,language:"bn",packageType,materials:packageType==="complete"?"executing":"engaging",scope:"রড বাঁধাই ও ঢালাই",materialDetails:packageType==="complete"?"স্বাক্ষরিত BOQ-01":""}));
   const value=resolveAgreement(input,[source]);
   const copy=buildBanglaAgreement(input,project,value,source,new Date("2026-12-28T00:00:00Z"));
   assert.equal(copy.billingReference,value.reference);
   assert.equal(copy.amount,"৳ ২,০০,০০০.০০");assert.equal(value.amount,200000);
   assert.match(JSON.stringify(copy),/Exact Registered Bill/);assert.match(JSON.stringify(copy),/রড বাঁধাই ও ঢালাই/);
   assert.match(copy.packageTitle,/প্রকৌশল তত্ত্বাবধান/);
   if(packageType==="construction"){assert.match(copy.deedAfterTable[0][1],/ব্যয় সম্মত প্যাকেজমূল্যের অন্তর্ভুক্ত নয়/);}
   else {assert.match(copy.deedAfterTable[0][1],/ব্যয় প্যাকেজমূল্যে অন্তর্ভুক্ত/);assert.match(copy.deedAfterTable[0][1],/BOQ-01/);}
   if(kind==="finishing")assert.match(JSON.stringify(copy.fields),/ডিসেম্বর/);
   assert.equal(copy.deed2Sections.length,5);
 }
});
test("Bangla contractor and unbilled proposals retain existing safeguards and pricing basis",async()=>{
 const {parseAgreement,resolveAgreement}=await load();
 const {buildBanglaAgreement}=await import("../lib/construction-agreements-bangla.mjs");
 const project={code:"LV-157",name:"P",client:"C",location:"Feni"};
 const source={id:"C1",party:"contractor",rate:25000,quantity:10,unit:"MONTH",counterparty:"Exact Contractor",reference:"Contract C1",label:"Finishing"};
 const input=parseAgreement(form({party:"contractor",language:"bn",source:"C1",quantity:"2.5"}));
 const val=resolveAgreement(input,[source]);const copy=buildBanglaAgreement(input,project,val,source);
 assert.equal(val.amount,62500);assert.equal(copy.billingReference,"চুক্তি C1");assert.match(copy.commercialRows[1][1],/২.৫ MONTH × ৳ ২৫,০০০.০০/);
 const draft=parseAgreement(form({language:"bn",source:"unbilled",print:"proposal",proposedAmount:"50000"}));
 const unbilled=buildBanglaAgreement(draft,project,resolveAgreement(draft,[]),undefined);
 assert.match(unbilled.billingReference,/কোনো বিল ইস্যু হয়নি/);
 assert.equal(unbilled.titleProposal,"নির্মাণকাজের প্রস্তাবপত্র");
});
