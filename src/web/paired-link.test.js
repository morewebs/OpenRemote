import assert from 'node:assert/strict'
import test from 'node:test'
import { createPairedLink, pairingRoute } from './paired-link.js'

test('QR room selects pairing without passing the invite secret into history', () => {
  const room = 'A'.repeat(22)
  const invite = 'A'.repeat(43)
  const url = new URL(`https://openremote.moreweb.space/app/?pair=${room}#${invite}`)
  let next
  assert.deepEqual(pairingRoute(url, { replaceState: (_a, _b, target) => { next = target } }), { room, invite })
  assert.equal(next, `/app/?pair=${room}`)
  assert.equal(pairingRoute(new URL('https://openremote.moreweb.space/app/?code=oauth'), {}), null)
})

test('the paired transport is bound to one machine, without account credentials', async () => {
  const room = 'A'.repeat(22)
  const storage = { getItem: () => null, setItem: () => assert.fail('must not save an invalid pairing') }
  const link = createPairedLink(room, {
    storage,
    fetcher: async (target, options) => {
      assert.equal(target, 'https://api.moreweb.space/v1/openremote/g/' + room)
      assert.equal(options.credentials, 'omit')
      assert.equal(options.redirect, 'error')
      assert.equal(options.headers.Authorization, undefined)
      assert.ok(!options.body.includes('Phone browser'))
      return new Response(null, { status: 404 })
    },
  })
  assert.throws(() => link.fetchFor('some-other-machine'), /different computer/)
  await assert.rejects(link.connect('A'.repeat(43), 'Phone browser'), /expired, was already used/)
})
