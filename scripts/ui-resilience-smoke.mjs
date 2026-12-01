// Real desktop and web entry points, with an isolated Chromium profile and
// a fixture daemon. Run: node scripts/ui-resilience-smoke.mjs <browser exe>
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { createMockBackend } from './mock-preview/backend.mjs'

const browserBin = process.argv[2]
assert.ok(browserBin, 'Pass the path to Chrome, Chromium or Edge')

async function until(check, label, timeout = 10000) {
  const deadline = Date.now() + timeout
  for (;;) {
    const result = await check()
    if (result) return result
    assert.ok(Date.now() < deadline, label)
    await sleep(50)
  }
}

const backend = createMockBackend()
let daemonMode = 'healthy'
let badReads = 0
let bundleUnavailable = false
let phoneProjects = null
const server = await createServer({
  configFile: false,
  plugins: [{
    name: 'resilience-fixture',
    enforce: 'pre',
    configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        if (bundleUnavailable && /^\/src\/(web-)?main\.jsx(?:\?|$)/.test(req.url)) {
          res.writeHead(503)
          return res.end()
        }
        if (!req.url.startsWith('/__fixture/')) return next()
        req.url = req.url.slice('/__fixture'.length)
        if (phoneProjects && req.method === 'GET') {
          const json = (body, status = 200) => {
            res.writeHead(status, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify(body))
          }
          const phone = { id: 'phone', kind: 'desktop', platform: 'android', online: true }
          const computers = ['desktop', 'laptop', 'workstation'].map(id => ({
            id, name: id.toUpperCase(), kind: 'machine', platform: 'windows', online: true,
          }))
          const chat = { harness: 'codex', status: 'idle', workspace: '/test/Shared Project' }
          switch (req.url) {
            case '/cloud': return json({ state: 'online', device: phone, account: { id: 'fixture' } })
            case '/cloud/devices': return json({ devices: [phone, ...computers] })
            case '/sessions': return json([
              ...computers.map(({ id }) => ({ ...chat, id, executor: id, title: id + ' project chat' })),
              ...Array.from({ length: 20 }, (_, i) => ({
                ...chat, id: 'flat-' + i, executor: computers[i % 3].id, workspace: null, title: 'Unfiled chat ' + i,
              })),
              { ...chat, id: 'private', title: 'Private chat should not appear' },
            ])
            case '/projects': return json([])
            case '/devices/desktop/projects':
            case '/devices/laptop/projects':
            case '/devices/workstation/projects':
              if (req.url.includes('/laptop/') && phoneProjects === 'failed') {
                return json({ error: 'Peer temporarily unavailable' }, 503)
              }
              return json([{ id: 'shared', folders: [chat.workspace] }])
          }
        }
        if (daemonMode === 'down') {
          res.writeHead(503, { 'Content-Type': 'application/json' })
          return res.end('{"error":"Fixture daemon stopped"}')
        }
        if (daemonMode === 'malformed' && req.url === '/sessions') {
          badReads += 1
          res.writeHead(200, { 'Content-Type': 'application/json' })
          return res.end('{"sessions":[]}')
        }
        return backend.handle(req, res)
      })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        if (path === '/web.html') return html
        return [{
          tag: 'script', attrs: { type: 'module' }, injectTo: 'head-prepend', children: `
            import { mockIPC, mockWindows } from '@tauri-apps/api/mocks'
            mockWindows('main')
            localStorage.setItem('openremote-onboarded', '1')
            const ready = { url: location.origin + '/__fixture', token: 'fixture-only' }
            mockIPC(cmd => {
              if (cmd === 'daemon_info') return ready
              if (cmd === 'browser_features') return {}
              return null
            }, { shouldMockEvents: true })
            window.fixtureDaemon = async payload => {
              const { emit } = await import('@tauri-apps/api/event')
              await emit('daemon:status', payload)
            }
          `,
        }]
      },
    },
    // Deliberately crash a shell outside its pane guards. There is no fault
    // switch in either shipped entry point.
    transform(source, id) {
      if (id.endsWith('/NewChat.jsx')) {
        return source.replace('export default function NewChat(', 'function NewChat(') + `
          export default function FixtureChat(props) {
            if (location.hash === '#fixture-pane-crash') throw new Error('Fixture pane render failed')
            return <NewChat {...props} />
          }
        `
      }
      const signature = id.endsWith('/App.jsx') ? 'export default function App() {'
        : id.endsWith('/web-main.jsx') ? 'function WebRoot() {' : null
      if (!signature) return
      let faults = '\nif (location.hash === "#fixture-crash") { window.fixtureCrashed = true; throw new Error("Fixture shell render failed") }'
      if (id.endsWith('/web-main.jsx')) {
        faults += `
          if (location.hash === '#fixture-pane-crash') {
            return <WebShell machine={null} peer={{}} tokens={{}} target={{}} />
          }
        `
      }
      return source.replace(signature, signature + faults)
    },
  }, react()],
  optimizeDeps: { entries: ['index.html', 'web.html'], include: ['@tauri-apps/api/mocks'] },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, forwardConsole: false },
})
await server.listen()
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const profile = await mkdtemp(join(tmpdir(), 'openremote-ui-resilience-'))
const browser = spawn(browserBin, [
  '--headless', '--disable-gpu', '--disable-background-networking', '--disable-extensions', '--no-proxy-server',
  '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' })
