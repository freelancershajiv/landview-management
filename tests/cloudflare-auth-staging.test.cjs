const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {readFileSync}=require("node:fs");
const {createHash,createHmac}=require("node:crypto");
const path=require("node:path");
const worker=import("../cloudflare/migration-staging/auth-worker.mjs");
const bcrypt=import("../cloudflare/migration-staging/vendor/bcrypt.mjs");
const schema=readFileSync(path.join(__dirname,"../cloudflare/migration-staging/auth-schema.sql"),"utf8");
const now=1800000000;
async function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec("PRAGMA foreign_keys=ON;"+schema);
 const {hashSync}=await bcrypt;
 const password="Staging-only-fixture-Password!";
 const hash=hashSync(password,10);
 const insert=sql.prepare("INSERT INTO auth_credentials(user_key,auth_user_id,normalized_username,password_hash,role,full_name,active,must_change_password,confirmed) VALUES(?,?,?,?,?,?,?,?,?)");
 insert.run("fixture-admin","fixture-identity","admin",hash,"admin","Test admin",1,0,1);
 insert.run("fixture-change","fixture-identity-2","employee",hash,"employee","Test employee",1,1,1);
 insert.run("fixture-disabled","fixture-identity-3","disabled",hash,"client","Test disabled",0,0,1);
 const db={prepare(query){return {bind(...params){return {async first(){return sql.prepare(query).get(...params)||null;},async run(){return sql.prepare(query).run(...params);}};}};}};
 const {authAction}=await worker;
 const act=async(input,time=now)=>{const r=await authAction(input,db,time);return {status:r.status,body:await r.json()};};
 return {sql,db,act,password};
}
test("Existing bcrypt formats, correct login, opaque hashed sessions, session refresh and revocation",async()=>{
 const {act,sql,password}=await fixture();
 const signed=await act({action:"signIn",userId:" ADMIN ",password});
 assert.equal(signed.status,200);
 const {accessToken,refreshToken,user}=signed.body.data;
 assert.equal(user.role,"admin");
 assert.ok(accessToken.startsWith("lvca_"));
 assert.ok(refreshToken.startsWith("lvcr_"));
 const stored=sql.prepare("SELECT * FROM auth_sessions").get();
 assert.equal(stored.access_token_hash,createHash("sha256").update(accessToken).digest("hex"));
 assert.equal(stored.refresh_token_hash,createHash("sha256").update(refreshToken).digest("hex"));
 assert.equal((await act({action:"getUser",accessToken})).status,200);
 assert.equal((await act({action:"getUser",accessToken},now+901)).status,401);
 const attempts=await Promise.all([act({action:"refresh",refreshToken},now+902),act({action:"refresh",refreshToken},now+902)]);
 assert.deepEqual(attempts.map(x=>x.status).sort(),[200,401]);
 const next=attempts.find(x=>x.status===200).body.data;
 assert.equal((await act({action:"getUser",accessToken},now+903)).status,401);
 assert.equal((await act({action:"getUser",accessToken:next.accessToken},now+903)).status,200);
 assert.equal((await act({action:"logout",refreshToken:next.refreshToken},now+904)).status,200);
 assert.equal((await act({action:"getUser",accessToken:next.accessToken},now+905)).status,401);
 assert.equal((await act({action:"refresh",refreshToken:next.refreshToken},now+905)).status,401);
 sql.close();
});
test("Invalid password, disabled account, mandatory password change and throttle fail closed",async()=>{
 const {act,sql,password}=await fixture();
 assert.equal((await act({action:"signIn",userId:"admin",password:"wrong"})).status,401);
 assert.equal((await act({action:"signIn",userId:"missing",password})).status,401);
 assert.equal((await act({action:"signIn",userId:"disabled",password})).status,401);
 assert.equal((await act({action:"signIn",userId:"employee",password})).status,403);
 assert.equal((await act({action:"signIn",userId:"admin",password:"a".repeat(73)})).status,400);
 for(let i=0;i<7;i++)assert.equal((await act({action:"signIn",userId:"admin",password:"wrong"})).status,401);
 assert.equal((await act({action:"signIn",userId:"admin",password})).status,429);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM auth_sessions").get().n,0);
 assert.equal((await act({action:"signIn",userId:"admin",password},now+901)).status,200);
 sql.close();
});
test("Credential changes invalidate old sessions",async()=>{
 const {act,sql,password}=await fixture();
 const data=(await act({action:"signIn",userId:"admin",password})).body.data;
 sql.exec("UPDATE auth_credentials SET credential_version=credential_version+1 WHERE user_key='fixture-admin'");
 assert.equal((await act({action:"getUser",accessToken:data.accessToken})).status,401);
 assert.equal((await act({action:"refresh",refreshToken:data.refreshToken})).status,401);
 sql.close();
});
test("Service request signature covers exact body, timestamp and endpoint",async()=>{
 const {verifyService,handleRequest}=await worker;
 const key="a1".repeat(32),nonce="ab".repeat(16),body=JSON.stringify({action:"getUser",accessToken:"fixture"});
 const sign=(t,b)=>createHmac("sha256",Buffer.from(key,"hex")).update("landview-auth-preview:v2\n"+t+"\n"+nonce+"\nPOST\n/auth\n"+createHash("sha256").update(b).digest("hex")).digest("hex");
 const req=(t,s,b=body)=>new Request("https://fixture.invalid/auth",{method:"POST",headers:{"x-landview-auth-time":String(t),"x-landview-auth-nonce":nonce,"x-landview-auth-signature":s},body:b});
 assert.equal(await verifyService(req(now,sign(now,body)),body,{AUTH_PREVIEW_SERVICE_KEY:key},now),true);
 assert.equal(await verifyService(req(now,sign(now,body)),body+" ",{AUTH_PREVIEW_SERVICE_KEY:key},now),false);
 assert.equal(await verifyService(req(now-46,sign(now-46,body)),body,{AUTH_PREVIEW_SERVICE_KEY:key},now),false);
 assert.equal((await handleRequest(req(now,sign(now,body)),{ENABLE_AUTH_PREVIEW:"false"})).status,503);
 assert.equal((await handleRequest(new Request("https://fixture.invalid/auth",{method:"POST",body}),{ENABLE_AUTH_PREVIEW:"true",AUTH_PREVIEW_SERVICE_KEY:key})).status,401);
});

