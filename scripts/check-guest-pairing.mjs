// Invoked by the moreweb gateway fixture. No account, public relay, or
// installed OpenRemote profile participates in this test.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'

function loopback(url) {
  const parsed = new URL(url)
  assert.equal(parsed.protocol, 'http:')
  assert.equal(parsed.hostname, '127.0.0.1')
  return parsed.origin
}

const gateway = loopback(process.argv[2])
const ui = process.env.OPENREMOTE_GUEST_UI_URL && loopback(process.env.OPENREMOTE_GUEST_UI_URL)
const browserBin = process.env.OPENREMOTE_GUEST_BROWSER
assert.ok(!ui || browserBin, 'Set OPENREMOTE_GUEST_BROWSER to test the Vite UI.')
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
function launch(bin, args, childEnv = env) {
  const child = spawn(bin, args, { cwd: dir, env: childEnv, windowsHide: true })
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
    async api(path, method = 'GET') {
      const reply = await fetch(origin + path, { method, headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000) })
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

// Exercise the exact served script and Web Crypto when a Chromium GUI or
// headless profile cannot run. This deliberately does not test rendering.
function scriptPage(storage) {
  let context
  const element = (hidden = false) => ({
    hidden, textContent: '', value: '', children: [],
    click() { this.onclick?.() },
    append(node) { this.children.push(node) },
    replaceChildren() { this.children = [] },
  })
  return {
    async send(method, { url }) {
      assert.equal(method, 'Page.navigate')
      const location = new URL(url)
      assert.equal(location.origin, gateway)
      const response = await fetch(location)
      assert.equal(response.status, 200)
      const html = await response.text()
      const source = html.split('<script>')[1]?.split('</script>')[0]?.replace(/\r\n?/g, '\n')
      assert.ok(source, 'guest HTML has no companion script')
      const integrity = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))).toString('base64')
      assert.ok(response.headers.get('content-security-policy').includes(`script-src 'sha256-${integrity}'`))
      const elements = new Map([...html.matchAll(/<[^>]*\bid="([^"]+)"([^>]*)>/g)]
        .map(([, id, tail]) => [id, element(/\bhidden\b/.test(tail))]))
      context = createContext({
        location,
        history: { replaceState() { location.hash = '' } },
        document: {
          getElementById: (id) => elements.get(id),
          createElement: () => element(),
          querySelector: () => null,
        },
        localStorage: {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => storage.set(key, value),
          removeItem: (key) => storage.delete(key),
        },
        fetch: (path, options) => {
          const target = new URL(path, gateway)
          assert.equal(target.origin, gateway)
          return fetch(target, options)
        },
        crypto, TextEncoder, TextDecoder, atob, btoa, AbortSignal, DOMException,
      })
      runInContext(source, context)
    },
    eval: (expression) => runInContext(expression, context),
  }
}

