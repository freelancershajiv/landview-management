import { accountScan, deliveryLoop } from './d1-delivery.mjs'
import { createSessionOwnership, sessionControl } from './session-ownership.mjs'
import { restoreForMonitor, manageDevice, QR_DISPLAY_MS, QR_WATCHDOG_MS, visibleQr, invalidateQr, drainRetiredAuth, resetAlreadyAccepted, resetProgress } from './session-lifecycle.mjs'
import { sendingPaused, maintenanceMessage, guardOutgoingSocket } from './delivery-maintenance.mjs'
import { deliverEngineerVisit, phoneFromUserId, sendDirectGroupPayload, stableWhatsAppMessageId, verifiedEmployeeGroupSender } from './group-delivery.mjs'
import express from 'express'
import QRCode from 'qrcode'
import P from 'pino'
import { spawn } from 'node:child_process'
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
const LEGACY_PORT = Number(process.env.WHATSAPP_LEGACY_PORT || (PORT === 10001 ? 10002 : 10001))
const STORE_URL = String(process.env.BOT_STORE_URL || 'https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-bot-store').trim()
const FINANCE_STORE_URL = String(process.env.WHATSAPP_FINANCE_STORE_URL || 'https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-finance-outbox').trim()
const ADMIN_EMPLOYEE_ID = String(process.env.WHATSAPP_ADMIN_EMPLOYEE_ID || 'EMP-0002').trim().toUpperCase()
const FINANCE_EMPLOYEE_ID = String(process.env.WHATSAPP_FINANCE_EMPLOYEE_ID || ADMIN_EMPLOYEE_ID).trim().toUpperCase()
const BOT_TOKEN = String(process.env.BOT_API_TOKEN || '').trim()
const DEFAULT_INVITE = String(process.env.WHATSAPP_GROUP_INVITE_CODE || 'IyK3AgVZUwB4g3XJ0qokmT').trim()
const logger = P({ level: process.env.LOG_LEVEL || 'info' })
// Keep verbose protocol logs out of production: some Baileys diagnostics contain Signal key material.
const protocolLogger = logger.child({ component: 'baileys' })
protocolLogger.level = 'warn'

if (!BOT_TOKEN) throw new Error('BOT_API_TOKEN is required.')

let legacyProcess = null
let shuttingDown = false
let financeDrainTimer = null
let financeDrainRunning = false
let financeDrainWakePending = false

function startLegacyService() {
  if (shuttingDown) return
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(LEGACY_PORT) },
    stdio: 'inherit',
  })
  legacyProcess = child
  child.on('exit', (code, signal) => {
    if (legacyProcess === child) legacyProcess = null
    if (shuttingDown) return
    logger.error({ code, signal }, 'Legacy WhatsApp service exited; restarting')
    setTimeout(startLegacyService, 3000).unref()
  })
}

async function stopChildren() {
  if(shuttingDown)return
  shuttingDown=true
  const child=legacyProcess
  const childExit=child?new Promise(resolve=>child.once('exit',resolve)):Promise.resolve()
  try { child?.kill('SIGTERM') } catch {}
  await Promise.race([Promise.allSettled([...employeeSessions.values()].map(s=>s.stopSession()).concat(childExit)),new Promise(r=>setTimeout(r,20000))])
  process.exit(0)
}
process.once('SIGTERM', () => void stopChildren())
process.once('SIGINT', () => void stopChildren())

async function callStore(url, action, input = {}) {
  const response = await fetch(url, {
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

async function store(action, input = {}) {
  return callStore(STORE_URL, action, input)
}

async function financeStore(action, input = {}) {
  return callStore(FINANCE_STORE_URL, action, input)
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

function normalizedEmployeeId(value) {
  const id = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 80)
  if (!id) throw new Error('Employee ID is required.')
  return id
}

const employeeSessions = new Map()
const pollVisits=deliveryLoop('EMP-0004',()=>employeeSessions.get('EMP-0004'),logger)
const employeeGroupCache = new Map()

// Fresh device links must negotiate a currently supported WhatsApp Web version.
// Keep one bounded, shared lookup instead of requesting a version for every socket.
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
    logger.info({ version: pairingVersion.join('.') }, 'Resolved WhatsApp Web pairing version')
    return pairingVersion
  })().finally(() => { pairingVersionRequest = null })
  return pairingVersionRequest
}

function invalidatePairingVersion(version) {
  if (pairingVersion === version) pairingVersionUntil = 0
}

