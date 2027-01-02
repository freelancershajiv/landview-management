const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const source=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");

test("Render 429 honors Retry-After across requests without touching session data",async()=>{
 const {whatsappHostFetch,hostRetryAfterMs}=await import("../lib/whatsapp-host-backoff.ts");
 const original=global.fetch;
 let calls=0;
 try {
   global.fetch=async()=>{calls++;return new Response("rate limited",{status:429,headers:{"retry-after":"120"}})};
   assert.equal((await whatsappHostFetch("https://example.invalid/health")).status,429);
   assert.equal((await whatsappHostFetch("https://example.invalid/ops/device",{method:"POST"})).status,429);
   assert.equal(calls,1);
   assert.equal(hostRetryAfterMs("120"),120000);
   assert.equal(hostRetryAfterMs(null),60000);
   await whatsappHostFetch("https://another.invalid/health");
   assert.equal(calls,2);
 } finally {global.fetch=original}
});

test("Render readiness is separate from authenticated sender status",()=>{
 const gateway=source("whatsapp-service/gateway.mjs");
 const server=source("whatsapp-service/server.mjs");
 assert.match(gateway,/app\.get\('\/healthz', \(_req, res\) => \{/);
 assert.match(gateway,/res\.status\(ready \? 200 : 503\)\.json\(\{ ok: ready, service: 'land-view-whatsapp' \}\)/);
 assert.match(server,/app\.get\('\/health', \(req, res\) => \{\s*if \(!authorized\(req\)\)/);
 assert.match(source("render.yaml"),/healthCheckPath: \/healthz/);
 assert.match(source("app/api/employee-whatsapp/route.ts"),/status !== 429 && \(!status \|\| retriableBotStatus\(status\)\)/);
 assert.match(source("app/api/admin/whatsapp/route.ts"),/if \(response\.status === 429\)/);
});
