import { deliveryLoop } from './d1-delivery.mjs'
import { createSessionOwnership, sessionControl } from './session-ownership.mjs'
import { manageDevice, QR_DISPLAY_MS, QR_WATCHDOG_MS, visibleQr, invalidateQr, drainRetiredAuth, resetAlreadyAccepted, resetProgress } from './session-lifecycle.mjs'
import { sendingPaused, maintenanceMessage, guardOutgoingSocket } from './delivery-maintenance.mjs'
import { deliverEngineerVisit, sendCaptionedPhotos, sendDirectGroupPayload, stableWhatsAppMessageId, verifiedEmployeeGroupSender } from './group-delivery.mjs'
import express from 'express'
import QRCode from 'qrcode'
import P from 'pino'
import makeWASocket, {
  BufferJSON,
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
  proto,
} from '@whiskeysockets/baileys'

const PORT = Number(process.env.PORT || 10000)
const ADMIN_EMPLOYEE_ID = String(process.env.WHATSAPP_ADMIN_EMPLOYEE_ID || 'EMP-0002').trim().toUpperCase()
const SITE_SESSION_ID = String(process.env.WHATSAPP_SESSION_ID || 'land-view-site-visits').trim()
const STORE_URL = String(process.env.BOT_STORE_URL || 'https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-bot-store').trim()
const CLIENT_FINANCE_URL = String(process.env.BOT_CLIENT_FINANCE_URL || 'https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-client-finance').trim()
const BOT_TOKEN = String(process.env.BOT_API_TOKEN || '').trim()
const DEFAULT_INVITE = String(process.env.WHATSAPP_GROUP_INVITE_CODE || 'IyK3AgVZUwB4g3XJ0qokmT').trim()
const CLIENT_PORTAL_URL = String(process.env.LAND_VIEW_CLIENT_PORTAL_URL || 'https://app.landview.com.bd/client').trim()
const logger = P({ level: process.env.LOG_LEVEL || 'info' })
// Protocol debug logs can include Signal key material. Application events still use logger.
const protocolLogger = logger.child({ component: 'baileys' })
protocolLogger.level = 'warn'

if (!BOT_TOKEN) throw new Error('BOT_API_TOKEN is required.')

async function store(action, input = {}) {
  const response = await fetch(STORE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-land-view-bot-token': BOT_TOKEN,
    },
    body: JSON.stringify({ action, ...input }),
    signal: AbortSignal.timeout(45000),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) {
    throw new Error(String(json?.error || `Bot store returned HTTP ${response.status}.`))
  }
  return json.data
}

async function financeStore(action, input = {}) {
  const response = await fetch(CLIENT_FINANCE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-land-view-bot-token': BOT_TOKEN,
    },
    body: JSON.stringify({ action, ...input }),
    signal: AbortSignal.timeout(30000),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) {
    throw new Error(String(json?.error || `Client finance service returned HTTP ${response.status}.`))
  }
  return json.data
}

function serialize(value) {
  return JSON.parse(JSON.stringify(value, BufferJSON.replacer))
}
function deserialize(value) {
  if (value === null || value === undefined) return null
  return JSON.parse(JSON.stringify(value), BufferJSON.reviver)
}

async function useSupabaseAuthState(sessionId, fencedStore) {
  // Serialize Baileys credential and Signal-key persistence per WhatsApp session.
  let persistenceQueue = Promise.resolve()
  let acceptingWrites = true
  function persist(operation) {
    if (!acceptingWrites) return Promise.resolve()
    const pending = persistenceQueue.then(operation)
    persistenceQueue = pending.catch(() => {})
    return pending
  }
  const batchAuth = process.env.WHATSAPP_BATCH_AUTH_ENABLED === 'true'
  async function readData(keyId) {
    await persistenceQueue
    const row = await fencedStore('authGet', { keyId })
    return deserialize(row?.value)
  }
  async function readMany(keyIds) {
    await persistenceQueue
    const values = new Map()
    for (let i = 0; i < keyIds.length; i += 50) {
      const keys = keyIds.slice(i, i + 50)
      const row = await fencedStore('authGetMany', { keyIds: keys })
      if (!Array.isArray(row?.items) || row.items.length !== keys.length ||
          row.items.some((item, index) => item?.keyId !== keys[index] || !Object.hasOwn(item, 'value'))) {
        throw new Error('Incomplete credential batch response')
      }
      for (const item of row.items) values.set(item.keyId, deserialize(item.value))
    }
    return values
  }
  async function writeData(keyId, value) {
    const snapshot = serialize(value)
    return persist(() => fencedStore('authSet', { keyId, value: snapshot }))
  }
  async function writeMany(items) {
    if (!items.length) return
    const snapshot = items.map(({ keyId, value }) => ({ keyId, value: serialize(value) }))
    return persist(() => fencedStore('authSetMany', { items: snapshot }))
  }
  async function removeData(keyId) {
    return persist(() => fencedStore('authDelete', { keyId }))
  }

  const creds = (await readData('creds')) || initAuthCreds()
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {}
          const values = batchAuth ? await readMany(ids.map(id => `${type}-${id}`)) : null
          await Promise.all(ids.map(async (id) => {
            let value = values ? values.get(`${type}-${id}`) : await readData(`${type}-${id}`)
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value)
            }
            data[id] = value
          }))
          return data
        },
        set: async (data) => {
          const writes = []
          const deletes = []
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category] || {})) {
              const value = data[category][id]
              const keyId = `${category}-${id}`
              if (value) writes.push({ keyId, value })
              else deletes.push(keyId)
            }
          }
          if (writes.length) await writeMany(writes)
          if (deletes.length) {
            if (batchAuth) {
              for (let i = 0; i < deletes.length; i += 50) {
                const keyIds = deletes.slice(i, i + 50)
                await persist(() => fencedStore('authDeleteMany', { keyIds }))
              }
            } else {
              for (let i = 0; i < deletes.length; i += 25) {
                await Promise.all(deletes.slice(i, i + 25).map(removeData))
              }
            }
          }
        },
      },
    },
    saveCreds: () => writeData('creds', creds),
    stopWrites: () => { acceptingWrites = false; return persistenceQueue },
  }
}

function disconnectCode(error) {
  return Number(error?.output?.statusCode || error?.statusCode || error?.data?.statusCode || 0)
}

let pairingVersion = null
let pairingVersionUntil = 0
let pairingVersionRequest = null
async function resolvePairingVersion() {
  if (pairingVersion && pairingVersionUntil > Date.now()) return pairingVersion
  if (pairingVersionRequest) return pairingVersionRequest
  pairingVersionRequest = (async () => {
    const result = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) }).catch(() => null)
    if (!result?.isLatest || !Array.isArray(result.version) || result.version.length !== 3 || !result.version.every(Number.isSafeInteger)) {
      // Last protocol version verified by a successful live pairing on 2026-12-01.
      pairingVersion = pairingVersion || [2, 3000, 1056715197]
      pairingVersionUntil = Date.now() + 5 * 60_000
      logger.warn({ version: pairingVersion.join('.') }, 'WhatsApp version lookup unavailable; using last known working version')
      return pairingVersion
    }
    pairingVersion = result.version
    pairingVersionUntil = Date.now() + 15 * 60_000
    logger.info({ version: pairingVersion.join('.') }, 'Resolved Admin WhatsApp Web pairing version')
    return pairingVersion
  })().finally(() => { pairingVersionRequest = null })
  return pairingVersionRequest
}