test("Employee credentials cannot be changed by employees, including mandatory reset accounts",async()=>{
 const {act,sql,password}=await fixture();
 const newPassword="New-fixture-password-2026!";
 const original=sql.prepare("SELECT password_hash,credential_version,must_change_password FROM auth_credentials WHERE user_key='fixture-change'").get();
 assert.equal((await act({action:"changePassword",userId:"employee",password:"wrong",newPassword})).status,401);
 assert.equal((await act({action:"changePassword",userId:"employee",password,newPassword})).status,403);
 assert.deepEqual(sql.prepare("SELECT password_hash,credential_version,must_change_password FROM auth_credentials WHERE user_key='fixture-change'").get(),original);
 // An administrator clears a forced-reset flag through the credential authority;
 // a normal employee then keeps the existing password, with no self-service mutation.
 sql.exec("UPDATE auth_credentials SET must_change_password=0 WHERE user_key='fixture-change'");
 assert.equal((await act({action:"signIn",userId:"employee",password})).status,200);
 assert.equal((await act({action:"changePassword",userId:"employee",password,newPassword})).status,403);
 assert.equal((await act({action:"signIn",userId:"employee",password:newPassword})).status,401);
 sql.close();
});
test("Mandatory administrator password change still permits new login",async()=>{
 const {act,sql,password}=await fixture();
 const newPassword="New-fixture-password-2026!";
 sql.exec("UPDATE auth_credentials SET must_change_password=1 WHERE user_key='fixture-admin'");
 assert.equal((await act({action:"signIn",userId:"admin",password})).status,409);
 assert.equal((await act({action:"changePassword",userId:"admin",password,newPassword})).status,200);
 assert.equal((await act({action:"signIn",userId:"admin",password:newPassword})).status,200);
 sql.close();
});
test("Password change invalidates all earlier sessions",async()=>{
 const {act,sql,password}=await fixture();
 const session=(await act({action:"signIn",userId:"admin",password})).body.data;
 const changed=await act({action:"changePassword",userId:"admin",password,newPassword:"Different-long-fixture-password"});
 assert.equal(changed.status,200);
 assert.equal((await act({action:"getUser",accessToken:session.accessToken})).status,401);
 assert.equal((await act({action:"refresh",refreshToken:session.refreshToken})).status,401);
 sql.close();
});

test("Signed request replay is denied and connection-only mode rejects login",async()=>{const {db,sql}=await fixture(),{handleRequest}=await worker;const key="b1".repeat(32),stamp=String(Math.floor(Date.now()/1000));const make=(nonce,input)=>{const body=JSON.stringify(input);const sig=createHmac("sha256",Buffer.from(key,"hex")).update("landview-auth-preview:v2\n"+stamp+"\n"+nonce+"\nPOST\n/auth\n"+createHash("sha256").update(body).digest("hex")).digest("hex");return new Request("https://fixture.invalid/auth",{method:"POST",headers:{"x-landview-auth-time":stamp,"x-landview-auth-nonce":nonce,"x-landview-auth-signature":sig},body});};const env={ENABLE_AUTH_PREVIEW:"true",AUTH_PREVIEW_SERVICE_KEY:key,AUTH_DB:db};const n="cd".repeat(16);const input={action:"logout"};assert.equal((await handleRequest(make(n,input),env)).status,503);assert.equal((await handleRequest(make(n,input),env)).status,401);assert.equal((await handleRequest(make("ef".repeat(16),input),{...env,ENABLE_AUTH_LOGIN:"true"})).status,200);assert.equal(sql.prepare("SELECT COUNT(*) n FROM auth_request_nonces").get().n,2);sql.close();});


test("staff refresh remains valid beyond the former seven-day cutoff, rolls the window, and honors logout",async()=>{
 const {act,sql,password}=await fixture();
 const lifetime=400*24*60*60;
 const signed=(await act({action:"signIn",userId:"admin",password})).body.data;
 assert.equal(signed.expiresIn,900);assert.equal(signed.refreshExpiresIn,lifetime);
 assert.equal(sql.prepare("SELECT refresh_expires_at FROM auth_sessions").get().refresh_expires_at,now+lifetime);
 const later=now+8*86400;
 const result=await act({action:"refresh",refreshToken:signed.refreshToken},later);
 assert.equal(result.status,200);const renewed=result.body.data;
 assert.equal(sql.prepare("SELECT refresh_expires_at FROM auth_sessions").get().refresh_expires_at,later+lifetime);
 assert.equal((await act({action:"refresh",refreshToken:signed.refreshToken},later+1)).status,401);
 assert.equal((await act({action:"logout",refreshToken:renewed.refreshToken},later+2)).status,200);
 assert.equal((await act({action:"refresh",refreshToken:renewed.refreshToken},later+3)).status,401);
 sql.close();
});