const browserClosed = new Promise((resolve) => browser.once('close', resolve))
let launchError
browser.on('error', (error) => { launchError = error })
let ws

try {
  const port = await until(async () => {
    if (launchError) throw launchError
    try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0] }
    catch { return null }
  }, 'Chromium did not start')
  const page = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  let seq = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    if (!pending.has(id)) return
    const finish = pending.get(id)
    pending.delete(id)
    finish(result, error)
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`DevTools timeout: ${method}`))
    }, 10000)
    pending.set(id, (result, error) => {
      clearTimeout(timer)
      if (error) reject(new Error(error.message))
      else resolve(result)
    })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const evalPage = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    })
    assert.ok(!exceptionDetails, result.description ?? 'Browser evaluation failed')
    return result.value
  }
  const visible = (selector) =>
    `Boolean(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length)`
  const wait = (expression, label = expression) => until(() => evalPage(expression), label)
  let nav = 0
  const navigate = async (path, hash = '', extra = '') => {
    const search = `?fixture=${++nav}${extra}`
    const url = `${origin}${path}${search}${hash}`
    const response = await fetch(url)
    assert.match(response.headers.get('content-type') ?? '', /text\/html/, `Fixture URL returned HTTP ${response.status}`)
    await response.body?.cancel()
    const { errorText } = await send('Page.navigate', { url })
    assert.ok(!errorText, errorText)
    await wait(`location.search === ${JSON.stringify(search)} && document.getElementById('root') !== null`)
  }
  const recovery = visible('#ui-recovery a[href]')
  const workspace = `${visible('.titlebar')} && ${visible('.sidebar')} && ${visible('main.main')}`
  const check = async (label, run) => {
    try { await run(); console.log('PASS', label) }
    catch (error) { console.error('FAIL', label, error.message); process.exitCode = 1 }
  }

  for (const path of ['/', '/web.html']) {
    await check(`${path}: missing entry bundle leaves a working reload link`, async () => {
      bundleUnavailable = true
      await navigate(path)
      assert.equal(await evalPage(recovery), true)
      await wait(`
        (() => {
          const ring = document.querySelector('#ui-recovery .boot-ring')
          return ring?.getAttribute('aria-label') === 'Starting OpenRemote' &&
            ring.offsetWidth === 32
        })()
      `, 'the startup fallback retains the regular loading indicator')
      bundleUnavailable = false
      await evalPage("void document.querySelector('#ui-recovery a').click()")
      await wait("document.getElementById('root')?.childElementCount > 0")
      assert.equal(await evalPage(recovery), false)
    })
  }
  bundleUnavailable = false
  for (const path of ['/', '/web.html']) {
    await check(`${path}: an uncaught shell render error leaves a visible reload link`, async () => {
      await navigate(path, '#fixture-crash')
      await wait("window.fixtureCrashed && document.getElementById('root')?.childElementCount === 0")
      assert.equal(await evalPage(recovery), true)
    })
  }
  await check('a pane failure on the narrow web layout leaves the titlebar and drawer working', async () => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    })
    try {
      await navigate('/web.html', '#fixture-pane-crash')
      await wait(`${visible('.web-titlebar')} && ${visible('main .vb')}`)
      assert.equal(await evalPage(recovery), false)
      await evalPage('void document.querySelector(\'.web-tb-toggle[aria-label="Expand the sidebar"]\').click()')
      await wait(visible('.sidebar'))
    } finally {
      await send('Emulation.clearDeviceMetricsOverride')
    }
  })
  await check('a malformed session poll does not discard the working workspace or its last good list', async () => {
    await navigate('/')
    await wait(`${workspace} && document.body.innerText.includes('Polish the chat composer')`)
    assert.equal(await evalPage(recovery), false)
    daemonMode = 'malformed'
    await until(() => badReads > 0, 'No malformed session poll reached the UI')
    await sleep(300)
    assert.equal(await evalPage(workspace), true)
    assert.equal(await evalPage("document.body.innerText.includes('Polish the chat composer')"), true)
    daemonMode = 'healthy'
  })
  await check('desktop reconnect keeps navigation mounted through a second daemon failure', async () => {
    daemonMode = 'healthy'
    await navigate('/')
    await wait(workspace)
    daemonMode = 'down'
    await evalPage(`(async () => {
      window.sidebarBeforeReconnect = document.querySelector('.sidebar')
      await window.fixtureDaemon({ url: location.origin + '/__fixture', token: 'replacement-fixture' })
      await window.fixtureDaemon({ error: { kind: 'stopped', text: 'Fixture daemon stopped' } })
    })()`)
    await wait(`document.body.innerText.includes('Fixture daemon stopped')`)
    assert.equal(await evalPage(workspace), true)
    assert.equal(await evalPage("window.sidebarBeforeReconnect === document.querySelector('.sidebar')"), true)
    daemonMode = 'healthy'
    await evalPage("window.fixtureDaemon({ url: location.origin + '/__fixture', token: 'fixture-only' })")
    await wait(`${workspace} && document.body.innerText.includes('Polish the chat composer')`)
  })
  await check('Android drawer shows synced chats from three computers while one project catalog retries', async () => {
    phoneProjects = 'failed'
    try {
      await send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
      })
      await navigate('/', '', '&mobile')
      await wait(visible('[aria-label="Open the sidebar"]'))
      await evalPage(`void document.querySelector('[aria-label="Open the sidebar"]').click()`)
      const showsChat = (title) =>
        `document.querySelector('.sidebar')?.innerText.includes(${JSON.stringify(title)})`
      await wait(showsChat('desktop project chat'))
      assert.equal(await evalPage(showsChat('Private chat should not appear')), false)
      await wait(showsChat('laptop project chat'))
      assert.equal(await evalPage(showsChat('Unfiled chat 19')), true, 'The unified list must not hide older chats behind pages')
      const inProject = (id) =>
        `document.querySelector('[data-project-machine="${id}"]')?.innerText.includes('${id} project chat')`
      await wait(inProject('desktop'))
      await wait(inProject('workstation'))
      await wait(showsChat('Could not load LAPTOP projects'))
      assert.equal(await evalPage("Boolean(document.querySelector('[data-project-machine=laptop]'))"), false)
      phoneProjects = 'healthy'
      await wait(inProject('laptop'))
      for (const id of ['desktop', 'laptop', 'workstation']) {
        assert.equal(await evalPage(`document.querySelector('[data-project-machine="${id}"]').innerText.match(/project chat/g)?.length`), 1)
      }
      // The shortcut also has to seed a fresh composer, not just a mounted one.
      await evalPage("void document.querySelector('[data-chat-row=desktop]').click()")
      await wait(visible('[aria-label="Open the sidebar"]'))
      await evalPage(`void document.querySelector('[aria-label="Open the sidebar"]').click()`)
      await evalPage("void document.querySelector('[data-project-machine=workstation] .sb-project-new').click()")
      await wait("document.querySelector('main')?.innerText.includes('Shared Project') && document.querySelector('main')?.innerText.includes('WORKSTATION')")
    } finally {
      phoneProjects = null
      await send('Emulation.clearDeviceMetricsOverride')
    }
  })
} finally {
  ws?.close()
  browser.kill()
  backend.close()
  await server.close()
  await browserClosed
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
