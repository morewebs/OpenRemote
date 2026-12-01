// Invoked by the moreweb gateway fixture, or explicitly against the public
// gateway for a rollout smoke check. Only throwaway fixture profiles are used.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'

function loopback(url) {
  const parsed = new URL(url)
  assert.equal(parsed.protocol, 'http:')
  assert.equal(parsed.hostname, '127.0.0.1')
  return parsed.origin
}

const production = process.argv[2] === '--production-smoke'
const liveRelay = production || process.argv[2] === '--preview-live-relay'
const gateway = liveRelay ? 'https://api.moreweb.space' : loopback(process.argv[2])
const browserBin = process.env.OPENREMOTE_GUEST_BROWSER
assert.ok(browserBin, 'Set OPENREMOTE_GUEST_BROWSER to a Chrome or Edge executable.')
const exe = process.platform === 'win32' ? '.exe' : ''
const root = fileURLToPath(new URL('../', import.meta.url))
const daemonBin = resolve(process.env.OPENREMOTE_GUEST_DAEMON ?? join(root, 'daemon', 'target', 'debug', 'openremote-daemon' + exe))
const fixtureBin = join(dirname(daemonBin), 'fixture-agent' + exe)
const temp = await realpath(tmpdir())
const dir = await mkdtemp(join(temp, 'openremote-guest-probe-'))
assert.equal(dirname(resolve(dir)), temp)
const data = join(dir, 'state')
const profile = join(dir, 'browser')
const system = new Set(['path', 'pathext', 'systemroot', 'windir', 'temp', 'tmp', 'appdata', 'localappdata', 'programfiles', 'programfiles(x86)', 'systemdrive', 'comspec', 'display'])
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => system.has(key.toLowerCase()))),
  HOME: dir,
  USERPROFILE: dir,
  OPENREMOTE_DATA_DIR: data,
  OPENREMOTE_GUEST_API: gateway + '/v1/openremote',
  OPENREMOTE_CLOUD_API: 'http://127.0.0.1:9/v1/openremote',
  OPENREMOTE_AUTH_ISSUER: 'http://127.0.0.1:9/v1/auth',
}
for (const app of ['CLAUDE', 'CODEX', 'PI', 'GROK', 'AGY', 'OPENCODE']) env[`OPENREMOTE_${app}_PATH`] = fixtureBin

const children = new Set()
const sessions = new Set()
function launch(bin, args, childEnv = env, cwd = dir) {
  const child = spawn(bin, args, { cwd, env: childEnv, windowsHide: true })
  children.add(child)
  child.once('exit', () => children.delete(child))
  child.once('error', () => children.delete(child))
  child.stderr.resume()
  return child
}
async function stop(child) {
  if (child.exitCode !== null) return
  const exited = new Promise((done) => child.once('exit', done))
  child.stdin.end()
  if (await Promise.race([exited.then(() => true), delay(2500, false)])) return
  child.kill()
  await Promise.race([exited, delay(2500)])
}
async function until(read, failure, timeout = 10000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await read()
    if (value) return value
    await delay(100)
  }
  throw new Error(failure)
}
async function startDesktop() {
  const child = launch(daemonBin, [])
  const lines = createInterface({ input: child.stdout })
  let authority
  let failed = false
  child.once('error', () => { failed = true })
  child.once('exit', () => { failed = true })
  lines.on('line', (line) => { if (line.startsWith('READY ')) authority = line.slice(6) })
  const origin = loopback('http://' + await until(() => {
    assert.ok(!failed, 'desktop daemon exited before READY')
    return authority
  }, 'desktop did not report READY', 20000))
  const token = (await readFile(join(data, 'token'), 'utf8')).trim()
  return {
    child, origin, token,
    async api(path, method = 'GET', body) {
      const reply = await fetch(origin + path, {
        method,
        headers: { Authorization: 'Bearer ' + token, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      })
      assert.ok(reply.ok, `desktop ${path}: HTTP ${reply.status}`)
      return reply.json()
    },
  }
}
async function newPage(devtools, mobile = false) {
  const tab = await fetch(devtools + '/json/new?about:blank', { method: 'PUT' }).then((res) => res.json())
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  sessions.add(ws)
  await new Promise((ok, fail) => {
    ws.addEventListener('open', ok, { once: true })
    ws.addEventListener('error', fail, { once: true })
  })
  let nextId = 0
  const waiters = new Map()
  ws.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data)
    waiters.get(reply.id)?.(reply)
  })
  function send(method, params = {}) {
    const id = ++nextId
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        waiters.delete(id)
        fail(new Error('Browser timed out: ' + method))
      }, 8000)
      waiters.set(id, (reply) => {
        clearTimeout(timer)
        waiters.delete(id)
        if (reply.error) fail(new Error('Browser command failed: ' + method))
        else ok(reply.result)
      })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  if (mobile) await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 840, deviceScaleFactor: 1, mobile: true })
  return {
    send,
    async eval(expression) {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      // An exception object can include the URL of a live fixture invite.
      if (result.exceptionDetails) throw new Error('Unexpected error in browser evaluation.')
      return result.result.value
    },
  }
}


