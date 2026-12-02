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
