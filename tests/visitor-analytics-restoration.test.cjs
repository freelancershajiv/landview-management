const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = p => fs.readFileSync(p,"utf8");

test("public analytics accepts POST only on the public website", async () => {
  const {liveRoute} = await import("../lib/d1-routing.mjs");
  assert.equal(liveRoute("/api/public/visitor-analytics","POST",false),"pass");
  for(const method of ["GET","HEAD","PUT","PATCH","DELETE"]) assert.equal(liveRoute("/api/public/visitor-analytics",method,false),"block");
  assert.equal(liveRoute("/api/public/visitor-analytics","POST",true),"block");
  assert.match(read("proxy.ts"), /"\/api\/public\/visitor-analytics":\s*\{\s*limit:\s*60,/);
});
test("restored dashboard is restricted server-side to management and never shows invented counts", () => {
  const page = read("app/admin/website-analytics/page.tsx");
  assert.match(page,/requirePortalSession\(\["admin", "manager"\]\)/);
  assert.match(page,/Analytics connection unavailable/);
  assert.match(page,/Counts represent events, not unique people/);
});
test("public tracking respects visitor choice and excludes private paths and URL identifiers", () => {
  const browser = read("components/public-visitor-analytics.tsx");
  const server = read("app/api/public/visitor-analytics/route.ts");
  assert.match(browser,/preference\(\) !== "allow"/);
  assert.match(browser,/globalPrivacyControl/);
  assert.match(browser,/credentials: "omit"/);
  assert.match(server,/sec-gpc/);
  assert.match(server,/safePath\(b.path\)/);
  assert.match(server,/safePath\(ref.pathname\)!==path/);
  assert.match(server,/visitorAnalytics\("record",\{path,event:b.event,source:b.source,device,country\}\)/);
});
test("analytics Worker verifies production OIDC signature, claims and expiry before database access", async () => {
  const {webcrypto}=require("node:crypto");
  if(!globalThis.crypto)globalThis.crypto=webcrypto;
  const {default:worker}=await import("../workers/visitor-analytics/worker.mjs");
  const pair=await webcrypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
  const jwk=await webcrypto.subtle.exportKey("jwk",pair.publicKey);
  jwk.kid="unit-test";jwk.alg="RS256";jwk.use="sig";
  const fetchBefore=globalThis.fetch;
  globalThis.fetch=async url=>{
    assert.equal(url,"https://oidc.vercel.com/land-view/.well-known/jwks");
    return Response.json({keys:[jwk]});
  };
  const now=Math.floor(Date.now()/1000);
  const claims={iss:"https://oidc.vercel.com/land-view",aud:"https://vercel.com/land-view",sub:"owner:land-view:project:landview-management:environment:production",owner_id:"team_kaC6Bl6jIOpm4fgjNsF9lFVg",project_id:"prj_7xFZxWNuu6AkGjkzQat3SbjvGZyH",environment:"production",iat:now,nbf:now,exp:now+3600};
  const segment=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
  async function sign(overrides={}){
    const data=segment({alg:"RS256",kid:jwk.kid})+"."+segment({...claims,...overrides});
    const sig=await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,Buffer.from(data));
    return data+"."+Buffer.from(sig).toString("base64url");
  }
  let writes=0;let params;
  const env={DB:{prepare(){return {bind(...args){params=args;return {async run(){writes++;}};}};}}};
  const req=(body,token)=>new Request("https://example.invalid/record",{method:"POST",headers:token?{authorization:"Bearer "+token}:{},body:JSON.stringify(body)});
  const event={event:"page_view",path:"/",country:"BD",device:"mobile",source:"direct"};
  try{
    assert.equal((await worker.fetch(req(event),env)).status,401);
    assert.equal((await worker.fetch(req(event,await sign({environment:"preview"})),env)).status,401);
    assert.equal((await worker.fetch(req(event,await sign({project_id:"other"})),env)).status,401);
    assert.equal((await worker.fetch(req(event,await sign({exp:now-1})),env)).status,401);
    const token=await sign();
    const [a,b,c]=token.split(".");
    const corrupt=Buffer.from(c,"base64url");corrupt[0]^=1;
    assert.equal((await worker.fetch(req(event,a+"."+b+"."+corrupt.toString("base64url")),env)).status,401);
    assert.equal((await worker.fetch(req({event:"secret_input",path:"/"},token),env)).status,400);
    assert.equal(writes,0);
    assert.equal((await worker.fetch(req(event,token),env)).status,200);
    assert.equal(writes,1);
    assert.equal((await worker.fetch(req(event,await sign({nbf:undefined,exp:now+86400})),env)).status,200);
    assert.equal((await worker.fetch(req(event,await sign({iat:now-4000,nbf:undefined,exp:now+86400})),env)).status,401);
    assert.deepEqual(params.slice(1),["/","page_view","BD","mobile","direct"]);
  }finally{globalThis.fetch=fetchBefore;}
});


