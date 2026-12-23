const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const source = (name) => readFileSync(resolve(__dirname, '..', name), 'utf8');

test('public WhatsApp service endpoints never expose pairing information', () => {
  const server = source('whatsapp-service/server.mjs');
  const gateway = source('whatsapp-service/gateway.mjs');
  assert.doesNotMatch(server, /app\.get\('\/', \(_req, res\) => res\.json\(\{[^\n]*session\.status\(/);
  for (const file of [server, gateway]) {
    assert.match(file, /app\.get\('\/', \(_req, res\) => \{/);
    assert.match(file, /service: 'land-view-whatsapp'/);
  }
  assert.match(server, /app\.get\('\/health', \(req, res\) => \{\s*if \(!authorized\(req\)\)/);
});

test('late events cannot revive a reset WhatsApp linked device', () => {
  for (const name of ['whatsapp-service/server.mjs', 'whatsapp-service/gateway.mjs']) {
    const code = source(name);
    assert.match(code, /wa\.ev\.on\('connection\.update',[\s\S]{0,220}if \(state\.sock !== wa\) return/);
    assert.match(code, /const previousSocket = state\.sock\s+state\.sock = null/);
    if (name.endsWith('gateway.mjs')) {
      assert.match(code, /Promise\.race\(\[\s*previousSocket\.logout\(\),\s*new Promise\(resolve => \{ timer = setTimeout\(resolve, 3000\) \}\)/);
      assert.match(code, /previousSocket\.end\(undefined\)/);
      assert.match(code, /const drained = drainRetiredAuth\(state\)/);
      assert.match(code, /await ownership\.boundStore\(\)\('authReset', \{\}\)/);
      assert.match(code, /if \(state\.resetPromise\) return state\.resetPromise/);
      assert.match(code, /void session\.reset\(requestId\)\s+return res\.status\(202\)/);
    } else {
      assert.match(code, /Promise\.race\(\[\s*previousSocket\.logout\(\),\s*new Promise\(resolve => \{ timer = setTimeout\(resolve, 3000\) \}\)/);
      assert.match(code, /const drained = drainRetiredAuth\(state\)/);
      assert.match(code, /await ownership\.boundStore\(\)\('authReset', \{\}\)/);
      assert.match(code, /void siteSession\.reset\(String\(req\.body\?\.requestId/);
    }
  }
});

test('admin UI polls only the shared Admin session', () => {
  const page = source('components/whatsapp-account-inbox.tsx');
  assert.doesNotMatch(page, /requestStatus\("\/api\/admin\/whatsapp\/client\?mode=status"/);
  assert.match(page, /const delay = state\?\.paired \? 15_000 : Math\.max\(3000/);
});

test('WhatsApp V4.1 retry handling backs off competing connections without deleting pairing', () => {
  for (const name of ['whatsapp-service/server.mjs', 'whatsapp-service/gateway.mjs']) {
    const code = source(name);
    assert.match(code, /const conflict = code === 440/);
    assert.match(code, /state\.connection = conflict \? 'conflict_backoff' : 'disconnected'/);
    assert.match(code, /state\.backoffUntil > Date\.now\(\)/);
    assert.match(code, /state\.backoffUntil = Date\.now\(\) \+ delay/);
    assert.match(code, /state\.connection = 'error'/);
    assert.match(code, /scheduleReconnect\(10000\)/);
    assert.match(code, /protocolLogger\.level = 'warn'/);
  }
});

test('WhatsApp V4.1 exposes temporary hosting outages without suggesting a credential reset', () => {
  const api = source('app/api/admin/whatsapp/route.ts');
  const page = source('components/whatsapp-account-inbox.tsx');
  const server = source('whatsapp-service/server.mjs');
  assert.match(api, /connection: "service_waking"/);
  assert.match(api, /response\.status === 401 \|\| response\.status === 403/);
  assert.match(page, /const canReset = allowReset && Boolean\(state\)/);
  assert.match(page, /"Server waking \/ temporarily unreachable"/);
  assert.match(server, /state\.qrDataUrl = ''\s*if \(code === DisconnectReason\.loggedOut\)/);
});

test('Site Visits never substitute the Admin WhatsApp account for an offline employee', () => {
  const publisher = source('lib/whatsapp-site-visits.ts');
  assert.doesNotMatch(publisher, /queueAdminSiteVisitFallback|site-visit-fallback:/);
  assert.match(publisher, /Fail closed\. Never publish an employee Site Visit via the central Admin Bot/);
  assert.match(publisher, /await sendFromEmployeeWhatsApp\(token, groupInviteCode, payload, trustedIdentity, beforeSend\)/);
  assert.match(publisher, /status: "failed", reason: `Site Visit was not sent:/);
  const employeeRoute = source('app/api/site-visits/route.ts');
  assert.match(employeeRoute, /employee_id: employees\[0\]\.id/);
  assert.match(employeeRoute, /after\(wakeSiteVisitQueue\)/);
  const claim = source('cloudflare/production/site-visit-delivery.mjs');
  assert.match(claim, /WHERE id=\? AND lower\(trim\(status\)\)='active'",visit\.employee_id/);
  assert.match(claim, /AND employee_id=\?/);
  assert.match(source('lib/d1-site-visit-delivery.ts'), /senderEmployeeId:employee\.employee_code/);
});

test('Site Visit sender is verified against employee ID and linked mobile number', () => {
  const publisher = source('lib/whatsapp-site-visits.ts');
  assert.match(publisher, /assignedEmployeeId !== requestedSenderId/);
  assert.match(publisher, /connectedEmployeeId !== employeeId/);
  assert.match(publisher, /connectedPhone !== expectedPhone/);
  assert.match(publisher, /json\?\.sharedWithAdmin === true/);
  assert.match(publisher, /await employeeWhatsAppIdentity\(employeeId\)/);
  assert.match(source('lib/employee-whatsapp-identity.ts'), /filters: \{ employee_code: employeeId \}/);
  assert.match(publisher, /Re-pair the correct account before retrying/);
});

test('startup delivery markers match the current service source exactly once', () => {
  const bootstrap = source('whatsapp-service/bootstrap.mjs');
  for (const [name, file] of [
    ['siteOutboxSend', 'server.mjs'],
    ['clientOutboxSend', 'server.mjs'],
    ['financeSend', 'gateway.mjs'],
  ]) {
    const marker = bootstrap.split('const ' + name + 'Marker = String.raw' + String.fromCharCode(96))[1].split(String.fromCharCode(96))[0];
    assert.equal(source('whatsapp-service/' + file).split(marker).length, 2, name + ' startup marker must match once');
  }
});

test('employee pairing remains responsive and QR status refreshes quickly', () => {
  const gateway = source('whatsapp-service/gateway.mjs');
  const ui = source('components/employee-whatsapp-connect.tsx');
  const api = source('app/api/employee-whatsapp/route.ts');
  assert.match(gateway, /Employee WhatsApp QR generation timed out/);
  assert.match(gateway, /Employee WhatsApp pairing QR ready/);
  assert.match(gateway, /void session\.connect\(\)\.catch/);
  assert.match(gateway, /state\.qrVersion !== version/);
  assert.match(ui, /requestInFlight\.current\?\.abort\(\)/);
  assert.match(ui, /serverDelay > 0 \? Math\.max\(3_000, Math\.min\(60_000, serverDelay\)\) : 3_000/);
  assert.match(api, /data\.paired \? 5_000 : 1_000/);
});

test('employee pairing resolves current web version and backs off rejected handshakes', () => {
  const gateway = source('whatsapp-service/gateway.mjs');
  assert.match(gateway, /fetchLatestWaWebVersion\(\{ signal: AbortSignal\.timeout\(8000\) \}\)/);
  assert.match(gateway, /!result\?\.isLatest/);
  assert.match(gateway, /pairingVersionUntil = Date\.now\(\) \+ 15 \* 60_000/);
  assert.match(gateway, /version: protocolVersion/);
  assert.match(gateway, /const versionRejected = code === 405/);
  assert.match(gateway, /invalidatePairingVersion\(protocolVersion\)/);
  assert.match(gateway, /const delay = conflict \|\| versionRejected/);
});

test('admin retry uses the recorded employee and enables the normal client notification', () => {
  const route = source('app/api/admin/site-visits/retry-whatsapp/route.ts');
  const list = source('app/api/site-visits/route.ts');
  const ui = source('components/site-visits-admin.tsx');
  assert.match(route, /roleOf\(user\)\s*!==\s*"admin"/);
  assert.match(route, /const \[result,client\]=await Promise\.all\(\[/);
  assert.match(route, /body\.destination==="client"\?\{\}:deliverSavedSiteVisit\(visitId\)/);
  assert.match(route, /body\.destination==="group"\?undefined:deliverClientSiteVisit\(visitId\)/);
  const group = source('cloudflare/production/site-visit-delivery.mjs');
  assert.match(group, /visit\.whatsapp_sent_at\|\|visit\.whatsapp_message_id/);
  assert.match(group, /whatsapp_publish_status IN \('skipped','failed'\)/);
  assert.match(group, /whatsapp_lease_token=\?/);
  const client = source('cloudflare/production/site-visit-client-delivery.mjs');
  assert.match(client, /prior\?\.status==="sent"/);
  assert.match(client, /prior\.recipient!==recipient/);
  assert.match(client, /recipientFor\(p,visit\)===claim\.recipient/);
  assert.match(client, /wa_site_visit_client\.status='failed'/);
  const helper = source('lib/d1-site-visit-client-delivery.ts');
  assert.match(helper, /originalPhotos\(visit\)/);
  assert.match(helper, /siteVisitClientCheck/);
  assert.match(helper, /client-site-visit:"\+visitId/);
  assert.match(source('whatsapp-service/server.mjs'), /app\.post\('\/client\/send-site-visit'/);
  assert.match(ui, /RETRY CLIENT ONLY/);
  assert.match(list, /WhatsApp_Publish_Status: row\.whatsapp_sent_at \|\| row\.whatsapp_message_id/);
  assert.match(ui, /Needs retry · \{retryCount\}/);
  assert.match(ui, /canRetry&&needsRetry\(visit\)/);
  assert.doesNotMatch(route, /body\.senderEmployeeId/);
});

test('shared Admin reset reports progress, cancels stale status, and negotiates a current protocol version', () => {
  const page = source('components/whatsapp-account-inbox.tsx');
  const route = source('app/api/admin/whatsapp/route.ts');
  const server = source('whatsapp-service/server.mjs');
  assert.match(page, /statusRequestInFlight\.current\?\.abort\(\)/);
  assert.match(page, /generation !== statusGeneration\.current/);
  assert.match(page, /Reset \/ New QR/);
  assert.doesNotMatch(route, /await pairingState\(\)\.catch/);
  assert.match(route, /AbortSignal\.timeout\(60_000\)/);
  assert.match(server, /fetchLatestWaWebVersion\(\{ signal: AbortSignal\.timeout\(8000\) \}\)/);
  assert.match(server, /const versionRejected = code === 405/);
  assert.match(server, /state\.resetPromise = operation\.then/);
  assert.match(server, /Admin WhatsApp pairing reset completed/);
});

test('temporary version lookup failures preserve the last known usable version in both WhatsApp processes', () => {
  for (const name of ['whatsapp-service/server.mjs', 'whatsapp-service/gateway.mjs']) {
    const code = source(name);
    assert.match(code, /fetchLatestWaWebVersion\(\{ signal: AbortSignal\.timeout\(8000\) \}\)\.catch\(\(\) => null\)/);
    assert.match(code, /pairingVersion = pairingVersion \|\| \[2, 3000, 1056715197\]/);
    assert.match(code, /pairingVersionUntil = Date\.now\(\) \+ 5 \* 60_000/);
  }
});

 test('employee queue is claimed atomically, paused before claims, and interrupted leases require review',()=> {
 const worker=source('app/api/internal/site-visit-whatsapp-drain/route.ts');
 assert.match(worker,/if\(!authorized\(request\)\)/);
 assert.match(worker,/queueCommand\(\{action:"claim"\}\)/);
 const queue=source('cloudflare/production/site-visit-queue.mjs');
 assert.match(queue,/wa_controls WHERE singleton=1 AND enabled=1/);
 assert.match(queue,/AND status='pending' RETURNING/);
 assert.match(queue,/status='review'.*expires_at<unixepoch\(\)/);
 assert.match(queue,/status='running' AND lease=\?/);
 const claim=source('cloudflare/production/site-visit-delivery.mjs');
 assert.match(claim,/whatsapp_message_id IS NULL AND whatsapp_sent_at IS NULL/);
 assert.match(claim,/whatsapp_lease_token=\?/);
 const gateway=source('whatsapp-service/gateway.mjs');
 assert.match(gateway,/if \(sendingPaused\(\) \|\| shuttingDown\) return/);
 assert.match(gateway,/if \(employeeDrainRunning\) \{ if \(!fallback\) employeeDrainWakePending = true; return \}/);
 assert.match(gateway,/if \(employeeDrainWakePending\) \{ employeeDrainWakePending = false; void drainEmployeeQueue\(\) \}/);
 });
