const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("Embedded editing uses lightweight authenticated reads; report snapshots and permissions remain authoritative",()=>{
 const s=read("app/billing/workspace.tsx"),route=read("app/api/d1/route.ts");
 assert.match(s,/const scopedEditor=embedded==="bill"\|\|embedded==="payment"\|\|embedded==="relief"\|\|embedded==="directory"/);
 assert.match(s,/fetch\(api\+\(scopedEditor\?"":"\?view=workspace"\+\(ownLanding\?"&portal=1":""\)\)/);
 assert.match(s,/const ownLanding=!embedded&&!new URLSearchParams\(location.search\).has\("tab"\)/);
 assert.match(s,/if\(scopedEditor&&j.user.finance\)/);
 assert.match(s,/else if\(scopedEditor\)\{[\s\S]*?fetch\(api\+"\?view=workspace"/);
 assert.match(s,/if\(embedded&&!tabs.some/);
 assert.match(s,/user.edit\?\[/);
 assert.match(route,/await d1\("getUser",\{accessToken\}\)/);
 assert.match(route,/const ownWorkspace=user.role==="client"\|\|\(user.role==="employee"&&r.nextUrl.searchParams.get\("portal"\)==="1"\)/);
 assert.match(route,/user.finance&&!ownWorkspace\?await liveWorkspace\(accessToken,user.role==="admin"&&user.edit===true\):await d1\("portal",\{accessToken\}\)/);
 assert.match(read("lib/d1-workspace.ts"),/Monthly report reconciliation failed/);
 for(const p of ["components/d1-edit.tsx","components/d1-payment.tsx","components/d1-directory.tsx"]){
  const c=read(p);assert.match(c,/refreshBrowserSession\(\)/);assert.doesNotMatch(c,/JSON.stringify\(\{action:"refresh"\}\)/);
 }
 assert.match(s,/withStaffSessionLock\(\(\)=>send\(action,input\)\)/);
});
