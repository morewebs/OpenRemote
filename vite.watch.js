import { isAbsolute, relative, sep } from 'node:path'

const frontendDirs = new Set(['src', 'public'])

export function frontendWatch() {
  let root
  return {
    name: 'openremote-frontend-watch',
    apply: 'serve',
    config(config) {
      if (config.server?.watch === null) return
      return {
        server: {
          watch: {
            ignored(file, stats) {
              const local = relative(root, file)
              if (!local || isAbsolute(local) || local === '..' || local.startsWith(`..${sep}`)) return false
              const parts = local.split(sep)
              if (parts.some((part) => part.startsWith('.') && part.endsWith('.tmpdir'))) return true

              // Keep root-level entry points, config and env files, but do not
              // traverse unrelated trees such as scratch worktrees or build output.
              return !frontendDirs.has(parts[0]) && (parts.length > 1 || Boolean(stats?.isDirectory()))
            },
            // Windows native watches can report EBUSY on an editor's atomic
            // rename, taking Vite down. Poll the frontend only, not the repo.
            usePolling: true,
            interval: 400,
          },
        },
      }
    },
    configResolved(config) {
      // Vite can canonicalize a symlink or junction before the watcher starts.
      root = config.root
    },
  }
}
