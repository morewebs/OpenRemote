import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

function fixture(t) {
  // The Node launcher resolves its entry point through temp directory aliases.
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'openremote-dev-app-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file, text) => {
    const target = path.join(root, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
  write('src-tauri/tauri.dev.conf.json', '{}')
  mkdirSync(path.join(root, 'scripts'))
  copyFileSync(new URL('./dev-app.mjs', import.meta.url), path.join(root, 'scripts/dev-app.mjs'))
  write('daemon-copy', 'stale')
  write('scripts/sync-daemon.mjs', `
    import { writeFileSync } from 'node:fs'
    if (process.env.STAGE_FAIL) process.exit(7)
    writeFileSync('daemon-copy', process.env.OR_RELEASE ? 'release' : 'current debug')
  `)
  write('node_modules/@tauri-apps/cli/package.json', '{"type":"module"}')
  write('node_modules/@tauri-apps/cli/tauri.js', `
    import { readFileSync, writeFileSync } from 'node:fs'
    writeFileSync('tauri-result.json', JSON.stringify({
      sidecar: readFileSync('daemon-copy', 'utf8'),
      args: process.argv.slice(2),
    }))
  `)
  return {
    root,
    run: (args = [], env = {}) => spawnSync(process.execPath, [path.join(root, 'scripts/dev-app.mjs'), ...args], {
      // The launcher must stage and launch in its own checkout, not the caller's cwd.
      cwd: tmpdir(),
      env: { ...process.env, OR_RELEASE: '1', STAGE_FAIL: '', ...env },
      encoding: 'utf8',
      timeout: 10_000,
    }),
    launched: () => JSON.parse(readFileSync(path.join(root, 'tauri-result.json'), 'utf8')),
  }
}

test('tauri dev refreshes a stale sidecar before launching the dev window', (t) => {
  const { root, run, launched } = fixture(t)
  const result = run(['--no-watch'])
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(launched(), {
    sidecar: 'current debug',
    args: ['dev', '--config', path.join(root, 'src-tauri', 'tauri.dev.conf.json'), '--no-watch'],
  })
})

test('tauri dev does not launch with a stale sidecar if staging fails', (t) => {
  const { run, launched } = fixture(t)
  assert.equal(run([], { STAGE_FAIL: '1' }).status, 7)
  assert.throws(launched, { code: 'ENOENT' })
})

test('tauri dev help only invokes the Tauri CLI', (t) => {
  const { run, launched } = fixture(t)
  assert.equal(run(['--help'], { STAGE_FAIL: '1' }).status, 0)
  assert.equal(launched().args.at(-1), '--help')
})
