const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../lib/permissions.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const mod={exports:{}};
new Function('module','exports',compiled)(mod,mod.exports);
const {hasCapability,capabilitiesForRole,hasEveryCapability,hasAnyCapability}=mod.exports;
test('unknown or absent roles fail closed',()=>{
 for(const role of [null,undefined,'','owner','administrator',{}, {role:'unknown',Role:'admin'}]){
  assert.equal(hasCapability(role,'security.manage'),false);
  assert.equal(hasCapability(role,'billing.edit'),false);
 }
});
test('privileged capabilities remain admin-only',()=>{
 for(const capability of ['security.manage','access.manage','employees.manageRole','accounts.delete','projects.delete','website.manage']){
  assert.equal(hasCapability('admin',capability),true,capability);
  for(const role of ['manager','employee','client']) assert.equal(hasCapability(role,capability),false,role+': '+capability);
 }
});
test('management finance access is preserved',()=>{
 for(const role of ['admin','manager']) assert.equal(hasEveryCapability(role,['billing.view','billing.edit','accounts.view','projectManagement.edit']),true);
 for(const role of ['employee','client']) assert.equal(hasAnyCapability(role,['billing.edit','accounts.edit','accounts.delete','projectManagement.edit']),false);
});
test('employee visit creation and client read-only boundaries',()=>{
 assert.equal(hasCapability('employee','siteVisits.create'),true);
 assert.equal(hasCapability('client','siteVisits.create'),false);
 assert.equal(hasEveryCapability('client',['billing.view','siteVisits.view','documents.view']),true);
 assert.equal(hasAnyCapability('client',['documents.manage','projects.edit','proposals.edit','whatsapp.manage']),false);
});
test('capability enumeration cannot mutate authorization policy',()=>{
 const capabilities=capabilitiesForRole('client');
 capabilities.push('security.manage');
 assert.equal(hasCapability('client','security.manage'),false);
 assert.deepEqual(capabilitiesForRole('unknown'),[]);
});

test('legacy financial reads reject unauthorized roles before database access', async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../lib/supabase-data.ts'),'utf8');
 const out=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={}; let calls=0;
 const deps={"@/lib/d1-management":{managementData:async()=>{calls++;throw Error("database sentinel")}},"@/lib/billing-payment-policy":{},"@/lib/role-permissions":{}};
 new Function("exports","require",out)(exports,name=>{if(!(name in deps))throw Error(name);return deps[name]});
 const actions=["getBillingDashboard","getBillingBook","getProjectBilling","getBillingRecords","getPayments","getInvoices"];
 for(const action of actions){
  for(const role of ["employee","unknown",""]){
   await assert.rejects(exports.handleLandviewDataAction(action,{projectId:"LV-002"},{role}),/Access denied for billing/);
  }
  await assert.rejects(exports.handleLandviewDataAction(action,{projectId:"LV-002"},{role:"client",projectIds:"LV-001"}),/Access denied for billing/);
  await assert.rejects(exports.handleLandviewDataAction(action,{}, {role:"client",projectIds:"LV-001"}),/Access denied for billing/);
 }
 assert.equal(calls,0);
 for(const action of actions.slice(2)){
  await assert.rejects(exports.handleLandviewDataAction(action,{Project_ID:"LV-001"},{role:"client",projectIds:"LV-001"}),/database sentinel/);
 }
 assert.ok(calls>0);
});