function createManagedSession({ sessionId, label, onOpen, onMessages }) {
  const state = {
    sock: null,
    connection: 'starting',
    qrDataUrl: '',
    lastError: '',
    reconnectTimer: null,
    connectingPromise: null,
    resetPromise: null,
    stopAuthWrites: null,
    pairingWatchdog: null,
    qrVersion: 0,
    qrExpiresAt: 0,
    authDrain: Promise.resolve(),
    resetRequestId: '',
    resetStartedAt: 0,
    resetFinishedAt: 0,
    resetStage: '',
    openedAt: 0,
    reconnectAttempts: 0,
    backoffUntil: 0,
  }

  let stopping = false
  const ownership = createSessionOwnership({token:BOT_TOKEN,sessionId,connection:()=>state.connection,onLost:()=>{
    const retired=state.sock
    state.sock=null
    invalidateQr(state)
    clearTimeout(state.pairingWatchdog)
    state.pairingWatchdog=null
    state.connection='lease_waiting'
    state.lastError='Session ownership unavailable. Saved pairing is preserved; waiting before reconnecting.'
    void drainRetiredAuth(state)
    try{retired?.end(undefined)}catch{}
    if(!stopping)scheduleReconnect(15000)
  }})
  async function stopSession(){
    stopping=true
    clearTimeout(state.reconnectTimer);clearTimeout(state.pairingWatchdog)
    const retired=state.sock
    state.sock=null;invalidateQr(state)
    try{retired?.end(undefined)}catch{}
    await state.connectingPromise?.catch(()=>{})
    await state.resetPromise?.catch(()=>{})
    await drainRetiredAuth(state).catch(()=>{})
    await ownership.release()
  }
  function status() {
    return {
      ok: true,
      label,
      sessionId,
      connection: state.resetPromise ? 'resetting' : state.connection,
      paired: !state.resetPromise && state.connection === 'open',
      ...visibleQr(state),
      ...resetProgress(state),
      ownershipActive: ownership.owned(),
      sendingPaused: sendingPaused(),
      phoneNumber: phoneFromPnJid(state.sock?.user?.id) || null,
      lastError: state.lastError || null,
      retryAfterMs: Math.max(0, state.backoffUntil - Date.now()),
    }
  }

  function scheduleReconnect(delay = 5000) {
    if (stopping) return
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer)
    state.backoffUntil = Date.now() + delay
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null
      state.backoffUntil = 0
      if (!state.sock) connect().catch((error) => {
        logger.error({ sessionId, err: String(error?.message || error) }, `${label} reconnect failed`)
      })
    }, delay)
    state.reconnectTimer.unref?.()
  }

  async function connect() {
    if (stopping || state.resetPromise || ['reset_failed','logged_out'].includes(state.connection)) return
    if (state.backoffUntil > Date.now()) return
    if (state.sock && ['connecting', 'pairing', 'open'].includes(state.connection)) return
    if (state.connectingPromise) return state.connectingPromise
    state.connectingPromise = (async () => {
      state.connection = 'connecting'
      state.lastError = ''
      await state.authDrain
      if (stopping || state.resetPromise) return
      const acquired=await ownership.acquire()
      if(!acquired?.owned){state.connection='lease_waiting';state.lastError='Another service process owns this linked device. Waiting safely.';scheduleReconnect(Math.max(3000,Math.min(75000,Number(acquired?.retryAfterMs)||15000)));return}
      if(stopping || state.resetPromise)return
      const { state: authState, saveCreds, stopWrites } = await useSupabaseAuthState(sessionId, ownership.boundStore())
      if (stopping || state.resetPromise || !ownership.owned()) { await stopWrites(); return }
      state.stopAuthWrites = stopWrites
      const awaitingPairing = !authState.creds.registered
      const protocolVersion = awaitingPairing || state.reconnectAttempts > 0 ? await resolvePairingVersion() : undefined
      if (stopping || state.resetPromise || !ownership.owned()) { await drainRetiredAuth(state); return }
      const wa = makeWASocket({
        ...(protocolVersion ? { version: protocolVersion } : {}),
        auth: {
          creds: authState.creds,
          keys: makeCacheableSignalKeyStore(authState.keys, protocolLogger),
        },
        logger: protocolLogger,
        browser: Browsers.ubuntu(label),
        markOnlineOnConnect: false,
        syncFullHistory: false,
      })
      guardOutgoingSocket(wa)
      state.sock = wa
      function armPairingWatchdog(delay = QR_WATCHDOG_MS) {
        clearTimeout(state.pairingWatchdog)
        state.pairingWatchdog = setTimeout(() => {
          if (state.sock !== wa || state.resetPromise || !['connecting','pairing'].includes(state.connection)) return
          state.sock = null
          invalidateQr(state)
          state.connection = 'disconnected'
          state.lastError = 'WhatsApp connection or QR stalled. Retrying without deleting saved pairing.'
          void drainRetiredAuth(state)
          try { wa.end(undefined) } catch {}
          logger.warn({ sessionId }, 'Admin WhatsApp QR generation timed out')
          scheduleReconnect(10000)
        }, delay)
        state.pairingWatchdog.unref?.()
      }
      // Also protect a registered socket that stalls before connection.open.
      armPairingWatchdog(awaitingPairing ? 45000 : QR_WATCHDOG_MS)

      wa.ev.on('creds.update', () => {
        if (state.sock !== wa) return
        saveCreds().catch((error) => {
          state.lastError = String(error?.message || error)
          logger.error({ sessionId, err: state.lastError }, `${label} credential save failed`)
        })
      })

      if (onMessages) {
        wa.ev.on('messages.upsert', (event) => {
          if (state.sock !== wa) return
          Promise.resolve(onMessages(event, wa)).catch((error) => {
            state.lastError = String(error?.message || error)
            logger.error({ sessionId, err: state.lastError }, `${label} inbound message handler failed`)
          })
        })
      }

      wa.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        // Ignore late events from sockets replaced during reconnect or reset.
        if (state.sock !== wa) return
        if (qr) {
          invalidateQr(state)
          const version = state.qrVersion
          const generatedAt = Date.now()
          armPairingWatchdog()
          state.connection = 'pairing'
          const qrDataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 360 }).catch(() => '')
          if (state.sock !== wa || state.qrVersion !== version || state.connection !== 'pairing') return
          state.qrDataUrl = qrDataUrl
          state.qrExpiresAt = qrDataUrl ? generatedAt + QR_DISPLAY_MS : 0
          if (qrDataUrl) {
            state.lastError = ''
            logger.info({ sessionId }, `${label} pairing QR is available`)
          } else {
            state.connection = 'connecting'
            state.lastError = 'Could not render pairing QR. Retrying.'
          }
        }

        if (connection === 'open') {
          clearTimeout(state.pairingWatchdog)
          state.pairingWatchdog = null
          invalidateQr(state)
          if (state.reconnectTimer) clearTimeout(state.reconnectTimer)
          state.reconnectTimer = null
          state.connection = 'open'
          void ownership.heartbeat()
          state.reconnectAttempts = 0
          state.backoffUntil = 0
          state.openedAt = Date.now()
          state.qrDataUrl = ''
          state.lastError = ''
          try {
            await saveCreds()
          } catch (error) {
            state.lastError = String(error?.message || error)
            logger.error({ sessionId, err: state.lastError }, `${label} credential save on open failed`)
          }
          if (state.sock !== wa) return
          logger.info({ sessionId }, `${label} connected`)
          await Promise.resolve(onOpen?.(wa)).catch((error) => {
            state.lastError = String(error?.message || error)
            logger.error({ sessionId, err: state.lastError }, `${label} open hook failed`)
          })
        }

        if (connection === 'close') {
          clearTimeout(state.pairingWatchdog)
          state.pairingWatchdog = null
          invalidateQr(state)
          state.sock = null
          void drainRetiredAuth(state)
          const code = disconnectCode(lastDisconnect?.error)
          logger.info({ sessionId, code, protocolVersion: protocolVersion?.join('.') || 'bundled' }, 'Admin WhatsApp socket closed')
          state.lastError = String(lastDisconnect?.error?.message || `Disconnected (${code || 'unknown'})`)
          state.qrDataUrl = ''
          if (code === DisconnectReason.loggedOut) {
            state.connection = 'logged_out'
            state.backoffUntil = 0
            logger.warn({ sessionId }, `${label} was logged out`)
          } else {
            state.reconnectAttempts += 1
            const conflict = code === 440 // WhatsApp connectionReplaced
            const versionRejected = code === 405
            if (versionRejected) {
              pairingVersionUntil = 0
              state.lastError = 'WhatsApp rejected the client connection (405). Updating connection version and retrying with a delay.'
            }
            const delay = conflict || versionRejected
              ? Math.min(180000, 30000 * 2 ** Math.min(3, state.reconnectAttempts - 1))
              : code === DisconnectReason.restartRequired ? 1000 : code === 429 ? 60000 : 5000
            state.connection = conflict ? 'conflict_backoff' : 'disconnected'
            if (conflict) logger.warn({ sessionId, delayMs: delay }, 'WhatsApp session conflict; backing off without resetting saved credentials')
            scheduleReconnect(delay)
          }
        }
      })
    })()

    try {
      await state.connectingPromise
    } catch (error) {
      if (!state.sock && state.connection !== 'logged_out') {
        state.connection = 'error'
        state.lastError = String(error?.message || error)
        scheduleReconnect(10000)
      }
      throw error
    } finally {
      state.connectingPromise = null
    }
  }

  function reset(requestId = '') {
    if (stopping) return Promise.resolve()
    if (state.resetPromise) return state.resetPromise
    if (resetAlreadyAccepted(state, requestId)) return Promise.resolve()
    state.resetRequestId = requestId
    state.resetStartedAt = Date.now()
    state.resetFinishedAt = 0
    state.resetStage = 'stopping_connection'
    state.connection = 'resetting'
    invalidateQr(state)
    state.lastError = ''
    const operation = (async () => {
      await state.connectingPromise?.catch(() => {})
      if (state.reconnectTimer) clearTimeout(state.reconnectTimer)
      state.reconnectTimer = null
      clearTimeout(state.pairingWatchdog)
      state.pairingWatchdog = null
      state.qrVersion += 1
      const previousSocket = state.sock
      state.sock = null
      state.connection = 'resetting'
      state.qrDataUrl = ''
      state.reconnectAttempts = 0
      state.backoffUntil = 0
      const drained = drainRetiredAuth(state)
      if (previousSocket) {
        let timer
        try {
          await Promise.race([
            previousSocket.logout(),
            new Promise(resolve => { timer = setTimeout(resolve, 3000) }),
          ])
        } catch {} finally {
          clearTimeout(timer)
          try { previousSocket.end(undefined) } catch {}
        }
      }
      state.resetStage = 'clearing_saved_pairing'
      await drained
      if(stopping)throw Error('Service stopping; reset not completed')
      const acquired=await ownership.acquire()
      if(!acquired?.owned)throw Error('Another service process owns this session. Check connection and retry later.')
      await ownership.boundStore()('authReset', {})
      state.authDrain = Promise.resolve()
      logger.info({ sessionId }, 'Admin WhatsApp pairing reset completed')
    })()
    state.resetPromise = operation.then(() => {
      state.resetFinishedAt = Date.now()
      state.resetStage = 'completed'
      state.resetPromise = null
      state.connection = 'starting'
      scheduleReconnect(0)
    }, error => {
      state.resetFinishedAt = Date.now()
      state.resetStage = 'failed'
      state.resetPromise = null
      state.connection = 'reset_failed'
      state.lastError = String(error?.message || error)
      logger.error({ sessionId, err: state.lastError }, 'Admin WhatsApp reset failed')
    })
    return state.resetPromise
  }

  return { state, status, connect, reset, scheduleReconnect, stopSession }
}

