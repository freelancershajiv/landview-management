const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('lib/d1-site-visit-client-delivery.ts','utf8');
const body=source.slice(source.indexOf('async function waitForClientSender')).replace('export async function','async function');
const script=require('node:module').stripTypeScriptTypes?.(body) ??
  require('typescript').transpile(body,{target:require('typescript').ScriptTarget.ES2022});

async function simulate({readyAt=3,consent=true,uncertain=false,claim='claimed'}={}){
 let clock=0,checks=0,sends=0,stored;
 const events=[];
 const context={clientWait:'client timeout',
  process:{env:{WHATSAPP_BOT_URL:'https://mock.invalid',WHATSAPP_BOT_API_TOKEN:'test'}},
  Date:{now:()=>clock},AbortSignal,setTimeout(fn,ms){clock+=ms;fn()},
  originalPhotos:async()=>['photo'],formatClientSiteVisitMessage:()=>'visit',
  managementData:async(action,data)=>{
   if(action==='siteVisitClientClaim')return {status:claim,visit:{},project:{},lease:'lease'};
   if(action==='siteVisitClientCheck'){events.push('consent');return {allowed:consent}}
   assert.equal(action,'siteVisitClientFinish');stored=data;return {confirmed:true};
  },
  fetch:async(url,options)=>{
   if(url.endsWith('/client/health')){
    assert.equal(options.method,'GET');events.push('health');
    if(++checks===1)throw Error('sleeping');
    return {ok:true,json:async()=>({ok:true,connection:'open',paired:true,ownershipActive:checks>=readyAt,sendingPaused:false})};
   }
   assert.equal(options.method,'POST');sends++;events.push('send');
   if(uncertain)throw Error('timeout');
   return {ok:true,json:async()=>({ok:true,messageId:'id',mediaCount:1})};
  }
 };
 const result=await vm.runInNewContext(script+'\n deliverClientSiteVisit("SV-TEST")',context);
 return {result,checks,sends,stored,events,clock};
}
test('cold start waits for ownership then refreshes consent before one send',async()=>{
 const r=await simulate();
 assert.deepEqual(r.events,['health','health','health','consent','send']);
 assert.equal(r.stored.status,'sent');assert.equal(r.stored.mediaCount,1);
});
test('unavailable sender remains retryable without posting',async()=>{
 const r=await simulate({readyAt:Infinity});
 assert.equal(r.sends,0);assert.equal(r.clock,75000);assert.equal(r.stored.reason,"client timeout");assert.equal(r.stored.status,'failed');assert.equal(r.stored.preSendTimeout,true);
});
test('revoked consent blocks a warmed sender',async()=>{
 const r=await simulate({consent:false});assert.equal(r.sends,0);assert.equal(r.stored.status,'failed');assert.equal(r.stored.preSendTimeout,false);
});
test('ambiguous POST stops for review and is never repeated',async()=>{
 const r=await simulate({uncertain:true});assert.equal(r.sends,1);assert.equal(r.stored.status,'review');assert.equal(r.stored.preSendTimeout,false);
});
test('sent or held client records bypass network calls',async()=>{
 for(const claim of ['sent','review']){
  const r=await simulate({claim});assert.equal(r.checks+r.sends,0);assert.equal(r.result.status,claim);
 }
});

test('persisted recovery is time limited, bounded and destination-specific',()=>{
 const policy=fs.readFileSync('lib/site-visit-recovery.ts','utf8').replaceAll('export ','');
 const js=require('node:module').stripTypeScriptTypes?.(policy) ??
   require('typescript').transpile(policy,{target:require('typescript').ScriptTarget.ES2022});
 const {recoverable,groupWait,clientWait}=vm.runInNewContext(js+'\n;({recoverable,groupWait,clientWait})');
 const now=Date.now();
 const check=(status,reason,count,dest,age=300000)=>recoverable(new Date(now-age).toISOString(),status,reason,count,dest,now);
 assert.ok(check('failed',groupWait,1,'group'));
 assert.ok(check('failed',clientWait,2,'client'));
 for(const status of ['review','sent','sending','skipped'])assert.ok(!check(status,groupWait,1,'group'));
 for(const reason of [clientWait,'other',undefined])assert.ok(!check('failed',reason,1,'group'));
 for(const count of [0,3,4])assert.ok(!check('failed',groupWait,count,'group'));
 for(const age of [-1,100,21600000])assert.ok(!check('failed',clientWait,1,'client',age));
});
