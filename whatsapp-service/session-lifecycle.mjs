import { randomUUID } from 'node:crypto'
export const QR_DISPLAY_MS = 25_000
export const QR_WATCHDOG_MS = 70_000
export function visibleQr(state, now = Date.now()) {
  if (state.resetPromise || state.connection !== 'pairing' || !state.qrDataUrl || !(state.qrExpiresAt > now)) return { qrAvailable:false, qrDataUrl:null, qrExpiresAt:null }
  return { qrAvailable:true, qrDataUrl:state.qrDataUrl, qrExpiresAt:new Date(state.qrExpiresAt).toISOString() }
}
export function invalidateQr(state) {
  state.qrVersion += 1
  state.qrDataUrl = ''
  state.qrExpiresAt = 0
}
export function drainRetiredAuth(state) {
  const previous = state.authDrain || Promise.resolve()
  const stop = state.stopAuthWrites
  state.stopAuthWrites = null
  const next = stop?.()
  state.authDrain = Promise.all([previous,next]).then(()=>undefined)
  // No unhandled rejection between close and the next reconnect. Keep the
  // original rejection so reconnect cannot silently overwrite failed state.
  state.authDrain.catch(()=>{})
  return state.authDrain
}
export function resetAlreadyAccepted(state, requestId, now=Date.now()) {
  return Boolean(state.resetPromise || (requestId && requestId===state.resetRequestId && now-state.resetStartedAt<10*60_000))
}
export function resetProgress(state) {
  return { resetRequestId:state.resetRequestId||null, resetStartedAt:state.resetStartedAt?new Date(state.resetStartedAt).toISOString():null,
    resetFinishedAt:state.resetFinishedAt?new Date(state.resetFinishedAt).toISOString():null, resetStage:state.resetStage||null }
}

// A status read never opens a socket. Confirmations belong to one actor and socket.
const challenges = new WeakMap()
export function manageDevice(session, input, shared = false, now = Date.now()) {
  const {employeeId, command, actor, confirmation, ticket} = input
  if (!/^EMP-\d{4,8}$/.test(employeeId) || (employeeId === 'EMP-0002') !== shared ||
      (!shared && session.employeeId !== employeeId) || !actor) throw Error('Invalid account')
  const state = session.state
  const before = session.status()
  if (command === 'inspect') {
    challenges.set(session, {ticket:randomUUID(), actor, expires:now+120000, socket:state.sock,
      connection:before.connection, reset:before.resetStartedAt})
  } else if (command === 'reset' || command === 'change') {
    const challenge = challenges.get(session)
    if (!challenge || challenge.actor !== actor || challenge.ticket !== ticket || confirmation !== employeeId ||
        challenge.expires <= now || challenge.socket !== state.sock || challenge.connection !== before.connection ||
        challenge.reset !== before.resetStartedAt || state.resetPromise || before.connection === 'lease_waiting' ||
        (before.connection === 'open' && !before.ownershipActive) ||
        (command === 'change' && before.connection !== 'open')) throw Error('Review the account again')
    challenges.delete(session)
    void session.reset(ticket)
  } else if (command === 'connect' || command === 'reconnect') {
    if (!['open','pairing','resetting','connecting','lease_waiting','logged_out','reset_failed'].includes(before.connection)) {
      void session.connect(command === 'reconnect').catch(()=>{})
    }
  } else if (command !== 'poll' && command !== 'watch') throw Error('Unknown command')
  const current = session.status()
  const qr = ['connect','poll','change','reset'].includes(command) &&
    current.ownershipActive && current.qrAvailable && current.connection === 'pairing'
  return {ok:true, employeeId, shared, connection:current.connection, phoneNumber:current.phoneNumber,
    ownershipActive:current.ownershipActive, sendingPaused:current.sendingPaused,
    retryAfterMs:current.retryAfterMs, resetStage:current.resetStage,
    ticket:command==='inspect'?challenges.get(session).ticket:undefined,
    qrDataUrl:qr?current.qrDataUrl:null, qrExpiresAt:qr?current.qrExpiresAt:null}
}

// Reuse the session's fenced credential loader. Missing credentials must never start pairing.
export async function restoreForMonitor(session){
  const s=session.state
  if(!s.sock&&!s.connectingPromise&&!s.resetPromise&&!s.reconnectTimer&&!(s.backoffUntil>Date.now())&&
      ['idle','error','disconnected'].includes(s.connection)){
    await session.connect(true)
  }
  return session.status()
}