let cachedGroup = { target: '', jid: '' }
let siteDrainTimer = null
let clientDrainTimer = null

function inviteCodeFrom(value) {
  const raw = String(value || '').trim()
  const match = raw.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i)
  return (match?.[1] || raw).slice(0, 200)
}

function normalizedGroupName(value) {
  return String(value || '').trim().replace(/^name\s*:/i, '').trim().replace(/\s+/g, ' ')
}

async function listSiteGroups() {
  const sock = siteSession.state.sock
  if (!sock || siteSession.state.connection !== 'open') throw new Error('Site Visit WhatsApp is not connected.')
  const groups = await sock.groupFetchAllParticipating()
  return Object.entries(groups || {}).map(([jid, group]) => ({
    jid: String(jid),
    name: String(group?.subject || '').trim(),
    participantCount: Array.isArray(group?.participants) ? group.participants.length : null,
  })).filter((group) => group.jid && group.name).sort((a, b) => a.name.localeCompare(b.name))
}

async function ensureGroup(targetValue) {
  const sock = siteSession.state.sock
  if (!sock || siteSession.state.connection !== 'open') throw new Error('Site Visit WhatsApp is not connected.')

  const rawTarget = String(targetValue || DEFAULT_INVITE).trim()
  if (!rawTarget) throw new Error('WhatsApp group destination is missing.')

  if (/^name\s*:/i.test(rawTarget)) {
    const groupName = normalizedGroupName(rawTarget)
    if (!groupName) throw new Error('WhatsApp group name is missing.')
    const targetKey = `name:${groupName.toLocaleLowerCase()}`
    if (cachedGroup.target === targetKey && cachedGroup.jid) return cachedGroup.jid

    const groups = await listSiteGroups()
    const matches = groups.filter((group) => group.name.toLocaleLowerCase() === groupName.toLocaleLowerCase())
    if (!matches.length) throw new Error(`WhatsApp group “${groupName}” is not available to the connected LAND VIEW account.`)
    if (matches.length > 1) throw new Error(`More than one WhatsApp group is named “${groupName}”. Rename one group or use an invite link.`)

    cachedGroup = { target: targetKey, jid: matches[0].jid }
    return matches[0].jid
  }

  const inviteCode = inviteCodeFrom(rawTarget)
  if (!inviteCode) throw new Error('WhatsApp group invite code is missing.')
  const targetKey = `invite:${inviteCode}`
  if (cachedGroup.target === targetKey && cachedGroup.jid) return cachedGroup.jid

  const info = await sock.groupGetInviteInfo(inviteCode)
  let groupJid = String(info?.id || '')
  if (!groupJid) throw new Error('Could not resolve the WhatsApp group invite.')

  const groups = await sock.groupFetchAllParticipating().catch(() => ({}))
  if (!groups?.[groupJid]) {
    const joined = await sock.groupAcceptInvite(inviteCode)
    if (joined) groupJid = String(joined)
  }
  cachedGroup = { target: targetKey, jid: groupJid }
  return groupJid
}

