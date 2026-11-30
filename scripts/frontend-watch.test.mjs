import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createServer } from 'vite'

const repo = fileURLToPath(new URL('../', import.meta.url))
const pathKey = (...parts) => {
  const absolute = resolve(...parts)
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}

async function waitFor(check, message) {
  for (const deadline = Date.now() + 6000; Date.now() < deadline;) {
    if (check()) return
    await delay(50)
  }
  assert.fail(message())
}

for (const [config, index] of [['vite.config.js', 'index.html'], ['vite.web.config.js', 'web.html']]) {
  test(`${config} watches frontend edits, not other trees`, async (t) => {
    const fixture = await mkdtemp(join(await realpath(tmpdir()), 'openremote-watch-'))
    t.after(() => rm(fixture, { recursive: true, force: true }))
    const root = join(fixture, 'project')
    const alias = join(fixture, 'project-link')
    const put = async (file, contents = 'initial') => {
      const dest = join(root, file)
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, contents)
    }
    const source = 'src/App.jsx'
    const edit = 'src/.App.jsx.edit.tmpdir/App.jsx'
    const kept = [source, index, 'public/logo.svg', 'package.json', '.env.local']
    const skipped = [edit, '.scratch/checkout/src/App.jsx', 'dist/assets/app.js',
      'dist-web/assets/app.js', 'daemon/crates/app.rs', 'src-tauri/src/main.rs', 'other-tree/file.js']
    await Promise.all([...kept, ...skipped].map((file) => put(file)))
    // Vite resolves the project alias before it creates the watcher.
    await symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir')

    const server = await createServer({
      root: alias, configFile: join(repo, config), server: { hmr: false, ws: false },
    })
    try {
      const watched = () => new Set(Object.entries(server.watcher.getWatched())
        .flatMap(([dir, files]) => files.map((file) => pathKey(dir, file))))
      const missing = () => {
        const inventory = watched()
        return kept.filter((file) => !inventory.has(pathKey(root, file)))
      }
      await waitFor(() => !missing().length, () => `frontend paths were not watched: ${missing()}`)

      const changed = new Set()
      server.watcher.on('change', (file) => changed.add(pathKey(file)))
      await put(edit, 'an atomic editor save')
      await rename(join(root, edit), join(root, source))
      await waitFor(() => changed.has(pathKey(root, source)), () => 'an atomic source save did not trigger a change')

      const inventory = watched()
      for (const file of skipped) {
        assert.ok(!inventory.has(pathKey(root, file)), `unrelated path is watched: ${file}`)
        assert.ok(!inventory.has(pathKey(root, dirname(file))), `unrelated directory is watched: ${dirname(file)}`)
      }
    } finally {
      await server.close()
    }
  })
}
