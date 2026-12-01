import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, ArrowUp, CaretDown, Lightning, Plus, SlidersHorizontal, Star, UserCircle, X } from '@phosphor-icons/react'
import PickerMenu from './PickerMenu.jsx'
import ProjectPicker from './ProjectPicker.jsx'
import { usePrivacyMode } from './privacy.js'
import { useHint, useModelSwitches, usePaletteSource, useShortcut } from './keyboard.jsx'
import FolderPickerModal from './FolderPickerModal.jsx'
import { defaultMachine, machinePickerItems, platformLabel, signedIn } from './cloud.js'
import { HarnessMark } from './brand-marks.jsx'
import SignInModal from './SignInModal.jsx'
import HarnessManagerModal from './HarnessManagerModal.jsx'
import { EndpointManagerModal } from './EndpointManager.jsx'
import { useConsole } from './state/console.jsx'
import { harnessLabel } from './harness-names.js'
import { findModel, modelDisplayName, prettyModelName } from './model-display.js'
import { relativeTime } from './relative-time.js'
import { modelMaker } from './model-maker.js'
import { ModelMark } from './model-marks.jsx'
import { SIGNIN_HARNESSES, pickable } from './harness-manager.js'
import { loadDefaults } from './defaults.js'
import {
  NAME_LIMIT,
  defaultPreset,
  loadPresets,
  markDefault,
  onPresetsChanged,
  presetFromState,
  presetSummary,
  removePreset,
  replacePreset,
  settlePreset,
  storePresets,
  suggestedPresetName,
} from './presets.js'
import { armRow, clearRow, rowIsArmed } from './row-confirm.js'
import { useArmedRow } from './use-armed-row.js'
import { folderless, projectName } from './projects.js'
import { carrySetup, restoreFromCatalog } from './harness-carry.js'
import { keepLine, keepSelection } from './composer-selection.js'
import { clashes } from './plugins.js'
import { composerPickerTrigger, fitTriggerPicker } from './picker-anchor.js'
import { greetingAt, greetingForNewChat, nextGreetingIndex } from './greetings.js'
import { useComposerMenus } from './useComposerMenus.jsx'
import { mentionedChats, ownCommands, takeCommands } from './composer-menus.js'
import { ACTION_TARGETS, refusalFor } from './slash-actions.js'
import { HelpModal } from './SlashDialogs.jsx'
import { requestApp } from './app-requests.js'
import { openPopup } from './popups.js'
import { claimInserter, advanceComposerDraft } from './composer-insert.js'
import { scopedComposerKey } from './composer-scope.js'
import { useComposerDraft } from './useComposerDraft.js'
import ComposerOptions from './ComposerOptions.jsx'
import { recoverDraft } from './composer-recovery.js'
import { chatMade, tellDaemon } from './browser-share.js'
import { isMobile } from './platform.js'
import { moveAttachments, removeAttachment, setFocusedComposer } from './attachments.js'
import { AttachmentChips, useAttachInput, useAttachments } from './ComposerAttachments.jsx'
import { outgoing, outgoingOrThrow, takesNoPictures, takesPictures } from './composer-attachments.js'
import PluginComposerButtons from './PluginComposerButtons.jsx'
import './newchat.css'
import './composer.css'
import { errorCopy } from './error-copy.js'
import { mobileHomeState } from './mobile-home.js'
import { accountChoice, accountScope, rememberAppAccount, rememberedAppAccount } from './app-accounts.js'
import { useAppAccounts } from './use-app-accounts.js'
import { useBack } from './use-back.js'

function ProjectMark({ assigned }) {
  return (
    <svg className="nc-destination-mark" width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 5a1.5 1.5 0 0 1 1.5-1.5h2.7l1.5 1.7h4.8A1.5 1.5 0 0 1 14 6.7v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.7Z" />
      {assigned && <path className="nc-project-inset" d="M5 9.25h4.5" />}
    </svg>
  )
}

function ComputerMark({ status }) {
  return (
    <svg className="nc-destination-mark" width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"
      role="img" aria-label={{ online: 'Online', offline: 'Offline', waiting: 'Connection not confirmed' }[status]}>
      <rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.75" />
      <path d="M8 11v2.5M5.25 13.5h5.5" />
      {status === 'waiting'
        ? <path className="nc-computer-lamp" data-status={status} d="M9.5 7h2.5" />
        : <circle className="nc-computer-lamp" data-status={status} cx="10.75" cy="7" r="1.4" />}
    </svg>
  )
}

// The harness's own effort word, exactly as the harness spells it: `xhigh`
// stays `xhigh`. Mapping it to "Extra High" put two names on one tier - the
// facts row, a saved preset and the harness itself all say the harness's own
// word - and a renamed tier is the console inventing a vocabulary its
// harness does not have. The chip passes the word through, it does not
// translate it.
export function effortLabel(tier) {
  if (!tier) return 'Effort'
  return tier
}

export function EffortLabel({ text, className }) {
  return (
    <span className={`nc-label-swap${className ? ` ${className}` : ''}`}>
      <span>{text}</span>
    </span>
  )
}

