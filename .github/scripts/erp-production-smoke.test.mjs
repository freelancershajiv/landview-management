import test from "node:test";
import assert from "node:assert/strict";
import {releaseMatches,adminRedirects,verifyProduction} from "./erp-production-smoke.mjs";
const sha="a".repeat(40),body={ready:true,backend:"cloudflare-d1",editing:true};
const health=(s=sha,b=body)=>new Response(JSON.stringify(b),{status:200,headers:{"X-Landview-Release":s}});
const login=()=>new Response(null,{status:307,headers:{location:"/login?next=%2Fadmin"}});
test("reject stale release, non-D1, unavailable and read-only backend",()=>{
 assert.ok(releaseMatches(health(),body,sha));
 assert.equal(releaseMatches(health("b".repeat(40)),body,sha),false);
 for(const b of [{...body,ready:false},{...body,editing:false},{...body,backend:"other"}])assert.equal(releaseMatches(health(),b,sha),false);
});
test("admin must redirect to same-origin login",()=>{
 assert.ok(adminRedirects(login()));
 assert.equal(adminRedirects(new Response(null,{status:200})),false);
 assert.equal(adminRedirects(new Response(null,{status:307,headers:{location:"https://example.com/login"}})),false);
});
test("checks exact release before testing login, fails closed after bounded retries",async()=>{
 const queue=[health("b".repeat(40)),health(),login()];
 await verifyProduction(sha,{request:async()=>queue.shift(),delay:async()=>{},attempts:2});
 await assert.rejects(verifyProduction(sha,{request:async()=>health("b".repeat(40)),delay:async()=>{},attempts:1}));
 await assert.rejects(verifyProduction(sha,{request:async url=>url.endsWith("/admin")?new Response(null,{status:200}):health(),delay:async()=>{},attempts:1}));
});
