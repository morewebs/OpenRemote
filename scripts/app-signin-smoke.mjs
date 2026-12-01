// Real dialog, with a stub login relay and no provider requests.
// With Vite running: node scripts/app-signin-smoke.mjs <Chrome or Edge path>
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const bin = process.argv[2]
assert.ok(bin, 'Pass the path to Chrome, Chromium or Edge')
const origin = process.env.OPENREMOTE_DEV_URL ?? 'http://127.0.0.1:5175'
const profile = await mkdtemp(join(tmpdir(), 'openremote-app-signin-'))
const browser = spawn(bin, [
  '--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' })
const closed = new Promise((resolve) => browser.once('close', resolve))
let launchError
browser.on('error', (error) => { launchError = error })
let ws
async function until(check, label) {
  const deadline = Date.now() + 10000
  for (;;) {
    const result = await check()
    if (result) return result
    assert.ok(Date.now() < deadline, label)
    await sleep(50)
  }
}
try {
  const port = await until(async () => {
    if (launchError) throw launchError
    return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0]
  }, 'Chromium did not start')
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())
  ws = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data)
    pending.get(response.id)?.(response)
  })
  const send = async (method, params) => {
    const id = ++nextId
    const result = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out: ' + method)), 10000)
      pending.set(id, (value) => { clearTimeout(timeout); resolve(value) })
      ws.send(JSON.stringify({ id, method, params }))
    }).finally(() => pending.delete(id))
    if (result.error) throw new Error(result.error.message)
    return result.result
  }
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description)
    return response.result.value
  }
  const visit = async (query = '') => {
    await send('Page.navigate', { url: origin + '/scripts/fixtures/app-signin.html' + query })
    await until(() => evaluate('!!window.fixture?.setApp'), 'the fixture did not boot')
  }
  const click = (label) => evaluate(`
    [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === ${JSON.stringify(label)}).click()
  `)
  const openCount = () => evaluate('fixture.calls.opens.length')
  const dialogText = () => evaluate('document.querySelector("[role=dialog]")?.textContent ?? ""')
  const start = (id, accountId) => evaluate(`fixture.setApp(${JSON.stringify({ id, accountId })})`)
  const beat = (view) => evaluate(`fixture.beat(${JSON.stringify(view)})`)
  const live = (lines) => ({ running: true, lines })
  const claude = 'https://claude.example.com/oauth/authorize?code_challenge=test'

  await visit()
  await start('claude')
  await until(() => evaluate('fixture.beat !== null'), 'the sign-in relay did not start')
  await beat(live(['Listening on http://localhost:38917', 'Open ' + claude, 'Paste your authorization code:']))
  await until(async () => await openCount() === 1, 'OpenRemote did not open the sign-in page automatically')
  await beat(live(['Open ' + claude, 'Paste your authorization code:', 'Waiting']))
  await sleep(150)
  assert.equal(await openCount(), 1, 'a repeated poll must not reopen the browser')
  assert.equal(await evaluate('fixture.calls.starts'), 1, 'StrictMode must not start a second login')
  await click('Copy link')
  assert.deepEqual(await evaluate('fixture.calls.copies'), [claude])
  await click('Open page')
  await until(async () => await openCount() === 2, 'manual browser open failed')

  if (process.env.OPENREMOTE_SIGNIN_SCREENSHOT) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(process.env.OPENREMOTE_SIGNIN_SCREENSHOT, Buffer.from(data, 'base64'))
  }
  await beat({ ...live(['Open ' + claude]), running: false, done: { ok: false, text: 'login timed out after ten minutes' } })
  await until(async () => (await dialogText()).includes('Sign-in link expired'), 'timeout does not have a clear recovery state')
  assert.ok(!(await dialogText()).includes('Open page'), 'an expired link must not remain actionable')
  await click('Try again')
  await until(async () => await evaluate('fixture.calls.starts') === 2, 'retry did not start a new login')
  await beat(live(['Open ' + claude]))
  await until(async () => await openCount() === 3, 'a new attempt did not open the page')
  await evaluate('fixture.setApp(null)')
  await until(async () => !(await dialogText()), 'dialog did not unmount')

  await start('codex', 'test-account')
  await until(async () => await evaluate('fixture.calls.starts') === 3, 'managed sign-in did not start')
  const codex = 'https://auth.openai.com/codex/device'
  await beat(live([codex, 'TEST-1234']))
  await until(async () => await openCount() === 4, 'managed account did not open its device URL')
  await click('Copy code')
  await click('Copy link')
  assert.deepEqual(await evaluate('fixture.calls.copies'), [claude, 'TEST-1234', codex])

  await visit('?web')
  await evaluate('fixture.blocked = true; fixture.copyBlocked = true')
  await start('grok')
  await until(() => evaluate('fixture.beat !== null'), 'web sign-in did not start')
  const grok = 'https://grok.example.com/device'
  await beat(live([grok]))
  await until(async () => (await dialogText()).includes('Couldn’t open'), 'blocked popup did not offer recovery')
  await click('Copy link')
  await until(() => evaluate('document.querySelector("input[readonly]")?.value'), 'clipboard failure did not show a selectable link')
  assert.equal(await evaluate('document.querySelector("input[readonly]").value'), grok)
  await evaluate('fixture.blocked = false')
  await click('Open page')
  assert.deepEqual(await evaluate('fixture.calls.opens'), [grok])
  console.log('App sign-in smoke passed (automatic and manual open, copy, expiry, retry, managed code, blocked popup)')
} finally {
  ws?.close()
  browser.kill()
  await closed
  await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 })
}
