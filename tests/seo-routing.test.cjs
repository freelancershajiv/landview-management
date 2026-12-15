const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const ts=require('typescript');
const {NextRequest}=require('next/server');
const routing={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/d1-routing.mjs','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{module:routing,exports:routing.exports});
const management={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/management-routing.mjs','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{module:management,exports:management.exports,Set});
const moduleProxy={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('proxy.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:moduleProxy,exports:moduleProxy.exports,require:name=>name==="@/lib/d1-routing.mjs"?routing.exports:name==="@/lib/management-routing.mjs"?management.exports:require(name),URL,Headers,process:{env:{}}});
function route(path,host='www.landview.com.bd',token=''){
 return moduleProxy.exports.proxy(new NextRequest(`https://${host}${path}`,{headers:{host,...(token?{cookie:`__Host-landview_access=${token}`}:{})}}));
}
test('app public service URLs redirect to canonical website while sessions stay on app',()=>{
 const publicPage=route('/services/structural-design?from=app','app.landview.com.bd');
 assert.equal(publicPage.status,308);
 assert.equal(publicPage.headers.get('location'),'https://www.landview.com.bd/services/structural-design?from=app');
 assert.equal(route('/client','www.landview.com.bd').headers.get('location'),'https://app.landview.com.bd/client');
 assert.match(route('/client','app.landview.com.bd').headers.get('location'),/\/login\?next=%2Fclient$/);
});
test('portals and verification records are noindex but marketing pages remain indexable',()=>{
 for(const path of ['/client','/admin','/employee','/account','/projectmanagement','/login','/certificate/verify/abc','/verify/abc']) {
  assert.match(route(path,'app.landview.com.bd','test').headers.get('x-robots-tag'),/^noindex, nofollow(, noarchive)?$/);
 }
 for(const path of ['/','/services','/contact','/projects','/team']) assert.equal(route(path).headers.get('x-robots-tag'),null);
});

function loadTsModule(filename){
 const m={exports:{}};
 const customRequire=name=>{
  if(name==='@/components/public-header') return {default:()=>null};
  if(name==='@/components/public-locale-link') return loadTsModule('components/public-locale-link.tsx');
  if(name==='@/lib/public-navigation') return loadTsModule('lib/public-navigation.ts');
  if(name==='next/navigation') return {useParams:()=>({projectId:'LV-PUBLIC'})};
  if(name==='@/lib/public-services') return loadTsModule('lib/public-services.ts');
  return require(name);
 };
 vm.runInNewContext(
  ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,
  {module:m,exports:m.exports,require:customRequire,URL,console,setTimeout,clearTimeout}
 );
 return m.exports;
}

test('published portfolio records render in initial HTML without a browser fetch',()=>{
 const React=require('react');
 const {renderToStaticMarkup}=require('react-dom/server');
 const project={projectId:'LV-PUBLIC',title:'Published Feni residence',description:'A coordinated building project',category:'Residential'};
 for(const [filename,props] of [['public-project-list',{initialProjects:[project]}],['public-project-detail',{initialProject:project}]]){
  const component=loadTsModule(`components/${filename}.tsx`);
  const html=renderToStaticMarkup(React.createElement(component.default,props));
  assert.match(html,/Published Feni residence/);
  assert.doesNotMatch(html,/Loading project/);
 }
});

test('account and project finance stay on app host; public routes remain canonical',()=>{
 for(const path of ['/account','/projectmanagement/income?projectId=LV-157']){
  assert.equal(route(path).headers.get('location'),'https://app.landview.com.bd'+path);
  const loggedOut=route(path,'app.landview.com.bd');
  assert.equal(loggedOut.headers.get('x-robots-tag'),'noindex, nofollow');
  assert.match(loggedOut.headers.get('location'),/\/login\?next=/);
 }
 for(const path of ['/bn','/feni','/guides/building-design-feni','/case-studies','/team/md-shajiv-ahammad']) assert.equal(route(path,'app.landview.com.bd').headers.get('location'),'https://www.landview.com.bd'+path);
});

test('management returns to the original private pages on the app host and does not reopen old jobs',()=>{
 for(const path of ['/admin','/projectmanagement/income','/admin/billing/invoice-center']){
  assert.equal(route(path,'app.landview.com.bd','test').headers.get('location'),null);
  assert.match(route(path,'app.landview.com.bd').headers.get('location'),/\/login\?next=/);
 }
 assert.equal(route('/api/management-dashboard','app.landview.com.bd').status,401);
 assert.equal(route('/api/management-dashboard','www.landview.com.bd').status,410);
 assert.equal(route('/api/cron/invoice-reminders','app.landview.com.bd','test').status,410);
});