function createEmployeeSession(employeeId) {
  const sessionId = `land-view-employee-${employeeId.toLowerCase()}`
  const state = {
    sock: null,
    connection: 'idle',
    savedPairing: false,
    restoreOnly: false,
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
      employeeId,
      sessionId,
      connection: state.resetPromise ? 'resetting' : state.connection,
      paired: !state.resetPromise && state.connection === 'open',
      ...visibleQr(state),
      ...resetProgress(state),
      ownershipActive: ownership.owned(),
      sendingPaused: sendingPaused(),
      phoneNumber: phoneFromUserId(state.sock?.user?.id) || null,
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
      if (!state.sock) connect(state.restoreOnly || state.savedPairing).catch((error) => {
        logger.error({ employeeId, err: String(error?.message || error) }, 'Employee WhatsApp reconnect failed')
      })
    }, delay)
    state.reconnectTimer.unref?.()
  }

  async function connect(restoreOnly = false) {
    if (stopping || state.resetPromise || ['reset_failed','logged_out'].includes(state.connection)) return
    if (state.backoffUntil > Date.now()) return
    if (state.sock && ['connecting', 'pairing', 'open'].includes(state.connection)) return
    if (state.connectingPromise) return state.connectingPromise
    state.restoreOnly = restoreOnly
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
      const awaitingPairing = !authState.creds.registered && !authState.creds.me?.id
      state.savedPairing = !awaitingPairing
      if (restoreOnly && awaitingPairing) {
        // Pairing vanished since the last successful connection. Retire this
        // instance and its lease; explicit pairing can create a fresh instance.
        stopping = true
        state.connection = 'idle'
        try { await drainRetiredAuth(state) }
        finally {
          await ownership.release()
          if (employeeSessions.get(employeeId)?.state === state) employeeSessions.delete(employeeId)
        }
        return
      }
      const protocolVersion = awaitingPairing || state.reconnectAttempts > 0 ? await resolvePairingVersion() : undefined
      if (stopping || state.resetPromise || !ownership.owned()) { await drainRetiredAuth(state); return }
      const wa = makeWASocket({
        ...(protocolVersion ? { version: protocolVersion } : {}),
        auth: {
          creds: authState.creds,
          keys: makeCacheableSignalKeyStore(authState.keys, protocolLogger),
        },
        logger: protocolLogger,
        browser: Browsers.ubuntu(`LAND VIEW ${employeeId}`),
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
          logger.warn({ employeeId }, 'Employee WhatsApp QR generation timed out')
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
          logger.error({ employeeId, err: state.lastError }, 'Employee WhatsApp credential save failed')
        })
      })

      wa.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (state.sock !== wa) return
        if (qr && state.restoreOnly) {
          clearTimeout(state.pairingWatchdog)
          state.sock = null
          state.savedPairing = false
          state.connection = 'logged_out'
          invalidateQr(state)
          void drainRetiredAuth(state)
          try { wa.end(undefined) } catch {}
          scheduleAccountCheck()
          return
        }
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
            logger.info({ employeeId }, 'Employee WhatsApp pairing QR ready')
          } else {
            state.connection = 'connecting'
            state.lastError = 'Could not render the pairing QR. Retrying.'
            logger.warn({ employeeId }, 'Employee WhatsApp QR rendering failed')
          }
        }
        if (connection === 'open') {
          clearTimeout(state.pairingWatchdog)
          state.pairingWatchdog = null
          invalidateQr(state)
          if (state.reconnectTimer) clearTimeout(state.reconnectTimer)
          state.reconnectTimer = null
          state.connection = 'open'
          state.savedPairing = true
          scheduleAccountCheck()
          void ownership.heartbeat()
          state.reconnectAttempts = 0
          state.backoffUntil = 0
          state.qrDataUrl = ''
          state.lastError = ''
          employeeGroupCache.delete(employeeId)
          await saveCreds().catch((error) => {
            state.lastError = String(error?.message || error)
          })
          if (state.sock !== wa) return
          logger.info({ employeeId }, 'Employee WhatsApp connected')
          if (employeeId === 'EMP-0004') pollVisits()
        }
        if (connection === 'close') {
          clearTimeout(state.pairingWatchdog)
          state.pairingWatchdog = null
          invalidateQr(state)
          state.sock = null
          void drainRetiredAuth(state)
          scheduleAccountCheck()
          const code = disconnectCode(lastDisconnect?.error)
          logger.info({ employeeId, code, awaitingPairing, protocolVersion: protocolVersion?.join('.') || 'bundled' }, 'Employee WhatsApp socket closed')
          state.lastError = String(lastDisconnect?.error?.message || `Disconnected (${code || 'unknown'})`)
          state.qrDataUrl = ''
          if (code === DisconnectReason.loggedOut) {
            state.connection = 'logged_out'
            state.savedPairing = false
            state.backoffUntil = 0
          } else {
            state.reconnectAttempts += 1
            const conflict = code === 440 // WhatsApp connectionReplaced: another socket has the session.
            const versionRejected = code === 405
            if (versionRejected) {
              invalidatePairingVersion(protocolVersion)
              state.lastError = 'WhatsApp rejected the client connection (405). Updating connection version and retrying with a delay.'
            }
            const delay = conflict || versionRejected
              ? Math.min(180000, 30000 * 2 ** Math.min(3, state.reconnectAttempts - 1))
              : code === DisconnectReason.restartRequired ? 1000 : code === 429 ? 60000 : 5000
            state.connection = conflict ? 'conflict_backoff' : 'disconnected'
            if (conflict) logger.warn({ employeeId, delayMs: delay }, 'WhatsApp session conflict; backing off without resetting saved credentials')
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
    state.savedPairing = false
    invalidateQr(state)
    state.lastError = ''
    const operation = (async () => {
      // Serialize reset with any connection already loading saved credentials.
      await state.connectingPromise?.catch(() => {})
      if (state.reconnectTimer) clearTimeout(state.reconnectTimer)
      state.reconnectTimer = null
      clearTimeout(state.pairingWatchdog)
      state.pairingWatchdog = null
      state.qrVersion += 1
      const previousSocket = state.sock
      state.sock = null
      state.connection = 'resetting'
      state.reconnectAttempts = 0
      state.backoffUntil = 0
      employeeGroupCache.delete(employeeId)
      // Prevent late writes from resurrecting the old credentials.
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
      state.restoreOnly = false
      state.resetStage = 'clearing_saved_pairing'
      await drained
      if(stopping)throw Error('Service stopping; reset not completed')
      const acquired=await ownership.acquire()
      if(!acquired?.owned)throw Error('Another service process owns this session. Check connection and retry later.')
      await ownership.boundStore()('authReset', {})
      state.authDrain = Promise.resolve()
      logger.info({ employeeId }, 'Employee WhatsApp pairing reset completed')
    })()
    state.resetPromise = operation.then(() => {
      state.resetFinishedAt = Date.now()
      state.resetStage = 'completed'
      state.resetPromise = null
      state.connection = 'idle'
      scheduleReconnect(0)
    }, error => {
      state.resetFinishedAt = Date.now()
      state.resetStage = 'failed'
      state.resetPromise = null
      state.connection = 'reset_failed'
      state.lastError = String(error?.message || error)
      logger.error({ employeeId, err: state.lastError }, 'Employee WhatsApp reset failed')
    })
    return state.resetPromise
  }

  return { employeeId, sessionId, state, status, connect, reset, stopSession }
}

