import assert from 'node:assert/strict'
import test from 'node:test'
import { finishSignInHandoff, copySignInLink } from './cloud-sign-in.js'

const authorize_url = 'https://account.example.test/authorize'

test('a refused or failed phone browser handoff keeps the authorization link', async () => {
  const started = { authorize_url, opened: true }
  for (const open of [() => false, async () => { throw new Error('No browser available') }]) {
    const result = await finishSignInHandoff(started, open)
    assert.deepEqual(result, { authorize_url, opened: false })
  }
})

test('a successful phone handoff passes the link to the sign-in browser', async () => {
  const result = await finishSignInHandoff({ authorize_url }, async (url, options) => {
    assert.equal(url, authorize_url)
    assert.deepEqual(options, { signIn: true })
    return true
  })
  assert.deepEqual(result, { authorize_url, opened: true })
})

test('the desktop keeps the daemon handoff result unchanged', async () => {
  const started = { authorize_url, opened: true }
  assert.equal(await finishSignInHandoff(started), started)
})

test('clipboard denial or unavailability is a recoverable copy failure', async () => {
  assert.equal(await copySignInLink(authorize_url), false)
  assert.equal(await copySignInLink(authorize_url, {
    async writeText() { throw new Error('Clipboard denied') },
  }), false)
  assert.equal(await copySignInLink(authorize_url, {
    async writeText(text) { assert.equal(text, authorize_url) },
  }), true)
})
