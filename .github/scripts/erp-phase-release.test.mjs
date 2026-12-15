import test from "node:test";
import assert from "node:assert/strict";
import {authorization,eligibility,requiredGates,checksPass,OWNER,REPO} from "./erp-phase-release.mjs";
const head="a".repeat(40),base="b".repeat(40);
const c={user:{id:OWNER,login:"freelancershajiv"},author_association:"OWNER",
 body:"LANDVIEW-ERP-RELEASE "+head+" "+base+"\nBACKEND-VERIFIED\nGATES: LAND VIEW Quality Check"};
const pr={state:"open",draft:false,mergeable:true,base:{sha:base,ref:"main",repo:{full_name:REPO}},
 head:{sha:head,ref:"erp-7-phase-02-cleanup",repo:{full_name:REPO}}};
const run=(name,extra={})=>({id:1,run_attempt:1,name,head_sha:head,event:"pull_request",status:"completed",conclusion:"success",...extra});
test("only owner exact-head and exact-base authorization",()=>{
 assert.ok(authorization(c,head,base));
 for(const bad of [{...c,user:{id:2,login:"freelancershajiv"}},{...c,author_association:"MEMBER"},{...c,body:c.body.replace("BACKEND-VERIFIED","PENDING")},{...c,body:c.body+" | unknown"}])assert.equal(authorization(bad,head,base),null);
 assert.equal(authorization(c,"c".repeat(40),base),null);
 assert.equal(authorization(c,head,"c".repeat(40)),null);
});
test("reject fork, stale base, draft and unrelated branch",()=>{
 assert.ok(eligibility(pr,base));
 for(const bad of [{...pr,draft:true},{...pr,mergeable:false},{...pr,head:{...pr.head,repo:{full_name:"someone/fork"}}},{...pr,head:{...pr.head,ref:"random"}}])assert.equal(eligibility(bad,base),false);
 assert.equal(eligibility(pr,"c".repeat(40)),false);
});
test("required checks fail closed, including pending reruns",()=>{
 const r=requiredGates(["cloudflare/production/management.mjs"],authorization(c,head,base));
 const q=run("LAND VIEW Quality Check"),g=run("Cloudflare migration staging checks");
 assert.equal(checksPass([q],r,head),false);
 assert.equal(checksPass([q,g],r,head),true);
 assert.equal(checksPass([q,g,{...q,id:2,status:"in_progress",conclusion:null}],r,head),false);
 assert.equal(checksPass([q,{...g,head_sha:"c".repeat(40)}],r,head),false);
 assert.equal(checksPass([q,g,run("Invoice Integrity Regression",{conclusion:"failure"})],r,head),false);
});