function employeeSessionFor(value) {
  const employeeId = normalizedEmployeeId(value)
  let session = employeeSessions.get(employeeId)
  if (!session) {
    session = createEmployeeSession(employeeId)
    employeeSessions.set(employeeId, session)
  }
  return session
}

function inviteCodeFrom(value) {
  const raw = String(value || '').trim()
  const match = raw.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i)
  return (match?.[1] || raw).slice(0, 200)
}

function groupNameFrom(value) {
  return String(value || '').trim().replace(/^name\s*:/i, '').trim().replace(/\s+/g, ' ')
}

async function ensureEmployeeGroup(session, targetValue) {
  const sock = session.state.sock
  if (!sock || session.state.connection !== 'open') throw new Error('Employee WhatsApp is not connected.')
  const rawTarget = String(targetValue || DEFAULT_INVITE).trim()
  if (!rawTarget) throw new Error('WhatsApp group destination is missing.')

  const cached = employeeGroupCache.get(session.employeeId)

  if (/^name\s*:/i.test(rawTarget)) {
    const groupName = groupNameFrom(rawTarget)
    if (!groupName) throw new Error('WhatsApp group name is missing.')
    const target = `name:${groupName.toLocaleLowerCase()}`
    if (cached?.target === target && cached?.jid) return cached.jid

    const groups = await sock.groupFetchAllParticipating()
    const matches = Object.entries(groups || {}).filter(([, group]) => String(group?.subject || '').trim().toLocaleLowerCase() === groupName.toLocaleLowerCase())
    if (!matches.length) throw new Error(`WhatsApp group “${groupName}” is not available to the connected employee account.`)
    if (matches.length > 1) throw new Error(`More than one WhatsApp group is named “${groupName}”. Rename one group or use an invite link.`)
    const jid = String(matches[0][0])
    employeeGroupCache.set(session.employeeId, { target, jid })
    return jid
  }

  const inviteCode = inviteCodeFrom(rawTarget)
  if (!inviteCode) throw new Error('WhatsApp group invite code is missing.')
  const target = `invite:${inviteCode}`
  if (cached?.target === target && cached?.jid) return cached.jid

  const info = await sock.groupGetInviteInfo(inviteCode)
  let groupJid = String(info?.id || '')
  if (!groupJid) throw new Error('Could not resolve the WhatsApp group invite.')

  const groups = await sock.groupFetchAllParticipating().catch(() => ({}))
  if (!groups?.[groupJid]) {
    const joined = await sock.groupAcceptInvite(inviteCode)
    if (joined) groupJid = String(joined)
  }
  employeeGroupCache.set(session.employeeId, { target, jid: groupJid })
  return groupJid
}

