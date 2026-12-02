const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const maintenance = import('../whatsapp-service/delivery-maintenance.mjs');
test('maintenance defaults to paused and requires explicit enable', async () => {
 const {sendingPaused} = await maintenance;
 for (const val of [undefined, '', 'false', '1', 'yes']) assert.equal(sendingPaused({LANDVIEW_WHATSAPP_SEND_ENABLED:val}),true);
 assert.equal(sendingPaused({LANDVIEW_WHATSAPP_SEND_ENABLED:'true'}),false);
});
test('paused socket prevents all text, photo and PDF sends without network calls', async () => {
 const {guardOutgoingSocket} = await maintenance;
 let calls=0;
 const socket=guardOutgoingSocket({async sendMessage(){calls++;}},()=>true);
 for(const payload of [{text:'mock'},{image:Buffer.from('mock')},{document:Buffer.from('mock')}]) await assert.rejects(socket.sendMessage('mock',payload),{status:423});
 assert.equal(calls,0);
});
test('both runtime processes guard sockets and queue claims; direct invoice route blocks during maintenance',()=>{
 for(const path of ['server.mjs','gateway.mjs']){
  const s=fs.readFileSync('whatsapp-service/'+path,'utf8');
  assert.match(s,/guardOutgoingSocket\(wa\)/);
  assert.match(s,/if \(sendingPaused\(\)\) return false/);
  assert.match(s,/status\(423\)/);
 }
 assert.match(fs.readFileSync('whatsapp-service/bootstrap.mjs','utf8'),/status\(423\)/);
});

test('the temporary test bypass is retired',()=>{for(const name of ['server.mjs','delivery-maintenance.mjs']){const s=fs.readFileSync('whatsapp-service/'+name,'utf8');assert.doesNotMatch(s,/sendOneApprovedPhase4Test|claimPhase4Test|rawSocketSends/);}});

test('finance and legacy group outboxes require provider acknowledgement and quarantine ambiguous sends',()=>{const g=fs.readFileSync('whatsapp-service/gateway.mjs','utf8');const s=fs.readFileSync('whatsapp-service/server.mjs','utf8');assert.match(g,/deliveryStarted\?'review':'retry'/);assert.match(g,/Missing finance provider acknowledgement/);assert.match(g,/financeStore\('preflight'/);assert.match(s,/deliveryStarted\?'outboxReview':'outboxRetry'/);assert.match(s,/Missing provider group acknowledgement/);assert.match(s,/outboxPreflight/);assert.match(fs.readFileSync('app/api/admin/whatsapp/route.ts','utf8'),/Only Admin can retry deliveries/);});

test('phase 5 media test requires exact one-time authorization and is separate from ordinary sending',async()=>{const {guardOutgoingSocket,approvedPhase5MediaSender}=await maintenance;let calls=0;const sock=guardOutgoingSocket({sendMessage:async()=>{calls++}},()=>true);assert.throws(()=>approvedPhase5MediaSender(sock,{approvalId:'wrong'},'8801000000000'));await assert.rejects(()=>sock.sendMessage('mock',{image:Buffer.from('mock'),caption:'mock'}));assert.equal(calls,0)});