export function EffortSlider({
  tiers,
  value,
  opener,
  fast,
  fastSupported,
  leaving,
  onEffort,
  onFast,
  onClose = null,
}) {
  const index = Math.max(0, tiers.indexOf(value ?? tiers[0]))
  const last = Math.max(1, tiers.length - 1)
  const snapped = tiers.length < 2 ? 0 : (index / last) * 100
  const trackRef = useRef(null)
  const panelRef = useRef(null)
  const openerRef = useRef(opener)
  const draggingRef = useRef(false)
  const [dragging, setDragging] = useState(false)
  const [live, setLive] = useState(snapped)
  const [specks, setSpecks] = useState([])
  const [place, setPlace] = useState('above')
  useLayoutEffect(() => {
    const panel = panelRef.current
    const trigger = openerRef.current
    if (!panel || !trigger) return
    const visualViewport = window.visualViewport
    const fit = () => {
      const viewport = {
        width: visualViewport?.width ?? window.innerWidth,
        height: visualViewport?.height ?? window.innerHeight,
        offsetTop: visualViewport?.offsetTop ?? 0,
        offsetLeft: visualViewport?.offsetLeft ?? 0,
      }
      panel.style.maxWidth = `${Math.max(0, viewport.width - 16)}px`
      panel.style.maxHeight = `${Math.max(0, viewport.height - 16)}px`
      const at = fitTriggerPicker(trigger.getBoundingClientRect(), panel.getBoundingClientRect(), viewport, { prefer: 'above', align: 'center' })
      if (!at) return
      panel.style.maxHeight = `${at.maxHeight}px`
      panel.style.left = `${at.left}px`
      panel.style.top = `${at.top}px`
      setPlace(at.place)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    observer.observe(trigger)
    const onScroll = (event) => {
      if (!panel.contains(event.target)) fit()
    }
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', fit)
    visualViewport?.addEventListener('resize', fit)
    visualViewport?.addEventListener('scroll', fit)
    return () => {
      observer.disconnect()
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', fit)
      visualViewport?.removeEventListener('resize', fit)
      visualViewport?.removeEventListener('scroll', fit)
    }
  }, [])
  useEffect(() => {
    if (!draggingRef.current) setLive(snapped)
  }, [snapped])
  useEffect(() => {
    if (!fast) {
      setSpecks([])
      return
    }
    const count = 3 + index
    setSpecks(
      Array.from({ length: count }, (_, id) => ({
        id,
        y: 6 + Math.random() * 88,
        bob: (Math.random() * 8 - 4).toFixed(1),
      })),
    )
  }, [fast, index])
  // Escape is the panel's way out from the keyboard. It has no close button,
  // and the outside press that closes it for a pointer is no help to someone
  // who opened it with Enter on its chip.
  useEffect(() => {
    if (!onClose) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const pctFrom = (e) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return snapped
    const x = Math.min(Math.max(0, e.clientX - rect.left), rect.width)
    return (x / rect.width) * 100
  }
  const release = (e) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    setDragging(false)
    const pct = pctFrom(e)
    const next = Math.min(last, Math.max(0, Math.round((pct / 100) * last)))
    onEffort(tiers[next])
  }
  const panel = (
    <div
      className={`nc-effort${isMobile ? ' is-phone' : ''}${fast ? ' is-fast' : ''}${leaving ? ' is-out' : ''}${place === 'above' ? ' is-above' : ''}`}
      ref={panelRef}
      // A labelled group, not a dialog: this panel is not modal and traps
      // nothing. It hangs off the chip that opened it and the composer behind
      // it stays live, so the shared dialog plumbing would put the whole
      // window inert behind a popover.
      role="group"
      aria-label="Effort"
    >
      <div className="nc-effort-head">
        {fastSupported ? (
          <button
            type="button"
            className={`nc-effort-fast${fast ? ' on' : ''}`}
            aria-pressed={fast}
            title="Fast"
            onClick={onFast}
          >
            <Lightning size={15} weight={fast ? 'fill' : 'regular'} className="nc-effort-bolt" />
          </button>
        ) : (
          <span />
        )}
        <EffortLabel className="nc-effort-name" text={effortLabel(value ?? tiers[index])} />
      </div>
      <div
        className={`nc-effort-slider${dragging ? ' is-drag' : ''}${fast ? ' is-fast' : ''}`}
        ref={trackRef}
        onPointerDown={(e) => {
          draggingRef.current = true
          setDragging(true)
          setLive(pctFrom(e))
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return
          setLive(pctFrom(e))
        }}
        onPointerUp={release}
        onPointerCancel={() => setDragging(false)}
      >
        <span className="nc-effort-track" />
        <span className="nc-effort-fill" style={{ width: `calc(11px + (100% - 22px) * ${live / 100})` }} />
        <span className="nc-effort-specks" style={{ width: `calc(11px + (100% - 22px) * ${live / 100})` }}>
          <span className="nc-effort-speck-lane">
            {specks.map((speck) => (
              <span
                key={speck.id}
                className="nc-effort-speck"
                style={{
                  top: `${speck.y}%`,
                  animationDelay: `${-(speck.id * 2.4) / specks.length}s`,
                  '--bob': `${speck.bob}px`,
                }}
              />
            ))}
          </span>
        </span>
        {tiers.map((tier, i) => {
          const at = tiers.length < 2 ? 0 : i / last
          return (
            <span
              key={tier}
              className={`nc-effort-dot${at * 100 <= live + 0.5 ? ' on' : ''}`}
              style={{ left: `calc(11px + (100% - 22px) * ${at})` }}
            />
          )
        })}
        <span className="nc-effort-thumb" style={{ left: `calc(11px + (100% - 22px) * ${live / 100})` }} />
      </div>
    </div>
  )
  return createPortal(panel, document.body)
}

const EMPTY_PROJECTS = []

export default function NewChat({
  onOpen,
  mode = 'local',
  web = false,
  machinesOnly = false,
  defaultTarget = null,
  addProjectOpen = false,
  onAddProjectDone,
  presetProject = null,
  setupSeed = null,
  focused = true,
  onOpenPlugins = null,
  topRight = null,
  composerScope = null,
  compact = false,
}) {
  const composerKey = scopedComposerKey('new', composerScope)
  const privacy = usePrivacyMode()
  const {
    connection, capabilities, chats, createChat, modelsFor, endpointsFor, refreshEndpoints,
    refreshModels, endpointModelsFor, devices, thisDevice,
    capabilitiesFor, apiFor, projects, addProject, plugins, cloud, renameChat, devicesAnswered,
  } = useConsole()
  // Plugins of one name both on: said here too, where chats start.
  const clashing = mode === 'local' ? clashes(plugins?.installed) : []
  // In Cloud a chat can run on this computer or one of the account's
  // machines; in Local it always runs here.
  const [target, setTarget] = useState(() => {
    if (mode !== 'cloud') return null
    return setupSeed && Object.hasOwn(setupSeed, 'target')
      ? setupSeed.target : presetProject?.target ?? null
  })
  const [targetInventory, setTargetInventory] = useState(null)
  const [targetRevision, setTargetRevision] = useState(0)
  const targetCaps = targetInventory?.deviceId === target ? targetInventory?.capabilities : null
  const [picking, setPicking] = useState(false)
  const [addProjectError, setAddProjectError] = useState(null)
  const cloudMode = mode === 'cloud'
  // A phone runs no chats: its list is the machines alone.
  const machineOptions = cloudMode
    ? machinePickerItems(devices, thisDevice, { phone: isMobile || machinesOnly })
    : []
  const targetItem = machineOptions.find((m) => m.id === target) ?? null
  const targetOffline = Boolean(target && targetItem && !targetItem.online)
  const needsMachine = cloudMode && (isMobile || machinesOnly)
  const missingMachine = cloudMode && !targetItem && (needsMachine || Boolean(target))
  const machineStatus = targetOffline ? 'offline'
    : connection.state !== 'connected' || missingMachine ? 'waiting' : 'online'
  const [defaults] = useState(() => loadDefaults())
  // The setups this person saved, and the one New chat opens on. Both are
  // read once, at mount: they are local storage reads. A preset saved while
  // this screen is already on screen (a second pane, or a chat saved from the
  // palette) arrives on presets.js's own channel instead, so the chip appears
  // without a reload.
  const [presets, setPresets] = useState(() => loadPresets())
  useEffect(() => onPresetsChanged((list) => setPresets(list)), [])
  const [openingPreset] = useState(() => defaultPreset(loadPresets()))
  // The preset waiting for a harness switch to finish: its slots can only
  // be settled once the new harness has answered with its model list.
  const pendingPreset = useRef(setupSeed ?? openingPreset ?? null)
  // A saved setup that no longer matches this machine settles to what is available here
  // without narrating the difference: the founder's call, and the right one. The two
  // notes below stay, because they are about the chat in front of you rather than about
  // a comparison with something else.
  // The chip being renamed in place: { id: 'new' | preset id, draft }.
  // 'new' is the Save chip before it becomes a preset.
  const [presetEditing, setPresetEditing] = useState(null)
  // The chip whose delete control is armed: one row at a time, and the
  // same helper the plugins and MCP panes use. The helper's browser half comes
  // with it: Escape disarms, as the armed-row rule says,
  // and so does losing the control. Without the hook this row was armed until it
  // was pressed again: no key and no click anywhere else took the arm away.
  const [armedPreset, setArmedPreset] = useState(null)
  const presetArmWatch = useArmedRow(armedPreset, setArmedPreset)
  const [text, setText, captureDraft] = useComposerDraft(composerKey)
  const [optionsOpen, setOptionsOpen] = useState(false)
  useBack(isMobile && optionsOpen, () => setOptionsOpen(false))
  // A new chat opens on the next sentence. While the box stays empty the
  // line keeps moving, so a page left sitting does not freeze on one greeting.
  const [greetingIndex, setGreetingIndex] = useState(() => greetingForNewChat())
  const [greetingOn, setGreetingOn] = useState(true)
  useEffect(() => {
    if (text.trim()) {
      setGreetingOn(true)
      return
    }
    const idle = setTimeout(() => setGreetingOn(false), 5 * 60 * 1000)
    return () => clearTimeout(idle)
  }, [text, greetingIndex])
  useEffect(() => {
    if (greetingOn || text.trim()) return
    const swap = setTimeout(() => {
      setGreetingIndex((i) => nextGreetingIndex(i))
      setGreetingOn(true)
    }, 320)
    return () => clearTimeout(swap)
  }, [greetingOn, text])
  // The project the chat runs in: one of the registered projects, or
  // null - a chat that belongs to no project and runs in the home folder.
  const [projectId, setProjectId] = useState(() => setupSeed ? setupSeed.projectId ?? null : presetProject?.id ?? null)
  const pendingWorkspace = useRef(setupSeed?.workspace ? { workspace: setupSeed.workspace, target: setupSeed.target ?? null } : null)
  const [picker, setPicker] = useState(null)
  const [harnessLeaving, setHarnessLeaving] = useState(false)
  const [modelLeaving, setModelLeaving] = useState(false)
  const [effortLeaving, setEffortLeaving] = useState(false)
  const [permissionLeaving, setPermissionLeaving] = useState(false)
  const permissionLeavingRef = useRef(false)
  const effortLeavingRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [showHelp, setShowHelp] = useState(false)
  const [harness, setHarness] = useState(() => setupSeed?.harness ?? openingPreset?.harness ?? loadDefaults().harness)
  const [model, setModel] = useState(null)
  const [models, setModels] = useState([])
  const [modelsPending, setModelsPending] = useState(true)
  // The model menu's own capture: a refresh in flight, and the daemon's
  // sentence when it refused or failed, both read by the footer.
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const [catalogError, setCatalogError] = useState(null)
  // Custom endpoints on the machine the chat will run on: the records,
  // the models each enabled one lists today, and this chat's own pick
  // (null = the harness's machine default, if any, else its provider).
  const [endpoints, setEndpoints] = useState([])
  const [endpointModels, setEndpointModels] = useState([])
  const [endpointId, setEndpointId] = useState(null)
  const [manageModels, setManageModels] = useState(false)
  const [customDraft, setCustomDraft] = useState('')
  const [fast, setFast] = useState(false)
  const [signInFor, setSignInFor] = useState(null)
  const [managingHarnesses, setManagingHarnesses] = useState(false)

  // On a phone a chat always runs on a machine: the first online one until
  // the user picks another.
  const firstMachine = defaultMachine(machineOptions)?.id ?? null

  // A browser has no computer of its own in Cloud: the chosen machine is the
  // target from the first frame, and the picker lists machines only.
  useEffect(() => {
    if (!machinesOnly || !defaultTarget || target) return
    if (machineOptions.some((m) => m.id === defaultTarget)) setTarget(defaultTarget)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machinesOnly, defaultTarget, target, devices])

  // The sidebar's + opens the same Add project flow the home screen's
  // button opens - one way in, whichever surface asked.
  useEffect(() => {
    if (addProjectOpen) setPicking(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addProjectOpen])

  // The command palette's project row: New chat, already in that project.
  // A phone's project shortcut also supplies the machine that owns it.
  useEffect(() => {
    if (!presetProject) return
    setTarget(cloudMode ? presetProject.target ?? null : null)
    setProjectId(presetProject.id)
    // Straight to typing: the project is chosen, the message is next.
    requestAnimationFrame(() => inputRef.current?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetProject?.nonce])

  // "New chat with this setup": the seed waits in the preset slot, because
  // both a saved preset and a setup copied from a chat have to be settled
  // against the model list the harness answers with a moment later (the
  // settlePreset branch below). The nonce makes a second press apply again,
  // and the model effect below re-runs on it so a same-harness seed is settled
  // too, rather than waiting for a fetch that would never come.
  const seedApplied = useRef(null)
  useEffect(() => {
    if (!setupSeed?.nonce || seedApplied.current === setupSeed.nonce) return
    seedApplied.current = setupSeed.nonce
    pendingPreset.current = setupSeed
    if (cloudMode && Object.hasOwn(setupSeed, 'target')) setTarget(setupSeed.target)
    if (setupSeed.workspace) pendingWorkspace.current = { workspace: setupSeed.workspace, target: setupSeed.target ?? null }
    if (setupSeed.harness) setHarness(setupSeed.harness)
    requestAnimationFrame(() => inputRef.current?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupSeed?.nonce])

  // The registered projects on the machine the chat will run on. A
  // project belongs to the machine that owns its folder, so the list
  // follows the target.
  const [targetProjectRead, setTargetProjectRead] = useState(null)
  const projectRead = targetProjectRead?.target === target ? targetProjectRead : null
  const targetProjects = projectRead?.rows ?? EMPTY_PROJECTS
  // Whether the list under the picker is the daemon's answer or the last one this window
  // had: a failed fetch used to empty it, so a machine whose relay was still coming up
  // looked like a machine with no projects, and a chat started in the home folder
  // although the machine had one.
  const projectsFailed = Boolean(projectRead?.failed)
  useEffect(() => {
    if (connection.state !== 'connected' || missingMachine || targetOffline) return
    const stop = new AbortController()
    let retry
    let delay = 2500
    async function read() {
      try {
        const rows = await apiFor(target).projects({ signal: stop.signal })
        if (stop.signal.aborted) return
        setTargetProjectRead({ target, rows: rows ?? EMPTY_PROJECTS, failed: false })
      } catch {
        if (stop.signal.aborted) return
        // Never show a different machine's projects while this one reconnects.
        setTargetProjectRead(previous => ({
          target, rows: previous?.target === target ? previous.rows : null, failed: true,
        }))
        retry = setTimeout(read, delay)
        delay = Math.min(delay * 2, 15000)
      }
    }
    void read()
    return () => {
      stop.abort()
      clearTimeout(retry)
    }
  }, [apiFor, target, missingMachine, targetOffline, connection.state, projects])

  // The mode switch keeps what still means something where the person is
  // going. A chat in Local runs on this computer, so a target machine cannot
  // survive the trip back - but the project can, and a glance at Cloud must
  // not cost either of them. What is dropped is named once, here, rather than
  // vanishing from the row.
  const [selectionNote, setSelectionNote] = useState(null)
  const previousMode = useRef(mode)
  useEffect(() => {
    // On mount a shortcut or copied setup owns the selection. Applying this
    // effect to that first render can overwrite the shortcut's project.
    if (previousMode.current === mode) return
    previousMode.current = mode
    const { kept, dropped } = keepSelection(
      { projectId, target },
      {
        mode,
        // Cloud's device list arrives on the cloud poll: until the cloud state
        // itself has answered, the list is unknown (null), not empty, and a
        // machine the person chose is kept rather than declared lost. Local
        // offers no machine choice at all.
        machines: cloudMode ? (cloud == null ? null : machineOptions) : [],
        // In Cloud the project list belongs to the target and is read after
        // the switch: unknown, so the pick is kept and the row resolves.
        projects: cloudMode ? null : projects,
      },
    )
    setTarget(kept.target)
    setProjectId(kept.projectId)
    setSelectionNote(keepLine(dropped))
    // Only a mode change runs this: the lists arriving later must not reset a
    // choice the person has since made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // Run after the mode's selection carry. On a home reopened with devices
  // already loaded, that carry must settle before the phone chooses a machine.
  useEffect(() => {
    // A project is tied to its computer, even when the computer drops out
    // of the directory. Only an explicit machine change may drop that pick.
    if (target && projectId) return
    if (isMobile && cloudMode && !machineOptions.some((m) => m.id === target) && firstMachine) {
      setTarget(firstMachine)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstMachine, target, projectId, cloudMode, devices])

  // A machine's own harnesses, fetched when a chat aims at it. The first
  // answer can be empty or fail - the relay link is still coming up, or
  // the machine is still scanning for its harnesses - so the fetch keeps
  // trying (backing off to every 15s) until the machine reports some, and
  // starts over whenever the machine comes back online.
  const targetOnline = Boolean(targetItem?.online)
  useEffect(() => {
    let cancelled = false
    let timer = null
    let wait = 1500
    setTargetInventory(null)
    if (!target || connection.state !== 'connected' || !targetOnline) return
    const attempt = async () => {
      let caps = null
      try {
        caps = await capabilitiesFor(target)
      } catch {
        caps = null
      }
      if (cancelled) return
      if (caps) setTargetInventory({ deviceId: target, capabilities: caps })
      else if (isMobile) {
        setTargetInventory(current => current?.deviceId === target && current.failed
          ? current
          : { deviceId: target, failed: true })
      }
      if (!(caps?.harnesses ?? []).some((h) => h.available)) {
        timer = setTimeout(attempt, wait)
        wait = Math.min(wait * 2, 15000)
      }
    }
    attempt()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, targetOnline, connection.state, targetRevision])

  // Every harness the daemon reports, installed or not: a preset or a saved
  // default still names its harness, and a plugin's harness has a name that
  // only the daemon knows.
  const harnessList = (target ? targetCaps : isMobile ? null : capabilities)?.harnesses ?? null
  useEffect(() => {
    const waiting = pendingWorkspace.current
    if (!waiting || target !== waiting.target) return
    const project = targetProjects.find(p => p.folders?.includes(waiting.workspace))
    if (project) { setProjectId(project.id); pendingWorkspace.current = null }
  }, [targetProjects, target, setupSeed?.nonce])
  // Only what the machine reports installed - no dead UI.
  const available = (harnessList ?? []).filter(pickable)
  const currentHarness = available.find((h) => h.id === harness) ?? available[0] ?? null
  const mobileStatus = isMobile ? mobileHomeState({
    machine: targetItem,
    apps: targetCaps?.harnesses ?? null,
    appsFailed: targetInventory?.deviceId === target && targetInventory?.failed,
    cloudState: cloud?.state,
    devicesAnswered,
  }) : null
  // The picked harness's own sign-in fact: a harness that isn't signed in
  // says so right here - the task is about to run on it.
  const existingUsesApiKey = currentHarness?.using_api_key === true && currentHarness.signed_in !== true
  const usesCustomEndpoint = currentHarness?.custom_endpoint_supported
    && (endpointId || endpoints.some((endpoint) => endpoint.is_default))
  const providerAccounts = Boolean(
    !web && !isMobile && !usesCustomEndpoint
      && currentHarness?.app_accounts_supported && connection.state === 'connected' && !targetOffline,
  )
  const accountState = useAppAccounts(apiFor, target, providerAccounts ? currentHarness.id : null)
  const accountKey = accountScope(target ?? thisDevice, currentHarness?.id)
  const accountPickerOpen = picker?.kind === 'account' && picker.accountKey === accountKey
  const [accountSelection, setAccountSelection] = useState(null)
  const preferredAccount = accountSelection?.key === accountKey
    ? accountSelection.id
    : rememberedAppAccount(accountKey)
  const chosenAccount = accountChoice(
    accountState.accounts,
    providerAccounts ? preferredAccount : null,
    currentHarness?.signed_in !== false || existingUsesApiKey,
  )
  const previousAccount = chosenAccount.blocked
    ? accountState.accounts.find((account) => account.id === preferredAccount)
    : null
  const managedAccountId = providerAccounts ? chosenAccount.accountId : null
  const usingApiKey = existingUsesApiKey && !managedAccountId
  const accountsBlocked = providerAccounts && (accountState.loading || accountState.error || chosenAccount.blocked)
  const needsSignIn = currentHarness && currentHarness.signed_in === false && !usingApiKey && !managedAccountId
  const reloadAppSetup = () => {
    accountState.refresh()
    if (target) setTargetRevision((revision) => revision + 1)
  }
  const openAccounts = () => {
    setPicker(null)
    setManagingHarnesses(currentHarness.id)
  }

  // The model slot: filled where the harness advertises, reserved
  // (not rendered) where it doesn't. Every one of these choices belongs to a
  // harness (and its catalog), so a setup that changes - a different harness,
  // a different machine - keeps what the new setup can actually carry and
  // names the rest, once, in the composer's own line. A reconnect changes
  // nothing about the setup, so it keeps everything.
  const [carryNote, setCarryNote] = useState(null)
  const setupAtMount = useRef({ harness: currentHarness?.id ?? null, target })
  const pendingCarry = useRef(null)
  const droppedAtSwitch = useRef([])
  // The first run is not a switch: it is the moment the saved defaults become
  // the preselect, and the harness may still be arriving then (null -> id is
  // the capabilities landing, not the person choosing).
  const firstRun = useRef(true)
  useEffect(() => {
    let cancelled = false
    const harnessId = currentHarness?.id ?? null
    const before = setupAtMount.current
    setupAtMount.current = { harness: harnessId, target }
    const changed = before.harness !== harnessId || before.target !== target
    if (firstRun.current || (before.harness == null && harnessId != null)) {
      firstRun.current = false
      const defaults = loadDefaults()
      setModel(harnessId === defaults.harness ? defaults.model : null)
      setPermission(null)
    } else if (!changed) {
      // Reconnect, or the same setup re-asked: nothing the person chose is
      // invalid because a socket dropped. Only the catalogs are read again.
    } else {
      const { kept, dropped } = carrySetup(
        { model, permission },
        {
          // A machine change keeps this harness's catalog: the same rows, read
          // from the other machine. A harness change has no catalog yet.
          models: before.harness === harnessId ? models : null,
          permissionModes: currentHarness?.permission_modes ?? [],
        },
      )
      const also = [...(fast ? ['fast'] : []), ...(endpointId ? ['endpoint'] : [])]
      setModel(kept.model)
      setPermission(kept.permission)
      pendingCarry.current = dropped.includes('model') ? model : null
      droppedAtSwitch.current = [...dropped, ...also]
    }
    setEndpointId(null)
    setFast(false)
    if (!currentHarness) {
      setModels([])
      setModelsPending(false)
      return
    }
    setModelsPending(true)
    modelsFor(currentHarness.id, target).then((list) => {
      if (!cancelled) {
        setModels(list ?? [])
        setModelsPending(false)
        // The catalog is the real answer about the model: one the setup
        // change had to drop comes back if this harness carries the same row.
        const back = restoreFromCatalog(pendingCarry.current, list ?? [])
        const first = (list ?? []).find((m) => m.is_default)?.model ?? (list ?? [])[0]?.model ?? null
        if (back && !pendingPreset.current) {
          pendingCarry.current = null
          setModel(back)
          droppedAtSwitch.current = droppedAtSwitch.current.filter((key) => key !== 'model')
        } else if (!pendingPreset.current && first) {
          setModel((current) =>
            current && (list ?? []).some((m) => m.model === current) ? current : first,
          )
        }
        // The opening preset, or one whose chip switched the harness, is
        // settled here: this is the first moment its model and effort can
        // be checked against what the harness actually offers today. One
        // shot either way - a preset that waited for a harness that is not
        // on this computer must not fire later on a manual switch.
        const waiting = pendingPreset.current
        if (waiting) {
          pendingPreset.current = null
          const harnessRows = ((target ? targetCaps : capabilities)?.harnesses ?? []).filter(pickable)
          const harnessIds = harnessRows.map((h) => h.id)
          // Which of those harnesses still have a fast mode: fast rides the
          // harness a preset was saved on, so a preset from a harness that is
          // gone must not turn it on here (presets.js settles that).
          const fastIds = harnessRows.filter((h) => h.fast_supported === true).map((h) => h.id)
          if (waiting.harness === currentHarness.id) {
            const { slots, notes } = settlePreset(waiting, {
              harnesses: harnessIds,
              fastSupported: fastIds,
              models: list ?? [],
              permissions: currentHarness.permission_modes ?? [],
              projects: targetProjects.map((p) => p.id),
              labels: presetLabels(waiting),
            })
            setModel(slots.model)
            setEffort(slots.effort)
            if (slots.permission) setPermission(slots.permission)
            setFast(slots.fast && currentHarness.fast_supported === true)
            if (slots.projectId) setProjectId(slots.projectId)
            // The settle notes are not shown: a saved setup that no longer matches this
            // machine settles to what is available without narrating the difference.
          } else {
            // Its harness is not the one running now: the project still
            // travels, and the note says why the rest did not.
            const { slots, notes } = settlePreset(waiting, {
              harnesses: harnessIds,
              fastSupported: fastIds,
              models: [],
              permissions: [],
              projects: targetProjects.map((p) => p.id),
              labels: presetLabels(waiting),
            })
            if (slots.projectId) setProjectId(slots.projectId)
          }
        }
      }
    }).catch(() => {
      // An unreachable daemon must not read as "this harness has no models":
      // the slot stays empty and the line says the list did not load.
      if (!cancelled) {
        setModels([])
        setModelsPending(false)
        setCarryNote('The model list did not load: the app may still be starting.')
      }
    })
    // The custom rows ride beside the catalog: the records, then what
    // each enabled one lists today. A listing that fails stays out -
    // the catalog row is still the honest pick.
    if (currentHarness?.custom_endpoint_supported) {
      endpointsFor(currentHarness.id, target).then((rows) => {
        if (cancelled) return
        setEndpoints(rows ?? [])
        const live = (rows ?? []).filter((e) => e.enabled)
        if (!live.length) {
          setEndpointModels([])
          return
        }
        Promise.all(live.map((e) => endpointModelsFor(e.id, target).catch(() => []))).then((lists) => {
          if (cancelled) return
          setEndpointModels(lists.flat())
        })
      }).catch(() => {
        if (!cancelled) {
          setEndpoints([])
          setEndpointModels([])
        }
      })
    } else {
      setEndpoints([])
      setEndpointModels([])
    }
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentHarness?.id, connection.state, target, setupSeed?.nonce])

  const chosenProject = targetProjects.find((p) => p.id === projectId && !folderless(p)) ?? null
  // The chat's workspace is the project's folder; no project, no
  // workspace - the chat runs in the home folder on its machine.
  const workspace = chosenProject?.folders[0] ?? null
  const unresolvedProject = Boolean(projectId) && !workspace
  const projectUnavailable = Boolean(projectRead?.rows || projectsFailed)
  const projectLabel = unresolvedProject
    ? projectUnavailable ? 'Project unavailable' : 'Loading project…'
    : 'No project'
  const projectBlocked = projectUnavailable
    ? 'The selected project is unavailable. Choose a project or select No project.'
    : 'Waiting for the selected project. Choose No project to start without it.'
  const projectPickerNote = targetOffline ? 'This computer is offline.'
    : missingMachine ? 'Choose a computer to see its projects.'
    : connection.state !== 'connected' ? 'Not connected.'
    : projectsFailed ? (projectRead?.rows ? 'Showing the last project list. Reconnecting…' : 'Couldn’t load projects. Retrying…')
    : !projectRead ? 'Loading projects…' : null

  // The composer's own bound, from the same rule the answer's 413 is explained
  // by: null while the message fits, the sentence when it does not. It counts
  // the body (the escaped text plus the request's reserve), so a newline-heavy
  // message is stopped here rather than by the daemon.
  // What rides the first message besides its words: pictures, and elements
  // picked in the browser - kept under 'new' until the chat exists
  // (attachments.js). Whether the app reads pictures is the daemon's
  // honors.attachments for the machine the chat will run on.
  const attached = useAttachments(composerKey)
  const takesImages = takesPictures(currentHarness, currentHarness?.id)
  const bound = outgoing(text, attached, { images: takesImages, app: harnessLabel(currentHarness) ?? 'This App', remote: Boolean(target) && target !== thisDevice }).error
  const canSend =
    (text.trim().length > 0 || attached.length > 0) && !busy && currentHarness && connection.state === 'connected'
    && !needsSignIn && !accountsBlocked && !targetOffline && !missingMachine && !unresolvedProject && !bound
  // A disabled send says why, the way the rule composer's does; the enabled one
  // names the key.
  const sendWhy = !currentHarness
    ? 'Pick an App first.'
    : connection.state !== 'connected'
      ? 'Not connected.'
      : accountsBlocked
        ? 'Check the App account first.'
        : needsSignIn
        ? `Sign in to ${harnessLabel(currentHarness)} first.`
        : targetOffline
          ? 'That machine is offline.'
          : missingMachine
            ? 'Choose a computer to run this chat.'
            : unresolvedProject
              ? projectBlocked
              : bound
                ? bound
                : text.trim().length === 0 && attached.length === 0
                  ? 'Describe the task first.'
                  : null
  // The harness's own pre-send facts, each in its own words: what its
  // config says a fresh chat runs (grok's config.toml, agy's settings,
  // claude's priority chain), then its catalog's default marker (codex's
  // isDefault, claude's `default` alias - the row its own picker marks
  // recommended). Neither, and the slot stays reserved.
  const configDefault = currentHarness?.default_model ?? null
  const catalogDefault = models.find((m) => m.is_default)?.model ?? null
  const resolvedDefault = configDefault ?? catalogDefault
  // The pre-send fact's label, in the harness's own words: the config's
  // model name where the catalog knows it, the id where it doesn't.
  const resolvedDefaultName = resolvedDefault ? modelDisplayName(models, resolvedDefault) : null
  const defaultLabel =
    resolvedDefaultName && currentHarness?.default_effort
      ? `${resolvedDefaultName} · ${currentHarness.default_effort}`
      : resolvedDefaultName
  // What is in flight here, from the one vocabulary (status-words.js): the three
  // statuses a chat is busy in, whether the row comes from the daemon or from the
  // console's own word for them.
  // The effort slot follows the model slot's rule: only where the active
  // model advertises tiers. A saved default that the active model doesn't
  // offer is dropped, not rendered - never a dead selection.
  const activeModel = model ? models.find((m) => m.model === model) : null
  const effortTiers = activeModel?.reasoning_efforts ?? []
  const [effort, setEffort] = useState(null)
  const savedEffort = effort ?? defaults.efforts?.[currentHarness?.id] ?? null
  const chosenEffort = effortTiers.includes(savedEffort) ? savedEffort : null
  // The permission slot: only where the harness has its own words (claude,
  // codex, grok). The picker offers the harness's vocabulary; the
  // harness's own default row is marked. Unset sends nothing - the
  // harness's default holds. A saved default that the harness no longer
  // offers is dropped, like the effort slot's.
  const permissionWords = currentHarness?.permission_modes ?? []
  const [permission, setPermission] = useState(null)
  const savedPermission =
    permission ?? defaults.permissions?.[currentHarness?.id] ?? null
  const chosenPermission = permissionWords.some((w) => w.w === savedPermission) ? savedPermission : null
    ? savedPermission
    : null

  // ---- presets ----
  // A preset records another moment, so it names its own harness, model and
  // project rather than the ones on screen: the labels it speaks in have to
  // come from its own fields, not from the current selection.
  const presetLabels = (preset) => {
    const row = preset.projectId ? targetProjects.find((p) => p.id === preset.projectId) ?? null : null
    return {
      harnessLabel: harnessLabel(preset.harness, harnessList),
      modelLabel: preset.model ? prettyModelName(preset.model) : null,
      effortLabel: preset.effort,
      permissionLabel: preset.permission,
      projectLabel: row ? projectName(row) : null,
      currentHarnessLabel: currentHarness ? harnessLabel(currentHarness) : null,
    }
  }
  const chipLabel = (preset) => {
    if (preset.name) return preset.name
    const labels = presetLabels(preset)
    return suggestedPresetName({
      modelLabel: labels.modelLabel,
      harnessLabel: labels.harnessLabel,
      effort: preset.effort,
      projectLabel: labels.projectLabel,
    })
  }
  // What the Save chip would name this setup right now: what it is, in the
  // words the pickers above show ("Opus high, this repo").
  const suggestedForNow = () => {
    const row = targetProjects.find((p) => p.id === projectId) ?? null
    return suggestedPresetName({
      modelLabel: model ? (shownModelName ?? prettyModelName(model)) : null,
      harnessLabel: currentHarness ? harnessLabel(currentHarness) : null,
      effort: chosenEffort,
      projectLabel: row ? projectName(row) : null,
    })
  }
  const applyPreset = (preset) => {
    if (!preset) return
    setArmedPreset(clearRow())
    const fastIds = available.filter((h) => h.fast_supported === true).map((h) => h.id)
    const harnessThere = available.some((h) => h.id === preset.harness)
    if (!harnessThere) {
      // The harness is gone, so its model, effort and approval word have
      // nothing to attach to. The project still travels, and the note says
      // what stayed behind - never a silent partial apply.
      const { slots, notes } = settlePreset(preset, {
        harnesses: available.map((h) => h.id),
        fastSupported: fastIds,
        models: [],
        permissions: [],
        projects: targetProjects.map((p) => p.id),
        labels: presetLabels(preset),
      })
      if (slots.projectId) setProjectId(slots.projectId)
      return
    }
    if (currentHarness && preset.harness !== currentHarness.id) {
      // A harness switch resets every slot below this line, so the preset
      // waits for the new harness's model list and settles in that effect.
      pendingPreset.current = preset
      setHarness(preset.harness)
      return
    }
    const { slots, notes } = settlePreset(preset, {
      harnesses: available.map((h) => h.id),
      fastSupported: fastIds,
      models,
      permissions: permissionWords,
      projects: targetProjects.map((p) => p.id),
      labels: presetLabels(preset),
    })
    setModel(slots.model)
    setEffort(slots.effort)
    setPermission(slots.permission)
    setFast(slots.fast && currentHarness?.fast_supported === true)
    if (slots.projectId) setProjectId(slots.projectId)
  }
  // Naming a preset is one step, in place: the Save chip becomes an input
  // prefilled with what the setup is, and Enter keeps it. The ref holds the
  // editing value so Enter and the blur it causes cannot both commit and
  // save the same setup twice.
  const presetEditingRef = useRef(null)
  presetEditingRef.current = presetEditing
  const beginSave = () => {
    setArmedPreset(clearRow())
    setPresetEditing({ id: 'new', draft: suggestedForNow() })
  }
  const beginRename = (preset) => {
    setPresetEditing({ id: preset.id, draft: chipLabel(preset) })
  }
  const commitPresetName = () => {
    const editing = presetEditingRef.current
    if (!editing) return
    presetEditingRef.current = null
    setPresetEditing(null)
    const draft = editing.draft.trim().slice(0, NAME_LIMIT)
    if (!draft) return
    if (editing.id === 'new') {
      const preset = presetFromState({
        name: draft,
        harness: currentHarness?.id,
        model,
        effort: chosenEffort,
        permission: chosenPermission,
        projectId,
        fast,
      })
      if (!preset) return
      setPresets(storePresets([...presets, preset]))
      return
    }
    const row = presets.find((p) => p.id === editing.id)
    if (!row) return
    setPresets(storePresets(replacePreset(presets, { ...row, name: draft })))
  }
  const cancelPresetName = () => {
    presetEditingRef.current = null
    setPresetEditing(null)
  }
  const deletePreset = (id) => {
    setArmedPreset(clearRow())
    setPresets(storePresets(removePreset(presets, id)))
  }
  const toggleDefaultPreset = (id) => {
    setArmedPreset(clearRow())
    const already = presets.find((p) => p.id === id)?.default === true
    setPresets(storePresets(markDefault(presets, already ? null : id)))
  }
  const presetKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      commitPresetName()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelPresetName()
    }
  }
  const presetNameInput = (editing) => (
    <input
      className="nc-preset nc-preset-input"
      value={editing.draft}
      onChange={(e) => setPresetEditing({ id: editing.id, draft: e.target.value })}
      onKeyDown={presetKeyDown}
      onBlur={commitPresetName}
      aria-label="Name this setup"
      maxLength={NAME_LIMIT}
      spellCheck={false}
      autoComplete="off"
      autoFocus
    />
  )
  // The model the chat runs from its first breath: the user's pick, else
  // the catalog's default where the harness's config names none. The
  // daemon resolves the config case itself at create (pairing grok's
  // default effort with it); a catalog-only default - claude's `default`
  // alias - would otherwise stay unnamed until the first turn's init
  // frame reports it.
  const startModel = model ?? (configDefault ? null : catalogDefault)

  // The model picker's custom rows: what each enabled endpoint lists
  // today, grouped under its name. A composite id carries the endpoint
  // back out (model ids never hold a newline - the daemon rejects
  // control characters).
  const customItems = endpointModels.map((m) => ({
    id: `${m.endpoint_id}\n${m.model}`,
    name: prettyModelName(m.display_name ?? m.model),
    group: m.endpoint_name,
    endpointId: m.endpoint_id,
    endpointName: m.endpoint_name,
    model: m.model,
  }))
  const modelItems = [
    ...models.map((m) => ({
      id: m.model,
      name: prettyModelName(m.display_name ?? m.model),
      resolved_model: m.resolved_model,
      // The harness's own two extra facts, where its catalog carries them:
      // the second line (a cost tier) and the hover sentence. Shown as sent;
      // the console never invents either.
      detail: m.detail ?? null,
      note: m.note ?? null,
    })),
    ...customItems,
  ]
  const hasModel = modelItems.length > 0 || Boolean(resolvedDefault)
  // A captured catalog carries the moment it was captured (a harness that
  // ships its list with OpenRemote has no capture and so no age to show).
  const catalogCapturedAt = currentHarness?.models_captured_at ?? null
  // Capture this harness's catalog again from the model menu's footer. Only
  // this machine can: the daemon runs the harness's own CLI. The list is
  // replaced in place; a refusal (a chat is running) or a failed capture is
  // the daemon's sentence, shown in the footer where the age was.
  const refreshCatalog = async () => {
    if (!currentHarness || catalogRefreshing) return
    setCatalogRefreshing(true)
    setCatalogError(null)
    try {
      const list = (await refreshModels(currentHarness.id, target)) ?? []
      setModels(list)
      setModelsPending(false)
    } catch (err) {
      // The daemon's own sentence, quoted as its words: a chat is running on
      // the harness, or the capture failed.
      setCatalogError(errorCopy(err))
    } finally {
      setCatalogRefreshing(false)
    }
  }
  const defaultEndpoint = endpoints.find((e) => e.is_default) ?? null
  const chosenEndpoint = endpointId ? endpoints.find((e) => e.id === endpointId) ?? null : null
  const endpointWord = chosenEndpoint?.name ?? (defaultEndpoint ? `Default (${defaultEndpoint.name})` : "App provider")
  const shownModelName = model
    ? (modelDisplayName(models, model) !== model
      ? modelDisplayName(models, model)
      : (customItems.find((m) => m.model === model)?.name ?? model))
    : defaultLabel
  const reloadEndpoints = async () => {
    if (!currentHarness?.custom_endpoint_supported) return
    const rows = (await refreshEndpoints(currentHarness.id, target).catch(() => [])) ?? []
    const live = rows.filter((e) => e.enabled)
    if (!live.length) {
      setEndpointModels([])
      return
    }
    const lists = await Promise.all(live.map((e) => endpointModelsFor(e.id, target).catch(() => [])))
    setEndpointModels(lists.flat())
  }
  const chooseModelId = (id) => {
    const custom = customItems.find((m) => m.id === id)
    if (custom) {
      setModel(custom.model)
      setEndpointId(custom.endpointId)
    } else {
      setModel(id)
      setEndpointId(null)
    }
    setEffort(null)
    leaveModel()
  }

  const openPicker = (kind) => (e) => {
    const opener = e?.currentTarget ?? composerPickerTrigger(boxRef.current, kind)
    if (!opener) return false
    setPicker({ kind, opener })
    return true
  }
  const leavePermission = () => {
    if (permissionLeavingRef.current) return
    permissionLeavingRef.current = true
    setPermissionLeaving(true)
    setTimeout(() => {
      permissionLeavingRef.current = false
      setPermissionLeaving(false)
      setPicker((current) => (current?.kind === 'permission' ? null : current))
    }, 160)
  }
  const openPermissionPicker = (e) => {
    if (picker?.kind === 'permission') {
      leavePermission()
      return
    }
    return openPicker('permission')(e)
  }
  const openProjectPicker = (e) => {
    if (picker?.kind === 'project') {
      setPicker(null)
      return
    }
    return openPicker('project')(e)
  }
  const leaveEffort = () => {
    if (effortLeavingRef.current) return
    effortLeavingRef.current = true
    setEffortLeaving(true)
    setTimeout(() => {
      effortLeavingRef.current = false
      setEffortLeaving(false)
      setPicker((current) => (current?.kind === 'effort' ? null : current))
    }, 160)
  }
  const toggleEffort = (e) => {
    if (picker?.kind === 'effort') leaveEffort()
    else if (!effortLeaving) return openPicker('effort')(e)
  }
  const leaveModel = () => {
    if (modelLeaving) return
    setModelLeaving(true)
    setTimeout(() => {
      setModelLeaving(false)
      setPicker((current) => (current?.kind === 'model' ? null : current))
    }, 160)
  }
  const leaveHarness = (next) => {
    if (harnessLeaving) return
    setHarnessLeaving(true)
    setTimeout(() => {
      setHarnessLeaving(false)
      setPicker((current) => (current?.kind === 'harness' ? null : current))
      if (next === 'manage') setManagingHarnesses(true)
    }, 160)
  }
  useEffect(() => {
    if (picker?.kind !== 'effort') return
    const close = (e) => {
      if (e.target.closest?.('.nc-effort-wrap, .nc-effort')) return
      leaveEffort()
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [picker?.kind])
  const togglePicker = (kind) => (e) => {
    if (picker?.kind === kind) {
      if (kind === 'harness') leaveHarness('close')
      else if (kind === 'model') leaveModel()
      else setPicker(null)
      return
    }
    return openPicker(kind)(e)
  }
  const openModelPicker = togglePicker('model')

  // The keyboard acts on the focused pane's composer (keyboard.jsx); a
  // picker that isn't on screen (no catalog, no permission words) lets
  // its key fall through.
  const boxRef = useRef(null)
  const inputRef = useRef(null)
  useEffect(() => {
    if (!isMobile || !inputRef.current) return
    const field = inputRef.current
    const fit = () => {
      field.style.height = 'auto'
      field.style.height = `${Math.min(field.scrollHeight, 144)}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [text])
  // The / and @ menus for the chat this screen will start: its harness,
  // its folder, the machine it will run on.
  const cloudReady = signedIn(cloud)
  const menus = useComposerMenus({
    text,
    setText,
    inputRef,
    harness: currentHarness?.id,
    workspace,
    deviceId: target,
    inChat: false,
    cloudReady,
    choicesFor: (arg) => {
      if (arg === 'model') return modelItems.map((m) => ({ id: m.id, name: m.name }))
      if (arg === 'effort') return effortTiers.map((e) => ({ id: e }))
      if (arg === 'fast') return [{ id: 'on' }, { id: 'off' }]
      if (arg === 'permission') return permissionWords.map((w) => ({ id: w.w, name: w.l }))
      return []
    },
  })
  // The browser pane's "attach to the chat" lands here: appended to the
  // draft, then the focus comes back so the user keeps writing. Claimed
  // again on focus, so the focused composer wins when panes split.
  const attach = (snippet) => {
    setText((t) => (t ? `${t}\n\n${snippet}` : snippet))
    requestAnimationFrame(() => inputRef.current?.focus())
  }
  // The claim belongs to this composer: it is released when the screen goes
  // away, so the browser pane says "no chat open" instead of attaching to a
  // composer that no longer exists. A focus takes the bus again (a split
  // pane's other composer may hold it), so the claim held here goes first.
  const releaseInserter = useRef(null)
  // The same moment names this the focused composer for attachments.js, so
  // the browser's text (claimInserter) and its pictures (addAttachment)
  // land in the one composer the user is in.
  const releasePictures = useRef(null)
  const takeInserter = () => {
    releaseInserter.current?.()
    releaseInserter.current = claimInserter(attach, composerKey, inputRef)
    releasePictures.current?.()
    releasePictures.current = setFocusedComposer(composerKey)
  }
  // Paste, drop and the attach button; off where the app reads no pictures.
  const attachInput = useAttachInput(composerKey, {
    enabled: takesImages,
    onError: setError,
    refuse: currentHarness && !takesImages ? takesNoPictures(harnessLabel(currentHarness)) : null,
    disabled: busy || !currentHarness || connection.state !== 'connected' || needsSignIn || targetOffline,
    inputRef, setText, workspace,
    projectId: chosenProject?.id ?? null, deviceId: target || thisDevice,
    onReference: () => menus.begin('@'),
    onCommands: () => menus.begin('/'),
    onPlugins: onOpenPlugins,
  })
  useEffect(() => {
    releaseInserter.current = claimInserter(attach, composerKey, inputRef, focused)
    if (focused) releasePictures.current = setFocusedComposer(composerKey)
    return () => {
      releaseInserter.current?.()
      releaseInserter.current = null
      releasePictures.current?.()
      releasePictures.current = null
    }
  }, [focused, composerKey])
  const chooseModel = (id) => {
    setModel(id)
    setEffort(null)
  }
  useShortcut(
    'focus-composer',
    () => {
      if (!inputRef.current) return false
      inputRef.current.focus()
    },
    focused,
  )
  // Steer with nothing running is an ordinary send: Ctrl+Enter starts the chat.
  useShortcut(
    'steer',
    () => {
      if (!canSend) return false
      start()
    },
    focused,
  )
  useShortcut('pick-model', () => modelItems.length ? openModelPicker() : false, focused)
  useShortcut('pick-effort', () => model && effortTiers.length ? toggleEffort() : false, focused)
  useShortcut('pick-permission', () => permissionWords.length ? openPermissionPicker() : false, focused)
  useShortcut('pick-harness', () => togglePicker('harness')(), focused)
  useShortcut(
    'toggle-fast',
    () => {
      if (!currentHarness?.fast_supported) return false
      setFast((v) => !v)
    },
    focused,
  )
  useModelSwitches((i) => {
    if (!models[i]) return false
    chooseModel(models[i].model)
  }, focused)
  usePaletteSource(
    'model',
    () =>
      models.length
        ? {
            title: 'Switch model',
            items: models.map((m) => ({
              id: m.model,
              name: prettyModelName(m.display_name ?? m.model),
              icon: <ModelMark maker={modelMaker(currentHarness?.id, m.model, m.resolved_model)} size={14} />,
            })),
            selectedId: model,
            choose: chooseModel,
          }
        : null,
    focused,
  )
  usePaletteSource(
    'effort',
    () =>
      effortTiers.length
        ? {
            title: 'Set effort',
            items: effortTiers.map((t) => ({ id: t, name: t })),
            selectedId: chosenEffort,
            choose: setEffort,
          }
        : null,
    focused,
  )
  usePaletteSource(
    'permission',
    () =>
      permissionWords.length
        ? {
            title: 'Set permission',
            items: permissionWords.map((w) => ({ id: w.w ?? w, name: w.l ?? w.w ?? w })),
            selectedId: chosenPermission,
            choose: setPermission,
          }
        : null,
    focused,
  )
  const hintModel = useHint('pick-model')
  const hintEffort = useHint('pick-effort')
  const hintHarness = useHint('pick-harness')
  const hintPermission = useHint('pick-permission')
  const hintFast = useHint('toggle-fast')

  const start = async () => {
    if (!canSend) return
    const clearSentDraft = captureDraft()
    advanceComposerDraft(composerKey)
    setBusy(true)
    setError(null)
    try {
      // OpenRemote's commands set this chat's start (model, effort, fast,
      // permissions), its name, and whether it goes on Cloud; the rest is
      // the first message.
      // A command the App can only run in its terminal is refused, with the
      // reason, before a chat is made for it.
      const refused = refusalFor(text.trim(), menus.commands)
      if (refused) throw new Error(refused)
      // The App's own words for what this screen sets (/models, /thinking)
      // count as OpenRemote's; the ones that need a chat wait for one.
      const before = ['model', 'effort', 'fast', 'permissions', 'rename', 'help', ...Object.keys(ACTION_TARGETS)]
      const { run, text: message } = takeCommands(text.trim(), [
        ...ownCommands({ inChat: false, cloud: cloudReady }),
        ...menus.appCommands.filter((c) => before.includes(c.action)),
      ])
      const picked = Object.fromEntries(run.map((c) => [c.action ?? c.name, c.arg]))
      if ('help' in picked) setShowHelp(true)
      for (const action of Object.keys(ACTION_TARGETS)) {
        if (!(action in picked)) continue
        const target = ACTION_TARGETS[action]
        if (target.view) requestApp('view', { id: target.view })
        else openPopup('settings', { section: target.settings })
      }
      const fastPicked = 'fast' in picked ? (picked.fast ? picked.fast.toLowerCase() === 'on' : !fast) : fast
      // The first message's pictures and picked elements, refused here when
      // the app can't take them - before a chat is made.
      const sent = attached
      const payload = outgoingOrThrow(message, sent, {
        images: takesImages,
        app: harnessLabel(currentHarness),
        remote: Boolean(target) && target !== thisDevice,
      })
      if (!payload.text && !payload.attachments.length) {
        // Only commands: they set this screen's pickers.
        if (picked.model) setModel(picked.model)
        if (picked.effort) setEffort(picked.effort)
        if ('fast' in picked) setFast(fastPicked)
        if (picked.permissions) setPermission(picked.permissions)
        clearSentDraft()
        return
      }
      const created = await createChat(
        payload.text,
        workspace,
        currentHarness.id,
        picked.model ?? (managedAccountId ? model : startModel) ?? undefined,
        fastPicked || undefined,
        picked.effort ?? chosenEffort ?? undefined,
        picked.permissions ?? chosenPermission ?? undefined,
        {
          deviceId: target,
          synced: cloudMode || 'sync' in picked || 'cloud' in picked,
          mentionedChats: mentionedChats(message, chats),
          endpointId: endpointId ?? undefined,
          appAccountId: managedAccountId,
          attachments: payload.attachments,
          returnDelivery: true,
        },
      )
      const id = typeof created === 'string' ? created : created.id
      if (providerAccounts && chosenAccount.selected) {
        rememberAppAccount(accountKey, chosenAccount.selected.id)
      }
      created.delivery?.catch(() => recoverDraft(scopedComposerKey(id, composerScope), message, sent))
      // A page or element shared from the browser before the chat existed.
      chatMade(id, tellDaemon, composerKey)
      // What was sent leaves; anything added meanwhile follows the message
      // into its chat's composer.
      for (const item of sent) removeAttachment(composerKey, item.id)
      moveAttachments(composerKey, scopedComposerKey(id, composerScope))
      if (picked.rename) await renameChat(id, picked.rename)
      clearSentDraft()
      onOpen(id)
    } catch (err) {
      setError(errorCopy(err))
    } finally {
      setBusy(false)
    }
  }

  // The one way a folder becomes a project: pick it on the machine that
  // will own it, and it registers there. The same dialog serves both
  // surfaces - a chat's project pick and the Add project button.
  const chooseProjectFolder = async (folder) => {
    pendingWorkspace.current = null
    setPicking(false)
    setAddProjectError(null)
    try {
      const project = await addProject([folder], { deviceId: target })
      setProjectId(project.id)
    } catch (err) {
      // The daemon's own words - a folder that is already a project, a
      // path that is not a folder - surface right beside the flow.
      setAddProjectError(errorCopy(err))
    }
  }

  // Switching machines: a project belongs to one machine, so the choice
  // starts over.
  const chooseTarget = (id) => {
    pendingWorkspace.current = null
    setTarget(id)
    setProjectId(null)
    setPicker(null)
  }

  // The saved setups, as the page's own row: ghost text, no fill and no border,
  // the hover wash the only affordance, so the row reads as text until it is
  // reached for. Every control is a real button (or an input while naming), so the
  // row is Tab-reachable. It lives at the top of the page rather than above the
  // composer, where it crowded the pickers.
  const savePreset = (
    <>
      {presetEditing?.id === 'new' ? (
        presetNameInput(presetEditing)
      ) : (
        <button
          type="button"
          className="nc-preset nc-preset-save"
          onClick={beginSave}
          disabled={!currentHarness}
          title={currentHarness ? 'Save the current App, model, effort and permission as a setup' : 'Pick an App first.'}
        >
          <Plus size={12} weight="bold" />
          Save this setup
        </button>
      )}
    </>
  )

  const presetsRow = (
    <div className="nc-presets" role="group" aria-label="Saved setups">
        {isMobile && savePreset}
        {presets.map((preset) => {
          const armed = rowIsArmed(armedPreset, preset.id)
          return (
            <span className="nc-preset-wrap" key={preset.id}>
              {presetEditing?.id === preset.id ? (
                presetNameInput(presetEditing)
              ) : (
                <button
                  type="button"
                  className={`nc-preset${preset.default ? ' on' : ''}`}
                  title={`${presetSummary(preset, presetLabels(preset))}. Double-click to rename.`}
                  onClick={() => applyPreset(preset)}
                  onDoubleClick={() => beginRename(preset)}
                >
                  {/* A preset carries the name the person gave it (and, in
                      the summary form, the project it was saved in), so it
                      blurs with their other content. */}
                  {/* The mark says which harness the setup opens in, so a
                      row of presets reads as setups rather than as names. */}
                  <HarnessMark harness={preset.harness} size={12} />
                  <span className="pv">{chipLabel(preset)}</span>
                </button>
              )}
              <button
                type="button"
                className="nc-preset-hover nc-preset-star"
                aria-pressed={preset.default === true}
                aria-label={preset.default ? 'New chats open on this setup' : 'Make this the default for new chats'}
                title={preset.default ? 'New chats open on this setup' : 'Make this the default for new chats'}
                onClick={() => toggleDefaultPreset(preset.id)}
              >
                <Star size={11} weight={preset.default ? 'fill' : 'regular'} />
              </button>
              <button
                type="button"
                className={`nc-preset-hover nc-preset-x${armed ? ' armed' : ''}`}
                aria-label={armed ? 'Press again to delete this setup' : 'Delete this setup'}
                title={armed ? 'Press again to delete this setup' : 'Delete this setup'}
                // The hook goes on only while this row is the armed one: arming
                // re-renders the same node, so a ref that is always attached
                // would never be called again and the Escape listener and the
                // focus would never arrive.
                ref={armed ? presetArmWatch.buttonRef : null}
                onBlur={armed ? presetArmWatch.onBlur : undefined}
                onClick={() => (armed ? deletePreset(preset.id) : setArmedPreset((curr) => armRow(curr, preset.id)))}
              >
                {armed ? 'Delete?' : <X size={11} weight="bold" />}
              </button>
            </span>
          )
        })}
        {!isMobile && savePreset}

      </div>
  )

  const permissionPicker = (
    <>
      {permissionWords.length > 0 && (
        <button
          type="button"
          className="nc-meta"
          data-unset={!chosenPermission || undefined}
          onClick={openPermissionPicker}
          aria-haspopup="listbox"
          aria-expanded={picker?.kind === 'permission'}
          data-picker="permission"
          title={hintPermission('What the app may do without asking')}
        >
          <span className="nc-mobile-field-label">Permission</span>
          <span className="nc-control-label">{permissionWords.find((w) => (w.w ?? w) === chosenPermission)?.l ?? chosenPermission ?? (isMobile && optionsOpen ? 'App default' : 'Permission')}</span>
        </button>
      )}
      {(picker?.kind === 'permission' || permissionLeaving) && (
        <PickerMenu
          label="Permission"
          portal
          align="right"
          place={isMobile ? 'above' : 'below'}
          hideSearch
          leaving={permissionLeaving}
          items={permissionWords.map((word) => ({ id: word.w ?? word, name: word.l ?? word.w ?? word }))}
          groups={null}
          selectedId={chosenPermission ?? ''}
          onChoose={(id) => {
            setPermission(id)
            leavePermission()
          }}
          onClose={leavePermission}
          opener={picker?.opener}
          renderSubline={(item) =>
            item.id === currentHarness?.default_permission ? (
              <span className="nc-item-sub">
                {harnessLabel(currentHarness)} runs this by default
              </span>
            ) : null
          }
        />
      )}
    </>
  )

  const harnessPicker = (
    <>
      <button
        className="nc-meta"
        data-unset={!currentHarness || undefined}
        onClick={togglePicker('harness')}
        aria-haspopup="listbox"
        aria-expanded={picker?.kind === 'harness'}
        data-picker="harness"
        disabled={isMobile && !available.length}
        title={hintHarness('App')}
      >
        <span className="nc-mobile-field-label">App</span>
        <span className="nc-provider" key={currentHarness?.id ?? 'none'}>
          <HarnessMark harness={currentHarness?.id} size={16} />
          <span className="nc-provider-name">
            {currentHarness?.name ?? (isMobile ? mobileStatus?.kind === 'loading' ? 'Loading Apps…' : 'Apps unavailable' : 'No app installed')}
          </span>
        </span>
      </button>
      {(picker?.kind === 'harness' || harnessLeaving) && (
        <PickerMenu
          label="App"
          portal
          place={isMobile ? 'above' : 'below'}
          searchPlaceholder="Search apps"
          leaving={harnessLeaving}
          items={available.map((h) => ({ id: h.id, name: h.name }))}
          renderIcon={(h) => <HarnessMark harness={h.id} size={16} />}
          groups={null}
          selectedId={currentHarness?.id ?? ''}
          onChoose={(id) => {
            setHarness(id)
            // Effort words belong to the harness's own catalog - a
            // switch resets the choice to the new harness's default.
            setEffort(null)
            setPermission(null)
            leaveHarness('close')
          }}
          onClose={() => leaveHarness('close')}
          opener={picker?.opener}
          footer={
            web || isMobile ? null : <button
              type="button"
              onClick={() => leaveHarness('manage')}
            >
              Manage apps…
            </button>
          }
        />
      )}
    </>
  )

  const appAccountPicker = providerAccounts && !accountState.loading && !accountState.error
    && (chosenAccount.choices.length > 0 || chosenAccount.blocked) && (
      <div className="nc-app-account">
        <button
          type="button"
          className="nc-account-trigger"
          aria-label={`${harnessLabel(currentHarness)} App account: ${chosenAccount.selected?.label ?? 'Choose account'}`}
          aria-haspopup="listbox"
          aria-expanded={accountPickerOpen}
          onClick={(event) => setPicker(accountPickerOpen ? null : {
            kind: 'account',
            accountKey,
            opener: event.currentTarget,
          })}
        >
          <UserCircle size={18} aria-hidden="true" />
          <span className="nc-account-name">
            <span>{harnessLabel(currentHarness)} account</span>
            <strong className={chosenAccount.selected ? 'pv' : undefined}>{chosenAccount.selected?.label ?? 'Choose account'}</strong>
          </span>
          <CaretDown size={13} aria-hidden="true" />
        </button>
        {accountPickerOpen && (
          <PickerMenu
            label="App account"
            portal
            hideSearch={chosenAccount.choices.length < 6}
            items={chosenAccount.choices.map(({ id, label }) => ({ id, name: label, veiled: true }))}
            selectedId={chosenAccount.selected?.id ?? ''}
            opener={picker.opener}
            onChoose={(id) => {
              setAccountSelection({ key: accountKey, id })
              rememberAppAccount(accountKey, id)
              setPicker(null)
            }}
            onClose={() => setPicker(null)}
            footer={<button type="button" onClick={openAccounts}>Manage accounts…</button>}
          />
        )}
      </div>
    )

  return (
    <div className={`newchat${isMobile ? ' is-phone' : ''}`} data-options-open={optionsOpen || undefined} data-home-state={mobileStatus?.kind}>
      {/* The top of the page, not the composer: the saved setups sit on the left
          and the floating bar on the right, so the row above the greeting has room
          instead of squeezing into the box with the pickers. */}
      {!isMobile && <div className="nc-page-head">
        {presetsRow}
        {topRight}
      </div>}
      <div className="nc-welcome">
        <h1 className={`nc-greeting${greetingOn || mobileStatus ? '' : ' is-out'}`}>
          {mobileStatus?.title ?? greetingAt(greetingIndex)}
        </h1>
        {appAccountPicker}
        {mobileStatus && (
          <div className="nc-mobile-guidance" role="status">
            <p>{mobileStatus.detail}</p>
            {mobileStatus.action && (
              <button
                type="button"
                onClick={mobileStatus.action === 'machine' ? openPicker('machine')
                  : mobileStatus.action === 'retry' ? () => setTargetRevision(revision => revision + 1)
                  : () => onOpen('machines')}
                data-picker={mobileStatus.action === 'machine' ? 'machine' : undefined}
              >
                {mobileStatus.action === 'retry' ? 'Try again'
                  : mobileStatus.action === 'machine' ? 'Choose a computer'
                  : mobileStatus.kind === 'no-apps' ? 'Manage Apps'
                  : mobileStatus.kind === 'disabled-apps' ? 'View computer' : 'Connect a computer'}
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        )}
      </div>
      {clashing.map((c) => (
        <div className="nc-signin" key={c.name}>
          <div className="nc-signin-note">
            Two plugins named {c.name} are on ({c.ids.join(' and ')}). A Claude chat may mix up their
            commands.
          </div>
          {onOpenPlugins && (
            <button className="nc-signin-btn" onClick={onOpenPlugins}>
              Plugins
            </button>
          )}
        </div>
      ))}
      {/* Nothing to run a chat on: the screen says so once, where the task
          box is, rather than leaving a composer whose send button is dead
          for a reason nobody can see. No button here - the harness picker
          under the box is the one control that starts this, and a second
          "Install" that opened something else would be the dead control
          the console does not ship. */}
      {!isMobile && connection.state === 'connected' && !available.length && (
        <p className="nc-first-run" key="no-agent">
          No App is installed on this computer yet, so a chat has nowhere to run. Install one from
          the App picker under the box.
        </p>
      )}
      <div
        className={`nc-box${needsSignIn || usingApiKey ? ' nc-box--auth' : ''}${fast ? ' is-fast' : ''}`}
        ref={boxRef}
        onDragOver={attachInput.onDragOver}
        onDrop={attachInput.onDrop}
      >
        {(carryNote || selectionNote) && (
          <p className="nc-preset-note" role="status">
            {carryNote ?? selectionNote}
          </p>
        )}
        {menus.element}
        <AttachmentChips composerKey={composerKey} takesImages={takesImages} app={harnessLabel(currentHarness) ?? 'This app'} />
        <textarea
          value={text}
          onFocus={takeInserter}
          onPaste={attachInput.onPaste}
          // Leaving the composer closes the / or @ list: a click somewhere
          // else in the window never moves the caret, so the caret's word
          // alone could not retire it and the menu hung over an unfocused box.
          onBlur={menus.dismiss}
          onChange={(e) => {
            setText(e.target.value)
            menus.track(e)
          }}
          onKeyUp={menus.track}
          onClick={menus.track}
          onKeyDown={(e) => {
            // The / and @ menus take their keys first.
            if (menus.onKeyDown(e)) return
            // A phone's keyboard Enter is a new line; the send button sends.
            if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isMobile) {
              e.preventDefault()
              start()
            }
          }}
          ref={inputRef}
          placeholder="Describe the task"
          aria-label="Describe the task"
          rows={isMobile ? 1 : undefined}
          autoFocus={!isMobile && focused}
          spellCheck={false}
        />
        {/* Said above the send control, where the person is looking when the
            button will not press: the same sentence the rule gives, carrying
            this message's size and the limit. */}
        {bound && (
          <p className="nc-bound" role="status">
            {bound}
          </p>
        )}
        <div className={`nc-foot${compact ? ' is-compact-composer' : ''}`}>
          {attachInput.button}
          {compact && <button type="button" className="nc-compact-model" onClick={openModelPicker} disabled={modelItems.length === 0}
            title={model ? shownModelName : defaultLabel ?? 'Model'} aria-label={`Model: ${model ? shownModelName : defaultLabel ?? 'App default'}`}>
            <HarnessMark harness={currentHarness?.id} size={16} /><span>{model ? shownModelName : defaultLabel ?? 'Model'}</span>
          </button>}
          <div className="nc-pickers">
            {modelsPending ? (
              <span className="nc-skeleton" aria-hidden="true" />
            ) : hasModel && (
              <>
                {modelItems.length > 0 ? (
                  <button
                    className="nc-meta"
                    onClick={openModelPicker}
                    aria-haspopup="listbox"
                    aria-expanded={picker?.kind === 'model'}
                    data-picker="model"
                    data-unset={!model || undefined}
                    title={hintModel('Model')}
                  >
                    <span className="nc-mobile-field-label">Model</span>
                    <span className="nc-control-label">{model ? shownModelName : 'Model'}</span>
                  </button>
                ) : (
                  // No catalog to pick from, but the harness's own config
                  // says what a fresh chat runs - its words, shown as the
                  // fact it is. The wire's first-turn truth replaces it.
                  <span className="nc-meta nc-static" title="The model this app runs, from its own config">
                    <span className="nc-mobile-field-label">Model</span>
                    <span className="nc-control-label">{defaultLabel}</span>
                  </span>
                )}
                {(picker?.kind === 'model' || modelLeaving) && (
                  <PickerMenu
                    label="Model"
                    portal
                    place={isMobile || compact ? 'above' : 'below'}
                    searchPlaceholder="Search models"
                    wide
                    leaving={modelLeaving}
                    items={modelItems}
                    groups={customItems.length > 0}
                    selectedId={model ?? ''}
                    onChoose={chooseModelId}
                    onClose={leaveModel}
                    opener={picker?.opener}
                    renderSubline={(m) =>
                      m.group ? <span className="nc-item-sub">via {m.group}</span> : null
                    }
                    footer={
                      catalogCapturedAt || currentHarness?.custom_endpoint_supported ? (
                        <>
                          {catalogCapturedAt && (
                            <span className="nc-catalog-age" role="status">
                              {catalogError ?? `Captured ${relativeTime(catalogCapturedAt, Date.now())}`}
                            </span>
                          )}
                          {catalogCapturedAt && !target && (
                            <button type="button" onClick={refreshCatalog} disabled={catalogRefreshing}>
                              {catalogRefreshing ? 'Refreshing…' : 'Refresh'}
                            </button>
                          )}
                          {currentHarness?.custom_endpoint_supported && (
                            <button
                              type="button"
                              onClick={() => {
                                setPicker(null)
                                setManageModels(true)
                              }}
                            >
                              Manage models…
                            </button>
                          )}
                        </>
                      ) : null
                    }
                  />
                )}
              </>
            )}
            {model && effortTiers.length > 0 && (
              <div className="nc-effort-wrap">
                <button
                  type="button"
                  className="nc-meta"
                  onClick={toggleEffort}
                  aria-expanded={picker?.kind === 'effort'}
                  data-picker="effort"
                  title={hintEffort("The app's own effort tier")}
                >
                  <span className="nc-mobile-field-label">Effort</span>
                  <EffortLabel text={isMobile && optionsOpen && !chosenEffort ? 'App default' : effortLabel(chosenEffort)} />
                </button>
                {(picker?.kind === 'effort' || effortLeaving) && (
                  <EffortSlider
                    tiers={effortTiers}
                    value={chosenEffort}
                    leaving={effortLeaving}
                    opener={picker?.opener}
                    fast={fast}
                    fastSupported={currentHarness?.fast_supported === true}
                    onEffort={setEffort}
                    onFast={() => setFast((v) => !v)}
                    onClose={leaveEffort}
                  />
                )}
              </div>
            )}
            {!modelsPending && hasModel && (
              <>
                {currentHarness?.custom_endpoint_supported && endpoints.length > 0 && (
                  <button
                    type="button"
                    className="nc-meta"
                    onClick={openPicker('endpoint')}
                    aria-haspopup="listbox"
                    aria-expanded={picker?.kind === 'endpoint'}
                    data-picker="endpoint"
                    title="Which model server this chat runs through"
                  >
                    <span className="nc-mobile-field-label">Provider</span>
                    <span className="nc-control-label">{isMobile && optionsOpen ? endpointWord : `via ${endpointWord}`}</span>
                  </button>
                )}
                {picker?.kind === 'endpoint' && (
                  <PickerMenu
                    label="Endpoint"
                    portal
                    place={isMobile ? 'above' : 'below'}
                    searchPlaceholder="Search endpoints"
                    items={[
                      {
                        id: '',
                        name: defaultEndpoint ? `App default (${defaultEndpoint.name})` : 'App provider',
                      },
                      ...endpoints.filter((e) => e.enabled).map((e) => ({ id: e.id, name: e.name })),
                    ]}
                    groups={null}
                    selectedId={endpointId ?? ''}
                    onChoose={(id) => {
                      setEndpointId(id || null)
                      setPicker(null)
                    }}
                    onClose={() => setPicker(null)}
                    opener={picker?.opener}
                    renderSubline={(item) =>
                      item.id === '' ? (
                        <span className="nc-item-sub">
                          {defaultEndpoint ? "This app's own default" : "This app's own provider"}
                        </span>
                      ) : null
                    }
                    footer={
                      <button
                        type="button"
                        onClick={() => {
                          setPicker(null)
                          setManageModels(true)
                        }}
                      >
                        Manage models…
                      </button>
                    }
                  />
                )}
                <span className="nc-via">via</span>
              </>
            )}
            {harnessPicker}
            {isMobile && permissionPicker}
          </div>
          {isMobile && (
            <button
              type="button"
              className="nc-mobile-options"
              aria-label="Chat options"
              aria-expanded={optionsOpen}
              onClick={() => {
                // Keep an exiting menu's anchor until its animation retires it.
                if (picker?.kind === 'model') leaveModel()
                else if (picker?.kind === 'harness') leaveHarness('close')
                else if (picker?.kind === 'permission') leavePermission()
                else if (picker?.kind === 'effort') leaveEffort()
                else setPicker(null)
                setOptionsOpen((open) => !open)
              }}
              title="Model, effort, permissions and saved setups"
            >
              <SlidersHorizontal size={20} />
            </button>
          )}
          {isMobile && optionsOpen && <div className="nc-mobile-presets">{presetsRow}</div>}
          {compact && <ComposerOptions items={[
            { label: `App: ${currentHarness?.name ?? 'Choose App'}`, onSelect: togglePicker('harness') },
            ...(effortTiers.length ? [{ label: `Effort: ${chosenEffort ? effortLabel(chosenEffort) : 'App default'}`, onSelect: toggleEffort }] : []),
            ...(permissionWords.length ? [{ label: `Permission: ${chosenPermission ?? 'App default'}`, onSelect: openPermissionPicker }] : []),
            ...(currentHarness?.custom_endpoint_supported && endpoints.length ? [{ label: 'Model provider', onSelect: openPicker('endpoint') }] : []),
          ]} />}
          <div className="nc-send-group">
            {/* The buttons plugins add to the composer (dictation's
                microphone, say), beside the send button; a project's plugin
                only while its project is the one chosen. */}
            <PluginComposerButtons
              inputRef={inputRef}
              setText={setText}
              composer={composerKey}
              workspace={workspace}
              actions={attachInput.pluginActions}
              disabled={busy}
            />
            {/* What the agent may do without asking sits by the send button:
                the last thing to check before a message goes. */}
            {!isMobile && permissionPicker}
            <button className="nc-send" onClick={start} disabled={!canSend} aria-label="Start chat" title={sendWhy ?? (isMobile ? 'Start chat' : 'Start chat (Enter)')}>
              <ArrowUp size={16} weight="bold" />
            </button>
          </div>
        </div>
      </div>
      <div className="nc-under">
        {/* The picked harness isn't signed in: one quiet row under the
            chatbox - its mark, the fact, and the way in. Not a card. */}
        {providerAccounts && accountState.loading && (
          <p className="nc-auth-note" role="status">Checking App accounts…</p>
        )}
        {providerAccounts && accountState.error && (
          <div className="nc-auth">
            <p className="nc-auth-note">Couldn’t load App accounts.</p>
            <button type="button" className="nc-auth-btn" onClick={accountState.refresh}>Retry</button>
          </div>
        )}
        {providerAccounts && !accountState.loading && !accountState.error && chosenAccount.blocked && (
          <div className="nc-auth">
            <p className="nc-auth-note" role="status">
              {previousAccount
                ? <><span className="pv">{previousAccount.label}</span> isn’t ready on this computer.</>
                : 'Your previous App account isn’t available on this computer.'}
              {' '}Reconnect it or choose another account.
            </p>
            <button type="button" className="nc-auth-btn" onClick={openAccounts}>Manage accounts</button>
          </div>
        )}
        {usingApiKey && !accountsBlocked && (
          <div className="nc-auth nc-auth--key">
            <p className="nc-auth-note">{harnessLabel(currentHarness)} is using an API key</p>
            {SIGNIN_HARNESSES.has(currentHarness.id) && (
              <button type="button" className="nc-auth-btn nc-auth-btn--quiet" onClick={() => setSignInFor(currentHarness.id)}>
                Sign in
              </button>
            )}
          </div>
        )}
        {needsSignIn && !accountsBlocked && (
          <div className="nc-auth">
            <HarnessMark harness={currentHarness.id} size={16} />
            <p className="nc-auth-note">
              <span className="nc-auth-name">{harnessLabel(currentHarness)}</span>
              {SIGNIN_HARNESSES.has(currentHarness.id) ? (
                <> isn’t signed in on {targetItem?.name ?? 'this computer'}.</>
              ) : (
                <> isn’t signed in - it signs in through its own setup.</>
              )}
            </p>
            {SIGNIN_HARNESSES.has(currentHarness.id) && (
              <button type="button" className="nc-auth-btn" onClick={providerAccounts ? openAccounts : () => setSignInFor(currentHarness.id)}>
                {providerAccounts ? 'Add account' : 'Sign in'} <ArrowRight size={13} />
              </button>
            )}
          </div>
        )}
        <div className="nc-below" role="group" aria-label="Chat destination">
          {/* The project is picked, never typed: the registered projects
              on the machine the chat runs on, "No project" for a chat
              that belongs to none, and the one way to add - the picker's
              own Add project row opens the folder picker. */}
          <div className="nc-device">
            <button
              type="button"
              className="nc-meta"
              onClick={openProjectPicker}
              data-picker="project"
              aria-haspopup="listbox"
              aria-expanded={picker?.kind === 'project'}
              title={unresolvedProject ? projectBlocked : chosenProject ? (privacy ? 'The project this chat runs in' : workspace) : 'Starts in the home folder'}
            >
              <ProjectMark assigned={Boolean(chosenProject)} />
              <span className={chosenProject ? 'nc-context-label pv' : 'nc-context-label'} aria-live="polite">
                {chosenProject ? projectName(chosenProject) : projectLabel}
              </span>
              <CaretDown className="nc-context-caret" size={11} aria-hidden="true" />
            </button>
            {picker?.kind === 'project' && (
              <ProjectPicker
                projects={targetProjects}
                selectedId={projectId}
                // The list under this picker is the last one the daemon sent: a failed
                // fetch keeps it rather than showing none, so a machine mid-reconnect no
                // longer reads as a machine with no projects.
                note={projectPickerNote}
                onChoose={(id) => {
                  setProjectId(id)
                  pendingWorkspace.current = null
                  setPicker(null)
                }}
                onClose={() => setPicker(null)}
                opener={picker?.opener}
                onAdd={!missingMachine && !targetOffline && connection.state === 'connected'
                  ? () => {
                    setPicker(null)
                    setPicking(true)
                  }
                  : null
                }
              />
            )}
          </div>
          {cloudMode ? (
            <div className="nc-device">
              <button
                type="button"
                className="nc-meta"
                onClick={openPicker('machine')}
                data-picker="machine"
                aria-haspopup="listbox"
                aria-expanded={picker?.kind === 'machine'}
                title={targetOffline ? 'Offline' : missingMachine ? 'Choose a computer to run this chat' : 'Where the chat runs'}
              >
                <ComputerMark status={machineStatus} />
                <span className={targetItem && !targetItem.here ? 'nc-context-label pv' : 'nc-context-label'}>
                  {targetItem?.name ?? (target ? 'Computer unavailable' : 'Choose a computer')}
                </span>
                <CaretDown className="nc-context-caret" size={11} aria-hidden="true" />
              </button>
              {picker?.kind === 'machine' && (
                <PickerMenu
                  label="Run on"
                  portal
                  place={isMobile ? 'above' : 'below'}
                  searchPlaceholder="Search machines"
                  items={machineOptions.map((m) => ({ ...m, id: m.id ?? 'here', veiled: !m.here }))}
                  groups={null}
                  selectedId={target ?? 'here'}
                  onChoose={(id) => chooseTarget(id === 'here' ? null : id)}
                  onClose={() => setPicker(null)}
                  opener={picker?.opener}
                  renderIcon={(m) => <ComputerMark status={m.here ? machineStatus : m.online ? 'online' : 'offline'} />}
                  renderSubline={(m) =>
                    m.here ? null : (
                      <span className="nc-item-sub">{m.online ? platformLabel(m.platform) : 'Offline'}</span>
                    )
                  }
                />
              )}
            </div>
          ) : (
            <div className="nc-device">
              <span className="nc-meta nc-context-static" title="Local chats run on this computer">
                <ComputerMark status={machineStatus} />
                <span className="nc-context-label">This computer</span>
              </span>
            </div>
          )}
        </div>
        {addProjectError && <p className="nc-error">{addProjectError}</p>}
        {!isMobile && targetOffline && <p className="nc-error"><span className="pv">{targetItem.name}</span> is offline.</p>}
        {picking && createPortal(
          <FolderPickerModal
            api={apiFor(target)}
            where={targetItem?.name ?? 'this computer'}
            start={workspace}
            onChoose={chooseProjectFolder}
            onClose={() => {
              setPicking(false)
              onAddProjectDone?.()
            }}
          />, document.body
        )}
        {connection.state === 'error' && <p className="nc-error">{connection.error}</p>}
        {showHelp && (
          <HelpModal
            app={harnessLabel(currentHarness) ?? 'this App'}
            own={ownCommands({ inChat: false, cloud: cloudReady })}
            commands={menus.commands}
            onClose={() => setShowHelp(false)}
          />
        )}
        {error && <p className="nc-error">{error}</p>}
        {signInFor && createPortal(
          <SignInModal
            harnessId={signInFor}
            deviceId={target}
            onDone={() => {
              setSignInFor(null)
              reloadAppSetup()
            }}
          />, document.body
        )}
        {managingHarnesses && !web && createPortal(
          <HarnessManagerModal
            initialDeviceId={target}
            initialHarnessId={typeof managingHarnesses === 'string' ? managingHarnesses : null}
            onClose={() => {
              setManagingHarnesses(false)
              reloadAppSetup()
            }}
          />, document.body
        )}
        {manageModels && currentHarness && createPortal(
          <EndpointManagerModal
            harness={currentHarness.id}
            deviceId={target}
            where={targetItem?.name ?? 'this computer'}
            onClose={() => setManageModels(false)}
            onChanged={reloadEndpoints}
          />, document.body
        )}

      </div>
    </div>
  )
}
