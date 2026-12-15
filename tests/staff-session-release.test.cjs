const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("Persistent staff session requests share one browser lock and do not touch messaging",()=>{
 const client=read("lib/staff-session-client.ts"),keep=read("components/session-keepalive.tsx"),login=read("app/login/page.tsx"),route=read("app/api/session-fast/route.ts");
 assert.match(client,/navigator.locks.request\("landview-staff-session",work\)/);
 assert.match(client,/let pending:Promise<Response>/);
 assert.match(client,/withStaffSessionLock\(\(\)=>fetch\("\/api\/session-refresh"/);
 assert.match(keep,/refreshBrowserSession\(\)/);
 assert.match(login,/await withStaffSessionLock\(/);
 assert.match(route,/requireLocalSession\(request,true\)/);
 assert.match(route,/staffRefreshCookieAge\(result.refreshExpiresIn\)/);
 assert.match(route,/staffRenewCookie/);
 assert.doesNotMatch(client+keep,/notifyAdmin|wakeBot|whatsapp|billingSubmit|billSubmit/);
});
test("Authentication cookie lifetime follows authority and logout clears renewal marker",()=>{
 const policy=read("lib/staff-session-policy.ts"),route=read("app/api/d1/route.ts"),worker=read("cloudflare/migration-staging/auth-worker.mjs");
 assert.match(policy,/400\*24\*60\*60/);
 assert.match(policy,/staffAccessMaxAge=900/);
 assert.match(policy,/Math.min\(staffRefreshMaxAge,Math.floor\(value\)\):604800/);
 assert.match(route,/httpOnly:true,secure:true,sameSite:"strict"/);
 assert.match(route,/r.cookies.set\(staffRenewCookie,"",cookie\(0\)\)/);
 assert.match(route,/staffRefreshCookieAge\(r.refreshExpiresIn\)/);
 assert.match(worker,/refresh_token_hash=\? AND revoked_at IS NULL AND refresh_expires_at>\?/);
 assert.match(worker,/credential_version=auth_sessions.credential_version/);
});
