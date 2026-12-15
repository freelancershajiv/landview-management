const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const ts=require("typescript");
function load(path,imports={},globals={}){
  const module={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(source,{module,exports:module.exports,require:name=>Object.hasOwn(imports,name)?imports[name]:require(name),process,Buffer,Date,Response,Request,Headers,URL,AbortSignal,console,setTimeout,clearTimeout,...globals},{filename:path});
  return module.exports;
}
function token(exp){return ["e30",Buffer.from(JSON.stringify({exp})).toString("base64url"),"c2ln"].join(".")}
function request(value){return {cookies:{get:name=>name==="__Host-landview_access"?{value}:undefined},nextUrl:{pathname:"/api/admin/test"}}}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
test("expired and malformed access tokens never call upstream",async()=>{
  let calls=0;
  const auth=load("lib/local-session.ts",{"@/lib/supabase-auth":{supabaseAuthGateway:async()=>{calls++;return {authenticated:true,user:{role:"admin"}}}}});
  assert.equal(await auth.requireOriginalLocalSession(request(token(1))),null);
  assert.equal(await auth.requireOriginalLocalSession(request("bad.token")),null);
  assert.equal(calls,0);
});
test("valid-looking token never grants identity without authoritative validation",async()=>{
  let calls=0;
  const auth=load("lib/local-session.ts",{"@/lib/supabase-auth":{supabaseAuthGateway:async()=>{calls++;return {authenticated:false}}}});
  assert.equal(await auth.requireOriginalLocalSession(request(token(Math.floor(Date.now()/1000)+60))),null);
  assert.equal(calls,1);
});
test("concurrent validation coalesces and cache cannot survive JWT expiry",async()=>{
  let now=100000,calls=0;
  const mockDate=class extends Date{static now(){return now}};
  const d=deferred();
  const auth=load("lib/local-session.ts",{"@/lib/supabase-auth":{supabaseAuthGateway:()=>{calls++;return d.promise}}},{Date:mockDate});
  const req=request(token(101));const first=auth.requireOriginalLocalSession(req),second=auth.requireOriginalLocalSession(req);
  assert.equal(calls,1);d.resolve({authenticated:true,user:{role:"admin"}});
  assert.equal((await first).role,"admin");assert.equal((await second).role,"admin");
  now=100500;assert.equal((await auth.requireOriginalLocalSession(req)).role,"admin");assert.equal(calls,1);
  now=101000;assert.equal(await auth.requireOriginalLocalSession(req),null);assert.equal(calls,1);
});
test("token expiring during validation is rejected",async()=>{
  let now=100000;const d=deferred();const mockDate=class extends Date{static now(){return now}};
  const auth=load("lib/local-session.ts",{"@/lib/supabase-auth":{supabaseAuthGateway:()=>d.promise}},{Date:mockDate});
  const pending=auth.requireOriginalLocalSession(request(token(101)));now=101001;d.resolve({authenticated:true,user:{role:"admin"}});
  assert.equal(await pending,null);
});
test("strict validation preserves transient failures instead of triggering refresh",async()=>{
  const auth=load("lib/local-session.ts",{"@/lib/supabase-auth":{supabaseAuthGateway:async()=>{throw Object.assign(new Error("upstream"),{status:503})}}});
  const req=request(token(Math.floor(Date.now()/1000)+60));
  await assert.rejects(auth.requireOriginalLocalSession(req,true),/upstream/);
  assert.equal(await auth.requireOriginalLocalSession(req),null);
});
test("refresh requests share only same-token in-flight work and recover after failure",async()=>{
  let calls=0;const queue=[];
  const auth=load("lib/supabase-auth.ts",{"@/lib/d1-server":{d1:async()=>{calls++;const d=deferred();queue.push(d);return d.promise}}});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const a=auth.refreshAuthSession("one"),b=auth.refreshAuthSession("one"),c=auth.refreshAuthSession("two");
  await tick();assert.equal(calls,2);
  const ok=()=>({accessToken:"new",refreshToken:"next",user:{role:"admin"}});
  queue[0].resolve(ok());queue[1].resolve(ok());await Promise.all([a,b,c]);
  const fail=auth.refreshAuthSession("one");await tick();assert.equal(calls,3);queue[2].reject(new Error("temporary failure"));await assert.rejects(fail,/temporary/);
  const retry=auth.refreshAuthSession("one");await tick();assert.equal(calls,4);queue[3].resolve(ok());await retry;
  assert.equal(auth.isInvalidRefreshSession({status:401,code:"gateway_auth"}),false);
  assert.equal(auth.isInvalidRefreshSession({status:401,code:"invalid_session"}),true);
  assert.equal(auth.isInvalidRefreshSession({status:503}),false);
});
test("auth edge distinguishes expired user JWT from transport verification failure",async()=>{
  let handler,upstreamCalls=0,upstreamStatus=403,upstreamCode="bad_jwt";
  const issuer="https://oidc.vercel.com/land-view";
  load("docs/auth-edge/landview-auth.ts.txt",{"npm:jose@6.1.0":{createRemoteJWKSet:()=>()=>{},decodeJwt:()=>({iss:issuer}),jwtVerify:async()=>({payload:{sub:"owner:land-view:project:landview-management:environment:production"}})}},{
    Deno:{env:{get:key=>key==="SUPABASE_URL"?"https://example.invalid":key==="SUPABASE_SERVICE_ROLE_KEY"?"test-key":undefined},serve:fn=>handler=fn},
    fetch:async()=>{upstreamCalls++;return new Response(JSON.stringify({error_code:upstreamCode,msg:"JWT expired"}),{status:upstreamStatus})}
  });
  const send=authorized=>handler(new Request("https://example.invalid/auth",{method:"POST",headers:authorized?{authorization:"Bearer test"}:{},body:JSON.stringify({action:"getUser",accessToken:"expired"})}));
  const a=await send(true);assert.equal(a.status,401);assert.equal((await a.json()).code,"invalid_session");assert.equal(upstreamCalls,1);
  const b=await send(false);assert.equal(b.status,401);assert.equal((await b.json()).code,"gateway_auth");assert.equal(upstreamCalls,1);
  upstreamStatus=503;upstreamCode="unavailable";const c=await send(true);assert.equal(c.status,500);
});

test("opaque D1 management sessions are checked again on every request", async()=>{
  let n=0;
  const auth=load("lib/local-session.ts",{"@/lib/supabase-auth":{supabaseAuthGateway:async()=>({authenticated:++n===1,user:{role:"admin"}})}});
  const req=request("lvca_"+"b".repeat(64));
  assert.equal((await auth.requireLocalSession(req)).role,"admin");
  assert.equal(await auth.requireLocalSession(req),null);
});