function isSharedAdminEmployee(value) {
  return normalizedEmployeeId(value) === ADMIN_EMPLOYEE_ID
}

async function legacyAdminRequest(path, init = {}) {
  const headers = new Headers(init.headers || {})
  headers.set('x-land-view-bot-token', BOT_TOKEN)
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  const response = await fetch(`http://127.0.0.1:${LEGACY_PORT}${path}`, {
    ...init,
    headers,
    signal: init.signal || AbortSignal.timeout(30000),
  })
  const raw = await response.text()
  let json = null
  try { json = raw ? JSON.parse(raw) : null } catch {}
  if (path==='/ops/admin-project-visit' && response.status===409 && json?.deliveryUncertain===false) return json
  if (!response.ok || json?.ok === false) {
    const error = new Error(String(json?.error || `Admin WhatsApp returned HTTP ${response.status}.`))
    error.status = response.status
    throw error
  }
  return json || { ok: true }
}

async function sharedAdminStatus(employeeId = ADMIN_EMPLOYEE_ID) {
  const status = await legacyAdminRequest('/health')
  return {
    ...status,
    ok: true,
    employeeId: normalizedEmployeeId(employeeId),
    sharedWithAdmin: true,
    senderType: 'admin-shared',
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function acknowledgeFinanceSent(row, messageId) {
  let lastError = null
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      await financeStore('sent', { id: row.id, attemptCount:row.attempt_count, messageId })
      return true
    } catch (error) {
      lastError = error
      if (attempt < 5) await wait(Math.min(4000, 500 * Math.pow(2, attempt - 1)))
    }
  }
  logger.error({
    financeOutboxId: row.id,
    dedupeKey: row.dedupe_key,
    messageId,
    err: String(lastError?.message || lastError || 'Unknown acknowledgement error').slice(0, 1000),
  }, 'Finance WhatsApp was delivered but outbox acknowledgement failed; message will not be immediately resent')
  return false
}

