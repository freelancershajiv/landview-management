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

test('one-time test cannot authorize arbitrary messages or repeat delivery',async()=>{const {guardOutgoingSocket,sendOneApprovedPhase4Test}=await import('../whatsapp-service/delivery-maintenance.mjs');const calls=[];const sock=guardOutgoingSocket({sendMessage:async(...args)=>{calls.push(args);return {key:{id:'mock'}}}},()=>true);const row={approvalId:'c74fa24e-46ae-433b-8a1f-697b3c31f79c',source:'phase4-test',attempt_count:1,id:'mock',expiresAt:new Date(Date.now()+10000).toISOString(),to_jid:'8801000000000@s.whatsapp.net',message:'LAND VIEW WhatsApp — Phase 4 test message. This is a one-time delivery and inbox acknowledgement test. No action is required.'};await assert.rejects(()=>sendOneApprovedPhase4Test(sock,{...row,message:'arbitrary'}));await assert.rejects(()=>sock.sendMessage(row.to_jid,{text:'ordinary'}));await sendOneApprovedPhase4Test(sock,row);await assert.rejects(()=>sendOneApprovedPhase4Test(sock,row));assert.equal(calls.length,1)});