async function unusedPort() {
  const listener = createServer()
  await new Promise((resolve, reject) => listener.listen(0, '127.0.0.1', resolve).once('error', reject))
  const { port } = listener.address()
  await new Promise((resolve, reject) => listener.close((err) => err ? reject(err) : resolve()))
  return port
}

try {
  const desktop = await startDesktop()
  assert.equal((await fetch(desktop.origin + '/pairing/workspace-code', { method: 'POST' })).status, 401)

  await writeFile(join(dir, 'fixture-scenario'), 'plain')
  const chat = await desktop.api('/sessions', 'POST', { request_id: crypto.randomUUID(), harness: 'claude', workspace: dir })
  await until(async () => (await desktop.api('/sessions/' + chat.id)).status === 'idle', 'fixture App did not become ready')
  await desktop.api('/sessions/' + chat.id + '/prompts', 'POST', { request_id: crypto.randomUUID(), text: 'Seed QR conversation' })
  await until(async () => (await desktop.api('/sessions/' + chat.id)).status === 'idle', 'fixture App did not settle')

  let appUrl = 'https://openremote.moreweb.space/app/'
  if (!production) {
    const port = await unusedPort()
    appUrl = 'http://127.0.0.1:' + port + '/app/web.html'
    const vite = launch(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.web.config.js',
      '--port', String(port)], {
      ...env, OPENREMOTE_PAIRING_FIXTURE: gateway, VITE_OPENREMOTE_PAIRING_FIXTURE: 'true',
    }, root)
    vite.stdout.resume()
    await until(async () => (await fetch(appUrl).catch(() => null))?.ok, 'The real web console did not start', 30000)
  }
  const browser = launch(resolve(browserBin), [
    '--headless', '--disable-gpu', '--disable-background-networking', '--disable-extensions',
    '--disable-component-update', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    system.has(key.toLowerCase()) || /^(home|homedrive|homepath|userprofile|username|userdomain|sessionname)$/i.test(key))))
  browser.stdout.resume()
  const port = await until(async () => {
    try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0] }
    catch { return null }
  }, 'Chromium did not start', 30000)
  const tab = await newPage('http://127.0.0.1:' + port, true)
  const { url } = await desktop.api('/pairing/workspace-code', 'POST')
  const invite = new URL(url)
  const room = invite.pathname.split('/').pop()
  const redirect = await fetch(invite, { redirect: 'manual' })
  assert.equal(redirect.status, 307)
  assert.equal(redirect.headers.get('location'), 'https://openremote.moreweb.space/app/?pair=' + room)
  if (!production) {
    const probe = await fetch(new URL('/app/__pairing-fixture/g/' + room, appUrl), {
      method: 'POST', body: 'invalid fixture content type',
    })
    assert.equal(probe.status, 400, 'the dev proxy did not reach the pairing relay')
    const live = await fetch(invite, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: '{}' })
    assert.equal(live.status, 404, 'the relay did not deliver a frame to the paired desktop')
  }
  await tab.send('Page.navigate', { url: production ? url : appUrl + '?pair=' + room + invite.hash })
  await until(() => tab.eval("[...document.querySelectorAll('button')].some(b => b.textContent === 'Connect phone')"),
    'Web pairing confirmation did not appear', 30000)
  assert.equal(await tab.eval("location.hash === '' && location.pathname.startsWith('/app/')"), true)
  await tab.eval("[...document.querySelectorAll('button')].find(b => b.textContent === 'Connect phone').click(); true")
  await until(() => tab.eval("!!document.querySelector('.web-shell .nc-send')"), 'Pairing did not open the same New Chat shell', 15000)
    .catch(async (error) => {
      const diagnostics = await tab.eval(`({
        shell: !!document.querySelector('.web-shell'), heading: document.querySelector('h1')?.textContent,
        problem: document.querySelector('[role="alert"], .web-loading-error')?.textContent,
        relayStatus: performance.getEntriesByType('resource')
          .filter(entry => entry.name.includes('/g/')).map(entry => ({
            local: new URL(entry.name).origin === location.origin, status: entry.responseStatus,
          })),
        visible: document.body.innerText.slice(0, 350),
      })`)
      throw new Error(error.message + ': ' + JSON.stringify(diagnostics))
    })
  assert.equal(await tab.eval("!document.body.innerText.includes('Connect as guest')"), true)
  const click = async (selector) => {
    const point = await tab.eval(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)})
      if (!button || button.disabled) return null
      const rect = button.getBoundingClientRect()
      const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2
      const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2
      return button.contains(document.elementFromPoint(x, y)) ? {x, y} : null
    })()`)
    if (!point) return false
    await tab.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await tab.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    return true
  }
  assert.equal(await tab.eval(`(() => {
    const header = document.querySelector('.web-titlebar--phone')
    return !!document.querySelector('.newchat.is-phone') &&
      !!header && [...header.querySelectorAll('button')].every(button => button.offsetWidth >= 44)
  })()`), true, 'phone should use the native-style composer and touch bar')
  await until(() => click('button[aria-label="Chat options"]'), 'Phone composer options could not be tapped')
  assert.equal(await tab.eval("document.querySelector('.newchat').hasAttribute('data-options-open')"), true)
  await click('button[aria-label="Chat options"]')
  const openSidebar = () => click('button[aria-label="Expand the sidebar"]')
  await openSidebar()
  await until(() => tab.eval("document.querySelector('.drawer-open .sidebar')?.innerText.includes('Seed QR conversation')"),
    'The shared sidebar did not list the local chat', 20000)
  assert.equal(await tab.eval("document.querySelector('.app-body').inert"), true)
  await until(() => click('button[aria-label="Close chat sidebar"]'), 'The shifted page could not close the drawer')
  assert.equal(await tab.eval("!!document.querySelector('.drawer-open')"), false)
  await until(() => tab.eval("Math.abs(document.querySelector('.app-sheet').getBoundingClientRect().left) < 1"),
    'The closed drawer did not return the page to its resting position')
  assert.equal(await openSidebar(), true, 'The resting sidebar control must be tappable')
  await until(() => tab.eval("!!document.querySelector('.drawer-open')"), 'Chat sidebar did not reopen on touch')
  const row = `.sidebar button[data-chat-row="${chat.id}"]`
  await until(() => tab.eval(`!!document.querySelector(${JSON.stringify(row)})`), 'The chat row is missing')
  await tab.eval(`document.querySelector(${JSON.stringify(row)}).scrollIntoView({block:'center'}); true`)
  await until(() => click(row), 'The first touch on the chat row did not reach the drawer', 4000).catch(async (error) => {
    const geometry = await tab.eval(`(() => {
      const node = document.querySelector(${JSON.stringify(row)})
      const rect = node.getBoundingClientRect()
      const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2
      const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2
      return { rect: rect.toJSON(), top: document.elementFromPoint(x, y)?.className,
        sidebar: getComputedStyle(node.closest('.sidebar')).visibility,
        frame: document.querySelector('.app-frame').className }
    })()`)
    throw new Error(error.message + ': ' + JSON.stringify(geometry))
  })
  await until(() => tab.eval("!!document.querySelector('.main textarea') && document.querySelector('.main').innerText.includes('Seed QR conversation')"),
    'The shared chat view did not open', 30000)
  await until(() => tab.eval("Math.abs(document.querySelector('.app-sheet').getBoundingClientRect().left) < 1"),
    'The conversation did not settle after the drawer closed')
  assert.equal(await tab.eval('document.documentElement.scrollWidth <= innerWidth'), true)
  assert.equal(await tab.eval("!document.querySelector('.drawer-open') && !!document.querySelector('.cv-foot.is-compact-composer')"), true)
  await tab.eval("document.querySelector('.main textarea').focus(); true")
  await tab.send('Input.insertText', { text: 'Reply from the shared Web composer' })
  await until(() => click('button[aria-label="Send message"]'), 'The reply button could not be tapped')
  await until(() => tab.eval("document.querySelector('.main').innerText.includes('Reply from the shared Web composer')"),
    'The shared composer did not deliver a reply', 12000).catch(async (error) => {
      const details = await tab.eval(`({
        draft: document.querySelector('.main textarea')?.value,
        error: document.querySelector('.cv-error-line')?.textContent,
        send: document.querySelector('.main .nc-send')?.getAttribute('aria-label'),
        shell: document.querySelector('.app-frame')?.className,
      })`)
      throw new Error(error.message + ': ' + JSON.stringify(details))
    })
  if (process.env.OPENREMOTE_GUEST_PHONE_SCREENSHOT) {
    const { data } = await tab.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(process.env.OPENREMOTE_GUEST_PHONE_SCREENSHOT, Buffer.from(data, 'base64'))
  }
  await tab.eval("document.querySelector('.web-tb-toggle[aria-label=Back]').click(); true")
  await until(() => tab.eval("!!document.querySelector('textarea[placeholder=\"Describe the task\"]')"),
    'Back did not return to the shared New Chat view')
  await tab.eval("document.querySelector('textarea[placeholder=\"Describe the task\"]').focus(); true")
  await tab.send('Input.insertText', { text: 'Start a chat from the QR console' })
  await until(() => tab.eval("document.querySelector('button[aria-label=\"Start chat\"]')?.disabled === false"),
    'New Chat did not become writable')
  await tab.eval("document.querySelector('button[aria-label=\"Start chat\"]').click(); true")
  await until(async () => (await desktop.api('/sessions')).some(row => row.title === 'Start a chat from the QR console'),
    'The Web console did not start a real chat on the paired computer', 30000)
  await tab.send('Page.reload')
  await until(() => tab.eval("!!document.querySelector('.web-shell .nc-send')"), 'The saved pairing did not reopen Web', 30000)
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 680, deviceScaleFactor: 1, mobile: true })
  await until(() => tab.eval("innerWidth === 320 && document.documentElement.scrollWidth === 320 && !!document.querySelector('.newchat.is-phone')"),
    'The Web workspace overflowed at 320px')
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 840, deviceScaleFactor: 1, mobile: false })
  await until(() => tab.eval("!!document.querySelector('.app-body .sidebar') && !document.querySelector('.web-titlebar--phone, .newchat.is-phone')"),
    'Desktop layout did not return after widening the browser')
  const paired = await desktop.api('/pairing/phones')
  assert.equal(paired.phones.length, 1)
  assert.equal(paired.phones[0].workspace, true)
  await desktop.api('/pairing/phones/' + paired.phones[0].id + '/revoke', 'POST')
  console.log('QR Web passed: touch drawer and composer, real send and New Chat, saved reload, 320px layout, and desktop resize.')
  await tab.send('Browser.close').catch(() => {})
} finally {
  for (const ws of sessions) ws.close()
  await Promise.all([...children].map(stop))
  await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
}