async function processFinanceOutboxOnce() {
  if (sendingPaused()) return false
  const sharedAdmin = FINANCE_EMPLOYEE_ID === ADMIN_EMPLOYEE_ID
  let session = null
  if (sharedAdmin) {
    const status = await sharedAdminStatus(FINANCE_EMPLOYEE_ID)
    if (status.connection !== 'open' || !status.paired) return false
  } else {
    session = employeeSessionFor(FINANCE_EMPLOYEE_ID)
    await session.connect()
    if (!session.state.sock || session.state.connection !== 'open') return false
  }

  const row = await financeStore('next')
  if (!row?.id) return false

  const claim={id:row.id,attemptCount:row.attempt_count}
  let deliveryStarted=false
  let messageId = ''
  try {
    const policy=await financeStore('preflight',{...claim,employeeId:FINANCE_EMPLOYEE_ID})
    if(!policy?.ok){await financeStore(policy?.retry?'retry':'suppress',{...claim,error:policy?.reason||'Finance policy denied'});return true}
    let expectedPhone=String(policy.expectedPhone||'').replace(/\D/g,'')
    if(/^01\d{9}$/.test(expectedPhone))expectedPhone='88'+expectedPhone
    else if(/^1\d{9}$/.test(expectedPhone))expectedPhone='880'+expectedPhone
    if(!/^8801[3-9]\d{8}$/.test(expectedPhone))throw Error('Registered finance sender is invalid')
    const idempotencyKey='finance:'+String(row.dedupe_key||row.id)
    const messageIdHint=await stableWhatsAppMessageId(idempotencyKey)
    if (sharedAdmin) {
      deliveryStarted=true
      const sent=await legacyAdminRequest('/admin/send-employee-group',{method:'POST',body:JSON.stringify({expectedPhone,groupInviteCode:row.group_invite_code,message:String(row.message||'').slice(0,4000),idempotencyKey})})
      messageId=String(sent?.messageId||'')
    } else {
      const jid=await ensureEmployeeGroup(session,row.group_invite_code)
      const send=verifiedEmployeeGroupSender(session.state,expectedPhone)
      const finalPolicy=await financeStore('preflight',{...claim,employeeId:FINANCE_EMPLOYEE_ID})
      if(!finalPolicy?.ok||finalPolicy.expectedPhone!==policy.expectedPhone){await financeStore(finalPolicy?.retry?'retry':'suppress',{...claim,error:finalPolicy?.reason||'Finance sender changed'});return true}
      deliveryStarted=true
      const sent=await send(jid,{text:String(row.message||'').slice(0,4000)},messageIdHint?{messageId:messageIdHint}:undefined)
      messageId=String(sent?.key?.id||'')
    }
    if(!messageId)throw Error('Missing finance provider acknowledgement')
  } catch (error) {
    const reason = String(error?.message || error).slice(0, 1000)
    await financeStore(deliveryStarted?'review':'retry', { ...claim, error: reason }).catch(() => null)
    if (session) session.state.lastError = reason
    logger.error({ financeOutboxId: row.id, err: reason, sharedAdmin }, 'Finance WhatsApp send failed')
    return true
  }

  const acknowledged = await acknowledgeFinanceSent(row, messageId)
  if (!acknowledged) await financeStore('review',{...claim,error:'Provider accepted message but acknowledgement storage was interrupted'}).catch(()=>null)
  if (acknowledged) {
    logger.info({ financeOutboxId: row.id, dedupeKey: row.dedupe_key, messageId, sharedAdmin }, 'Finance WhatsApp message sent')
  }
  return true
}

async function drainFinanceOutbox() {
  if (sendingPaused() || financeDrainRunning) return
  financeDrainRunning = true
  try {
    // Each claim already checks the correct session and connection.
    // Avoid a redundant readiness check before the first claim.
    for (let i = 0; i < 20; i += 1) {
      if (!await processFinanceOutboxOnce()) break
    }
  } finally {
    financeDrainRunning = false
    if(financeDrainWakePending){financeDrainWakePending=false;scheduleFinanceDrain(0)}
  }
}

function scheduleFinanceDrain(delay = 0, fallback = false) {
  if (process.env.LANDVIEW_WHATSAPP_D1_KEY) return void legacyAdminRequest('/client/wake',{method:'POST'}).catch(()=>{})
  if (sendingPaused()) return
  if (financeDrainRunning) { if (!fallback) financeDrainWakePending=true; return }
  if (financeDrainTimer) { if (fallback) return; clearTimeout(financeDrainTimer) }
  financeDrainTimer = setTimeout(async () => {
    financeDrainTimer = null
    try {
      await drainFinanceOutbox()
    } catch (error) {
      logger.error({ err: String(error?.message || error) }, 'Finance WhatsApp outbox drain failed')
    }
  }, delay)
}

function authorized(req) {
  const header = String(req.get('x-land-view-bot-token') || '').trim()
  const bearer = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  const query = String(req.query?.key || '').trim()
  return [header, bearer, query].some((value) => value && value === BOT_TOKEN)
}

const app = express()
// The Render public root is a liveness check, not a session-status endpoint.
app.get('/', (_req, res) => {
  res.set('cache-control', 'no-store')
  return res.json({ ok: true, service: 'land-view-whatsapp', sendingPaused: sendingPaused() })
})
// Render readiness is independent of WhatsApp pairing and external services.
app.get('/healthz', (_req, res) => {
  res.set('cache-control', 'no-store')
  const ready = !shuttingDown && !!legacyProcess && legacyProcess.exitCode === null
  return res.status(ready ? 200 : 503).json({ ok: ready, service: 'land-view-whatsapp' })
})
const employeeJson = express.json({ limit: '64kb' })

