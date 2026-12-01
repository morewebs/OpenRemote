// The web console's state, in the shape the desktop console's own views read.
//
// A browser has no daemon and no harnesses. Its only compute is a machine the
// account owns, reached through the encrypted link. This provider is the
// desktop ConsoleProvider's public surface, sourced from that link instead of
// a local daemon: the summary route for the chat list, the chat range route
// for the open transcript, and the machine-tier routes for everything a
// person can do from here. Routes the peer gate does not carry stay absent.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConsoleContext, useConsole } from '../state/console.jsx'
import { chatFromSession, foldEvents } from '../state/reducer.js'
import { advanceCursor, mergeSyncedSummaries, syncedSession } from './sync-view.js'
import { webApi } from './webapi.js'
import { browserDeviceName } from './peer.js'
import { accountFetch, accountTokens } from './account-session.js'
import { startPolling } from './poll.js'
import { firstMessageDelivery } from '../first-message.js'
import { relayAppSignIn } from '../app-signin.js'

const NO_PLUGINS = { installed: [] }
const EMPTY = new Set()
const NOOP = async () => {}
const UNAVAILABLE = async () => {
  throw new Error('That action is not available from the web console.')
}

const machineList = (devices) =>
  (Array.isArray(devices) ? devices : []).filter((device) => device?.kind === 'machine')

