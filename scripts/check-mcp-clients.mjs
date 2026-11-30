// Exercise installed Claude Code and Codex against the same disposable
// OpenRemote MCP server. No sign-in, real workspace, or model turn.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const exe = process.platform === 'win32' ? '.exe' : ''
const args = parseArgs({ options: {
  claude: { type: 'string', default: 'claude' },
  codex: { type: 'string', default: 'codex' },
  daemon: { type: 'string', default: join(root, 'daemon', 'target', 'debug', 'openremote-daemon' + exe) },
  fixture: { type: 'string', default: join(root, 'daemon', 'target', 'debug', 'fixture-agent' + exe) },
} }).values
const daemonBin = resolve(args.daemon)
const fixture = resolve(args.fixture)
const tempRoot = resolve(tmpdir())
const dir = await mkdtemp(join(tempRoot, 'openremote-mcp-clients-'))
assert.equal(dirname(resolve(dir)), tempRoot)
const cwd = join(dir, 'workspace')
const data = join(dir, 'state')
const codexHome = join(dir, 'codex')
const claudeHome = join(dir, 'claude')
const offline = 'http://127.0.0.1:9'
const system = new Set(['path', 'pathext', 'systemroot', 'windir', 'temp', 'tmp', 'appdata', 'localappdata',
  'programfiles', 'programfiles(x86)', 'programdata', 'comspec', 'systemdrive'])
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => system.has(key.toLowerCase()))),
  HOME: dir,
  USERPROFILE: dir,
  CODEX_HOME: codexHome,
  CLAUDE_CONFIG_DIR: claudeHome,
  DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_SKIP_UPDATE_CHECK: '1',
  OPENAI_BASE_URL: offline,
  ANTHROPIC_BASE_URL: offline,
  OPENREMOTE_DATA_DIR: data,
  OPENREMOTE_CLOUD_API: offline + '/v1/openremote',
  OPENREMOTE_AUTH_ISSUER: offline + '/v1/auth',
}
for (const app of ['CLAUDE', 'CODEX', 'PI', 'GROK', 'AGY', 'OPENCODE']) {
  env[`OPENREMOTE_${app}_PATH`] = fixture
}

