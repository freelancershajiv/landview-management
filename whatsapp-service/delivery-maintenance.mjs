import {createHash} from 'node:crypto'
// Fail closed: only an explicit, operator-approved enable value allows delivery.
export function sendingPaused(env = process.env) {
  return String(env.LANDVIEW_WHATSAPP_SEND_ENABLED || '').trim().toLowerCase() !== 'true'
}
export const maintenanceMessage = 'WhatsApp sending is paused for system maintenance. No message was sent.'
const rawMediaTestSends=new WeakMap()
let mediaTestConsumed=false
export function guardOutgoingSocket(socket, isPaused = sendingPaused) {
  const send = socket.sendMessage.bind(socket)
  rawMediaTestSends.set(socket,send)
  socket.sendMessage = async (...args) => {
    if (isPaused()) throw Object.assign(new Error(maintenanceMessage), { status: 423 })
    return send(...args)
  }
  return socket
}

const digest=(v)=>createHash('sha256').update(v).digest('hex')
// Fixed, one-time test capability. Normal sends still go through the paused socket.
export function approvedPhase5MediaSender(socket,row,expectedPhone){
 const send=rawMediaTestSends.get(socket)
 const media=row?.media_json
 const caption='LAND VIEW — Phase 5 photo and caption test. This is a synthetic test image, not a site visit. No action is required.'
 if(!sendingPaused()||!send||mediaTestConsumed||row?.approvalId!=='fcbef23a-dda2-40a8-b652-d8062a7aec87'||row.source!=='phase5-media-test'||row.attempt_count!==1||!row.id||!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<=Date.now()||digest(String(row.to_jid))!=='9da3e3dd95cf1ebc3e3fb5d9cecf1041bccbd65573394c81595834cc8aac6c50'||row.message!==caption||!Array.isArray(media)||media.length!==1||media[0].mimeType!=='image/png'||digest(Buffer.from(media[0].base64||'','base64'))!=='6ad8b2130af7a4e8799f7acd2f43107ef5552a9094a607a5acb5f9c446b71881'||!/^8801[3-9]\d{8}$/.test(expectedPhone))throw Error('Media test authorization invalid')
 return async (jid,payload,options)=>{
  const sender=/^(\d+)(?::\d+)?@s\.whatsapp\.net$/.exec(String(socket.user?.id||''))?.[1]
  if(mediaTestConsumed||Date.parse(row.expiresAt)<=Date.now()||sender!==expectedPhone||jid!==row.to_jid||payload?.caption!==caption||payload?.mimetype!=='image/png'||!Buffer.isBuffer(payload.image)||digest(payload.image)!=='6ad8b2130af7a4e8799f7acd2f43107ef5552a9094a607a5acb5f9c446b71881'||Object.keys(payload).some(k=>!['image','caption','mimetype'].includes(k)))throw Error('Media test payload or sender mismatch')
  mediaTestConsumed=true
  return send(jid,payload,options)
 }
}