app.post('/ops/device', employeeJson, async (req,res)=>{
  res.set('cache-control','no-store')
  if(!BOT_TOKEN || req.get('x-land-view-bot-token')!==BOT_TOKEN)return res.sendStatus(401)
  const id=req.body?.employeeId
  if(typeof id!=='string'||!/^EMP-\d{4,8}$/.test(id)||ADMIN_EMPLOYEE_ID!=='EMP-0002')return res.sendStatus(400)
  try{
    const result=isSharedAdminEmployee(id)
      ?await legacyAdminRequest('/ops/shared-device',{method:'POST',body:JSON.stringify(req.body)})
      :manageDevice(employeeSessionFor(id),req.body)
    return res.json(result)
  }catch{return res.status(409).json({ok:false})}
})
app.all('/ops/shared-device',(_req,res)=>res.sendStatus(404))

app.get('/employee/diagnostics', async (req,res)=>{
  if(!authorized(req))return res.status(401).json({ok:false,error:'Unauthorized.'})
  try{const rows=await sessionControl(BOT_TOKEN,'diagnostics');return res.json({ok:true,rows})}catch{return res.status(503).json({ok:false,error:'Connection diagnostics temporarily unavailable.'})}
})
app.get('/employee/status', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  try {
    const employeeId = normalizedEmployeeId(req.query.employeeId)
    if (isSharedAdminEmployee(employeeId)) return res.json(await sharedAdminStatus(employeeId))
    const session = employeeSessionFor(employeeId)
    // Status must remain responsive while the auth store or QR handshake is pending.
    void session.connect().catch(error => logger.warn({ employeeId, err: String(error?.message || error).slice(0, 200) }, 'Employee WhatsApp status connection failed'))
    return res.json(session.status())
  } catch (error) {
    return res.status(Number(error?.status) || 500).json({ ok: false, error: String(error?.message || error) })
  }
})

// Login is a best-effort wake for already known paired sessions only.
// Startup independently restores persisted pairings; never create a fresh
// pairing, override a reset/backoff, or return QR/phone/credential details.
app.post('/employee/restore', employeeJson, (req, res) => {
  if (String(req.get('x-land-view-bot-token') || '').trim() !== BOT_TOKEN) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  res.set('cache-control', 'no-store')
  const employeeId = String(req.body?.employeeId || '').trim().toUpperCase()
  if (!/^EMP-\d{4,8}$/.test(employeeId)) return res.status(400).json({ ok: false, error: 'Invalid employee ID.' })
  if (isSharedAdminEmployee(employeeId)) return res.json({ ok: true, restored: false })
  const session = employeeSessions.get(employeeId)
  if (!session || !session.state.savedPairing || session.state.sock ||
      session.state.connectingPromise || session.state.resetPromise ||
      session.state.reconnectTimer || session.state.backoffUntil > Date.now() ||
      ['logged_out','reset_failed','resetting','pairing'].includes(session.state.connection)) {
    return res.json({ ok: true, restored: false })
  }
  void session.connect(true).catch(() => {})
  return res.status(202).json({ ok: true, restored: true })
})

app.get('/finance/status', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  try {
    if (FINANCE_EMPLOYEE_ID === ADMIN_EMPLOYEE_ID) {
      const status = await sharedAdminStatus(FINANCE_EMPLOYEE_ID)
      return res.json({ ...status, senderEmployeeId: FINANCE_EMPLOYEE_ID })
    }
    const session = employeeSessionFor(FINANCE_EMPLOYEE_ID)
    await session.connect()
    return res.json({ ok: true, senderEmployeeId: FINANCE_EMPLOYEE_ID, ...session.status() })
  } catch (error) {
    return res.status(Number(error?.status) || 500).json({ ok: false, error: String(error?.message || error) })
  }
})

// Wake only an already durable employee queue. No sender or message input.
app.post('/employee/wake', (req, res) => {
  if (String(req.get('x-land-view-bot-token') || '').trim() !== BOT_TOKEN) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  void drainEmployeeQueue()
  return res.status(202).json({ ok: true, queued: true })
})

app.post('/finance/wake', employeeJson, async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  scheduleFinanceDrain(0)
  return res.status(202).json({ ok: true, queued: true, senderEmployeeId: FINANCE_EMPLOYEE_ID })
})