test("visitor analytics resolves Vercel production credentials and handles delivery failures independently", () => {
 const server=read("lib/visitor-analytics-server.ts");
 const route=read("app/api/public/visitor-analytics/route.ts");
 const browser=read("components/public-visitor-analytics.tsx");
 assert.match(server,/getVercelOidcToken/);
 assert.match(server,/VERCEL_ENV !== "production"/);
 assert.match(server,/headers\(\)\).get\("x-vercel-oidc-token"\)/);
 assert.match(server,/key=headerToken\|\|await sdkToken\(\)/);
 assert.match(route,/request.headers.get\("host"\)/);
 assert.match(route,/origin!=="https:\/\/"\+host/);
 assert.match(browser,/referrerPolicy: "same-origin"/);
 assert.ok(browser.indexOf("if(events[name]){pending.add(events[name]);void flush();}") < browser.indexOf("try { track(name);"));
});

test("analytics runtime recovers safely without duplicating legacy writes or exposing tokens", async () => {
 const ts=require("typescript");
 const vm=require("node:vm");
 const source=read("lib/visitor-analytics-server.ts");
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const emptyReport={ok:true,events:[],days:[],pages:[],countries:[],devices:[],sources:[]};
 const load=(replies,headerToken="header",sdk="sdk",env="production")=>{
  const exports={};let calls=0;const auth=[];
  vm.runInNewContext(js,{exports,require:name=>name==="next/headers"?{headers:async()=>({get:()=>headerToken})}:name==="@vercel/oidc"?{getVercelOidcToken:async()=>sdk}:{},process:{env:{VERCEL_ENV:env}},AbortSignal,fetch:async(_url,opts)=>{auth.push(opts.headers.authorization);const reply=replies[calls++];if(reply instanceof Error)throw reply;return reply;}});
  return {run:exports.visitorAnalytics,calls:()=>calls,auth};
 };
 let h=load([new Error("private-token"),Response.json(emptyReport)]);
 assert.equal((await h.run("report",{})).ok,true);assert.equal(h.calls(),2);
 h=load([Response.json({}, {status:401}),Response.json(emptyReport)]);
 assert.equal((await h.run("report",{})).ok,true);assert.deepEqual(h.auth,["Bearer header","Bearer sdk"]);
 h=load([Response.json({}, {status:403})]);
 await assert.rejects(h.run("report",{}),e=>e.code==="worker-http-403");assert.equal(h.calls(),1);
 h=load([new Error("secret")]);
 await assert.rejects(h.run("record",{}),e=>e.code==="worker-unreachable"&&!e.message.includes("secret"));assert.equal(h.calls(),1);
 h=load([Response.json({}, {status:503}),Response.json({ok:true})]);
 assert.equal((await h.run("record",{version:2,pageId:"12345678-1234-4234-8234-123456789abc"})).ok,true);assert.equal(h.calls(),2);
 h=load([Response.json({ok:true}),Response.json({ok:true})]);
 await assert.rejects(h.run("report",{}),e=>e.code==="invalid-worker-response");assert.equal(h.calls(),2);
 h=load([],null,null);await assert.rejects(h.run("report",{}),e=>e.code==="oidc-token-unavailable");assert.equal(h.calls(),0);
 h=load([],null,null,"preview");await assert.rejects(h.run("report",{}),e=>e.code==="not-production");assert.equal(h.calls(),0);
 assert.match(read("app/admin/website-analytics/page.tsx"),/detailed&&<p>Connection status:/);
});
