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
