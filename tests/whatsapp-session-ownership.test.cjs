const test=require('node:test');
const assert=require('node:assert/strict');
const mod=import('../whatsapp-service/session-ownership.mjs');
test('competing owner waits, does not acquire or open auth',async()=>{
 const {createSessionOwnership}=await mod;
 let calls=0;
 const lease=createSessionOwnership({token:'mock',sessionId:'mock',connection:()=> 'idle',onLost:()=>{},request:async()=>{calls++;return {owned:false,retryAfterMs:5000}}});
 assert.equal((await lease.acquire()).owned,false);assert.equal(lease.owned(),false);
 await assert.rejects(lease.boundStore()('authReset',{}),/expired/);assert.equal(calls,1);await lease.release();
});
test('ownership loss invalidates captured auth writer before a subsequent acquisition',async()=>{
 const {createSessionOwnership}=await mod;let lost=0;let owner;
 const calls=[];let denyHeartbeat=false;
 const lease=createSessionOwnership({token:'mock',sessionId:'mock',connection:()=> 'open',onLost:()=>{lost++},request:async(_token,action,i)=>{calls.push([action,i.ownerId]);if(action==='acquire'){owner=i.ownerId;return {owned:true}}if(action==='heartbeat'&&denyHeartbeat)return {owned:false};return {owned:true,value:'mock'}}});
 await lease.acquire();const old=lease.boundStore();assert.equal((await old('authGet',{})).value,'mock');const previous=owner;
 denyHeartbeat=true;await lease.heartbeat();assert.equal(lost,1);assert.equal(lease.owned(),false);
 denyHeartbeat=false;await lease.acquire();assert.notEqual(owner,previous);
 await assert.rejects(old('authSet',{}),/expired/);await lease.release();assert.equal(calls.at(-1)[0],'release');
});
test('local lease expiry prevents credential write without contacting the store',async()=>{
 const {createSessionOwnership}=await mod;let now=100;let calls=0;
 const lease=createSessionOwnership({token:'mock',sessionId:'mock',connection:()=> 'open',onLost:()=>{},now:()=>now,request:async()=>{calls++;return {owned:true}}});
 await lease.acquire();const writer=lease.boundStore();now+=60001;await assert.rejects(writer('authSet',{}),/expired/);assert.equal(calls,1);await lease.release();
});