try {
  let desktop = await startDesktop()
  const unauth = await fetch(desktop.origin + '/pairing/code', { method: 'POST' })
  assert.equal(unauth.status, 401)
  let devtools
  if (browserBin) {
    const browser = launch(resolve(browserBin), [
      '--headless', '--disable-gpu', '--disable-background-networking', '--disable-extensions',
      '--disable-component-update', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
    ], Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      system.has(key.toLowerCase()) || /^(home|homedrive|homepath|userprofile|username|userdomain|sessionname)$/i.test(key))))
    browser.stdout.resume()
    let browserStartup = ''
    const captureStartup = (data) => { browserStartup = (browserStartup + data).slice(-1200) }
    browser.stderr.on('data', captureStartup)
    const port = await until(async () => {
      const address = browserStartup.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)
      if (address) return address[1]
      try {
        const line = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]
        return /^\d+$/.test(line) ? line : null
      } catch { return null }
    }, 'Chromium fixture did not start', 15000).catch((error) => {
      // The browser has only loaded about:blank at this point.
      throw new Error(`${error.message} (exit ${browser.exitCode ?? 'running'}). ${browserStartup}`)
    })
    browser.stderr.off('data', captureStartup)
    devtools = 'http://127.0.0.1:' + port
  }
  let view
  if (ui) {
    view = await newPage(devtools)
    const inject = `localStorage.setItem('openremote-daemon-token', ${JSON.stringify(desktop.token)});
      localStorage.setItem('openremote-daemon-url', ${JSON.stringify(desktop.origin)});
      localStorage.setItem('openremote-onboarded', '1');`
    await view.send('Emulation.setDeviceMetricsOverride', { width: 1028, height: 860, deviceScaleFactor: 1, mobile: false })
    await view.send('Page.navigate', { url: ui + '/' })
    await until(() => view.eval(`location.origin === ${JSON.stringify(ui)} && document.readyState === 'complete'`), 'Vite UI did not load')
    await view.eval(inject)
    await view.send('Page.reload')
    await until(() => view.eval('!!document.querySelector(\'button[aria-label="Mobile"]\')'), 'Mobile shortcut did not appear', 30000)
      .catch(async (error) => {
        const diagnostics = await view.eval(`({
          title: document.title, ready: document.readyState,
          mounted: !!document.querySelector('.app-frame'),
          hasShortcuts: !!document.querySelector('.sb-foot'),
          heading: document.querySelector('h1,h2')?.textContent?.slice(0, 80),
        })`)
        throw new Error(error.message + ': ' + JSON.stringify(diagnostics))
      })
    await view.eval('document.querySelector(\'button[aria-label="Mobile"]\').click()')
    await until(() => view.eval("document.body?.innerText.includes('No guest phones yet.')"), 'Mobile did not show the guest empty state', 18000)
    assert.equal((await desktop.api('/pairing/phones')).invite_active, false, 'visiting the view must not mint an invite')
    await view.eval("[...document.querySelectorAll('button')].find(b => b.innerText.includes('Create pairing code')).click()")
    await until(() => view.eval("!!document.querySelector('[aria-label=\"Guest pairing QR code\"]')"), 'create did not show a QR')
    await view.eval("[...document.querySelectorAll('button')].find(b => b.innerText === 'Cancel code').click()")
    await until(() => view.eval("document.body.innerText.includes('Pairing code canceled.')"), 'cancel did not confirm')
    assert.equal((await desktop.api('/pairing/phones')).invite_active, false)
    if (process.env.OPENREMOTE_GUEST_SCREENSHOT) {
      const { data } = await view.send('Page.captureScreenshot', { format: 'png' })
      await writeFile(process.env.OPENREMOTE_GUEST_SCREENSHOT, Buffer.from(data, 'base64'))
    }
    console.log('Mobile UI: explicit QR creation and cancellation, distinct Guest and Cloud sections.')
  }
  const mint = await desktop.api('/pairing/code', 'POST')
  assert.ok(mint.url.startsWith(gateway + '/v1/openremote/g/'))
  const storage = new Map()
  const openPhone = () => devtools ? newPage(devtools, true) : scriptPage(storage)
  const phone = await openPhone()
  await phone.send('Page.navigate', { url: mint.url })
  await until(() => phone.eval("document.getElementById('join')?.hidden === false"), 'phone did not reach Guest access')
  assert.equal(await phone.eval("location.hash === '' && !document.querySelector('input[type=password]')"), true)
  await phone.eval("document.getElementById('name').value = 'Fixture phone'; document.getElementById('pair').click(); true")
  await until(() => phone.eval("document.getElementById('home')?.hidden === false"), 'guest did not connect')
  const paired = await desktop.api('/pairing/phones')
  assert.equal(paired.phones.length, 1)
  assert.equal(paired.phones[0].name, 'Fixture phone')
  assert.equal(paired.invite_active, false)
  if (view) await until(() => view.eval("document.querySelector('.guest-list')?.innerText.includes('Fixture phone')"), 'phone did not reach the roster')

  const replay = await openPhone()
  await replay.send('Page.navigate', { url: mint.url })
  await until(() => replay.eval("document.getElementById('join')?.hidden === false"), 'replay page did not load')
  await replay.eval("document.getElementById('pair').click(); true")
  await until(() => replay.eval("document.getElementById('error')?.textContent.includes('already used')"), 'the spent code was not rejected')

  await stop(desktop.child)
  desktop = await startDesktop()
  await until(async () => (await desktop.api('/pairing/phones')).relay_online, 'guest relay did not reconnect')
  const bookmark = new URL(mint.url)
  bookmark.hash = ''
  await phone.send('Page.navigate', { url: bookmark.href })
  await until(() => phone.eval("document.getElementById('home')?.hidden === false"), 'saved phone did not reconnect')

  // Keep a second invite active so the relay can return a definite 404 for
  // the revoked key instead of reporting an offline last-guest host.
  await desktop.api('/pairing/code', 'POST')
  await desktop.api('/pairing/phones/' + paired.phones[0].id + '/revoke', 'POST')
  await phone.eval("document.getElementById('refresh').click(); true")
  await until(() => phone.eval("document.getElementById('error')?.textContent.includes('no longer has access')"), 'revoked phone could still read')
  assert.equal((await desktop.api('/pairing/phones')).phones.length, 0)
  await desktop.api('/pairing/cancel', 'POST')
  await until(async () => !(await desktop.api('/pairing/phones')).relay_online, 'idle guest relay did not close')
  console.log(`Guest flow (${devtools ? 'Chromium' : 'served script + Web Crypto'}): paired without sign-in, rejected replay, survived restart, revoked access, and closed the idle relay.`)
  if (devtools) await phone.send('Browser.close').catch(() => {})
} finally {
  for (const ws of sessions) ws.close()
  await Promise.all([...children].map(stop))
  await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
}