const children = new Set()
function launch(bin, argv) {
  const child = spawn(bin, argv, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  child.stderr.resume()
  const lines = createInterface({ input: child.stdout })
  const exited = new Promise(done => {
    child.once('error', error => done(error))
    child.once('exit', (code, signal) => done(Error(`${bin} exited (${code ?? signal})`)))
  })
  children.add(child)
  return { child, lines, exited }
}
async function waitFor(proc, match, description) {
  let listener
  let timer
  try {
    return await Promise.race([
      new Promise(done => {
        listener = line => {
          const value = match(line)
          if (value !== undefined) done(value)
        }
        proc.lines.on('line', listener)
      }),
      proc.exited.then(error => { throw error }),
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(Error('Timed out: ' + description)), 30_000)
      }),
    ])
  } finally {
    clearTimeout(timer)
    proc.lines.off('line', listener)
  }
}
function cli(bin, argv) {
  const result = spawnSync(bin, argv, { cwd, env, windowsHide: true, encoding: 'utf8', timeout: 30_000 })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${bin} ${argv.slice(0, 2).join(' ')} failed`)
  return result.stdout
}
function toml(value) { return JSON.stringify(value) }

try {
  await Promise.all([cwd, codexHome, claudeHome].map(path => mkdir(path, { recursive: true })))
  const daemon = launch(daemonBin, [])
  const authority = await waitFor(daemon, line => line.startsWith('READY ') ? line.slice(6) : undefined, 'daemon READY')
  assert.match(authority, /^127\.0\.0\.1:\d+$/)
  const port = authority.split(':')[1]
  const token = (await readFile(join(data, 'token'), 'utf8')).trim()

  async function post(path, body) {
    const res = await fetch('http://' + authority + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    assert.ok(res.ok, `${path}: HTTP ${res.status}`)
    return res.json()
  }

  // Four small, valid plugins collectively exceed the rich-schema budget.
  // Their program is only a fixture and none of the tools will be invoked.
  for (let i = 0; i < 4; i++) {
    const folder = join(dir, 'plugin' + i)
    const program = 'fixture' + exe
    await mkdir(folder)
    await copyFile(fixture, join(folder, program))
    await writeFile(join(folder, 'openremote.json'), JSON.stringify({
      api: 1, name: 'fixture' + i, version: '0.1.0', runtime: 'process',
      entry: { command: '${OPENREMOTE_PLUGIN_ROOT}/' + program, args: ['--version'] },
      contributes: { tools: Array.from({ length: 8 }, (_, n) => ({
        name: 'item' + n, description: 'A local fixture tool', read_only: n === 0,
        input_schema: { type: 'object', description: 'schema '.repeat(135), properties: { input: { type: 'string' } } },
      })) },
    }))
    const staged = await post('/plugins/stage', { request_id: 'stage' + i, source: { kind: 'folder', path: folder } })
    assert.ok(staged.result?.stage_id, 'plugin review produced a stage')
    await post(`/plugins/stage/${staged.result.stage_id}/install`, { request_id: 'install' + i })
  }
  const chat = await post('/sessions', { request_id: 'client-check', harness: 'claude', workspace: cwd })
  assert.ok(chat.id)
  const mcpArgs = ['mcp-chat', '--session', chat.id, '--port', port, '--data-dir', data]

  const claudeVersion = cli(args.claude, ['--version']).trim()
  cli(args.claude, ['mcp', 'add', '--scope', 'local', 'openremote', '--', daemonBin, ...mcpArgs, '--staged'])
  const health = cli(args.claude, ['mcp', 'list'])
  assert.match(health, /openremote:[^\r\n]*\bConnected\b/i)
  console.log(`PASS Claude Code (${claudeVersion}): staged OpenRemote MCP connection`)

  const codexVersion = cli(args.codex, ['--version']).trim()
  await writeFile(join(codexHome, 'config.toml'), [
    '[analytics]', 'enabled = false',
    '[mcp_servers.openremote]', 'command = ' + toml(daemonBin), 'args = ' + toml(mcpArgs),
    '',
  ].join('\n'))
  const codex = launch(args.codex, ['app-server', '--listen', 'stdio://'])
  async function rpc(id, method, params) {
    const reply = waitFor(codex, line => {
      try { const value = JSON.parse(line); if (value.id === id) return value } catch {}
    }, method)
    codex.child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    const result = await reply
    assert.ok(!result.error, `${method}: ${result.error?.message ?? 'unknown error'}`)
    return result.result
  }
  await rpc(1, 'initialize', {
    clientInfo: { name: 'openremote-integration-check', version: '1' },
    capabilities: { experimentalApi: true },
  })
  codex.child.stdin.write('{"method":"initialized"}\n')
  const status = await rpc(2, 'mcpServerStatus/list', { serverName: 'openremote', detail: 'toolsAndAuthOnly' })
  const openremote = status.data.find(server => server.name === 'openremote')
  assert.ok(openremote && !openremote.toolsError)
  const visible = Object.values(openremote.tools)
  assert.equal(visible.filter(tool => /^fixture[0-3]__/.test(tool.name)).length, 32)
  assert.ok(visible.some(tool => tool.name === 'read_chat'))
  assert.ok(visible.some(tool => tool.name === 'plugin_tool_info'))
  const direct = visible.find(tool => tool.name === 'fixture3__item0')
  assert.equal(direct.annotations.readOnlyHint, true)
  assert.equal(direct.inputSchema.additionalProperties, true)
  const thread = await rpc(3, 'thread/start', { cwd, ephemeral: true, sandbox: 'read-only' })
  const metadata = await rpc(4, 'mcpServer/tool/call', {
    threadId: thread.thread.id,
    server: 'openremote',
    tool: 'plugin_tool_info',
    arguments: { name: direct.name },
  })
  assert.ok(!metadata.isError)
  const definition = JSON.parse(metadata.content[0].text)
  assert.equal(definition.name, direct.name)
  assert.equal(definition.inputSchema.properties.input.type, 'string')
  console.log(`PASS Codex (${codexVersion}): 32 compact plugin tool names and an on-demand schema read`)
} finally {
  const processes = [...children].reverse()
  await Promise.all(processes.map(child => new Promise(done => {
    if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return done()
    const deadline = setTimeout(() => { child.kill(); done() }, 2_000)
    child.once('exit', () => { clearTimeout(deadline); done() })
    child.stdin.end()
  })))
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 160 })
}
