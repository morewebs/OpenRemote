// Run against Vite and a disposable Chromium instance with DevTools enabled.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const origin = process.env.OPENREMOTE_DEV_URL ?? 'http://127.0.0.1:5175'
const cdp = 'http://127.0.0.1:' + (process.env.OPENREMOTE_CDP_PORT ?? '9444')
const target = await fetch(cdp + '/json/new?about:blank', { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
let id = 0
const pending = new Map()
ws.addEventListener('message', ({ data }) => {
  const msg = JSON.parse(data)
  pending.get(msg.id)?.(msg)
})
async function send(method, params) {
  const request = ++id
  const result = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('DevTools timed out: ' + method)), 5000)
    pending.set(request, (msg) => { clearTimeout(timeout); resolve(msg) })
    ws.send(JSON.stringify({ id: request, method, params }))
  }).finally(() => pending.delete(request))
  if (result.error) throw new Error(result.error.message)
  return result.result
}
async function evaluate(expression) {
  const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  assert.ok(!reply.exceptionDetails, reply.exceptionDetails?.exception?.description)
  return reply.result.value
}
const button = (label) =>
  `[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`
const has = (label) => evaluate(`!!${button(label)}`)
const click = (label) => evaluate(`${button(label)}.click()`)
async function until(check, label) {
  const deadline = Date.now() + 4000
  while (!(await check())) {
    assert.ok(Date.now() < deadline, label)
    await sleep(40)
  }
}
const install = '/cloud/enrollments'
const signIn = '/cloud/signin'
const browserLink = 'https://account.example.test/authorize'
async function visit(query = '') {
  await send('Page.navigate', { url: origin + '/scripts/fixtures/add-machine.html' + query })
  await until(() => evaluate('!!document.querySelector(".enroll-machine [role=alert]")'), 'missing enrollment error')
}
try {
  await visit()
  assert.equal(await has('Sign in to Cloud'), true, 'a Cloud 401 must offer sign-in, not just another mint')
  assert.equal(await has('Try again'), false)
  assert.deepEqual(await evaluate('fixture.calls'), [['POST', install]], 'opening the dialog should mint only once')
  await evaluate('fixture.opened = false')
  await click('Sign in to Cloud')
  await until(() => has('Copy link'), 'browser failure must leave a copyable sign-in link')
  assert.equal(await evaluate('fixture.autoOpen'), true, 'sign-in should ask the daemon to open the browser')
  await click('Open page')
  assert.deepEqual(await evaluate('fixture.opens'), [browserLink])
  await evaluate('fixture.copyBlocked = true')
  await click('Copy link')
  await until(() => evaluate('!!document.querySelector(".enroll-machine-link input")'), 'failed clipboard should reveal the link')
  assert.equal(await evaluate('document.querySelector(".enroll-machine-link input").value'), browserLink)
  await evaluate('fixture.copyBlocked = false')
  await click('Copy link')
  await until(() => evaluate('fixture.copies.length === 1'), 'link did not copy')
  assert.equal(await evaluate('fixture.copies[0]'), browserLink)
  assert.deepEqual(await evaluate('fixture.calls'), [['POST', install], ['POST', signIn]])
  // A stale beat, or a cancellation returning to the old online state,
  // must not trigger enrollment. The same-account sign-in can stay online.
  await evaluate('fixture.publish(fixture.revision - 1, "connecting")')
  await sleep(100)
  await evaluate('fixture.publish(fixture.revision)')
  await sleep(100)
  assert.deepEqual(await evaluate('fixture.calls'), [['POST', install], ['POST', signIn]])
  await evaluate('fixture.completeSignIn()')
  await until(() => has('Copy command'), 'install command did not appear automatically after browser sign-in')
  assert.equal(await has('Get install command'), false)
  await evaluate('fixture.publish(fixture.revision)')
  await click('Copy command')
  await until(() => has('Copied'), 'install command did not copy')
  assert.equal(await evaluate('fixture.copies[1]'), 'sh -s -- fixture-install-code')
  assert.deepEqual(await evaluate('fixture.calls'), [
    ['POST', install], ['POST', signIn], ['POST', install],
  ])
  for (const failure of ['daemon', 'service']) {
    await visit('?failure=' + failure)
    assert.equal(await has('Try again'), true, failure + ' failure remains retryable')
    assert.equal(await has('Sign in to Cloud'), false)
  }
  console.log('Add a machine: Cloud sign-in, browser and clipboard fallbacks, enrollment and ordinary retries passed')
} catch (error) {
  console.error(await evaluate('({ calls: window.fixture?.calls, dialog: document.querySelector("[role=dialog]")?.innerText })'))
  throw error
} finally {
  ws.close()
  await fetch(cdp + '/json/close/' + target.id)
}