async function processSiteOutboxOnce() {
  if (sendingPaused()) return false
  if (!siteSession.state.sock || siteSession.state.connection !== 'open') return false
  const row = await store('outboxNext')
  if (!row?.id) return false
  // This queue uses the business socket. Only unrelated, explicitly typed jobs belong here.
  const claim={id:row.id,attemptCount:row.attempt_count}
  let deliveryStarted=false
  const key = String(row.dedupe_key || '')
  if (/^site-visit(?:-fallback)?:/.test(key) || ((row.event_key || 'site.visit') === 'site.visit' && !key.startsWith('project-stage:'))) {
    await store('outboxSuppress', { ...claim, error: 'Use the visiting employee’s verified WhatsApp for this visit.' })
    return true
  }
  try {
    const policy=await store('outboxPreflight',{...claim,employeeId:ADMIN_EMPLOYEE_ID})
    if(!policy?.ok){await store(policy?.retry?'outboxRetry':'outboxSuppress',{...claim,error:policy?.reason||'Group policy denied'});return true}
    const expectedPhone=canonicalInternationalPhone(policy.expectedPhone)
    const send=verifiedEmployeeGroupSender(siteSession.state,expectedPhone)
    const jid = await ensureGroup(row.group_invite_code)
    const finalPolicy=await store('outboxPreflight',{...claim,employeeId:ADMIN_EMPLOYEE_ID})
    if(!finalPolicy?.ok||canonicalInternationalPhone(finalPolicy.expectedPhone)!==expectedPhone){await store(finalPolicy?.retry?'outboxRetry':'outboxSuppress',{...claim,error:finalPolicy?.reason||'Group policy changed'});return true}
    const messageIdHint=await stableWhatsAppMessageId('site-outbox:'+String(row.dedupe_key||row.id))
    deliveryStarted=true
    const sent=await send(jid,{text:String(row.message||'').slice(0,4000)},messageIdHint?{messageId:messageIdHint}:undefined)
    const messageId=String(sent?.key?.id||'')
    if(!messageId)throw Error('Missing provider group acknowledgement')
    await store('outboxSent', { ...claim, messageId })
    logger.info({ outboxId: row.id, messageId }, 'Site Visit WhatsApp message sent')
  } catch (error) {
    const reason = String(error?.message || error).slice(0, 1000)
    await store(deliveryStarted?'outboxReview':'outboxRetry', { ...claim, error: reason }).catch(() => null)
    siteSession.state.lastError = reason
    logger.error({ outboxId: row.id, err: reason }, 'Site Visit WhatsApp send failed')
  }
  return true
}

let siteDrainRunning=false
let siteDrainWakePending=false
async function drainSiteOutbox() {
  if (sendingPaused()||siteDrainRunning||!siteSession.state.sock || siteSession.state.connection !== 'open') return
  siteDrainRunning=true
  try{for(let i=0;i<20;i+=1){if(!await processSiteOutboxOnce())break}}finally{
    siteDrainRunning=false
    if(siteDrainWakePending){siteDrainWakePending=false;scheduleSiteDrain(0)}
  }
}

function scheduleSiteDrain(delay = 0, fallback = false) {
  if (process.env.LANDVIEW_WHATSAPP_D1_KEY) return pollD1()
  if (sendingPaused()) return
  if (siteDrainRunning) { if (!fallback) siteDrainWakePending=true; return }
  if (siteDrainTimer) { if (fallback) return; clearTimeout(siteDrainTimer) }
  siteDrainTimer = setTimeout(async () => {
    siteDrainTimer = null
    try { await drainSiteOutbox() }
    catch (error) {
      siteSession.state.lastError = String(error?.message || error)
      logger.error({ err: siteSession.state.lastError }, 'Site Visit outbox drain failed')
    }
  }, delay)
}

function unwrapMessage(message) {
  let current = message || {}
  for (let i = 0; i < 4; i += 1) {
    if (current.ephemeralMessage?.message) current = current.ephemeralMessage.message
    else if (current.viewOnceMessage?.message) current = current.viewOnceMessage.message
    else if (current.viewOnceMessageV2?.message) current = current.viewOnceMessageV2.message
    else break
  }
  return current
}

function messageBody(message) {
  const m = unwrapMessage(message)
  return String(
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    ''
  ).trim().slice(0, 4000)
}

function messageType(message) {
  const m = unwrapMessage(message)
  if (m.conversation || m.extendedTextMessage) return 'text'
  if (m.imageMessage) return 'image'
  if (m.videoMessage) return 'video'
  if (m.documentMessage) return 'document'
  if (m.audioMessage) return 'audio'
  if (m.stickerMessage) return 'sticker'
  if (m.locationMessage || m.liveLocationMessage) return 'location'
  if (m.contactMessage || m.contactsArrayMessage) return 'contact'
  return 'other'
}

function bareUserJid(value) {
  return String(value || '').trim().replace(/:\d+@/, '@')
}

function phoneFromPnJid(value) {
  const jid = bareUserJid(value)
  return jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0].replace(/\D/g, '') : ''
}

function canonicalInternationalPhone(value) {
  const raw = String(value || '').trim()
  let digits = raw.replace(/\D/g, '')
  if (!digits) return ''

  // Bangladesh numbers remain convenient: 01XXXXXXXXX and 1XXXXXXXXX are accepted.
  if (/^01\d{9}$/.test(digits)) digits = `88${digits}`
  else if (/^1\d{9}$/.test(digits)) digits = `880${digits}`
  else if (digits.startsWith('00')) digits = digits.slice(2)

  // E.164 permits up to 15 digits. International local-only numbers beginning with 0
  // are intentionally rejected; foreign clients should include their country code.
  if (!/^[1-9]\d{7,14}$/.test(digits)) return ''
  return digits
}

async function resolveIncomingAddress(message, sock) {
  const direct = bareUserJid(message?.key?.remoteJid)
  const altCandidates = [
    message?.key?.remoteJidAlt,
    message?.key?.participantAlt,
  ].map(bareUserJid).filter(Boolean)

  if (direct.endsWith('@s.whatsapp.net')) {
    return { jid: direct, phoneNumber: phoneFromPnJid(direct), mapped: true }
  }

  if (direct.endsWith('@lid')) {
    const altPn = altCandidates.find((jid) => jid.endsWith('@s.whatsapp.net'))
    if (altPn) return { jid: direct, phoneNumber: phoneFromPnJid(altPn), mapped: true }

    try {
      const mappedPn = bareUserJid(await sock?.signalRepository?.lidMapping?.getPNForLID?.(direct))
      if (mappedPn.endsWith('@s.whatsapp.net')) {
        return { jid: direct, phoneNumber: phoneFromPnJid(mappedPn), mapped: true }
      }
    } catch (error) {
      logger.warn({ jidType: 'lid', err: String(error?.message || error).slice(0, 300) }, 'Could not resolve inbound WhatsApp LID')
    }
  }

  return { jid: direct, phoneNumber: 'unknown', mapped: false }
}

function projectStatusText(project) {
  if (!project) return ''
  const lines = [
    `🏗️ *${project.projectCode || 'LAND VIEW Project'}${project.projectName ? ` — ${project.projectName}` : ''}*`,
  ]
  if (project.designStage) lines.push(`• Design Stage: ${project.designStage}`)
  if (project.approvalStage) lines.push(`• Approval Stage: ${project.approvalStage}`)
  if (project.supervisionStage) lines.push(`• Supervision/Construction: ${project.supervisionStage}`)
  if (project.location) lines.push(`• Location: ${project.location}`)
  if (lines.length === 1) lines.push('Project status is available in the LAND VIEW client portal.')
  return lines.join('\n')
}

function latestVisitText(project, visit) {
  if (!project) return 'Please verify/select your LAND VIEW File ID first.'
  if (!visit) return `No Site Visit has been recorded yet for ${project.projectCode}.`
  const lines = [
    `📍 *Latest Site Visit — ${project.projectCode}*`,
    `Date: ${visit.visit_date || '—'}`,
  ]
  const purpose = visit.visit_purpose || visit.purpose
  if (purpose) lines.push(`Purpose: ${purpose}`)
  if (visit.observations) lines.push(`Observation: ${String(visit.observations).slice(0, 800)}`)
  if (visit.action_required) lines.push(`Action Required: ${String(visit.action_required).slice(0, 800)}`)
  if (visit.visited_by) lines.push(`Visited By: ${visit.visited_by}`)
  return lines.join('\n')
}

