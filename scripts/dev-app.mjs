// Stage the current daemon, then run `tauri dev` with the dev build's own identity.
//
// The desktop shell names its single-instance mutex after the bundle
// identifier (tauri-plugin-single-instance). A dev build that carries the
// release identifier therefore cannot start while the installed app is
// running: it finds that mutex, forwards its arguments to the running
// window and exits, so the terminal shows a clean exit and no dev window
// ever appears. The override below changes the identifier for this run
// only; the release value in tauri.conf.json is never touched, so a
// packaged build keeps the identity its installers and updates use.
//
// The dev app also gets its own local data dir from this, which is what a
// dev build wants anyway: its own browser profile and its own tray
// preference instead of the user's.
//
// Usage: node scripts/dev-app.mjs [tauri dev arguments...]
// The npm script that should call this is `"tauri:dev": "node
// scripts/dev-app.mjs"`; `npx tauri dev` on its own bypasses the override.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cli = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const override = path.join(root, 'src-tauri', 'tauri.dev.conf.json')
const args = process.argv.slice(2)

if (!existsSync(cli)) {
  console.error(`tauri dev: the CLI is not installed (${cli}) - run npm install first`)
  process.exit(1)
}
if (!existsSync(override)) {
  // Without the override this would start the app with the release
  // identifier, which is the failure this script exists to prevent.
  console.error(`tauri dev: ${override} is missing - the dev identity has nowhere to come from`)
  process.exit(1)
}

const cargoArgsStart = args.indexOf('--')
const cliArgs = cargoArgsStart === -1 ? args : args.slice(0, cargoArgsStart)
if (!cliArgs.some((arg) => ['--help', '-h', '--version', '-V'].includes(arg))) {
  // Tauri builds the shell, not the daemon workspace. Never open the
  // current UI against a stale sidecar if a rebuild or staging fails.
  const staged = spawnSync(process.execPath, [path.join(root, 'scripts', 'sync-daemon.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, OR_RELEASE: '' },
  })
  if (staged.status !== 0) {
    if (staged.error) console.error(staged.error.message)
    console.error('tauri dev: could not stage the daemon; the dev window was not started.')
    process.exit(staged.status ?? 1)
  }
}

const child = spawn(
  process.execPath,
  [cli, 'dev', '--config', override, ...args],
  { cwd: root, stdio: 'inherit' },
)
child.on('close', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0))
})
