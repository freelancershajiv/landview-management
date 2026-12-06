import { randomUUID } from 'node:crypto'
// Production lease is 75s; the local ownership deadline stays at 60s.
// A 20s renewal cadence plus the existing 20s request timeout leaves 20s
// of local margin under normal scheduling. Explicit transition renewals remain immediate.
const HEARTBEAT_INTERVAL_MS = 20_000
const URL = 'https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-session-control'
export async function sessionControl(token,action,input={},fetcher=fetch){
 const r=await fetcher(URL,{method:'POST',headers:{'content-type':'application/json','x-land-view-bot-token':token},body:JSON.stringify({action,...input}),signal:AbortSignal.timeout(20_000)})
 const j=await r.json().catch(()=>null)
 if(!r.ok||!j?.success)throw Error('Session ownership service unavailable')
 return j.data
}
export function createSessionOwnership({token,sessionId,connection,onLost,request=sessionControl,now=Date.now}){
 let ownerId=null, until=0, timer=null, inflight=null, closing=false
 const call=(action,id,payload={})=>request(token,action,{sessionId,ownerId:id,payload})
 const clear=()=>{if(timer)clearInterval(timer);timer=null}
 const lose=()=>{if(!ownerId)return;ownerId=null;until=0;clear();onLost()}
 async function heartbeat(){
  if(!ownerId||closing||inflight)return
  const id=ownerId,started=now()
  const pending=call('heartbeat',id,{connection:connection()})
  inflight=pending
  try{const r=await pending;if(id!==ownerId||closing)return;if(!r?.owned)lose();else until=started+60_000}catch{if(id===ownerId)lose()}finally{if(inflight===pending)inflight=null}
 }
 async function acquire(){
  if(closing)return {owned:false,retryAfterMs:15000}
  if(ownerId&&until>now())return {owned:true}
  if(ownerId)lose()
  const id=randomUUID(),started=now()
  const r=await call('acquire',id)
  if(!r?.owned)return r
  if(closing){await call('release',id).catch(()=>{});return {owned:false}}
  ownerId=id;until=started+60_000
  clear();timer=setInterval(()=>void heartbeat(),HEARTBEAT_INTERVAL_MS);timer.unref?.()
  return {owned:true}
 }
 function boundStore(){
  const id=ownerId
  return async(action,payload)=>{
   if(!id||id!==ownerId||until<=now())throw Error('WhatsApp session ownership expired')
   const r=await call(action,id,payload)
   if(!r?.owned){if(id===ownerId)lose();throw Error('WhatsApp session ownership lost')}
   return r
  }
 }
 async function release(){
  closing=true;clear();const id=ownerId
  if(inflight)await inflight.catch(()=>{})
  ownerId=null;until=0
  if(id)await call('release',id).catch(()=>{})
 }
 return {acquire,boundStore,release,heartbeat,owned:()=>Boolean(ownerId&&until>now()),stop:()=>{closing=true;clear()}}
}