// client-finance-menu-v1
function bdt(value) {
  const amount = Number(value || 0)
  const safe = Number.isFinite(amount) ? amount : 0
  return `BDT ${new Intl.NumberFormat('en-BD', { maximumFractionDigits: 0 }).format(safe)}`
}

function financeCode(bundle) {
  return bundle?.project?.projectCode || 'LAND VIEW Project'
}

async function financeReply(conversationId, formatter) {
  try {
    const bundle = await financeStore('billingBundle', { conversationId })
    return formatter(bundle)
  } catch (error) {
    logger.error({ err: String(error?.message || error).slice(0, 500) }, 'Client finance lookup failed')
    return 'Billing information is temporarily unavailable. Please try again shortly or choose *8* to talk to LAND VIEW.'
  }
}

function billingSummaryText(bundle) {
  const t = bundle?.totals || {}
  const lines = [
    `💳 *Billing Summary — ${financeCode(bundle)}*`,
    `Total Bill: *${bdt(t.billed)}*`,
    `Paid: *${bdt(t.paid)}*`,
    `Due: *${bdt(t.due)}*`,
  ]
  if (Number(t.discount || 0) > 0) lines.push(`Discount: ${bdt(t.discount)}`)
  if (Number(t.writtenOff || 0) > 0) lines.push(`Adjusted / Written Off: ${bdt(t.writtenOff)}`)
  lines.push('', Number(t.due || 0) <= 0.009 ? '✅ No outstanding balance.' : 'Reply *4* for the bill breakdown or *5* for payment history.', '', 'Reply *menu* for all options.')
  return lines.join('\n')
}

function billBreakdownText(bundle) {
  const lines = [`🧾 *Bill Breakdown — ${financeCode(bundle)}*`]
  const order = ['Engineering Bill', 'Supervision Bill', 'Other Services Bill']
  for (const category of order) {
    const row = bundle?.categories?.[category]
    if (!row || (!Number(row.billed || 0) && !Number(row.paid || 0) && !Number(row.due || 0))) continue
    lines.push('', `*${category}*`, `Bill: ${bdt(row.billed)} · Paid: ${bdt(row.paid)} · Due: *${bdt(row.due)}*`)
  }
  const bills = Array.isArray(bundle?.bills) ? bundle.bills.slice(0, 10) : []
  if (bills.length) {
    lines.push('', '*Bill Items*')
    for (const bill of bills) {
      const discount = Number(bill.discount || 0) > 0 ? ` (discount ${bdt(bill.discount)})` : ''
      lines.push(`• ${bill.description || bill.category}: ${bdt(bill.amount)}${discount}`)
    }
  } else {
    lines.push('', 'No bill items have been recorded yet.')
  }
  lines.push('', 'Reply *3* for summary · *5* for payments · *menu* for options.')
  return lines.join('\n').slice(0, 3900)
}

function paymentHistoryText(bundle) {
  const payments = Array.isArray(bundle?.payments) ? bundle.payments.slice(0, 10) : []
  const lines = [`💰 *Payment History — ${financeCode(bundle)}*`]
  if (!payments.length) {
    lines.push('', 'No verified client payments have been recorded yet.')
  } else {
    lines.push('')
    for (const p of payments) {
      const method = p.method ? ` · ${p.method}` : ''
      const category = p.category ? ` · ${p.category}` : ''
      lines.push(`• ${p.date || '—'} — *${bdt(p.amount)}*${category}${method}`)
    }
    lines.push('', `Total verified paid: *${bdt(bundle?.totals?.paid)}*`)
  }
  lines.push('', 'Reply *3* for billing summary · *menu* for options.')
  return lines.join('\n').slice(0, 3900)
}

function invoiceReceiptText(bundle) {
  const invoices = Array.isArray(bundle?.invoices) ? bundle.invoices.slice(0, 5) : []
  const receiptPayments = (Array.isArray(bundle?.payments) ? bundle.payments : []).filter((p) => p.receiptUrl).slice(0, 3)
  const lines = [`📄 *Invoice & Receipt — ${financeCode(bundle)}*`]
  if (!invoices.length) {
    lines.push('', 'No generated invoice PDF is currently attached to this project.')
  } else {
    lines.push('')
    for (const inv of invoices) {
      lines.push(`• ${inv.code || 'Invoice'} · ${inv.date || '—'} · ${bdt(inv.amount)}`)
      if (inv.url) lines.push(inv.url)
    }
  }
  if (receiptPayments.length) {
    lines.push('', '*Payment Receipts*')
    for (const p of receiptPayments) {
      lines.push(`• ${p.date || '—'} · ${bdt(p.amount)}`, p.receiptUrl)
    }
  }
  lines.push('', `For full records, choose *7* to open the Client Portal.`, 'Reply *menu* for options.')
  return lines.join('\n').slice(0, 3900)
}

function menuText(context,language='en') {
  if(language==='bn')return ['স্বাগতম *LAND VIEW Architects & Engineers*।',context?.project?.projectCode?'ফাইল: *'+context.project.projectCode+'*':'','নিচের নম্বর লিখে পাঠান:','১. প্রকল্পের অবস্থা','২. সর্বশেষ সাইট ভিজিট','৩. বিল ও বকেয়া','৪. বিলের বিস্তারিত','৫. পেমেন্টের ইতিহাস','৬. ইনভয়েস / রসিদ','৭. ক্লায়েন্ট পোর্টাল ও নথি','৮. আমাদের টিমের সাথে কথা বলুন','মেনু দেখতে *মেনু* লিখুন।'].filter(Boolean).join('\n')
  const name = context?.conversation?.clientName || context?.client?.name || ''
  const code = context?.project?.projectCode || context?.conversation?.projectCode || ''
  return [
    `👋 Welcome${name ? ` ${name}` : ''} to *LAND VIEW Architects & Engineers*.`,
    code ? `File: *${code}*` : '',
    '',
    'Reply with a number:',
    '1️⃣ Project Status',
    '2️⃣ Latest Site Visit',
    '3️⃣ Billing Summary / Due',
    '4️⃣ Bill Breakdown',
    '5️⃣ Payment History',
    '6️⃣ Invoice / Receipt',
    '7️⃣ Client Portal & Documents',
    '8️⃣ Talk to LAND VIEW',
    '',
    'You can also type *menu* anytime.',
  ].filter(Boolean).join('\n')
}

function projectSelectionText(projects) {
  const codes = (projects || []).map((p) => p?.projectCode).filter(Boolean).slice(0, 12)
  if (!codes.length) return 'For security, please reply with your LAND VIEW File ID, for example *LV-157*, from the registered client phone number.'
  return `We found more than one LAND VIEW project for this number. Reply with the File ID you want to use:\n${codes.map((c) => `• ${c}`).join('\n')}`
}