app.post('/employee/reset', employeeJson, async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  try {
    const employeeId = normalizedEmployeeId(req.body?.employeeId)
    if (isSharedAdminEmployee(employeeId)) {
      return res.status(403).json({ ok:false, error:'Reset the shared Admin session only from Admin WhatsApp Center.' })
    }
    const session = employeeSessionFor(employeeId)
    // Acknowledge immediately; authenticated status polling reports completion or failure.
    const requestId = String(req.body?.requestId || '').slice(0,100)
    void session.reset(requestId)
    return res.status(202).json(session.status())
  } catch (error) {
    return res.status(Number(error?.status) || 500).json({ ok: false, error: String(error?.message || error) })
  }
})

const employeePhotoJson = express.json({ limit: '48mb' })
app.post('/employee/project-visit',(req,res,next)=>{
 if(!BOT_TOKEN||req.get('x-land-view-bot-token')!==BOT_TOKEN)return res.sendStatus(401)
 next()
},employeePhotoJson,async(req,res)=>{
 const id=req.body?.group?.employeeId
 if(!/^EMP-\d{4,8}$/.test(id)||ADMIN_EMPLOYEE_ID!=='EMP-0002')return res.sendStatus(400)
 try{
   const result=isSharedAdminEmployee(id)
    ?await legacyAdminRequest('/ops/admin-project-visit',{method:'POST',body:JSON.stringify(req.body),signal:AbortSignal.timeout(140000)})
    :await deliverEngineerVisit(employeeSessions.get(id),req.body,id,sendingPaused)
   res.status(result.ok?200:result.deliveryUncertain?502:409).json(result)
 }catch{res.status(502).json({ok:false,deliveryUncertain:true})}
})
app.all('/ops/admin-project-visit',(_req,res)=>res.sendStatus(404))
app.post(['/employee/send-verified', '/employee/send'], (req, res, next) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  next()
}, employeePhotoJson, async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ ok: false, error: 'Unauthorized.' })
  if (sendingPaused()) return res.status(423).json({ ok: false, error: maintenanceMessage, sendingPaused: true })
  let deliveryStarted = false
  try {
    const employeeId = normalizedEmployeeId(req.body?.employeeId)
    const message = String(req.body?.message || '').trim().slice(0, 4000)
    const media = Array.isArray(req.body?.media) ? req.body.media : []
    if (media.length > 8) return res.status(400).json({ ok: false, error: 'At most eight photos are supported.' })
    if (!message && !media.length) return res.status(400).json({ ok: false, error: 'WhatsApp message and media are empty.' })

    const requestedKey = String(req.body?.idempotencyKey || '').trim().slice(0, 500)
    const idempotencyKey = requestedKey || ('employee:' + employeeId + ':' + String(req.body?.groupInviteCode || '') + ':' + message)

    if (isSharedAdminEmployee(employeeId)) {
      deliveryStarted = true
      const sent = await legacyAdminRequest('/admin/send-employee-group', {
        method: 'POST',
        body: JSON.stringify({ groupInviteCode: req.body?.groupInviteCode, message, media, idempotencyKey, expectedPhone: req.body?.expectedPhone }),
      })
      return res.json({ ...sent, employeeId, sharedWithAdmin: true, senderType: 'admin-shared' })
    }

    const session = employeeSessionFor(employeeId)
    await session.connect()
    if (session.state.connection !== 'open' || !session.state.sock) {
      return res.status(409).json({
        ok: false,
        error: 'Connect WhatsApp from the employee dashboard before sending Site Visit updates.',
      })
    }
    const sendMessage = verifiedEmployeeGroupSender(session.state, req.body?.expectedPhone)
    const jid = await ensureEmployeeGroup(session, req.body?.groupInviteCode)
    deliveryStarted = true
    const sent = await sendDirectGroupPayload(sendMessage, jid, message, media, idempotencyKey)
    return res.json({
      ok: true,
      sent: true,
      messageId: sent.messageIds[0] || '',
      messageIds: sent.messageIds,
      mediaCount: sent.mediaCount,
      employeeId,
      phoneNumber: req.body.expectedPhone,
    })
  } catch (error) {
    const reason = String(error?.message || error)
    return res.status(Number(error?.status) || 500).json({ ok: false, error: reason, deliveryUncertain: deliveryStarted })
  }
})

