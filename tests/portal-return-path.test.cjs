const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const m={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/portal-return-path.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:m,exports:m.exports,URL});
const {safePortalReturnPath,portalDestination}=m.exports;
test('preserves authorized project selection and rejects unsafe redirects',()=>{
 const path='/projectmanagement/income?projectId=LV-157&view=month';
 assert.equal(portalDestination('admin',path),path);
 assert.equal(portalDestination('client',path),path);
 assert.equal(portalDestination('employee',path),'/employee');
 assert.equal(portalDestination('client','/admin/billing'),'/client');
 assert.equal(portalDestination('employee','/account'),'/account');
 for(const bad of ['https://example.com','//example.com','/login','/admin/../../login','/admin%2foutside','/admin\\outside','/api/landview']) assert.equal(safePortalReturnPath(bad),null,bad);
});
