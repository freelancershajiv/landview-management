import {createHash} from 'node:crypto'
import {phoneFromUserId,verifiedEmployeeGroupSender,sendDirectGroupPayload} from './group-delivery.mjs'
import {sendingPaused} from './delivery-maintenance.mjs'

const endpoint='https://landview-notifications.landview-management.workers.dev/bot'
const hash=s=>createHash('sha256').update(s).digest('hex')
const noDelivery=()=>Object.assign(new Error('Unverified recipient'),{suppress:true})
async function request(input){
  const key=process.env.LANDVIEW_WHATSAPP_D1_KEY
  if(!/^[a-f0-9]{64}$/.test(key))throw new Error('D1 notifications unconfigured')
  const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{
    'content-type':'application/json',authorization:'Bearer '+key
  },body:JSON.stringify(input),signal:AbortSignal.timeout(20000)})
  const data=await response.json()
  if(!response.ok||!data.success)throw new Error('D1 notification request failed')
  return data.data
}
function invite(value){
  return String(value||'').trim().replace(/^https?:\/\/chat\.whatsapp\.com\//i,'').split('?')[0]
}
async function address(sock,job,siteGroup){
  if(job.kind==='visit'){
    const code=invite(siteGroup)
    if(!/^[A-Za-z0-9_-]{15,40}$/.test(code)||hash(code)!==job.groupHash)throw noDelivery()
    const info=await sock.groupGetInviteInfo(code)
    const groups=await sock.groupFetchAllParticipating()
    if(!info?.id?.endsWith('@g.us')||!groups[info.id])throw noDelivery()
    return info.id
  }
  if((job.kind==='finance'||job.kind==='reminder'&&job.groupTarget?.startsWith('jid:'))&&job.groupTarget){
    const target=String(job.groupTarget).trim()
    const groups=await sock.groupFetchAllParticipating()
    if(target.startsWith('jid:')){
      const jid=target.slice(4)
      if(!/^\d{5,24}(-\d{1,20})?@g\.us$/.test(jid)||!job.groupTitle||
         String(groups[jid]?.subject||'').trim()!==job.groupTitle||!job.groupMembers||
         groups[jid]?.participants?.length!==job.groupMembers)throw noDelivery()
      return jid
    }
    if(/^name\s*:/i.test(target)){
      const name=target.replace(/^name\s*:/i,'').trim().toLowerCase()
      if(!name)throw noDelivery()
      const ids=Object.entries(groups).filter(([jid,g])=>jid.endsWith('@g.us')&&String(g.subject||'').trim().toLowerCase()===name)
      if(ids.length!==1)throw noDelivery()
      return ids[0][0]
    }
    const code=invite(target)
    if(!/^[A-Za-z0-9_-]{15,40}$/.test(code))throw noDelivery()
    const info=await sock.groupGetInviteInfo(code)
    if(!info?.id?.endsWith('@g.us')||!groups[info.id])throw noDelivery()
    return info.id
  }
  if(job.kind==='finance'){
    if(job.group!=='LAND VIEW Finance')throw noDelivery()
    const groups=await sock.groupFetchAllParticipating()
    const ids=Object.entries(groups).filter(([jid,g])=>jid.endsWith('@g.us')&&g.subject?.trim()===job.group)
    if(ids.length!==1)throw noDelivery()
    return ids[0][0]
  }
  if(!['payment','invoice','reminder'].includes(job.kind)||! /^[1-9]\d{7,14}$/.test(job.to))throw noDelivery()
  const jid=job.to+'@s.whatsapp.net'
  const matches=await sock.onWhatsApp(job.to)
  if(!Array.isArray(matches))throw new Error('Registration check unavailable')
  if(!matches.some(v=>v.exists===true&&v.jid===jid))throw noDelivery()
  return jid
}

// Separate delivery from provider acknowledgement. Only preparation can retry.
export async function cycle({code,session,api=request,paused=sendingPaused,readiness={},siteGroup=process.env.WHATSAPP_GROUP_INVITE_CODE}){
  const state=session?.state,sock=state?.sock
  const open=()=>!!sock&&state.sock===sock&&state.connection==='open'&&session.status().ownershipActive===true
  const phone=()=>open()?phoneFromUserId(sock.user?.id):''
  const result=await api({...readiness,action:'poll',code,connected:open(),phone:phone(),sending:!paused()})
  if(!result.job)return !!result.skipped
  const j=result.job, claim={code,id:j.id,claim:j.claim}
  let started=false,mid=''
  try{
    if(j.sender!==code||code!==(j.kind==='visit'?'EMP-0004':'EMP-0002')||!open()||phone()!==j.expectedPhone||paused())throw new Error('Unavailable sender')
    const send=verifiedEmployeeGroupSender(state,j.expectedPhone)
    const jid=await address(sock,j,siteGroup)
    if(!open()||paused())throw new Error('Disconnected')
    const verified=await api({...claim,action:'start',digest:hash(JSON.stringify(j))})
    if(!verified.ok)return true
    started=true
    const safeSend=(...args)=>{
      if(!open()||paused())throw new Error('Ownership changed')
      return send(...args)
    }
    const media=j.kind==='visit'&&j.image?[{mimeType:'image/jpeg',base64:j.image}]:[]
    const sent=await sendDirectGroupPayload(safeSend,jid,j.message,media,'landview-d1:'+j.id)
    mid=sent.messageIds[0]
    if(!mid)throw new Error('Missing provider acknowledgement')
  }catch(error){
    const action=started?'review':error?.suppress?'suppress':'retry'
    await api({...claim,action})
    return true
  }
  for(let attempt=0;attempt<3;attempt++){
    if((await api({...claim,action:'sent',mid}).catch(()=>null))?.ok)return true
  }
  await api({...claim,action:'review'}).catch(()=>null)
  return true
}

export function deliveryLoop(code,session,logger){
  let busy=false,checkedAt=0,lastSocket,readiness={}
  async function checkGroup(state){
    const sock=state?.sock
    if(!sock||state.connection!=='open')return {}
    if(sock===lastSocket&&Date.now()-checkedAt<(readiness.groupOK?900000:90000))return readiness
    const site=code==='EMP-0004'
    const target=process.env.WHATSAPP_GROUP_INVITE_CODE
    const groupHash=site?hash(invite(target)):null
    let groupOK=false
    try{
      const job=site?{kind:'visit',groupHash}:{kind:'finance',group:'LAND VIEW Finance'}
      groupOK=!!await address(sock,job,target)
    }catch{ /* Hold group jobs until the roster can be verified. */ }
    lastSocket=sock;checkedAt=Date.now();readiness={groupHash,groupOK}
    return readiness
  }
  const tick=async()=>{
    if(busy)return
    busy=true
    try{
      for(let n=0;n<10;n++){
        const current=session()
        const info=await checkGroup(current?.state)
        if(!await cycle({code,session:current,readiness:info}))break
      }
    }catch{logger.warn({code},'D1 notification check failed')}
    finally{busy=false}
  }
  setInterval(tick,30000).unref()
  return ()=>void tick()
}

export function accountObservation(id,status){
  if(!status)return {id,state:'unknown'}
  if(status.connection==='open')return status.ownershipActive===true
    ?{id,state:'open',phone:status.phoneNumber}:{id,state:'reconnecting'}
  if(['connecting','lease_waiting','conflict_backoff'].includes(status.connection)||status.retryAfterMs>0)
    return {id,state:'reconnecting'}
  if(['idle','pairing'].includes(status.connection))return {id,state:'never_connected'}
  return {id,state:'disconnected'}
}

// Only the authenticated roster is eligible. The monitor never uses the delivery poll.
export async function accountScan(inspect,api=request){
  const {ids}=await api({action:'monitorRoster'})
  const items=[]
  for(let i=0;i<ids.length;i+=6){
    items.push(...await Promise.all(ids.slice(i,i+6).map(async id=>{
      try{return accountObservation(id,await inspect(id))}
      catch{return {id,state:'unknown'}}
    })))
  }
  return api({action:'monitorReport',items})
}
