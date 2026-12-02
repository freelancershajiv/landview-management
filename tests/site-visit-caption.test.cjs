const assert = require('node:assert/strict')
const test = require('node:test')
const delivery = import('../whatsapp-service/group-delivery.mjs')
const photo = { mimeType: 'image/jpeg', base64: 'AQID', caption: 'Evidence photo' }
function mock() {
  const calls = []
  return { calls, send: async (jid, content, options) => {
    calls.push({ jid, content, options })
    return { key: { id: options?.messageId || 'test-id' } }
  } }
}
test('one Site Visit photo carries the complete message in a single send', async () => {
  const { sendDirectGroupPayload } = await delivery
  const { calls, send } = mock()
  const message = 'Visit details\\nLocation and notes'
  const result = await sendDirectGroupPayload(send, 'group', message, [photo], 'visit-1')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].content.caption, message)
  assert.ok(Buffer.isBuffer(calls[0].content.image))
  assert.equal(result.mediaCount, 1)
})
test('additional photos have their own captions, and retries use stable IDs', async () => {
  const { sendDirectGroupPayload } = await delivery
  const { calls, send } = mock()
  const first = await sendDirectGroupPayload(send, 'group', 'Visit', [photo, photo], 'visit-2')
  const retry = await sendDirectGroupPayload(send, 'group', 'Visit', [photo, photo], 'visit-2')
  assert.equal(calls.length, 4)
  assert.equal(calls[0].content.caption, 'Visit')
  assert.equal(calls[1].content.caption, 'Evidence photo')
  assert.deepEqual(first, retry)
  assert.ok(calls.every(({content}) => !('text' in content)))
})
test('no-photo visits remain text-only', async () => {
  const { sendDirectGroupPayload } = await delivery
  const { calls, send } = mock()
  await sendDirectGroupPayload(send, 'group', 'Visit', [], 'visit-3')
  assert.deepEqual(calls.map(c => c.content), [{ text: 'Visit' }])
})
test('client notification uses captioned media without separate text', async () => {
  const { sendCaptionedPhotos } = await delivery
  const { calls, send } = mock()
  await sendCaptionedPhotos(send, 'client', 'Client visit', [{image: Buffer.from([1]), mimeType: 'image/jpeg', caption: 'Photo'}], 'client-1')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].content.caption, 'Client visit')
  assert.equal(calls[0].content.mimetype, 'image/jpeg')
})

test('missing provider acknowledgement cannot be mistaken for a successful send', async () => { const {sendCaptionedPhotos}=await delivery;let sends=0;await assert.rejects(()=>sendCaptionedPhotos(async()=>{sends++;return {};},'mock','mock',[], 'mock-id'),/acknowledgement ID missing/);assert.equal(sends,1);});
