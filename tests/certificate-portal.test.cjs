const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { NextRequest } = require('next/server');
const { randomUUID } = require('node:crypto');
const compile = (file,jsx=false) => ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,...(jsx?{jsx:ts.JsxEmit.ReactJSX}:{})}}).outputText;
function fixture() {
 const users = {client:{role:'client',userId:'C1',projectIds:['LV-001']},other:{role:'client',userId:'C2',projectIds:['LV-002']},admin:{role:'admin',userId:'A1'},viewer:{role:'employee',userId:'E1'},employee:{role:'employee',userId:'E2'}};
 const tables = {
  certificates:[{certificate_code:'CERT-1',type:'project',reference:'LV-001',verification_token:'test-token',status:'Active'},{certificate_code:'CERT-2',type:'building',reference:'LV-002'},{certificate_code:'CERT-3',type:'employee',reference:'LV-001'}],
  certificate_requests:[{request_code:'CR-1',requester_id:'E2',status:'Pending'}],
  app_permissions:[{user_key:'E1',permission:'requests.view',status:'active'}],
  projects:[{project_code:'LV-001',client_name_snapshot:'Test client'}]
 };
 let writes=0, reads=0;
 const normalizeProjectCode=v=>{const m=String(v??'').trim().match(/^(?:LV-?)?(\d+)$/i);return m?'LV-'+m[1].padStart(3,'0'):'';};
 const data={
  normalizeProjectCode,
  selectRows:async (table,opts={})=>{reads++;return (tables[table]||[]).filter(row=>Object.entries(opts.filters||{}).every(([k,v])=>row[k]===v)&&Object.entries(opts.inFilters||{}).every(([k,v])=>v.includes(row[k])));},
  insertRows:async(table,row)=>{writes++;tables[table].push({...row});return [row];},
  updateRows:async(table,filter,patch)=>{writes++;const rows=tables[table].filter(row=>Object.entries(filter).every(([k,v])=>row[k]===v));for(const row of rows)Object.assign(row,patch);return rows;}
 };
 const session={requireLocalSession:async req=>users[req.cookies.get('landview_session_v2')?.value]||null,roleOf:u=>u?.role||'',userIdOf:u=>u?.userId||''};
 const mod={exports:{}};
 vm.runInNewContext(compile('app/api/certificate-portal/route.ts'),{module:mod,exports:mod.exports,URL,crypto:{randomUUID},process:{env:{NODE_ENV:'production'}},require:name=>name==='@/lib/local-session'?session:name==='@/lib/supabase-data'?data:require(name)});
 const request=async (token,body,query='',origin='https://app.landview.com.bd')=>{
  const req=new NextRequest('https://app.landview.com.bd/api/certificate-portal'+query,{method:body?'POST':'GET',headers:{cookie:'landview_session_v2='+token,origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const res=await mod.exports[body?'POST':'GET'](req);return {status:res.status,...await res.json()};
 };
 return {request,tables,writes:()=>writes,reads:()=>reads};
}
test('issued certificates stay in the correct project; clients cannot request them',async()=>{
 const f=fixture(), a=await f.request('client'), b=await f.request('other');
 assert.equal(a.status,200);assert.equal(a.data.backendMode,'supabase');
 assert.deepEqual(a.data.certificates.map(c=>c.certificateId),['CERT-1']);
 assert.deepEqual(b.data.certificates.map(c=>c.certificateId),['CERT-2']);
 assert.deepEqual(a.data.requests,[]);assert.deepEqual(a.data.categories,[]);
 assert.equal((await f.request('client',{action:'request',projectId:'LV-001',category:'project'})).status,403);
 assert.equal(f.writes(),0);
});
test('authentication and admin list permissions remain enforced',async()=>{
 const f=fixture();
 assert.equal((await f.request('invalid')).status,401);
 assert.equal((await f.request('client',null,'?mode=admin')).status,403);
 assert.equal((await f.request('admin',null,'?mode=admin')).data.requests.length,1);
 assert.equal((await f.request('viewer',null,'?mode=admin')).status,200);
 assert.equal(f.writes(),0);
});
test('view-only access does not authorize review or issue',async()=>{
 const f=fixture();
 assert.equal((await f.request('viewer',{action:'review',requestId:'CR-1',decision:'Approved'})).status,403);
 assert.equal((await f.request('viewer',{action:'link-issued',requestId:'CR-1',certificateId:'CERT-1'})).status,403);
 assert.equal(f.writes(),0);
});
test('cross-origin submission is rejected before database access',async()=>{
 const f=fixture();
 assert.equal((await f.request('admin',{action:'review',requestId:'CR-1'},'','https://other.example')).status,403);
 assert.equal(f.reads(),0);assert.equal(f.writes(),0);
});
test('employee requests and administrative review use the current data path',async()=>{
 const f=fixture(), made=await f.request('employee',{action:'request',category:'employee',subject:'Test'});
 assert.equal(made.success,true);const id=made.data.request.requestId;
 assert.equal((await f.request('employee')).data.requests.length,2);
 assert.equal((await f.request('admin',{action:'review',requestId:id,decision:'Approved'})).data.request.status,'Approved');
 assert.equal((await f.request('admin',{action:'link-issued',requestId:id,certificateId:'CERT-1'})).data.request.status,'Issued');
});
test('unsupported request categories never write',async()=>{
 const f=fixture();assert.equal((await f.request('employee',{action:'request',category:'invalid'})).status,400);assert.equal(f.writes(),0);
});
test('client certificate center renders issued-only workspace without request form',()=>{
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),mod={exports:{}};
 const scope={exports:{}};vm.runInNewContext(compile('lib/work-task-links.ts'),{module:scope,exports:scope.exports,URLSearchParams});
 vm.runInNewContext(compile('components/client-certificate-center.tsx',true),{module:mod,exports:mod.exports,console,require:name=>name.endsWith('.css')?{default:new Proxy({}, {get:(_,key)=>String(key)})}:name==='@/lib/work-task-links'?scope.exports:require(name)});
 const html=renderToStaticMarkup(React.createElement(mod.exports.default,{projectId:'LV-001',refreshKey:0}));
 assert.match(html,/Issued Certificates/);assert.match(html,/id="certificates"/);assert.doesNotMatch(html,/<form\b/);
});
