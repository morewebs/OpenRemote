import assert from 'node:assert/strict'
import test from 'node:test'
import { relayAppSignIn } from './app-signin.js'

test('the relay emits the receipt and later beats in order, even after a dropped read', async () => {
  const received = []
  const waits = []
  const first = { running: true, lines: [] }
  const challenge = { running: true, lines: ['https://example.com/device'] }
  const finished = { running: false, done: { ok: true } }
  let polls = 0
  const api = {
    startSignIn: async (id) => {
      assert.equal(id, 'grok')
      return { result: first }
    },
    signInView: async (_, signal) => {
      assert.equal(signal.aborted, false)
      if (++polls === 1) throw Error('temporary error')
      return polls === 2 ? challenge : finished
    },
  }
  const relay = relayAppSignIn(api, 'grok', {
    wait: async (ms) => waits.push(ms),
    onBeat: (beat) => received.push(beat),
    onSettled: async () => received.push('refreshed'),
  })
  assert.equal(await relay.promise, finished)
  assert.deepEqual(waits, [800, 800, 800])
  assert.deepEqual(received, [first, challenge, finished, 'refreshed'])
})

test('an in-flight read after cancellation never reaches the closed dialog', async () => {
  const received = []
  let resolvePoll
  let polling
  const started = new Promise((resolve) => { polling = resolve })
  const relay = relayAppSignIn({
    startSignIn: async () => ({ running: true }),
    signInView: async (_, signal) => {
      polling(signal)
      return new Promise((resolve) => { resolvePoll = resolve })
    },
  }, 'claude', { wait: async () => {}, onBeat: (beat) => received.push(beat) })
  const signal = await started
  relay.cancel()
  resolvePoll({ running: false, done: { ok: true } })
  assert.equal(signal.aborted, true)
  assert.equal(await relay.promise, undefined)
  assert.deepEqual(received, [{ running: true }])
})
