const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { runInNewContext } = require("node:vm");
const { webcrypto } = require("node:crypto");
const source = readFileSync(require("node:path").join(__dirname,"../supabase/functions/landview-whatsapp-session-control/index.ts"),"utf8");
const script = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
function harness({flag=true, authorized=true, fail=false}={}) {
  let handler; const calls=[];
  const env={SUPABASE_URL:"https://example.invalid",SUPABASE_SERVICE_ROLE_KEY:"test-only",WHATSAPP_AUTHORIZED_SESSION_RPC_V1:flag?"true":"false"};
  runInNewContext(script,{Deno:{env:{get:k=>env[k]},serve:f=>handler=f},Response,Headers,AbortSignal,TextEncoder,crypto:webcrypto,fetch:async(url,init)=>{
    const path=new URL(url).pathname; calls.push(path);
    if(path.endsWith("/landview_whatsapp_authorized_session_v1")){
      if(fail)return new Response("{}",{status:503});
      return Response.json(authorized?{authorized:true,data:{owned:true}}:{authorized:false});
    }
    if(path.endsWith("/whatsapp_bot_tokens"))return Response.json(authorized?[{enabled:true}]:[]);
    if(path.endsWith("/landview_whatsapp_session_control"))return Response.json({owned:true});
    throw Error("Unexpected endpoint");
  }});
  return {calls,request:()=>handler(new Request("https://example.invalid",{method:"POST",headers:{"x-land-view-bot-token":"test-only"},body:JSON.stringify({action:"heartbeat",sessionId:"test-session",ownerId:"12345678-1234-1234-1234-123456789abc",payload:{connection:"open"}})}))};
}
test("enabled single-request path preserves response",async()=>{const h=harness();const r=await h.request();assert.equal(r.status,200);assert.deepEqual(await r.json(),{success:true,data:{owned:true}});assert.equal(h.calls.length,1);});
test("revoked or unknown token fails closed",async()=>{const h=harness({authorized:false});assert.equal((await h.request()).status,401);assert.equal(h.calls.length,1);});
test("RPC failure cannot replay operation on legacy path",async()=>{const h=harness({fail:true});assert.equal((await h.request()).status,503);assert.equal(h.calls.length,1);});
test("flag off preserves legacy two-request path",async()=>{const h=harness({flag:false});assert.equal((await h.request()).status,200);assert.equal(h.calls.length,2);});

for (const file of ["server.mjs","gateway.mjs"]) {
  test(file+" batches credentials with ownership checks and retains legacy mode",async()=>{
    const source=readFileSync(require("node:path").join(__dirname,"../whatsapp-service",file),"utf8");
    const start=source.indexOf("async function useSupabaseAuthState(");
    const end=source.indexOf("\nfunction disconnectCode(",start);
    assert.ok(start>=0 && end>start);
    const body=source.slice(start,end);
    for(const enabled of [true,false]){
      const calls=[];
      const setup=runInNewContext(body+"\nuseSupabaseAuthState",{
        process:{env:{WHATSAPP_BATCH_AUTH_ENABLED:enabled?"true":"false"}},
        serialize:v=>v,deserialize:v=>v,initAuthCreds:()=>({registered:true}),proto:{Message:{AppStateSyncKeyData:{fromObject:v=>v}}}
      });
      const state=await setup("test",async(action,payload)=>{
        calls.push({action,payload});
        if(action==="authGet")return {owned:true,value:payload.keyId==="creds"?{registered:true}:payload.keyId};
        if(action==="authGetMany")return {owned:true,items:payload.keyIds.map(keyId=>({keyId,value:keyId}))};
        return {owned:true};
      });
      calls.length=0;
      const ids=Array.from({length:51},(_,i)=>String(i));
      const values=await state.state.keys.get("session",ids);
      assert.equal(values["0"],"session-0");assert.equal(values["50"],"session-50");
      assert.equal(calls.length,enabled?2:51);
      if(enabled)assert.deepEqual(calls.map(x=>x.payload.keyIds.length),[50,1]);
      calls.length=0;
      await state.state.keys.set({session:{one:null,two:null}});
      assert.equal(calls.length,enabled?1:2);
      assert.ok(calls.every(x=>x.action===(enabled?"authDeleteMany":"authDelete")));
      await state.stopWrites();
    }
  });
}
test("login restoration uses authenticated employee identity and never exposes QR",()=>{
  const login=readFileSync(require("node:path").join(__dirname,"../app/api/login-fast/route.ts"),"utf8");
  const gateway=readFileSync(require("node:path").join(__dirname,"../whatsapp-service/gateway.mjs"),"utf8");
  assert.match(login,/data\.user\.employeeId \|\| data\.user\.Employee_ID/);
  assert.match(login,/role === "employee"/);
  assert.match(login,/WHATSAPP_LOGIN_RESTORE_ENABLED/);
  const route=gateway.slice(gateway.indexOf("app.post('/employee/restore'"),gateway.indexOf("app.get('/finance/status'"));
  assert.match(route,/x-land-view-bot-token/);assert.match(route,/employeeSessions\.get\(employeeId\)/);
  assert.match(route,/savedPairing/);assert.match(route,/session\.connect\(true\)/);
  assert.doesNotMatch(route,/employeeSessionFor\(|session\.status\(|session\.reset\(/);
});

test("durable employee wake remains authenticated and keeps fallback",()=>{
  const producer=readFileSync(require("node:path").join(__dirname,"../lib/whatsapp-site-visits.ts"),"utf8");
  const gateway=readFileSync(require("node:path").join(__dirname,"../whatsapp-service/gateway.mjs"),"utf8");
  assert.match(producer,/result.status === "queued"/);
  assert.match(producer,/WHATSAPP_EMPLOYEE_QUEUE_WAKE_ENABLED/);
  assert.match(producer,/wakeBot\(botToken, "\/employee\/wake"\)/);
  const route=gateway.slice(gateway.indexOf("app.post('/employee/wake'"),gateway.indexOf("app.post('/finance/wake'"));
  assert.match(route,/x-land-view-bot-token/);
  assert.match(route,/void drainEmployeeQueue\(\)/);
  assert.doesNotMatch(route,/req.body|sendMessage/);
  assert.match(gateway,/if \(employeeDrainRunning\) \{ if \(!fallback\) employeeDrainWakePending = true; return \}/);
  assert.match(gateway,/setInterval\(\(\) => void drainEmployeeQueue\(true\), 60000\)/);
});