function normalizedCommand(body) {
  return String(body || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

async function queueAutoReply(conversationId, message, inboundId) {
  if (sendingPaused() || !conversationId || !message || !inboundId) return
  const queued=await store('clientQueue', { conversationId, message, source: 'bot-auto', dedupeKey: 'auto:'+conversationId+':'+inboundId })
  if(queued?.id)scheduleClientDrain(50)
}

async function handleClientInbound(event, sock) {
  const eventType = String(event?.type || '')
  for (const message of event?.messages || []) {
    if (!message?.key || message.key.fromMe) continue

    const timestampSeconds = Number(message.messageTimestamp || 0)
    const messageTimeMs = timestampSeconds > 0 ? timestampSeconds * 1000 : 0
    const freshAppend = eventType === 'append' && messageTimeMs > 0 && messageTimeMs >= Math.max(0, Number(clientSession?.state?.openedAt || 0) - 30000)
    if (eventType && eventType !== 'notify' && !freshAppend) continue

    const address = await resolveIncomingAddress(message, sock)
    const jid = address.jid
    if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@broadcast')) continue

    const body = messageBody(message.message)
    const type = messageType(message.message)
    const sentAt = timestampSeconds > 0 ? new Date(timestampSeconds * 1000).toISOString() : new Date().toISOString()

    logger.info({
      eventType: eventType || 'unknown',
      jidType: jid.endsWith('@lid') ? 'lid' : jid.endsWith('@s.whatsapp.net') ? 'pn' : 'other',
      phoneMapped: Boolean(address.mapped),
      messageType: type,
      messageId: String(message.key.id || '').slice(0, 80),
    }, 'Client WhatsApp inbound message received')

    const inbound = await store('clientInbound', {
      jid,
      phoneNumber: address.phoneNumber,
      messageId: String(message.key.id || ''),
      body,
      messageType: type,
      sentAt,
    })
    if (inbound?.duplicate) continue

    const conversationId = inbound?.conversation?.id
    if (!conversationId) continue
    if (inbound?.conversation?.humanHandoff || sendingPaused() || !address.mapped) continue
    if (!message.key.id || !messageTimeMs || Date.now()-messageTimeMs>5*60_000 || messageTimeMs>Date.now()+60_000) continue
    const automation=await sessionControl(BOT_TOKEN,'inbox',{operation:'status'}).catch(()=>null)
    if(automation?.effective!==true)continue
    const reply = (id,body)=>queueAutoReply(id,body,String(message.key.id).slice(0,150))

    if(inbound?.conversation?.autoReplyEnabled===false)continue
    const language=inbound?.conversation?.replyLanguage==='bn'?'bn':inbound?.conversation?.replyLanguage==='en'?'en':/[\u0980-\u09ff]/.test(body)?'bn':'en'
    const normalized=normalizedCommand(body).replace(/[০-৯]/g,c=>String('০১২৩৪৫৬৭৮৯'.indexOf(c)))
    const command=({'মেনু':'menu','সাহায্য':'help','প্রকল্পের অবস্থা':'1','সাইট ভিজিট':'2','বকেয়া':'3','বিল':'3','পেমেন্ট':'5','রসিদ':'6','পোর্টাল':'7','মানুষের সাথে কথা':'8'}[normalized]||normalized)
    const fileIdLike = /(?:^|\b)lv\s*[- ]?\s*\d{1,6}(?:\b|$)/i.test(body) || (/^\d{1,6}$/.test(normalized)&&!(/^[1-8]$/.test(normalized)))

    if (!inbound?.verified) {
      // The Admin Bot can also receive non-client chats. Never auto-reply unless the
      // LAND VIEW client store has matched this number to at least one project.
      const knownProjects = Array.isArray(inbound?.projects) ? inbound.projects : []
      if (knownProjects.length > 0) await reply(conversationId, projectSelectionText(knownProjects))
      continue
    }

    if (!inbound?.project) {
      await reply(conversationId, projectSelectionText(inbound?.projects || []))
      continue
    }

    if (fileIdLike) {
      await reply(conversationId, `✅ File *${inbound.project.projectCode}* verified for this WhatsApp number.\n\n${menuText(inbound,language)}`)
      continue
    }

    if (!body || ['hi', 'hello', 'hey', 'menu', 'help', 'start', 'assalamu alaikum', 'salam', 'আসসালামু আলাইকুম'].includes(command)) {
      await reply(conversationId, menuText(inbound,language))
      continue
    }

    if (command === '1' || command.includes('status') || command.includes('project status')) {
      await reply(conversationId, `${projectStatusText(inbound.project)}\n\nReply *menu* for more options.`)
      continue
    }

    if (command === '2' || command.includes('site visit') || command.includes('visit')) {
      await reply(conversationId, `${latestVisitText(inbound.project, inbound.latestVisit)}\n\nReply *menu* for more options.`)
      continue
    }

    if (command === '3' || command === 'billing' || command === 'bill summary' || command.includes('billing summary') || command.includes('balance') || command.includes('due')) {
      await reply(conversationId, await financeReply(conversationId, billingSummaryText))
      continue
    }

    if (command === '4' || command.includes('bill breakdown') || command.includes('bill details') || command.includes('service bill') || command.includes('charges') || command.includes('fees')) {
      await reply(conversationId, await financeReply(conversationId, billBreakdownText))
      continue
    }

    if (command === '5' || command === 'payment' || command === 'payments' || command.includes('payment history') || command.includes('paid history')) {
      await reply(conversationId, await financeReply(conversationId, paymentHistoryText))
      continue
    }

    if (command === '6' || command.includes('invoice') || command.includes('receipt')) {
      await reply(conversationId, await financeReply(conversationId, invoiceReceiptText))
      continue
    }

    if (command === '7' || command.includes('portal') || command.includes('document')) {
      await reply(conversationId, `🔐 *LAND VIEW Client Portal*\n${CLIENT_PORTAL_URL}\n\nUse your File ID and registered mobile number to view project records and documents.`)
      continue
    }

    if (command === '8' || command.includes('human') || command.includes('engineer') || command.includes('manager') || command.includes('talk') || command.includes('call me')) {
      await store('clientHandoff', { conversationId, enabled: true })
      // Handoff is recorded; do not enqueue a bot reply after taking over.
      continue
    }

    await reply(conversationId, `I can help with your LAND VIEW project.\n\n${menuText(inbound,language)}`)
  }
}

function queuedClientMedia(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 8).map((item) => {
    const mimeType = String(item?.mimeType || 'image/jpeg').trim().toLowerCase()
    const base64 = String(item?.base64 || '').trim().replace(/^data:[^;]+;base64,/i, '')
    const caption = String(item?.caption || '').trim().slice(0, 700)
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) return null
    if (!base64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(base64)) return null
    const image = Buffer.from(base64, 'base64')
    if (!image.length || image.length > 4 * 1024 * 1024) return null
    return { mimeType, image, caption }
  }).filter(Boolean)
}

