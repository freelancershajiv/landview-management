const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
globalThis.crypto ??= webcrypto;
const worker = import("../cloudflare/migration-staging/worker.mjs");
const env = {
  VERCEL_TEAM_SLUG: "test-team",
  VERCEL_PROJECT_NAME: "test-project",
  VERCEL_OWNER_ID: "team_test",
  VERCEL_PROJECT_ID: "prj_test",
  OIDC_AUDIENCE: "test-audience",
};
const claims = {
  iss: "https://oidc.vercel.com/test-team", aud: env.OIDC_AUDIENCE,
  sub: "owner:test-team:project:test-project:environment:preview",
  owner_id: env.VERCEL_OWNER_ID, project_id: env.VERCEL_PROJECT_ID,
  environment: "preview", iat: 1000, nbf: 1000, exp: 2000,
};
test("D1 read queries bind values and reject injected identifiers", async () => {
  const {compileRead} = await worker;
  const malicious = "x' OR 1=1 --";
  const query = compileRead({action:"selectRows",table:"projects",filters:{project_code:malicious}});
  assert.equal(query.params[0], malicious);
  assert.ok(!query.sql.includes(malicious));
  assert.throws(() => compileRead({action:"selectRows",table:"projects",select:"id; DROP TABLE projects"}));
  assert.throws(() => compileRead({action:"selectRows",table:"app_sessions"}));
  assert.throws(() => compileRead({action:"recordBillingPayment",table:"payments"}));
});
test("List filters fail closed and financial decimals remain exact text", async () => {
  const {compileRead,convertRows} = await worker;
  assert.match(compileRead({action:"selectRows",table:"projects",inFilters:{id:[]}}).sql,/0=1/);
  assert.equal(compileRead({action:"selectRows",table:"invoices",inFilters:{id:["x","y"]}}).params[0],'["x","y"]');
  assert.throws(() => compileRead({action:"selectRows",table:"projects",limit:5001}));
  assert.equal(convertRows("payments",[{amount:"12345678901234.123456"}])[0].amount,"12345678901234.123456");
});
test("Claims enforce the exact preview project, audience and lifetime", async () => {
  const {validateClaims} = await worker;
  assert.equal(validateClaims(claims,env,1200),claims.iss);
  for (const change of [{aud:"other"},{project_id:"other"},{owner_id:"other"},{environment:"production"},{iss:"https://evil.invalid"},{exp:1100}]) {
    assert.throws(() => validateClaims({...claims,...change},env,1200));
  }
});
test("OIDC verifies a real RSA signature and rejects a forged one", async () => {
  const {verifyOidc} = await worker;
  const pair = await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
  const jwk = {...await crypto.subtle.exportKey("jwk",pair.publicKey),kid:"fixture-key",alg:"RS256",use:"sig"};
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const body = encode({alg:"RS256",kid:"fixture-key",typ:"JWT"})+"."+encode(claims);
  const sig = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,new TextEncoder().encode(body))).toString("base64url");
  const fetcher = async (url) => {
    assert.equal(url, claims.iss+"/.well-known/jwks");
    return new Response(JSON.stringify({keys:[jwk]}),{headers:{"content-type":"application/json"}});
  };
  await verifyOidc("Bearer "+body+"."+sig,env,fetcher,1200);
  await assert.rejects(verifyOidc("Bearer "+body+"."+Buffer.alloc(256).toString("base64url"),env,fetcher,1200));
});
test("Anonymous requests never reach the database", async () => {
  const {handleRequest} = await worker;
  let queried=false;
  const response=await handleRequest(new Request("https://fixture.invalid",{method:"POST",body:JSON.stringify({action:"selectRows",table:"projects"})}),{...env,DB:{prepare(){queried=true;throw Error("Unexpected query");}}});
  assert.equal(response.status,401);
  assert.equal(queried,false);
});

test("Documented two-hour preview token lifetime is accepted; longer and expired tokens fail", async () => {
  const {validateClaims} = await worker;
  assert.equal(validateClaims({...claims,exp:8200},env,1200),claims.iss);
  assert.throws(()=>validateClaims({...claims,exp:9000},env,1200));
  assert.throws(()=>validateClaims({...claims,exp:8200},env,8201));
  assert.throws(()=>validateClaims({...claims,exp:8200,environment:"production"},env,1200));
});

test("Signed health probe validates MAC and rejects stale or forged requests", async () => {
  const {verifyMigrationProbe,handleRequest} = await worker;
  const {createHmac} = require("node:crypto");
  const key="a1".repeat(32), now=1800000000;
  const sign=t=>createHmac("sha256",Buffer.from(key,"hex")).update("landview-migration-probe:v1\n"+t+"\nPOST\n/migration-probe").digest("hex");
  const request=(stamp,signature)=>new Request("https://fixture.invalid/migration-probe",{method:"POST",headers:{"x-landview-probe-time":String(stamp),"x-landview-probe-signature":signature}});
  assert.equal(await verifyMigrationProbe(request(now,sign(now)),{MIGRATION_PROBE_KEY:key},now),true);
  assert.equal(await verifyMigrationProbe(request(now,"00".repeat(32)),{MIGRATION_PROBE_KEY:key},now),false);
  assert.equal(await verifyMigrationProbe(request(now-46,sign(now-46)),{MIGRATION_PROBE_KEY:key},now),false);
  assert.equal(await verifyMigrationProbe(request(now,sign(now)),{},now),false);
  let accessed=false;
  const response=await handleRequest(new Request("https://fixture.invalid/migration-probe",{method:"POST"}),{MIGRATION_PROBE_KEY:key,DB:{batch(){accessed=true;}}});
  assert.equal(response.status,401);
  assert.equal(accessed,false);
});