app.use(async (req, res) => {
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    const body = chunks.length ? Buffer.concat(chunks) : undefined
    const target = new URL(req.originalUrl || req.url, `http://127.0.0.1:${LEGACY_PORT}`)
    const headers = {}
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined || ['host', 'content-length', 'connection'].includes(key.toLowerCase())) continue
      headers[key] = Array.isArray(value) ? value.join(', ') : String(value)
    }
    const response = await fetch(target, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
      redirect: 'manual',
      signal: AbortSignal.timeout(180000),
    })
    res.status(response.status)
    response.headers.forEach((value, key) => {
      if (!['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) res.setHeader(key, value)
    })
    const payload = Buffer.from(await response.arrayBuffer())
    return res.send(payload)
  } catch (error) {
    return res.status(502).json({ ok: false, error: `WhatsApp service proxy failed: ${String(error?.message || error)}` })
  }
})

let employeeDrainRunning = false
let employeeDrainWakePending = false
async function drainEmployeeQueue(fallback = false) {
  if (sendingPaused() || shuttingDown) return
  if (employeeDrainRunning) { if (!fallback) employeeDrainWakePending = true; return }
  employeeDrainRunning = true
  try {
    const response = await fetch('https://app.landview.com.bd/api/internal/site-visit-whatsapp-drain', { method: 'POST', headers: { 'x-land-view-bot-token': BOT_TOKEN }, signal: AbortSignal.timeout(290000) })
    if (!response.ok) logger.warn({ status: response.status }, 'Employee WhatsApp queue worker unavailable')
    else if ((await response.json().catch(()=>null))?.processed === 1) employeeDrainWakePending = true
  } catch (error) { logger.warn({ err: String(error?.message || error).slice(0,200) }, 'Employee WhatsApp queue worker interrupted') }
  finally {
    employeeDrainRunning = false
    if (employeeDrainWakePending) { employeeDrainWakePending = false; void drainEmployeeQueue() }
  }
}
// One scan per five minutes, plus coalesced refreshes on connection transitions.
let scanTimer, scanning=false
const unpaired = new Set()
async function inspectEmployee(id){
  if (ADMIN_EMPLOYEE_ID!=='EMP-0002'||shuttingDown) throw Error('Monitor unavailable')
  if (id===ADMIN_EMPLOYEE_ID) {
    const status=await legacyAdminRequest('/ops/shared-device',{method:'POST',
      body:JSON.stringify({employeeId:id,actor:'account-monitor',command:'watch'})})
    if(!status.shared||status.employeeId!==id)throw Error('Unexpected account')
    return status
  }
  if(unpaired.has(id)&&!employeeSessions.has(id))return {connection:'idle'}
  const session=employeeSessionFor(id)
  const status=await restoreForMonitor(session)
  if(status.connection==='idle'&&!employeeSessions.has(id))unpaired.add(id)
  else unpaired.delete(id)
  return status
}
function scheduleAccountCheck(){
  if(shuttingDown||scanTimer||!process.env.LANDVIEW_WHATSAPP_D1_KEY)return
  scanTimer=setTimeout(()=>{scanTimer=null;void checkAccounts()},3000)
  scanTimer.unref()
}
async function checkAccounts(){
  if(shuttingDown)return
  if(scanning){scheduleAccountCheck();return}
  scanning=true
  try{await accountScan(inspectEmployee)}
  catch{logger.warn('Employee WhatsApp account check unavailable')}
  finally{scanning=false}
}
startLegacyService()
app.listen(PORT, '0.0.0.0', () => {
  logger.info({ port: PORT, legacyPort: LEGACY_PORT, adminEmployeeId: ADMIN_EMPLOYEE_ID, financeEmployeeId: FINANCE_EMPLOYEE_ID }, 'LAND VIEW WhatsApp gateway listening')
  pollVisits()
  if(process.env.LANDVIEW_WHATSAPP_D1_KEY){
    scheduleAccountCheck()
    setInterval(()=>void checkAccounts(),300000).unref()
    const drainSavedVisits=()=>void drainEmployeeQueue(true)
    drainSavedVisits()
    setInterval(drainSavedVisits,60000).unref()
  }
  if (FINANCE_EMPLOYEE_ID !== ADMIN_EMPLOYEE_ID) {
    const financeSession = employeeSessionFor(FINANCE_EMPLOYEE_ID)
    financeSession.connect().catch((error) => logger.error({ err: String(error?.message || error) }, 'Initial finance WhatsApp connection failed'))
  }
  // Keep the authenticated finance wake route and pending-job cron; poll only as a fallback.
  // D1 deliveryLoop owns its polling timer. Retain the legacy drain fallback only when D1 is not configured.
  if (!process.env.LANDVIEW_WHATSAPP_D1_KEY) setInterval(() => void drainEmployeeQueue(true), 60000).unref()
})
