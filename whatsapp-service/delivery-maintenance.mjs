// Fail closed: only an explicit, operator-approved enable value allows delivery.
export function sendingPaused(env = process.env) {
  return String(env.LANDVIEW_WHATSAPP_SEND_ENABLED || '').trim().toLowerCase() !== 'true'
}
export const maintenanceMessage = 'WhatsApp sending is paused for system maintenance. No message was sent.'
const rawSocketSends=new WeakMap()
const consumedTestApprovals=new Set()
export function guardOutgoingSocket(socket, isPaused = sendingPaused) {
  const send = socket.sendMessage.bind(socket)
  rawSocketSends.set(socket,send)
  socket.sendMessage = async (...args) => {
    if (isPaused()) throw Object.assign(new Error(maintenanceMessage), { status: 423 })
    return send(...args)
  }
  return socket
}

// This is not a general maintenance bypass: the single database approval is
// consumed before this function is called. No routes or ordinary queues invoke it.
export async function sendOneApprovedPhase4Test(socket,row,now=Date.now()) {
  if(!sendingPaused()||row?.approvalId!=='c74fa24e-46ae-433b-8a1f-697b3c31f79c'||row.source!=='phase4-test'||row.attempt_count!==1||!row.id||!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<=now||!/^8801[0-9]{9}@s\.whatsapp\.net$/.test(row.to_jid)||row.message!=='LAND VIEW WhatsApp — Phase 4 test message. This is a one-time delivery and inbox acknowledgement test. No action is required.')throw Error('No valid one-time test approval')
  const send=rawSocketSends.get(socket)
  if(!send||consumedTestApprovals.has(row.approvalId))throw Error('Test approval unavailable or already consumed')
  consumedTestApprovals.add(row.approvalId)
  return send(row.to_jid,{text:row.message})
}