test("Invoice snapshot is separately authenticated, read only, and rejects expired or forged signatures", async () => {
  const {verifyInvoiceSnapshot,handleRequest,readInvoiceSnapshot}=await worker;
  const {createHmac}=require("node:crypto");
  const key="b2".repeat(32),now=1800000000;
  const sign=t=>createHmac("sha256",Buffer.from(key,"hex")).update("landview-invoice-snapshot:v1\n"+t+"\nPOST\n/migration-invoice-snapshot").digest("hex");
  const request=(t,s)=>new Request("https://fixture.invalid/migration-invoice-snapshot",{method:"POST",headers:{"x-landview-read-time":String(t),"x-landview-read-signature":s}});
  assert.equal(await verifyInvoiceSnapshot(request(now,sign(now)),{MIGRATION_INVOICE_READ_KEY:key},now),true);
  assert.equal(await verifyInvoiceSnapshot(request(now,"00".repeat(32)),{MIGRATION_INVOICE_READ_KEY:key},now),false);
  assert.equal(await verifyInvoiceSnapshot(request(now-46,sign(now-46)),{MIGRATION_INVOICE_READ_KEY:key},now),false);
  assert.equal(await verifyInvoiceSnapshot(request(now,sign(now)),{MIGRATION_PROBE_KEY:key},now),false);
  let accessed=false;
  const denied=await handleRequest(new Request("https://fixture.invalid/migration-invoice-snapshot",{method:"POST"}),{MIGRATION_INVOICE_READ_KEY:key,ENABLE_INVOICE_SNAPSHOT:"true",DB:{batch(){accessed=true;}}});
  assert.equal(denied.status,401);
  assert.equal(accessed,false);
  const queries=[];
  const fixture={DB:{prepare(sql){queries.push(sql);return sql;},async batch(q){return q.map(()=>({success:true,results:[]}));}}};
  const snapshot=await readInvoiceSnapshot(fixture);
  assert.equal(Object.keys(snapshot).length,8);
  assert.ok(queries.some(q=>q.includes('"payment_receipts"')));
  assert.ok(queries.every(q=>!q.includes('"verification_token"')&&!q.includes('"receipt_path"')));
  assert.ok(queries.every(q=>q.startsWith("SELECT ")&&q.endsWith("LIMIT 5001")));
  await assert.rejects(readInvoiceSnapshot({DB:{prepare:sql=>sql,async batch(q){return q.map(()=>({success:true,results:Array(5001).fill({})}));}}}));
});

test("Integration snapshot uses separate database, path signature, and read-only projection",async()=>{
 const {handleRequest,verifyInvoiceSnapshot,readInvoiceSnapshot}=await worker;
 const {createHmac}=require("node:crypto");
 const key="c3".repeat(32),now=Math.floor(Date.now()/1000),path="/migration-billing-integration";
 const signature=purpose=>createHmac("sha256",Buffer.from(key,"hex")).update(purpose+"\n"+now+"\nPOST\n"+path).digest("hex");
 const req=(sig,query="")=>new Request("https://fixture.invalid"+path+query,{method:"POST",headers:{"x-landview-read-time":String(now),"x-landview-read-signature":sig}});
 const sig=signature("landview-billing-integration:v1");
 const statements=[];let archiveReads=0;
 const env={MIGRATION_INVOICE_READ_KEY:key,ENABLE_INTEGRATION_SNAPSHOT:"true",DB:{prepare(){archiveReads++;throw Error("Wrong DB");}},INTEGRATION_DB:{prepare(sql){statements.push(sql);return sql;},async batch(q){return q.map(()=>({success:true,results:[]}));}}};
 assert.equal(await verifyInvoiceSnapshot(req(sig),env,now,true),true);
 assert.equal(await verifyInvoiceSnapshot(req(sig),env,now,false),false);
 assert.equal((await handleRequest(req(signature("landview-invoice-snapshot:v1")),env)).status,401);
 assert.equal((await handleRequest(req(sig),{...env,ENABLE_INTEGRATION_SNAPSHOT:"false"})).status,403);
 const response=await handleRequest(req(sig),env);assert.equal(response.status,200);
 const payload=await response.json();assert.equal(payload.backend,"cloudflare-d1-integration");
 assert.equal(Object.keys(payload.data).length,9);assert.ok(Array.isArray(payload.data.invoice_items));
 assert.equal(archiveReads,0);assert.equal(statements.length,9);
 assert.ok(statements.every(s=>s.startsWith("SELECT ")&&s.endsWith("LIMIT 5001")&&!s.includes("verification_token")));
 await assert.rejects(readInvoiceSnapshot({DB:env.DB},true));
});
