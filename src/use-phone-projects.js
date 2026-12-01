import { useEffect, useMemo, useRef, useState } from 'react'

// Each authenticated machine owns its catalog. Poll independently so a
// slow peer cannot stall the others or take its chat rows off the phone.
export function usePhoneProjects({ api, machines, accountId, enabled }) {
  const scope = useMemo(() => ({ api, accountId }), [api, accountId])
  const [snapshot, setSnapshot] = useState(null)
  const watchers = useRef(new Map())

  useEffect(() => {
    const running = watchers.current
    return () => {
      for (const stop of running.values()) stop()
      running.clear()
    }
  }, [scope])

  useEffect(() => {
    const online = new Set(enabled && accountId ? machines.filter(machine => machine.online).map(machine => machine.id) : [])
    const running = watchers.current
    for (const [id, stop] of running) {
      if (online.has(id)) continue
      stop()
      running.delete(id)
    }
    for (const id of online) {
      if (running.has(id)) continue
      const stop = new AbortController()
      const { signal } = stop
      const peer = api.device(id)
      let timer
      async function read() {
        let projects
        try {
          const rows = await peer.projects({ signal })
          projects = rows.map(row => ({
            ...row,
            id: JSON.stringify([id, row.id]),
            remoteProjectId: row.id,
            projectMachine: id,
          }))
        } catch {
          // Keep this machine's last good catalog, but retry sooner.
        }
        if (signal.aborted) return
        setSnapshot(previous => {
          if (signal.aborted) return previous
          const catalogs = new Map(previous?.scope === scope ? previous.catalogs : [])
          catalogs.set(id, { projects: projects ?? catalogs.get(id)?.projects, failed: !projects })
          return { scope, catalogs }
        })
        timer = setTimeout(read, projects ? 10000 : 2500)
      }
      running.set(id, () => {
        stop.abort()
        clearTimeout(timer)
      })
      void read()
    }
  }, [scope, api, accountId, enabled, machines])

  return useMemo(() => {
    const catalogs = snapshot?.scope === scope ? snapshot.catalogs : null
    return machines.map(machine => ({ ...machine, ...catalogs?.get(machine.id) }))
  }, [scope, snapshot, machines])
}