export function WebConsoleProvider({
  peer,
  tokens,
  target,
  initialMachineId = null,
  pairedMachine = null,
  onSignOut,
  children,
}) {
  const apiBase = target?.api
  const issuer = target?.issuer
  const access = tokens?.access
  const [connection, setConnection] = useState({ state: 'connected' })
  const [devices, setDevices] = useState([])
  const [devicesAnswered, setDevicesAnswered] = useState(false)
  const [cloud, setCloud] = useState({ state: 'online', account: null, device: null })
  const [thisDevice, setThisDevice] = useState(null)
  const [sessions, setSessions] = useState([])
  const [sessionsAnswered, setSessionsAnswered] = useState(false)
  const [chats, setChats] = useState({})
  const [capabilities, setCapabilities] = useState(null)
  const [capabilitiesByDevice, setCapabilitiesByDevice] = useState({})
  const [modelsByHarness, setModelsByHarness] = useState({})
  const [endpointsByHarness, setEndpointsByHarness] = useState({})
  const [projects, setProjects] = useState([])
  const [projectsAnswered, setProjectsAnswered] = useState(false)
  const [machineId, setMachineId] = useState(initialMachineId)
  const [watched, setWatched] = useState([])
  const [machineLoading, setMachineLoading] = useState(Boolean(initialMachineId))
  const [machineError, setMachineError] = useState(null)
  const [machineAttempt, setMachineAttempt] = useState(0)
  const retryMachine = useCallback(() => setMachineAttempt((value) => value + 1), [])
  const [chatLoads, setChatLoads] = useState({})
  const capsInFlight = useRef(new Map())

  const alive = useRef(true)
  const hydrated = useRef(new Map())
  const cursors = useRef(new Map())
  const summaryInFlight = useRef(false)
  const chatsRef = useRef(chats)
  chatsRef.current = chats
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  const machineRef = useRef(machineId)
  machineRef.current = machineId
  const capsRef = useRef(capabilitiesByDevice)
  capsRef.current = capabilitiesByDevice

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const apiFor = useCallback(
    (deviceId) => webApi(peer, deviceId ?? machineRef.current),
    [peer],
  )

  // The browser takes its seat in the account once. The id is what the
  // desktop's `thisDevice` means: a device of the account, never a machine.
  useEffect(() => {
    if (pairedMachine) return undefined
    let cancelled = false
    ;(async () => {
      try {
        const account = await accountTokens({ api: apiBase, issuer })
        const me = await peer.ensureDevice({
          api: apiBase,
          accessToken: account.access,
          name: browserDeviceName(),
        })
        if (cancelled || !alive.current) return
        setThisDevice(me?.id ?? null)
        setCloud((current) => ({
          ...current,
          device: { id: me?.id ?? null, name: me?.name ?? 'OpenRemote Web' },
        }))
      } catch (err) {
        if (!cancelled && alive.current) {
          setConnection({
            state: 'error',
            error: err?.message ?? 'The web link could not open.',
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [peer, apiBase, issuer, access, pairedMachine])

  // The account's devices come from the gateway, with the account tokens.
  // This is the one route the browser calls directly rather than through a
  // machine: it is what tells the page which machines exist.
  const refreshDevices = useCallback(async () => {
    if (pairedMachine) {
      setDevices([pairedMachine])
      setDevicesAnswered(true)
      return
    }
    if (!apiBase || !access) return
    try {
      const response = await accountFetch({ api: apiBase, issuer }, '/devices')
      if (!response.ok) throw new Error(`Your account answered ${response.status}.`)
      const payload = await response.json().catch(() => null)
      if (!alive.current) return
      const rows = Array.isArray(payload?.devices) ? payload.devices : []
      setDevices(rows)
      setDevicesAnswered(true)
      setConnection({ state: 'connected' })
      setCloud((current) => ({
        ...current,
        state: 'online',
        account: payload?.account ?? current.account,
      }))
      if (!machineRef.current) {
        const first = machineList(rows).find((device) => device.online) ?? machineList(rows)[0]
        if (first) setMachineId(first.id)
      }
    } catch (err) {
      if (!alive.current) return
      setConnection({
        state: 'error',
        error: err?.message ?? 'Your account could not be reached.',
      })
      throw err
    }
  }, [apiBase, issuer, access, pairedMachine])

  // The chat list: every online machine's summary, merged, with the first
  // rows' own logs read to recover the Session facts the summary omits.
  const refreshSummaries = useCallback(async () => {
    if (summaryInFlight.current) return
    summaryInFlight.current = true
    try {
      if (pairedMachine) {
        const list = await apiFor(pairedMachine.id).sessions()
        if (alive.current) {
          setSessions(list)
          setSessionsAnswered(true)
          setConnection({ state: 'connected' })
        }
        return
      }
      const machines = machineList(devices).filter((device) => device.online !== false)
      const payloads = await Promise.all(
        machines.map(async (machine) => {
          try {
            const payload = await apiFor(machine.id).call('GET', '/sync/summary', null, {
              timeoutMs: 15000,
            })
            return { machine: machine.id, payload }
          } catch {
            return null
          }
        }),
      )
      if (!alive.current) return
      if (machines.length && payloads.every((payload) => !payload)) {
        throw new Error('Your computers could not be reached.')
      }
      const rows = mergeSyncedSummaries(payloads.filter(Boolean))
      // List the chats before fetching their larger logs.
      setSessions(rows.map((row) => hydrated.current.get(row.id) ?? syncedSession(row, [])))
      setSessionsAnswered(true)
      const missing = rows.filter((row) => !hydrated.current.has(row.id)).slice(0, 12)
      if (!missing.length) return
      let next = 0
      const worker = async () => {
        while (next < missing.length) {
          const row = missing[next]
          next += 1
          try {
            const page = await apiFor(row.executor).call(
              'GET',
              `/sync/sessions/${encodeURIComponent(row.id)}/events?from=0`,
              null,
              { timeoutMs: 20000 },
            )
            hydrated.current.set(row.id, syncedSession(row, page?.events ?? []))
          } catch {
            // A row whose log cannot be read still lists; opening it retries.
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, missing.length) }, worker))
      if (!alive.current) return
      setSessions(rows.map((row) => hydrated.current.get(row.id) ?? syncedSession(row, [])))
      setSessionsAnswered(true)
    } catch (error) {
      if (pairedMachine && alive.current) {
        setConnection({ state: 'error', error: error.message })
        if (error.status === 404) {
          setChats({})
          setSessions([])
          hydrated.current.clear()
          cursors.current.clear()
        }
      }
      throw error
    } finally {
      summaryInFlight.current = false
    }
  }, [devices, apiFor, pairedMachine])

  useEffect(() => {
    return startPolling(refreshDevices, { interval: 30000, maxDelay: 120000 })
  }, [refreshDevices])

  useEffect(() => {
    if (!devicesAnswered) return
    return startPolling(refreshSummaries, { interval: 5000, maxDelay: 30000 })
  }, [devicesAnswered, refreshSummaries])

  // The open chat's transcript, folded from the range route on a short
  // timer. A peer cannot be handed the daemon's live SSE; this is the same
  // reducer over a polled page, which is what the chat view already reads.
  useEffect(() => {
    let cancelled = false
    const stops = []
    const tick = async (id) => {
      const chat = chatsRef.current[id]
      if (!chat?.executor) return
      try {
        const page = await apiFor(chat.executor).call(
          'GET',
          `/sync/sessions/${encodeURIComponent(id)}/events?from=${cursors.current.get(id) ?? 0}`,
          null,
          { timeoutMs: 20000 },
        )
        if (cancelled || !alive.current) return
        setChatLoads((current) => current[id] === 'ready' ? current : { ...current, [id]: 'ready' })
        const events = Array.isArray(page?.events) ? page.events : []
        if (!events.length) return
        const latest = chatsRef.current[id] ?? chat
        const folded = foldEvents(
          { ...latest, timeline: [...latest.timeline] },
          events,
        )
        cursors.current.set(id, advanceCursor(cursors.current.get(id) ?? 0, page))
        setChats((current) => ({ ...current, [id]: folded }))
        if (folded.title) {
          setSessions((current) =>
            current.map((session) =>
              session.id === id ? { ...session, title: folded.title } : session,
            ),
          )
        }
      } catch (error) {
        if (!cancelled && alive.current) setChatLoads((current) => current[id] === 'ready' ? current : { ...current, [id]: 'error' })
        throw error
      }
    }
    for (const id of watched) {
      stops.push(startPolling(() => tick(id), pairedMachine ? { interval: 2500 } : undefined))
    }
    return () => {
      cancelled = true
      for (const stop of stops) stop()
    }
  }, [watched, apiFor, pairedMachine])

  // The selected machine's capabilities and projects. The capabilities are
  // also what ChatView reads for the open chat's harness, so opening a chat
  // on another machine moves the selection there first.
  const capabilitiesFor = useCallback(
    async (deviceId) => {
      const machine = deviceId ?? machineRef.current
      if (!machine) return null
      if (capsInFlight.current.has(machine)) return capsInFlight.current.get(machine)
      const request = apiFor(machine).capabilities()
        .then((caps) => {
          if (alive.current) setCapabilitiesByDevice((current) => ({ ...current, [machine]: caps }))
          return caps
        })
        .catch(() => capsRef.current[machine] ?? null)
        .finally(() => capsInFlight.current.delete(machine))
      capsInFlight.current.set(machine, request)
      return request
    },
    [apiFor],
  )

  useEffect(() => {
    if (!machineId) return
    let cancelled = false
    setMachineLoading(true)
    setMachineError(null)
    capabilitiesFor(machineId)
      .then((caps) => {
        if (cancelled || !alive.current) return
        setMachineLoading(false)
        if (caps) setCapabilities(caps)
        else setMachineError('This computer could not be reached. Check that it is online, then try again.')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [machineId, capabilitiesFor, machineAttempt])

  useEffect(() => {
    if (!machineId) return
    let cancelled = false
    apiFor(machineId)
      .projects()
      .then((list) => {
        if (cancelled || !alive.current) return
        setProjects(Array.isArray(list) ? list : [])
        setProjectsAnswered(true)
      })
      .catch(() => {
        if (!cancelled && alive.current) setProjectsAnswered(true)
      })
    return () => {
      cancelled = true
    }
  }, [machineId, apiFor])

  const ensureChat = useCallback((session) => {
    if (!session?.id) return
    setChats((current) =>
      current[session.id] ? current : { ...current, [session.id]: chatFromSession(session) },
    )
  }, [])

  const watchChats = useCallback((ids) => {
    const next = [...new Set(Array.isArray(ids) ? ids : [])].sort()
    setWatched((current) =>
      current.length === next.length && current.every((id, index) => id === next[index])
        ? current
        : next,
    )
  }, [])

  const executorOf = useCallback(
    (chatId) =>
      chatsRef.current[chatId]?.executor ??
      sessionsRef.current.find((session) => session.id === chatId)?.executor ??
      null,
    [],
  )

  const createChat = useCallback(
    async (
      text,
      workspace,
      harness,
      model,
      fast,
      effort,
      permissionMode,
      { deviceId = null, mentionedChats = [], endpointId = null, attachments = [], returnDelivery = false } = {},
    ) => {
      const machine = deviceId ?? machineRef.current
      const api = apiFor(machine)
      const session = await api.createSession({
        harness,
        workspace,
        model,
        effort,
        permissionMode,
        fast,
        endpointId,
        synced: !pairedMachine,
      })
      ensureChat(session)
      setSessions((current) => [session, ...current.filter((row) => row.id !== session.id)])
      const delivery = firstMessageDelivery(api, session.id, text, mentionedChats, attachments, () => {
          setChats((current) => {
            const chat = current[session.id]
            if (!chat) return current
            return {
              ...current,
              [session.id]: foldEvents(
                { ...chat, timeline: [...chat.timeline] },
                [
                  {
                    type: 'daemon.error',
                    id: `send-failed-${Date.now()}`,
                    seq: null,
                    message: 'The first message could not be sent.',
                  },
                ],
              ),
            }
          })
      })
      if (returnDelivery) return { id: session.id, delivery }
      delivery.catch(() => {})
      return session.id
    },
    [apiFor, ensureChat, pairedMachine],
  )

  const sendPrompt = useCallback(
    (chatId, text, mentioned = [], attachments = []) => {
      const executor = executorOf(chatId)
      return apiFor(executor).prompt(chatId, text, mentioned, attachments)
    },
    [apiFor, executorOf],
  )

  const updateChatSettings = useCallback(
    (chatId, settings) => {
      const executor = executorOf(chatId)
      return apiFor(executor).updateSettings(chatId, settings)
    },
    [apiFor, executorOf],
  )

  const answerDecision = useCallback(
    (decisionId, choice) => {
      const chat = Object.values(chatsRef.current).find(
        (row) =>
          row.pendingDecisionId === decisionId ||
          row.timeline.some((item) => item.kind === 'decision' && item.id === decisionId),
      )
      if (!chat?.executor) return Promise.reject(new Error('That decision is not in a reachable chat.'))
      return apiFor(chat.executor).answer(decisionId, choice)
    },
    [apiFor],
  )

  const chatAction = useCallback(
    (chatId, run) => {
      const executor = executorOf(chatId)
      return run(apiFor(executor))
    },
    [apiFor, executorOf],
  )

  const stopChat = useCallback((chatId) => chatAction(chatId, (api) => api.stop(chatId)), [chatAction])
  const interruptChat = useCallback(
    (chatId) => chatAction(chatId, (api) => api.interrupt(chatId)),
    [chatAction],
  )
  const resumeChat = useCallback((chatId) => chatAction(chatId, (api) => api.resume(chatId)), [chatAction])
  const queueMessage = useCallback(
    (chatId, text, mentioned = [], attachments = []) => chatAction(chatId, (api) => api.queue(chatId, text, mentioned, attachments)),
    [chatAction],
  )
  const removeQueued = useCallback(
    (chatId, itemId) => chatAction(chatId, (api) => api.queueRemove(chatId, itemId)),
    [chatAction],
  )
  const steerQueued = useCallback(
    (chatId, itemId) => chatAction(chatId, (api) => api.queueSteer(chatId, itemId)),
    [chatAction],
  )
  const steerMessage = useCallback(
    (chatId, text, mentioned = [], attachments = []) => chatAction(chatId, (api) => api.steer(chatId, text, mentioned, attachments)),
    [chatAction],
  )
  const resumeQueue = useCallback(
    (chatId) => chatAction(chatId, (api) => api.queueResume(chatId)),
    [chatAction],
  )
  const renameChat = useCallback(
    (chatId, title) => chatAction(chatId, (api) => api.rename(chatId, title)),
    [chatAction],
  )

  const modelsFor = useCallback(
    async (harnessId, deviceId = null) => {
      const key = `${deviceId ?? machineRef.current}:${harnessId}`
      if (modelsByHarness[key]?.length) return modelsByHarness[key]
      try {
        const list = (await apiFor(deviceId).models(harnessId)) ?? []
        if (list.length) setModelsByHarness((current) => ({ ...current, [key]: list }))
        return list
      } catch {
        return []
      }
    },
    [apiFor, modelsByHarness],
  )

  const endpointsFor = useCallback(
    async (harnessId, deviceId = null) => {
      const key = `${deviceId ?? machineRef.current}:${harnessId}`
      try {
        const list = (await apiFor(deviceId).modelEndpoints({ harness: harnessId })) ?? []
        setEndpointsByHarness((current) => ({ ...current, [key]: list }))
        return list
      } catch {
        return endpointsByHarness[key] ?? []
      }
    },
    [apiFor, endpointsByHarness],
  )

  const refreshEndpoints = useCallback(
    async (harnessId, deviceId = null) => {
      const key = `${deviceId ?? machineRef.current}:${harnessId}`
      try {
        const list = (await apiFor(deviceId).modelEndpoints({ harness: harnessId })) ?? []
        setEndpointsByHarness((current) => ({ ...current, [key]: list }))
        return list
      } catch {
        return endpointsByHarness[key] ?? []
      }
    },
    [apiFor, endpointsByHarness],
  )

  const endpointModelsFor = useCallback(
    async (endpointId, deviceId = null) => {
      if (!endpointId) return []
      try {
        return (await apiFor(deviceId).endpointModels(endpointId)) ?? []
      } catch {
        return []
      }
    },
    [apiFor],
  )

  const setChatEndpoint = useCallback(
    async (chatId, endpointId = null) => {
      const executor = executorOf(chatId)
      const session = await apiFor(executor).setSessionEndpoint(chatId, endpointId)
      ensureChat(session)
      return session
    },
    [apiFor, ensureChat, executorOf],
  )

  const commandsFor = useCallback(
    async ({ harness, workspace = null, session = null, deviceId = null }) =>
      apiFor(deviceId).commands({ harness, workspace, session }),
    [apiFor],
  )

  const filesFor = useCallback(
    async ({ workspace = null, session = null, deviceId = null, q = '', signal = null }) =>
      apiFor(deviceId).files({ workspace, session, q }, { signal }),
    [apiFor],
  )

  const addProject = useCallback(
    async (folders, { deviceId = null } = {}) => {
      const project = await apiFor(deviceId).createProject({ folders })
      try {
        const list = (await apiFor(deviceId).projects()) ?? []
        if (alive.current) setProjects(Array.isArray(list) ? list : [])
      } catch {
        /* the next selection reads it again */
      }
      return project
    },
    [apiFor],
  )

  const removeProject = useCallback(
    (projectId) => apiFor(null).removeProject(projectId),
    [apiFor],
  )

  const installHarness = useCallback(
    (machine, harnessId, options = {}) => apiFor(machine).installHarness(machine, harnessId, options),
    [apiFor],
  )

  const signIn = useCallback(
    (harnessId, { onBeat, deviceId } = {}) => {
      const machine = deviceId ?? machineRef.current
      return relayAppSignIn(apiFor(machine), harnessId, {
        onBeat,
        onSettled: async () => {
          const caps = await capabilitiesFor(machine)
          if (caps && alive.current && machineRef.current === machine) setCapabilities(caps)
        },
      })
    },
    [apiFor, capabilitiesFor],
  )
  const feedSignIn = useCallback(
    (harnessId, text, deviceId) => apiFor(deviceId).signInInput(harnessId, text),
    [apiFor],
  )
  const stopSignIn = useCallback((harnessId, deviceId) => apiFor(deviceId).stopSignIn(harnessId), [apiFor])

  const value = useMemo(
    () => ({
      api: { decisions: async () => [], ready: true, url: apiBase },
      connection,
      capabilities,
      sessions,
      machines: [],
      mcpServers: [],
      plugins: NO_PLUGINS,
      stagePlugin: UNAVAILABLE,
      installStagedPlugin: UNAVAILABLE,
      cancelStagedPlugin: UNAVAILABLE,
      setPluginEnabled: UNAVAILABLE,
      removePlugin: UNAVAILABLE,
      marketplaces: [],
      catalog: [],
      pluginsError: null,
      marketplacesError: null,
      refreshPlugins: NOOP,
      addMarketplace: UNAVAILABLE,
      refreshMarketplace: UNAVAILABLE,
      setMarketplaceEnabled: UNAVAILABLE,
      removeMarketplace: UNAVAILABLE,
      automations: [],
      projects,
      machinesAnswered: true,
      sessionsAnswered,
      mcpServersAnswered: true,
      automationsAnswered: true,
      projectsAnswered,
      devicesAnswered,
      machineLoading,
      machineError,
      retryMachine,
      chatLoads,
      chats,
      reconnecting: false,
      watchChats,
      connect: NOOP,
      disconnect: NOOP,
      ensureChat,
      createChat,
      modelsFor,
      endpointsFor,
      refreshEndpoints,
      endpointModelsFor,
      setChatEndpoint,
      cloud,
      devices,
      thisDevice,
      apiFor,
      commandsFor,
      filesFor,
      renameChat,
      capabilitiesFor,
      refreshCloud: refreshDevices,
      signInCloud: UNAVAILABLE,
      cancelCloudSignIn: NOOP,
      signOutCloud: onSignOut,
      setDeviceKind: UNAVAILABLE,
      removeDevice: UNAVAILABLE,
      createEnrollment: UNAVAILABLE,
      deleteChat: UNAVAILABLE,
      archived: EMPTY,
      setChatArchived: NOOP,
      syncChat: UNAVAILABLE,
      sendPrompt,
      updateChatSettings,
      answerDecision,
      stopChat,
      interruptChat,
      queueMessage,
      removeQueued,
      steerQueued,
      steerMessage,
      resumeQueue,
      resumeChat,
      createMachine: UNAVAILABLE,
      removeMachine: UNAVAILABLE,
      installHarness,
      signIn,
      feedSignIn,
      stopSignIn,
      addMcpServer: UNAVAILABLE,
      removeMcpServer: UNAVAILABLE,
      setMcpServerEnabled: UNAVAILABLE,
      acknowledgeMcpServerKey: UNAVAILABLE,
      saveAutomation: UNAVAILABLE,
      removeAutomation: UNAVAILABLE,
      enableAutomation: UNAVAILABLE,
      runAutomation: UNAVAILABLE,
      addProject,
      removeProject,
      daemon: null,
      retryDaemon: NOOP,
      machineId,
      setMachineId,
    }),
    [
      apiBase,
      connection,
      capabilities,
      sessions,
      projects,
      sessionsAnswered,
      projectsAnswered,
      devicesAnswered,
      machineLoading,
      machineError,
      retryMachine,
      chatLoads,
      chats,
      cloud,
      devices,
      thisDevice,
      watchChats,
      ensureChat,
      createChat,
      modelsFor,
      endpointsFor,
      refreshEndpoints,
      endpointModelsFor,
      setChatEndpoint,
      apiFor,
      commandsFor,
      filesFor,
      renameChat,
      capabilitiesFor,
      refreshDevices,
      onSignOut,
      sendPrompt,
      updateChatSettings,
      answerDecision,
      stopChat,
      interruptChat,
      queueMessage,
      removeQueued,
      steerQueued,
      steerMessage,
      resumeQueue,
      resumeChat,
      installHarness,
      signIn,
      feedSignIn,
      stopSignIn,
      addProject,
      removeProject,
      machineId,
    ],
  )

  return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>
}

export const useWebConsole = useConsole