async function processClientOutboxOnce() {
  if (sendingPaused()) return false
  const sock = clientSession.state.sock
  if (!sock || clientSession.state.connection !== 'open') return false
  const row = await store('clientOutboxNext')
  if (!row?.id) return false
  const claim={id:row.id,attemptCount:row.attempt_count}
  let deliveryStarted=false
  try {
    const preflight=await store('clientOutboxPreflight',claim)
    if(!preflight?.ok){await store(preflight?.retry?'clientOutboxRetry':'clientOutboxSuppress',{...claim,error:preflight?.reason||'Delivery policy denied'});return true}
    if(row.source==='bot-auto'&&String(process.env.WHATSAPP_CLIENT_AUTO_REPLY_ENABLED||'false').trim().toLowerCase()!=='true'){await store('clientOutboxSuppress',{...claim,error:'Hosting auto-reply safeguard disabled'});return true}
    const recipientPhone = phoneFromPnJid(row.to_jid)
    if (recipientPhone) {
      const registration = await sock.onWhatsApp(recipientPhone)
      const registered = Array.isArray(registration) && registration.some((item) => item?.exists)
      if (!registered) {
        await store('clientOutboxSuppress', { ...claim, error: 'Client phone number is not registered on WhatsApp.' })
        logger.warn({ outboxId: row.id }, 'Client WhatsApp delivery rejected: number is not registered')
        return true
      }
    }

    const jid = String(row.to_jid)
    const media = queuedClientMedia(row.media_json)
    if(Array.isArray(row.media_json)&&row.media_json.length!==media.length)throw Error('Invalid or incomplete media; nothing was sent.')
    const finalPolicy=await store('clientOutboxPreflight',claim)
    if(!finalPolicy?.ok){await store(finalPolicy?.retry?'clientOutboxRetry':'clientOutboxSuppress',{...claim,error:finalPolicy?.reason||'Delivery policy denied'});return true}
    if(sendingPaused()) {await store('clientOutboxRetry',{...claim,error:'Maintenance paused'});return true}
    const isSiteVisit = row.source === 'site-visit' || String(row.dedupe_key || '').startsWith('client-site-visit:')
    if (isSiteVisit) {
      if (Array.isArray(row.media_json) && row.media_json.length !== media.length) {
        throw new Error('Site Visit photo data is invalid or incomplete; notification was not sent.')
      }
      deliveryStarted=true
      const sent = await sendCaptionedPhotos(sock.sendMessage.bind(sock), jid, String(row.message || '').slice(0, 4000), media, 'client-site-visit:' + row.id)
      if (!sent.messageIds.length) throw new Error('Site Visit notification returned no message ID.')
      await store('clientOutboxSent', { ...claim, messageId: sent.messageIds[0] })
      logger.info({ outboxId: row.id, messageId: sent.messageIds[0], mediaCount: media.length }, 'Client Site Visit WhatsApp message sent')
      return true
    }
    deliveryStarted=true
    const sentIds = []

    for (const item of media) {
      const sentMedia = await sock.sendMessage(jid, {
        image: item.image,
        mimetype: item.mimeType,
        caption: item.caption || undefined,
      })
      const mediaId = String(sentMedia?.key?.id || '')
      if (mediaId) sentIds.push(mediaId)
    }

    const sentText = await sock.sendMessage(jid, { text: String(row.message || '').slice(0, 4000) })
    const textMessageId = String(sentText?.key?.id || '')
    if (textMessageId) sentIds.push(textMessageId)
    const messageId = textMessageId || sentIds[0] || ''

    if(!messageId)throw Error('Missing provider acknowledgement ID')
    await store('clientOutboxSent', { ...claim, messageId })
    logger.info({ outboxId: row.id, messageId, mediaCount: media.length }, 'Client WhatsApp message sent')
  } catch (error) {
    const reason = String(error?.message || error).slice(0, 1000)
    await store(deliveryStarted?'clientOutboxReview':'clientOutboxRetry', { ...claim, error: reason }).catch(() => null)
    clientSession.state.lastError = reason
    logger.error({ outboxId: row.id, err: reason }, 'Client WhatsApp send failed')
  }
  return true
}

let clientDrainRunning=false
let clientDrainWakePending=false
async function drainClientOutbox() {
  if (sendingPaused() || clientDrainRunning || !clientSession.state.sock || clientSession.state.connection !== 'open') return
  clientDrainRunning=true
  try { for (let i = 0; i < 30; i += 1) { if (!await processClientOutboxOnce()) break } }
  finally {
    clientDrainRunning=false
    if(clientDrainWakePending){clientDrainWakePending=false;scheduleClientDrain(0)}
  }
}

function scheduleClientDrain(delay = 0, fallback = false) {
  if (process.env.LANDVIEW_WHATSAPP_D1_KEY) return pollD1()
  if (sendingPaused()) return
  if (clientDrainRunning) { if (!fallback) clientDrainWakePending=true; return }
  if (clientDrainTimer) { if (fallback) return; clearTimeout(clientDrainTimer) }
  clientDrainTimer = setTimeout(async () => {
    clientDrainTimer = null
    try { await drainClientOutbox() }
    catch (error) {
      clientSession.state.lastError = String(error?.message || error)
      logger.error({ err: clientSession.state.lastError }, 'Client outbox drain failed')
    }
  }, delay)
}

const siteSession = createManagedSession({
  sessionId: SITE_SESSION_ID,
  label: 'LAND VIEW Admin Bot',
  onMessages: handleClientInbound,
  onOpen: async () => {
    cachedGroup = { target: '', jid: '' }
    pollD1()
  },
})

// Client messaging, project updates and EMP-0002 all share the Admin WhatsApp session.
// Keep this alias so existing /client/* API contracts continue to work without a second login.
const clientSession = siteSession
const pollD1=deliveryLoop('EMP-0002',()=>clientSession,logger)

function authorized(req) {
  const header = String(req.get('x-land-view-bot-token') || '').trim()
  const bearer = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  const query = String(req.query?.key || '').trim()
  return [header, bearer, query].some((value) => value && value === BOT_TOKEN)
}

function pairHtml(session, key, title) {
  const state = session.status()
  const refreshUrl = `${key.path}?key=${encodeURIComponent(key.value || '')}`
  const body = state.paired
    ? `<h2>Connected</h2><p>${title} is paired and ready.</p>`
    : state.qrAvailable
      ? `<h2>Scan this QR in WhatsApp</h2><p>WhatsApp → Linked devices → Link a device</p><img src="${session.state.qrDataUrl}" alt="WhatsApp QR" width="360" height="360" />`
      : `<h2>${state.connection === 'logged_out' ? 'Pairing reset required' : 'Preparing WhatsApp connection…'}</h2><p>This page refreshes automatically.</p>`
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5;url=${refreshUrl}"><title>${title}</title><style>body{font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:24px;color:#111}img{max-width:100%;height:auto;border:1px solid #ddd;border-radius:12px}</style></head><body><h1>${title}</h1>${body}</body></html>`
}

const app = express()
app.disable('x-powered-by')
// Only authenticated media-send routes need a larger body (two 4 MB images encoded as base64).
app.use(['/admin/send-employee-group', '/admin/send-group', '/client/send-site-visit'], (req, res, next) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  next()
}, express.json({ limit: '48mb' }))
app.post('/ops/admin-project-visit',(req,res,next)=>{
 if(!BOT_TOKEN||req.get('x-land-view-bot-token')!==BOT_TOKEN)return res.sendStatus(401)
 next()
},express.json({limit:'48mb'}),async(req,res)=>{
 if(ADMIN_EMPLOYEE_ID!=='EMP-0002')return res.sendStatus(409)
 const result=await deliverEngineerVisit(siteSession,req.body,ADMIN_EMPLOYEE_ID,sendingPaused)
 res.status(result.ok?200:result.deliveryUncertain?502:409).json(result)
})
app.use(express.json({ limit: '64kb' }))

// Public liveness must never expose linked-device state, phone numbers or pairing QR codes.
app.get('/', (_req, res) => {
  res.set('cache-control', 'no-store')
  return res.json({ ok: true, service: 'land-view-whatsapp', sendingPaused: sendingPaused() })
})
app.post('/ops/shared-device',(req,res)=>{
  res.set('cache-control','no-store')
  if(!BOT_TOKEN || req.get('x-land-view-bot-token')!==BOT_TOKEN)return res.sendStatus(401)
  if(ADMIN_EMPLOYEE_ID!=='EMP-0002'||req.body?.employeeId!==ADMIN_EMPLOYEE_ID)return res.sendStatus(400)
  try{return res.json(manageDevice(siteSession,req.body,true))}
  catch{return res.status(409).json({ok:false})}
})

app.get('/health', (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  res.set('cache-control', 'no-store')
  return res.json({ ...siteSession.status(), sendingPaused: sendingPaused() })
})
app.get('/client/health', (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  res.set('cache-control', 'no-store')
  return res.json(clientSession.status())
})
app.get('/groups', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  try {
    const groups = await listSiteGroups()
    return res.json({ ok: true, groups })
  } catch (error) {
    return res.status(500).json({ ok: false, error: String(error?.message || error) })
  }
})

