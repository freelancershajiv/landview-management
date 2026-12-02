const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const lifecycle=import('../whatsapp-service/session-lifecycle.mjs');
test('QR display expires and cannot leak while reset is pending',async()=>{
 const {visibleQr,invalidateQr}=await lifecycle;
 const s={connection:'pairing',qrVersion:0,qrDataUrl:'fake-qr',qrExpiresAt:1200};
 assert.equal(visibleQr(s,1199).qrAvailable,true);
 assert.equal(visibleQr(s,1200).qrAvailable,false);
 s.resetPromise=Promise.resolve();
 assert.equal(visibleQr(s,100).qrDataUrl,null);
 s.resetPromise=null;invalidateQr(s);
 assert.equal(s.qrVersion,1);assert.equal(visibleQr(s,100).qrAvailable,false);
});
test('retired socket credentials drain before a replacement is allowed',async()=>{
 const {drainRetiredAuth}=await lifecycle;
 let release;let finished=false;let stops=0;
 const old=new Promise(r=>{release=r;});
 const s={authDrain:Promise.resolve(),stopAuthWrites:()=>{stops++;return old;}};
 const first=drainRetiredAuth(s);const second=drainRetiredAuth(s);
 second.then(()=>{finished=true;});
 await Promise.resolve();assert.equal(finished,false);assert.equal(stops,1);
 release();await first;await second;assert.equal(finished,true);
});
test('same reset request cannot destroy a newly linked session again',async()=>{
 const {resetAlreadyAccepted,resetProgress}=await lifecycle;
 const s={resetRequestId:'request-1',resetStartedAt:100,resetFinishedAt:200,resetStage:'completed'};
 assert.equal(resetAlreadyAccepted(s,'request-1',300),true);
 assert.equal(resetAlreadyAccepted(s,'request-2',300),false);
 assert.equal(resetProgress(s).resetStage,'completed');
 s.resetPromise=Promise.resolve();
 assert.equal(resetAlreadyAccepted(s,'request-2',300),true);
});
test('connection recovery keeps logged-out devices waiting for operator action',()=>{
 for(const name of ['gateway','server']){
  const s=fs.readFileSync('whatsapp-service/'+name+'.mjs','utf8');
  assert.match(s,/\['reset_failed','logged_out'\]\.includes\(state.connection\)/);
  assert.match(s,/await state.authDrain/);
  assert.match(s,/armPairingWatchdog\(awaitingPairing \? 45000 : QR_WATCHDOG_MS\)/);
  assert.match(s,/\.\.\.visibleQr\(state\)/);
  assert.match(s,/resetAlreadyAccepted\(state, requestId\)/);
 }
});
test('admin selection is scoped and shared account cannot be reset from employee endpoint',()=>{
 const api=fs.readFileSync('app/api/employee-whatsapp/route.ts','utf8');
 const admin=fs.readFileSync('app/api/admin/whatsapp/route.ts','utf8');
 const ui=fs.readFileSync('components/employee-whatsapp-connect.tsx','utf8');
 assert.match(api,/roleOf\(admin\) !== "admin"/);
 assert.match(api,/employee_code: employeeId, status: "Active"/);
 assert.match(api,/employeeId === "EMP-0002"/);
 assert.match(admin,/Only Admin can reset the shared WhatsApp session/);
 assert.match(ui,/status\?\.paired \? 15_000/);
 assert.match(ui,/remaining>0/);
 assert.match(ui,/window.confirm/);
});