app.post('/wake', (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  scheduleSiteDrain(0)
  return res.status(202).json({ ok: true, queued: true, connection: siteSession.state.connection })
})
app.post('/client/check-number', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  const sock = clientSession.state.sock
  if (!sock || clientSession.state.connection !== 'open') return res.status(503).json({ ok: false, error: 'Admin WhatsApp bot is not connected. Open Admin → WhatsApp and pair the Admin Bot first.' })
  const waNumber = canonicalInternationalPhone(req.body?.phoneNumber)
  if (!waNumber) return res.status(400).json({ ok: false, error: 'Enter a valid WhatsApp number with country code, for example +8801XXXXXXXXX, +9715XXXXXXXX or +44XXXXXXXXXX. Bangladesh 01XXXXXXXXX is also accepted.' })
  try {
    const results = await sock.onWhatsApp(waNumber)
    const match = Array.isArray(results) ? results.find((item) => item?.exists) : null
    return res.json({ ok: true, registered: Boolean(match?.exists), normalizedPhone: `+${waNumber}`, e164: `+${waNumber}`, jid: match?.jid || null })
  } catch (error) {
    logger.error({ err: String(error?.message || error).slice(0, 500) }, 'WhatsApp number check failed')
    return res.status(502).json({ ok: false, error: 'WhatsApp could not verify this number right now. Please try again.' })
  }
})

// Authenticated client notification uses the registered admin account, not the visiting employee.
app.post('/client/send-site-visit', async (req,res)=>{
 if(!authorized(req))return res.status(401).json({ok:false,error:'Unauthorized.'})
 const fail=(status,error,deliveryUncertain=false)=>res.status(status).json({ok:false,error,deliveryUncertain})
 if(sendingPaused())return fail(423,'Sending paused.')
 const state=clientSession.state,sock=state.sock
 const ready=()=>!!sock&&state.sock===sock&&state.connection==='open'&&clientSession.status().ownershipActive===true&&!sendingPaused()
 if(!ready())return fail(409,'Admin WhatsApp connection unavailable.')
 const recipient=String(req.body?.recipient||''),expectedPhone=String(req.body?.expectedPhone||''),key=String(req.body?.idempotencyKey||'')
 const message=String(req.body?.message||'').trim().slice(0,4000),media=req.body?.media
 if(!/^[1-9]\d{7,14}$/.test(recipient)||!/^client-site-visit:SV-[A-Za-z0-9-]+$/.test(key)||!message||!Array.isArray(media)||media.length>8)return fail(400,'Invalid notification.')
 let started=false
 try{
   const verified=verifiedEmployeeGroupSender(state,expectedPhone)
   const jid=recipient+'@s.whatsapp.net'
   const registration=await sock.onWhatsApp(recipient)
   if(!Array.isArray(registration)||!registration.some(x=>x.exists===true&&x.jid===jid))return fail(409,'Client number registration not verified.')
   if(!ready())return fail(409,'Admin WhatsApp connection changed.')
   const safeSend=(...args)=>{if(!ready())throw Error('Ownership changed');return verified(...args)}
   started=true
   const result=await sendDirectGroupPayload(safeSend,jid,message,media,key)
   return res.json({ok:true,messageId:result.messageIds[0],mediaCount:result.mediaCount})
 }catch(error){return fail(started?502:409,started?'Client delivery outcome uncertain.':'Client preflight failed.',started)}
})
app.post('/client/wake', (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  scheduleClientDrain(0)
  return res.status(202).json({ ok: true, queued: true, connection: clientSession.state.connection })
})

app.get('/pair', (req, res) => {
  if (!authorized(req)) return res.status(401).send('Unauthorized')
  res.set('cache-control', 'no-store')
  res.send(pairHtml(siteSession, { path: '/pair', value: req.query.key }, 'LAND VIEW Site Visit Bot'))
})
app.get('/client/pair', (req, res) => {
  if (!authorized(req)) return res.status(401).send('Unauthorized')
  res.set('cache-control', 'no-store')
  res.send(pairHtml(clientSession, { path: '/client/pair', value: req.query.key }, 'LAND VIEW Admin WhatsApp Bot'))
})

async function sendAdminGroup(req, res, verifyEmployee) {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  if (sendingPaused()) return res.status(423).json({ ok: false, error: maintenanceMessage, sendingPaused: true })
  const sock = siteSession.state.sock
  if (!sock || siteSession.state.connection !== 'open') {
    return res.status(409).json({ ok: false, error: 'Admin WhatsApp is not connected.' })
  }
  const message = String(req.body?.message || '').trim().slice(0, 4000)
  const media = Array.isArray(req.body?.media) ? req.body.media : []
  if (media.length > 8) return res.status(400).json({ ok: false, error: 'At most eight photos are supported.' })
  if (!message && !media.length) return res.status(400).json({ ok: false, error: 'WhatsApp message and media are empty.' })
  try {
    const sendMessage = verifyEmployee
      ? verifiedEmployeeGroupSender(siteSession.state, req.body?.expectedPhone)
      : sock.sendMessage.bind(sock)
    const jid = await ensureGroup(req.body?.groupInviteCode)
    const requestedKey = String(req.body?.idempotencyKey || '').trim().slice(0, 500)
    const fallbackKey = 'admin:' + String(req.body?.groupInviteCode || '') + ':' + message
    const sent = await sendDirectGroupPayload(sendMessage, jid, message, media, requestedKey || fallbackKey)
    return res.json({
      ok: true,
      sent: true,
      messageId: sent.messageIds[0] || '',
      messageIds: sent.messageIds,
      mediaCount: sent.mediaCount,
      sharedAdminSession: true,
    })
  } catch (error) {
    const reason = String(error?.message || error).slice(0, 1000)
    siteSession.state.lastError = reason
    return res.status(Number(error?.status) || 500).json({ ok: false, error: reason })
  }
}

app.post('/admin/send-employee-group', (req, res) => sendAdminGroup(req, res, true))
app.post('/admin/send-group', (req, res) => sendAdminGroup(req, res, false))

app.post('/admin/reset', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  try {
    cachedGroup = { target: '', jid: '' }
    void siteSession.reset(String(req.body?.requestId || '').slice(0,100))
    return res.status(202).json(siteSession.status())
  } catch (error) {
    return res.status(500).json({ ok: false, error: String(error?.message || error) })
  }
})
app.post('/client/admin/reset', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  try {
    void clientSession.reset(String(req.body?.requestId || '').slice(0,100))
    return res.status(202).json(clientSession.status())
  } catch (error) {
    return res.status(500).json({ ok: false, error: String(error?.message || error) })
  }
})

let shutdownStarted=false
async function shutdown(){if(shutdownStarted)return;shutdownStarted=true;await Promise.race([siteSession.stopSession(),new Promise(r=>setTimeout(r,15000))]);process.exit(0)}
process.once('SIGTERM',()=>void shutdown())
process.once('SIGINT',()=>void shutdown())
app.listen(PORT, '0.0.0.0', () => {
  logger.info({ port: PORT }, 'LAND VIEW WhatsApp service listening')
  siteSession.connect().catch((error) => {
    siteSession.state.lastError = String(error?.message || error)
    siteSession.state.connection = 'error'
    logger.error({ err: siteSession.state.lastError }, 'Initial Admin WhatsApp connection failed')
    siteSession.scheduleReconnect(10000)
  })
  // Wake requests and reconnect hooks remain immediate; this is only the missed-wake fallback.
  // Explicit queue wakes remain immediate; fallback covers missed wake events.
  pollD1()
})
