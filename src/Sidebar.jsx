import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  DotsThree,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowsInLineVertical,
  CaretDown,
  ChatCircle,
  CheckCircle,
  Circle,
  ClipboardText,
  ClockCounterClockwise,
  Cloud,
  Copy,
  Desktop,
  FolderOpen,
  FolderSimple,
  GitBranch,
  House,
  PushPin,
  PushPinSlash,
  MagnifyingGlass,
  Globe,
  PencilSimple,
  Plus,
  PuzzlePiece,
  Repeat,
  TrashSimple,
  UsersThree,
  X,
} from '@phosphor-icons/react'
import PickerMenu from './PickerMenu.jsx'
import SidebarFooter from './SidebarFooter.jsx'
import { useConsole } from './state/console.jsx'
import { chatStatus } from './state/reducer.js'
import { attentionTitle, needsYou } from './needs-you.js'
import { duplicatedNames, folderless, heldStates, projectFor, projectIndex, projectLine, projectName, projectWorkspace, sections, unreadProjects, waitingProjects } from './projects.js'
import { activeSessions } from './archive.js'
import { deviceName, machinePickerItems, sessionsForMode, signedIn } from './cloud.js'
import { usePhoneProjects } from './use-phone-projects.js'
import { hasTauri, isMobile } from './platform.js'
import { usePhoneLayout } from './phone-layout.js'
import { CHAT_DRAG_TYPE, acceptsChatDrop, chatDragPayload } from './split.js'
import { setSidebarDraggedChat } from './workspace-layout.js'
import { useMoveChat } from './useMoveChat.jsx'
import { dropMoves } from './move-chat.js'
import './move.css'
import { armRow, clearRow, rowIsArmed } from './row-confirm.js'
import { listHasUnread, loadSeen, markSeen, recordSeen, seedSeen, storeSeen, unreadIds } from './unread.js'
import { lineFor, missingLines, pruneLines, questionKey, questionLine, rememberLine, wantedKeys } from './question-line.js'
import { HarnessMark } from './brand-marks.jsx'
import ContextMenu from './ContextMenu.jsx'
import DeleteChatModal from './DeleteChatModal.jsx'
import { shownTitle } from './rename-chat.js'
import { chatTitle } from './shape.js'
import { RECONNECTING } from './pane-header.js'
import { canCopyChat, chatMarkdown, copiedLine } from './chat-markdown.js'
import { errorCopy } from './error-copy.js'
import { CHATS_PAGE, PROJECT_PAGE, arrangeChatRows, chatDropIntent, loadChatOrders, loadPins, moreHint, placePin, planList, reorderChatRows, splitPinnedRows, storeChatOrders, storePins, togglePin } from './sidebar-list.js'
import { usePrivacyMode } from './privacy.js'
import { useHint, useShortcut } from './keyboard.jsx'
import { rolledStatus } from './team.js'
import { usePlugins } from './plugins-host.jsx'
import { PluginGlyph } from './plugin-icons.jsx'
import { frontProject } from './plugin-runtime.js'
import { placeWords, useGitPlaces } from './git-places.js'
import { collapseOtherProjects, filterProjectRows, loadProjectPreferences, moveProject, orderProjects, placeProject, projectRows, pruneCollapsedProjects, storeProjectPreferences } from './project-workflow.js'
import './sidebar.css'
import './team.css'

// How long the archived line stays. Long enough to catch a mispress on a
// hover control, short enough that the sidebar keeps no history of its own.
const UNDO_MS = 8000

// How long the copy's line stays. Shorter than the archive's: it reports what
// just happened rather than offering a way back from it.
const COPY_NOTE_MS = 4000

// No overlay, as one stable value: a fresh object here would rebuild the rows
// memo on every render of a sidebar with no rename in flight.
const NO_TITLES = {}
const NO_MACHINES = []
const PINNED = 'pinned'
const PROJECT_DRAG_TYPE = 'application/x-openremote-project'
const projectGroup = (id) => `project:${id}`

// Which projects the person has folded away. The sidebar's own view state,
// stored on this computer beside the seen map: folding a project is a
// preference about a place, not something the daemon should carry. Ids are the
// key, so a renamed project stays folded; the map is pruned against the
// projects the daemon answers, so an id that no longer exists is forgotten
// instead of folding a future project that happens to reuse it.
const COLLAPSED_KEY = 'openremote-collapsed-projects'

function loadCollapsed() {
  try {
    const parsed = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out = {}
    for (const [id, value] of Object.entries(parsed)) if (value === true) out[id] = true
    return out
  } catch {
    return {}
  }
}

function storeCollapsed(map) {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(map))
  } catch {
    /* storage unavailable: the arrangement lasts this run */
  }
}

// Workers under their leads, among `list`: `top` keeps the rows that stand on
// their own (in the list's order), `kids` maps a lead's id to its workers,
// oldest first. A worker whose lead is not in the list stands on its own.
function nestTeams(list, groupOf = () => null) {
  const here = new Map(list.map((row) => [row.id, row]))
  const kids = new Map()
  const parents = new Map()
  const top = []
  for (const row of list) {
    const lead = here.get(row.parent)
    if (lead && lead !== row && groupOf(lead) === groupOf(row)) {
      const workers = kids.get(row.parent) ?? []
      workers.push(row)
      kids.set(row.parent, workers)
      parents.set(row.id, row.parent)
    } else {
      top.push(row)
    }
  }
  for (const workers of kids.values()) workers.sort((a, b) => a.spawnedAt - b.spawnedAt)
  return { top, kids, parents }
}

export default function Sidebar({
  cloudNoticeSlot,
  open,
  active,
  mode,
  offersTeams = false,
  teamsActive = false,
  web = false,
  onMode,
  onSelect,
  machinesLabel = 'Machines',
  onSplit,
  onAddProject,
  onNewChatIn,
  onReveal,
  // The browser's pane: the tile in this column asks for it, and the shell owns
  // whether it is open (the pane sits beside the chat, not inside it).
  onBrowser = null,
  browserOpen = false,
  onWorkspaceLayout = null,
  workspaceLayoutOpen = false,
  canSplitChat = null,
  // The shell hosts the rename dialog above both surfaces that offer it, so
  // the row menu only asks for it. `renamedTitles` is the one-beat overlay of
  // names just saved, until the console's own record carries them.
  onRenameChat = null,
  renamedTitles = NO_TITLES,
}) {
  const { connection, sessions, chats, cloud, devices, devicesAnswered, thisDevice, projects: localProjects, projectsAnswered: localProjectsAnswered, sessionsAnswered, capabilities, removeProject, archived, setChatArchived, deleteChat, api, reconnecting } = useConsole()
  const phone = usePhoneLayout()
  const phoneCloud = isMobile && !web && mode === 'cloud'
  const phoneMachines = useMemo(() => {
    if (!phoneCloud || !signedIn(cloud)) return NO_MACHINES
    // Keep group order stable when a computer reconnects.
    const machines = new Map(machinePickerItems(devices, thisDevice, { phone: true })
      .filter(machine => typeof machine.id === 'string' && machine.id)
      .map(machine => [machine.id, machine]))
    return [...machines.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }, [phoneCloud, cloud?.state, devices, thisDevice])
  const catalogs = usePhoneProjects({
    api,
    machines: phoneMachines,
    accountId: phoneCloud && signedIn(cloud) ? cloud.account?.id : null,
    enabled: open && connection.state === 'connected',
  })
  const projects = useMemo(() => phoneCloud ? catalogs.flatMap(catalog => catalog.projects ?? []) : localProjects,
    [phoneCloud, catalogs, localProjects])
  const projectsAnswered = phoneCloud
    ? catalogs.length > 0 && catalogs.every(catalog => catalog.projects)
    : localProjectsAnswered
  let phoneProjectNotice = null
  if (phoneCloud) {
    if (!signedIn(cloud)) {
      phoneProjectNotice = cloud ? 'Sign in to see projects from your computer.' : 'Checking your Cloud connection…'
    } else if (!phoneMachines.length) {
      phoneProjectNotice = devicesAnswered && cloud.state === 'online'
        ? 'No computers are available for projects.' : 'Connecting to your computers…'
    }
  }
  const catalogById = useMemo(() => new Map(catalogs.map(catalog => [catalog.id, catalog])), [catalogs])
  const catalogNotices = catalogs.flatMap(catalog => {
    const name = catalog.name || 'Computer'
    if (!catalog.online || connection.state !== 'connected') return [{
      id: catalog.id,
      text: catalog.projects ? `${name} is unavailable. Showing its last project list.` : `${name} projects are unavailable.`,
    }]
    if (catalog.failed) return [{
      id: catalog.id,
      text: `Could not ${catalog.projects ? 'refresh' : 'load'} ${name} projects. Retrying…`,
    }]
    return []
  })
  const newChatInProject = (project) => onNewChatIn?.(project.remoteProjectId ?? project.id, project.projectMachine ?? null)
  // The views enabled plugins add: the Plugins group's tiles. A project's
  // plugin shows its tiles only while the user is in that project - a chat
  // of it, or one of the plugin's own views - as its tools ride only that
  // project's chats.
  const pluginHost = usePlugins()
  const contextProject = frontProject(active, { sessions, projects: localProjects, viewInfo: pluginHost?.viewInfo })
  const pluginViews = pluginHost?.viewsFor(contextProject) ?? []
  const privacy = usePrivacyMode()
  const [query, setQuery] = useState('')
  const [projectFilter, setProjectFilter] = useState(null)
  const [projectPreferences, setProjectPreferences] = useState(loadProjectPreferences)
  const arrangeProjects = (change) => setProjectPreferences(current => {
    const next = typeof change === 'function' ? change(current) : change
    storeProjectPreferences(next)
    return next
  })
  const [searchOn, setSearchOn] = useState(false)
  const [collapsed, setCollapsed] = useState(loadCollapsed)
  const [revealedProject, setRevealedProject] = useState(null)
  // The leads whose workers are folded away (open by default).
  const [foldedTeams, setFoldedTeams] = useState({})
  // The project waiting on a "unregister?" answer. The sidebar's trash sits
  // two pixels from the project's new-chat button, and unregistering has no
  // undo, so the first press arms the row and the second acts. row-confirm.js
  // owns the rule (one armed row at a time, no id, no arming) so this surface
  // and the panes that remove plugins cannot drift apart.
  const [armed, setArmed] = useState(null)
  const [menu, setMenu] = useState(null)
  // The chat whose move is being picked for, and where the picker opens: the
  // row menu is gone by then, so its press position is the anchor.
  const [moving, setMoving] = useState(null)
  const [deleting, setDeleting] = useState(null)
  // The archive's way back. Archive is a hover button at the row's edge, so a
  // mispress otherwise costs a hunt through Settings > Archived chats that a
  // first-time user does not know exists. One line, for a moment after the
  // act, replaced by a second archive rather than stacked - the same
  // one-at-a-time rule the armed rows follow. Not the notice stack: that
  // lives in the shell, and this is the list the control lives in.
  const [undo, setUndo] = useState(null)

  // The line outlives nothing: eight seconds, or the next archive, or the
  // sidebar going away. A row that lingered would teach people to ignore it.
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [undo])

  // The copy's own transient line: the same rule as the archive's, a little
  // shorter, because it reports a thing that already happened rather than
  // offering a way back from one.
  const [copyNote, setCopyNote] = useState(null)
  useEffect(() => {
    if (!copyNote) return
    const timer = setTimeout(() => setCopyNote(null), COPY_NOTE_MS)
    return () => clearTimeout(timer)
  }, [copyNote])
  // Moving chats between projects (useMoveChat.jsx): the picker below and a
  // drop on a project head both ask first, and what a move did, or the
  // daemon's own words for why it didn't, lands on the copy's status line.
  const move = useMoveChat({ onNote: setCopyNote })
  // The chat row being dragged, and the place a drop would move it into (a
  // project's id, or 'flat' for the Chats section): lit only where a drop
  // would actually move it.
  const [dragging, setDragging] = useState(null)
  const [dropOn, setDropOn] = useState(null)
  const [rowDrop, setRowDrop] = useState(null)
  const [projectDrag, setProjectDrag] = useState(null)
  // What this console has looked at, per chat: the stamp each chat showed
  // the last time it was read. Read once at mount from this computer's own
  // key, never on the boot path, so a damaged record cannot take the first
  // paint. The ref carries the newest value to the effects below, so the two
  // of them cannot overwrite each other's fresh write with a stale copy.
  const [seen, setSeen] = useState(() => loadSeen())
  const seenRef = useRef(seen)
  seenRef.current = seen
  const remember = (next) => {
    if (next === seenRef.current) return
    seenRef.current = next
    setSeen(next)
    storeSeen(next)
  }
  const [pins, setPins] = useState(loadPins)
  const [chatOrders, setChatOrders] = useState(loadChatOrders)
  const [revealedChat, setRevealedChat] = useState(null)
  useEffect(() => { storePins(pins) }, [pins])
  useEffect(() => { storeChatOrders(chatOrders) }, [chatOrders])
  useEffect(() => { setRevealedChat(null) }, [active])
  // Which lists have been opened up past their page for this session: the
  // list grows, the stored order does not.
  const [showAll, setShowAll] = useState(() => new Set())
  const showMore = (key) => setShowAll((current) => new Set(current).add(key))

  // Local: everything that runs on this computer. Cloud: every synced chat,
  // named by the device it runs on when that isn't this one.
  const rows = useMemo(() => {
    return sessionsForMode(activeSessions(sessions, archived), mode, thisDevice).map((session) => {
      const elsewhere = session.executor && session.executor !== thisDevice
      const device = elsewhere ? (devices ?? []).find((d) => d.id === session.executor) : null
      // A chat on screen has a live status from its own stream; every chat has
      // the poll's. They are kept apart because the dot shows the live one and
      // the waiting rule needs to know which it is reading (needs-you.js).
      const liveStatus = chats[session.id]?.status ?? null
      return {
        id: session.id,
        title: shownTitle(
          renamedTitles[session.id],
          // The live stream's title when it has one, else the poll's, and the
          // console's one word for "nothing yet" (shape.js) when neither does.
          chatTitle({ title: chats[session.id]?.title ?? session.title }),
        ),
        // A chat nobody has opened here still shows what the poll knows, so a
        // chat running in the background brightens like an open one. A copy
        // whose device is away has no trustworthy status, so it rests.
        status: liveStatus ?? (elsewhere && !device?.online ? 'idle' : chatStatus(session.status) ?? 'idle'),
        liveStatus,
        polledStatus: chatStatus(session.status),
        harness: session.harness,
        workspace: session.workspace ?? null,
        updatedAt: session.updated_at ?? 0,
        device: elsewhere ? deviceName(devices, session.executor) : null,
        // A copy's last status is stale while its device is away.
        offline: elsewhere && !device?.online,
        synced: Boolean(session.executor),
        // The device that runs it, which is where its projects live.
        executor: session.executor ?? null,
        projectMachine: phoneCloud ? session.executor : null,
        // The chat that started this one, when its agent did.
        parent: session.parent?.chat ?? null,
        spawnedAt: session.parent?.spawned_at ?? 0,
      }
    })
  }, [sessions, archived, chats, mode, devices, thisDevice, renamedTitles, phoneCloud])

  const placeOf = useGitPlaces(web ? null : api, rows.filter((row) => !row.device).map((row) => row.workspace))
  const orderedProjects = useMemo(() => {
    const ordered = orderProjects(projects, rows, projectPreferences)
    if (!phoneCloud) return ordered
    const rank = new Map(phoneMachines.map((machine, i) => [machine.id, i]))
    return ordered.sort((a, b) => rank.get(a.projectMachine) - rank.get(b.projectMachine))
  }, [projects, rows, projectPreferences, phoneCloud, phoneMachines])
  const filtered = useMemo(() => filterProjectRows(orderedProjects, rows, query, projectFilter), [orderedProjects, rows, query, projectFilter])
  const visible = useMemo(() => [...filtered.rows].sort((a, b) => b.updatedAt - a.updatedAt), [filtered.rows])
  const searching = Boolean(query.trim() || projectFilter)
  const filterProject = (projects ?? []).find(p => p.id === projectFilter)
  useEffect(() => {
    if (projectsAnswered && projectFilter && !filterProject) setProjectFilter(null)
  }, [projectsAnswered, projectFilter, filterProject])

  // The chats that are blocked on a person, oldest wait first. This group
  // ignores the search field on purpose: a search narrows the lists below, and
  // a chat whose harness is starving should not be hidden by a query typed for
  // something else.
  const needs = useMemo(() => needsYou(rows), [rows])

  // The chat list is one Tab stop, not one per row. A working sidebar holds
  // dozens of chats, and a Tab per row (plus a Tab for each row's hover archive
  // button) put the first control of the view 40-odd Tabs away, which makes
  // the whole console unusable from the keyboard. Exactly one row carries
  // tabindex 0; the arrows move between rows, Home and End go to the ends, and
  // the archive button stays a pointer shortcut (Mod+Shift+A and the palette
  // already own archiving from the keyboard).
  const [rovingId, setRovingId] = useState(null)
  // What each waiting chat is holding, one line each, read once per question.
  // There is no clock here of its own: the sessions beat is the only thing
  // that changes `needs`, an answer is cached under the stamp it was read at,
  // and a chat that stops waiting is dropped, so a steady state reads
  // nothing. The line is a summary only - see the row below for the rule.
  const [questions, setQuestions] = useState({})
  const questionsRef = useRef(questions)
  questionsRef.current = questions
  const waitingKey = needs.chats.map((c) => questionKey(c.id, c.updatedAt)).join('|')
  useEffect(() => {
    if (!needs.chats.length) {
      if (Object.keys(questionsRef.current).length) setQuestions({})
      return undefined
    }
    const kept = pruneLines(questionsRef.current, wantedKeys(needs.chats))
    if (Object.keys(kept).length !== Object.keys(questionsRef.current).length) {
      questionsRef.current = kept
      setQuestions(kept)
    }
    const missing = missingLines(kept, needs.chats)
    if (!missing.length) return undefined
    let cancelled = false
    ;(async () => {
      // Every new question in one pass: the asks go out together and the lines
      // settle together, so three waiting chats cost one wait rather than
      // three, and the stamp that started the pass arrives complete instead of
      // re-entering between rows. Each ask owns its failure, so one chat whose
      // decisions cannot be read leaves its line empty and the others land.
      const asked = await Promise.all(
        missing.map(async (row) => {
          try {
            return { row, line: questionLine(await api.decisions(row.id)) }
          } catch {
            // A chat whose decisions cannot be read shows no line rather than
            // an error in the sidebar: the group already says it is waiting.
            return { row, line: null }
          }
        }),
      )
      if (cancelled) return
      let cache = { ...kept }
      for (const { row, line } of asked) {
        // Kept even when null, so a failed or empty read is not retried on
        // every beat; only a new question (a new stamp) asks again.
        cache = rememberLine(cache, questionKey(row.id, row.updatedAt), line)
      }
      setQuestions({ ...cache })
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingKey, api])

  // The two sections: registered projects with their chats, then the flat
  // Chats list - every chat that belongs to no project. A waiting chat is in
  // the group above instead, so no chat reads twice and each project's count
  // matches the rows under it.
  const standing = useMemo(() => {
    const waiting = new Set(needs.chats.map((c) => c.id))
    return visible.filter((c) => !waiting.has(c.id))
  }, [visible, needs])
  // Built once per projects change, not per row per beat: the grouping used
  // to scan every project's folders for every chat, which is chats x projects
  // x folders on every beat.
  const folders = useMemo(() => projectIndex(projects), [projects])
  const { pinned, regular } = useMemo(() => splitPinnedRows(standing, pins), [standing, pins])
  const pinnedIn = useMemo(() => {
    const counts = new Map()
    for (const row of pinned) {
      const project = folders.get(projectWorkspace(row))
      if (project) counts.set(project.id, (counts.get(project.id) ?? 0) + 1)
    }
    return counts
  }, [pinned, folders])
  // A worker nests under the chat that started it, when that chat is in the
  // same list: the lists hold the chats that stand on their own, and each
  // lead carries its workers (oldest first). A worker whose lead is archived,
  // filtered out, pinned, waiting, or in a different project stands on its
  // own. The Pinned and Needs you sections contain just the named rows.
  const nest = useMemo(() => nestTeams(regular, (row) => folders.get(projectWorkspace(row))), [regular, folders])
  // An arrangement can put a chat below the page or back inside a folded
  // team. Reveal just that branch rather than opening every hidden chat.
  const revealedBranch = new Set()
  for (let id = revealedChat; id && !revealedBranch.has(id); id = nest.parents.get(id)) revealedBranch.add(id)
  const teamOpen = (id) => !foldedTeams[id] || (revealedBranch.has(id) && id !== revealedChat)
  const rest = nest.top
  const grouped = useMemo(() => sections(filtered.projects, rest, folders), [filtered.projects, rest, folders])
  // Every lead's workers among all the rows, for the status a lead's row
  // shows of its whole team: waiting beats failed beats running, so a worker
  // that waits in the group above still lights its lead.
  const teams = useMemo(() => nestTeams(rows).kids, [rows])
  const rolled = (row, seen = new Set()) => {
    if (seen.has(row.id)) return row.status
    seen.add(row.id)
    return rolledStatus(
      row.status,
      (teams.get(row.id) ?? []).map((kid) => rolled(kid, seen)),
    )
  }
  // The names two or more projects share, so each head can say which folder it is.
  const sharedNames = useMemo(() => duplicatedNames(projects), [projects])

  // The ids that should carry the quiet mark. Ordering never consults it:
  // the sorts above keep the order they had, so nothing jumps under the
  // pointer when a mark appears or clears.
  const unread = useMemo(() => unreadIds(seen, rows), [seen, rows])
  // Which project groups hold an unread chat: one pass over the rows, where a
  // count per group re-walked every group.
  const unreadIn = useMemo(() => unreadProjects(rows, unread, folders), [rows, unread, folders])
  // How many of each project's chats are waiting. Those rows are drawn in the
  // group above, not under their project, so this is one pass over that same
  // group against the same folder index - the head's tally and the rows it
  // counts cannot disagree, and no chat is counted twice.
  const waitingIn = useMemo(() => waitingProjects(needs.chats, folders), [needs, folders])

  const toggleProject = (id) => {
    setRevealedProject(collapsed[id] ? id : null)
    setCollapsed((c) => {
      const next = { ...c }
      if (next[id]) delete next[id]
      else next[id] = true
      storeCollapsed(next)
      return next
    })
  }

  // A project's menu - right-click its head (or the keyboard's menu key on
  // it). "Remove project" arms the same in-row confirm the trash does, so
  // unregistering still takes a second press on the head itself.
  const revealFolder = async (folder) => {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('reveal_in_folder', { path: folder })
    } catch (err) {
      setCopyNote(`Couldn't open the folder: ${err?.message ?? err}`)
    }
  }
  const collapseOthers = (id) => {
    setCollapsed(() => {
      const next = collapseOtherProjects(projects, id)
      storeCollapsed(next)
      return next
    })
  }
  const projectMenuItems = (project, shownName, folderIsGone) => {
    const folder = project.folders?.[0]
    const pinned = projectPreferences.pins.includes(project.id)
    const at = orderedProjects.findIndex(p => p.id === project.id)
    const canMove = delta => {
      const neighbor = orderedProjects[at + delta]
      return !searching && Boolean(neighbor) && neighbor.projectMachine === project.projectMachine &&
        projectPreferences.pins.includes(neighbor.id) === pinned
    }
    return [
      { label: 'New chat', icon: <Plus size={14} />, disabled: folderIsGone || !onNewChatIn, onSelect: () => newChatInProject(project) },
      { label: pinned ? 'Unpin' : 'Pin', icon: pinned ? <PushPinSlash size={14} /> : <PushPin size={14} />, onSelect: () => arrangeProjects(current => ({ ...current, pins: togglePin(current.pins, project.id) })) },
      { label: 'Move up', icon: <ArrowUp size={14} />, disabled: !canMove(-1), onSelect: () => arrangeProjects(current => moveProject(orderedProjects, project.id, -1, current)) },
      { label: 'Move down', icon: <ArrowDown size={14} />, disabled: !canMove(1), onSelect: () => arrangeProjects(current => moveProject(orderedProjects, project.id, 1, current)) },
      { label: 'Search chats', icon: <MagnifyingGlass size={14} />, onSelect: () => {
        setProjectFilter(project.id)
        setQuery('')
        requestAnimationFrame(() => searchRef.current?.focus())
      } },
      { label: 'Mark all as read', icon: <CheckCircle size={14} />, disabled: !projectRows(project, rows).some(row => unread.has(row.id)), onSelect: () => {
        let next = seenRef.current
        for (const row of projectRows(project, rows)) next = recordSeen(next, row.id, row.updatedAt)
        remember(next)
      } },
      { divider: true },
      // The file manager is the desktop app's: the phone and the web console
      // have no folder of this computer's to show.
      ...(hasTauri && !isMobile && !web && !folderIsGone
        ? [{ label: 'Open folder', icon: <FolderOpen size={14} />, onSelect: () => revealFolder(folder) }]
        : []),
      ...(folder
        ? [
            {
              label: 'Copy path',
              icon: <Copy size={14} />,
              onSelect: async () => {
                try {
                  if (!navigator.clipboard?.writeText) throw new Error('This window has no clipboard')
                  await navigator.clipboard.writeText(folder)
                  setCopyNote('Path copied.')
                } catch (err) { setCopyNote(errorCopy(err)) }
              },
            },
          ]
        : []),
      { label: 'Organize', icon: <ArrowsInLineVertical size={14} />, submenu: [
        { label: folded(project.id) ? 'Expand project' : 'Collapse project', icon: <CaretDown size={14} />, onSelect: () => toggleProject(project.id) },
        {
          label: 'Collapse all others',
          icon: <ArrowsInLineVertical size={14} />,
          disabled: !(projects ?? []).some(other => other.id !== project.id && !collapsed[other.id]),
          onSelect: () => collapseOthers(project.id),
        },
      ] },
      ...(!phoneCloud ? [{ divider: true }, {
        label: 'Remove project',
        icon: <TrashSimple size={14} />,
        hint: 'Chats stay',
        danger: true,
        onSelect: () => {
          setArmed((current) => armRow(current, project.id))
          // The menu returns focus when it unmounts. Focus the replacement
          // confirmation after that hand-back, so Escape can keep the project.
          requestAnimationFrame(() => document.querySelector(`[data-project-id="${CSS.escape(project.id)}"] .sb-unregister`)?.focus())
        },
      }] : []),
    ]
  }

  const organizationItems = () => [
    { header: 'Sort projects' },
    ...[['manual', 'Manual order'], ['name', 'Name'], ['recent', 'Recent activity']].map(([id, label]) => ({
      label, icon: projectPreferences.sort === id ? <CheckCircle size={14} /> : <Circle size={14} />,
      onSelect: () => arrangeProjects(current => ({ ...current, sort: id })),
    })),
    { divider: true },
    { label: 'Collapse all projects', icon: <ArrowsInLineVertical size={14} />, onSelect: () => {
      const next = Object.fromEntries((projects ?? []).map(p => [p.id, true]))
      setCollapsed(next)
      storeCollapsed(next)
    } },
    { label: 'Expand all projects', icon: <CaretDown size={14} />, onSelect: () => { setCollapsed({}); storeCollapsed({}) } },
  ]

  // A search opens the projects it matches, whatever the person had folded
  // away: the grouped rows only draw while a project is open, so a folded
  // project would hide the one matching chat from the field the person is
  // typing in, and the search would look broken rather than narrow. The fold
  // comes back as soon as the query is cleared, because the stored map is
  // untouched by this.
  const openedBySearch = useMemo(() => {
    const ids = new Set()
    const q = query.trim().toLowerCase()
    if (!q && !projectFilter) return ids
    for (const { project, items } of grouped.projects) {
      ids.add(project.id)
    }
    return ids
  }, [grouped, query, projectFilter])

  // A project is folded only when the person folded it and no search is
  // showing something inside it.
  const folded = (id) => !!collapsed[id] && !openedBySearch.has(id)

  // The projects the daemon no longer lists are forgotten, so their ids cannot
  // fold a different project that takes the same id later.
  useEffect(() => {
    // On the phone a missing catalog can mean an unavailable machine, not a deletion.
    if (phoneCloud) return
    setCollapsed((current) => {
      const kept = pruneCollapsedProjects(current, projects, projectsAnswered)
      if (kept === current) return current
      storeCollapsed(kept)
      return kept
    })
  }, [projects, projectsAnswered, phoneCloud])

  // The keyboard's walk through the list goes in the order it reads: the
  // chats that need the user first, then pins, each open project's chats,
  // and the flat Chats list. A folded project's
  // chats are skipped, like the eye skips them - unless a search has opened it.
  // The walk visits what is drawn, not what is paged away: a row nobody can
  // see is a row the arrows must not land on.
  const searchRef = useRef(null)
  const planFor = (group, key, items, page) =>
    planList(arrangeChatRows(items, chatOrders[`${mode}:${group}`]), {
      page,
      expanded: phoneCloud || searching || showAll.has(key),
      keep: (row) => row.id === active || revealedBranch.has(row.id),
    })
  const flatPlan = planFor('flat', 'flat', grouped.flat, CHATS_PAGE)
  const projectPlans = new Map(grouped.projects.map(({ project, items }) =>
    [project.id, planFor(projectGroup(project.id), project.id, items, PROJECT_PAGE)]))
  const lists = new Map([[PINNED, { shown: pinned }], ['flat', { ...flatPlan, items: grouped.flat }]])
  for (const { project, items } of grouped.projects) {
    if (!folded(project.id)) lists.set(projectGroup(project.id), { ...projectPlans.get(project.id), items })
  }
  const groupsByChat = new Map()
  for (const [group, plan] of lists) for (const row of plan.shown) groupsByChat.set(row.id, group)
  const waitingIds = new Set(needs.chats.map((row) => row.id))
  // Menus hold their rows while open, but a poll may have moved the chat to
  // Needs you or changed its list before an action is chosen.
  const arrangement = useRef(null)
  arrangement.current = { lists, groupsByChat, waitingIds, searching, mode, chatOrders }
  // How many chats are drawn under a row: a project's count holds its
  // workers too, so it matches the rows under its head.
  const teamSize = (row) =>
    (nest.kids.get(row.id) ?? []).reduce((n, kid) => n + 1 + teamSize(kid), 0)
  // A row and every worker nested under it, for a folded head's rollup: a
  // worker that failed is as hidden by the fold as its lead.
  const withTeam = (row) => [row, ...(nest.kids.get(row.id) ?? []).flatMap(withTeam)]
  // A lead's open team is walked right after it, as it is drawn.
  const walk = (row) => [
    row.id,
    ...(teamOpen(row.id) ? (nest.kids.get(row.id) ?? []).flatMap(walk) : []),
  ]
  const order = [
    ...needs.chats.map((row) => row.id),
    ...pinned.map((row) => row.id),
    ...grouped.projects.flatMap(({ project }) => {
      if (folded(project.id)) return []
      return projectPlans.get(project.id).shown.flatMap(walk)
    }),
    ...flatPlan.shown.flatMap(walk),
  ]
  const step = (pick) => () => {
    if (!order.length) return false
    const at = order.indexOf(active)
    onSelect(pick(at))
  }
  useShortcut('next-chat', step((at) => order[at === -1 ? 0 : Math.min(at + 1, order.length - 1)]))
  useShortcut('prev-chat', step((at) => order[at === -1 ? order.length - 1 : Math.max(at - 1, 0)]))
  useShortcut('first-chat', step(() => order[0]))
  useShortcut('last-chat', step(() => order[order.length - 1]))

  // The row that holds the list's single Tab stop, and the arrows that move it.
  // `order` is the same sequence the next/prev-chat shortcuts walk and the same
  // order the rows are drawn in, so a row that is collapsed away cannot hold a
  // stop no one can see.
  const rovingRow = rovingId && order.includes(rovingId) ? rovingId : order[0] ?? null
  const moveRoving = (fromId, to) => {
    if (!order.length) return
    const at = order.indexOf(fromId)
    if (at < 0) return
    const next = to === 'first' ? 0 : to === 'last' ? order.length - 1 : at + to
    const id = order[Math.max(0, Math.min(order.length - 1, next))]
    if (!id || id === fromId) return
    setRovingId(id)
    document.querySelector(`[data-chat-row="${CSS.escape(id)}"]`)?.focus()
  }

  // Keep the keyboard's place when the row it was on disappears. Archiving the
  // roving chat from the palette, a search that no longer matches it, or
  // collapsing its project all remove the element that held the list's single
  // Tab stop. The stop itself is safe (`rovingRow` falls back to the first
  // row), but the browser drops focus to the body when the focused element
  // goes, so the next Tab starts at the top of the document instead of beside
  // where the person was. This puts the keyboard on the row that took its
  // place (same index, clamped) or the first row.
  //
  // It stays out of the way in both directions. It runs only when a row that
  // was drawn has gone AND focus is on the body, which is what a removed
  // element leaves behind; a focus that moved to another control clears the
  // memory instead, so a list nobody has touched never takes the keyboard.
  const orderKey = order.join('|')
  const drawnOrder = useRef([])
  const focusedRow = useRef(null)
  const focusedRowNode = useRef(null)
  useEffect(() => {
    const before = drawnOrder.current
    drawnOrder.current = order
    const held = focusedRow.current
    if (!held || (order.includes(held) && focusedRowNode.current?.isConnected)) return
    if (document.activeElement && document.activeElement !== document.body) {
      focusedRow.current = null
      return
    }
    const at = before.indexOf(held)
    const target = order.includes(held) ? held : order.length ? order[Math.min(Math.max(at, 0), order.length - 1)] : null
    focusedRow.current = target
    if (!target) return
    setRovingId(target)
    document.querySelector(`[data-chat-row="${CSS.escape(target)}"]`)?.focus()
    // `order` is read through the key: the array is rebuilt every render and
    // only its membership matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderKey])
  useShortcut('search-chats', () => {
    if (!open) onReveal?.()
    // After the reveal renders, so the field is there to take focus.
    requestAnimationFrame(() => {
      searchRef.current?.focus()
      searchRef.current?.select()
    })
  })
  const hintNew = useHint('new-chat')
  const hintSearch = useHint('search-chats')

  // Attention without a toast: while the window cannot be looked at, the
  // document title carries how many chats are waiting. Looking at the window
  // again, or a waiting list that emptied, gives the console's own title back.
  // A background window still shows its title, so this is the quietest place
  // to put a count that is not a dialog. The desktop shell's real window
  // title and a taskbar flash are shell commands, which the console cannot
  // reach from here.
  const [watched, setWatched] = useState(true)
  const baseTitle = useRef('')
  // The string this effect last wrote. Anything else in the title at the next
  // beat means another writer owns it now, and that is the console's own title
  // from then on - so the base is read at the moment of the decision instead of
  // being a value cached at mount that can go stale.
  const writtenTitle = useRef(null)
  useEffect(() => {
    baseTitle.current = document.title
    const read = () => setWatched(!document.hidden && document.hasFocus())
    read()
    window.addEventListener('focus', read)
    window.addEventListener('blur', read)
    document.addEventListener('visibilitychange', read)
    return () => {
      window.removeEventListener('focus', read)
      window.removeEventListener('blur', read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [])
  useEffect(() => {
    if (writtenTitle.current !== null && document.title !== writtenTitle.current) {
      baseTitle.current = document.title
    }
    const next = attentionTitle(baseTitle.current, needs.count, unread.size, watched)
    // Written only when it changed: a title that rewrote itself on every beat
    // would be worse than no title at all.
    if (document.title !== next) {
      writtenTitle.current = next
      document.title = next
    }
    return () => {
      // Leaving a title behind that somebody else wrote would be the same
      // rudeness as taking it in the first place, so the cleanup only puts the
      // console's own title back when the attention title is still ours.
      if (writtenTitle.current !== null && document.title !== writtenTitle.current) return
      const back = attentionTitle(baseTitle.current, 0, 0, true)
      if (document.title !== back) {
        writtenTitle.current = back
        document.title = back
      }
    }
  }, [needs.count, unread.size, watched])

  // The quiet mark's two halves. First sight of a chat is not news: a
  // backlog from before this existed, or a chat another device created,
  // gets its record at the stamp it had when this console first listed it.
  // Only what moves after that is marked.
  useEffect(() => {
    remember(seedSeen(seenRef.current, rows))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  // Looking at a chat marks it read - the chat on screen, and only while the
  // window is actually being looked at (visible and focused), which is the
  // same fact the title effect above reads. A chat left open in a
  // background window has not been read.
  useEffect(() => {
    if (!watched || !active) return
    const row = rows.find((r) => r.id === active)
    if (!row) return
    remember(recordSeen(seenRef.current, row.id, row.updatedAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watched, active, rows])

  // Archiving from anywhere else - the pane's menu, its shortcut, the chat's
  // header - offers the same way back: the sidebar watches the archived set
  // and names the one chat that just left the list. The rows of the render
  // before are read, because the chat is no longer in this render's rows.
  // Several at once (a bulk change) is not one slip, so it offers nothing.
  const archivedBefore = useRef(archived)
  const rowsBefore = useRef(rows)
  useEffect(() => {
    const before = archivedBefore.current
    archivedBefore.current = archived
    if (!before || before === archived) return
    const added = [...archived].filter((id) => !before.has(id))
    if (added.length !== 1) return
    const row = rowsBefore.current.find((r) => r.id === added[0])
    if (row) setUndo({ id: row.id, title: row.title })
  }, [archived])
  useEffect(() => {
    rowsBefore.current = rows
  }, [rows])

  const archive = (id) => {
    const row = rows.find((r) => r.id === id)
    // A lead with workers asks what becomes of them first: the list lets go
    // of the chat only once it is archived, and "never mind" leaves it be.
    Promise.resolve(setChatArchived(id, true)).then((done) => {
      if (done === false) return
      // Both ways in come through here (the row's actions menu and its context
      // menu), so the way back is offered whichever one the press came from.
      setUndo(row ? { id: row.id, title: row.title } : null)
      if (id === active) onSelect('new')
    })
  }

  // The same call the Settings list makes. Restoring puts the chat back in
  // the list it was archived from, with its own record untouched.
  const undoArchive = () => {
    if (!undo) return
    setChatArchived(undo.id, false)
    setUndo(null)
  }

  // Copying a chat as Markdown from its own row. The rule and the two
  // sentences live in chat-markdown.js (the same module the palette's row
  // reads), so the two ways in cannot say different things; this only asks,
  // writes, and shows what came back. A refusal names itself rather than
  // leaving the row silently unchanged.
  const copyChat = (id) => {
    const chat = chats?.[id] ?? null
    // The capabilities carry the daemon's own name for a harness this build
    // has none for, so a plugin harness's turns are not signed with a raw id.
    const file = chat ? chatMarkdown(chat, { harnesses: capabilities?.harnesses }) : null
    if (!file) {
      setCopyNote('Nothing to copy in this chat.')
      return
    }
    const write = navigator.clipboard?.writeText?.(file.text)
    if (!write) {
      setCopyNote('Could not copy: this window has no clipboard.')
      return
    }
    write.then(() => setCopyNote(copiedLine(file))).catch((err) => setCopyNote(errorCopy(err)))
  }

  // The projects a chat can be moved to: out of every project first, then this
  // machine's projects. A chat's project is its folder, so the picker marks the
  // one the chat is in, and the daemon is the one that decides whether the
  // target is real.
  // A chat on another machine moves among that machine's projects, which
  // useMoveChat asks it for as the picker opens.
  const moveTargets = (place) => place.list
    ? [
        { id: 'none', name: 'No project' },
        ...place.list.filter((project) => !folderless(project)).map((project) => ({ id: project.id, name: projectName(project) })),
      ]
    : []

  // Where the chat is now, for the picker's mark: the project holding its
  // folder, or "none" when no project does.
  const currentProject = (row, place) => projectFor(place.list, row.workspace)?.id ?? 'none'

  // Moving a chat: the daemon decides and answers, and this says what it said.
  // A refusal keeps the daemon's own sentence, which names the reason (a turn
  // in flight, a project that is gone) better than anything this file could.
  // The route goes through the console's moveChat (useMoveChat), asked first
  // unless this device said not to.
  const moveTo = (id) => {
    const row = moving?.row
    setMoving(null)
    if (!row) return
    const place = move.placeOf(row)
    const project = id === 'none' ? null : ((place.list ?? []).find((p) => p.id === id) ?? null)
    if (!place.list || id === currentProject(row, place) || (id !== 'none' && folderless(project))) return
    move.moveTo(row, project, place)
  }
  const movingPlace = moving ? move.placeOf(moving.row) : null

  const focusArrangedChat = (id, projectId = null) => requestAnimationFrame(() => {
    const item = document.querySelector(`[data-chat-row="${CSS.escape(id)}"]`)
    const project = projectId == null ? null : document.querySelector(`[data-project-id="${CSS.escape(projectId)}"] .project-head`)
    const target = item ?? project ?? document.querySelector('.sb-list [data-chat-row][tabindex="0"]')
    target?.focus()
  })

  const pinChat = (row) => {
    const unpin = pins.includes(row.id)
    const project = folders.get(projectWorkspace(row))
    setPins((current) => togglePin(current, row.id))
    setRevealedChat(unpin ? row.id : null)
    if (unpin && !waitingIds.has(row.id) && project && folded(project.id)) toggleProject(project.id)
    setCopyNote(unpin ? 'Chat unpinned.' : waitingIds.has(row.id) ? 'Chat pinned. It stays in Needs you while it waits.' : 'Chat pinned.')
    focusArrangedChat(row.id, project?.id)
  }

  const placeChat = (id, target, restoreFocus = false) => {
    const view = arrangement.current
    const source = { id, group: view.groupsByChat.get(id), waiting: view.waitingIds.has(id) }
    const intent = chatDropIntent(source, target, view.searching)
    const list = view.lists.get(target.group)
    if (!intent || !list || (target.id && view.groupsByChat.get(target.id) !== target.group)) return
    if (intent === 'pin') {
      setPins((current) => placePin(current, id, target.id, target.side))
      setRevealedChat(null)
      if (source.group !== PINNED) setCopyNote('Chat pinned.')
    } else {
      const key = `${view.mode}:${target.group}`
      const previous = view.chatOrders[key] ?? []
      const next = reorderChatRows(previous, list.items, id, target.id, target.side)
      if (next === previous) return
      setChatOrders((current) => ({ ...current, [key]: next }))
      setRevealedChat(id)
    }
    if (restoreFocus) focusArrangedChat(id)
  }

  const moveChatWithinList = (id, delta) => {
    const view = arrangement.current
    const group = view.groupsByChat.get(id)
    const shown = view.lists.get(group)?.shown ?? []
    const at = shown.findIndex((row) => row.id === id)
    const neighbor = shown[at + delta]
    if (at >= 0 && neighbor) placeChat(id, { group, id: neighbor.id, side: delta < 0 ? 'before' : 'after' }, true)
  }

  const restoreChatOrder = (group, id) => {
    const view = arrangement.current
    if (view.searching || view.groupsByChat.get(id) !== group) return
    setChatOrders((current) => {
      const next = { ...current }
      delete next[`${view.mode}:${group}`]
      return next
    })
    setRevealedChat(id)
    setCopyNote('Chats sorted by newest activity.')
    focusArrangedChat(id)
  }

  const finishChatDrag = () => {
    setSidebarDraggedChat(null)
    setDragging(null)
    setDropOn(null)
    setRowDrop(null)
  }

  const draggedRow = dragging && order.includes(dragging.id) && rows.find((row) => row.id === dragging.id)
  // An empty shelf is only useful as a target while dragging a chat into it.
  const canDropOnPins = !searching && draggedRow && !waitingIds.has(draggedRow.id)

  // A line indicates placement between rows; it never doubles as a folder move.
  const placementTarget = (group, id = null) => {
    const targetAt = (e) => {
      const rect = e.currentTarget.getBoundingClientRect()
      return { group, id, side: e.clientY < rect.top + rect.height / 2 ? 'before' : 'after' }
    }
    const accepts = (e, target) => acceptsChatDrop(e.dataTransfer?.types) && draggedRow &&
      chatDropIntent({ id: draggedRow.id, group: groupsByChat.get(draggedRow.id), waiting: waitingIds.has(draggedRow.id) }, target, searching)
    return {
      onDragOver: (e) => {
        const target = targetAt(e)
        if (!accepts(e, target)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        if (dropOn !== null) setDropOn(null)
        if (rowDrop?.group !== group || rowDrop.id !== id || rowDrop.side !== target.side) setRowDrop(target)
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && rowDrop?.group === group && rowDrop.id === id) setRowDrop(null)
      },
      onDrop: (e) => {
        const target = targetAt(e)
        if (!accepts(e, target)) return
        e.preventDefault()
        e.stopPropagation()
        placeChat(draggedRow.id, target)
        finishChatDrag()
      },
    }
  }

  // A drop on a project head (or the Chats title, for none): the row being
  // dragged moves there, asked first, when it is a chat this computer runs
  // and it is not already there.
  const canDropIntoProject = (e, project) => !web && !phoneCloud && projectsAnswered && (!project || !folderless(project)) &&
    acceptsChatDrop(e.dataTransfer?.types) && draggedRow && dropMoves(projects, draggedRow, project, move.accessOf(draggedRow))
  const dropTarget = (project, key) => ({
    onDragOver: (e) => {
      if (!canDropIntoProject(e, project)) {
        if (dropOn === key) setDropOn(null)
        return
      }
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (rowDrop !== null) setRowDrop(null)
      if (dropOn !== key) setDropOn(key)
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget) && dropOn === key) setDropOn(null)
    },
    onDrop: (e) => {
      if (!canDropIntoProject(e, project)) return
      e.preventDefault()
      finishChatDrag()
      move.moveTo(draggedRow, project)
    },
  })

  // A project is dragged by its heading, but its chats move with the whole
  // block on screen. The separate drag type can never move a chat's folder.
  const projectPlacementTarget = (id) => {
    const sideAt = (e) => {
      const head = e.currentTarget.firstElementChild.getBoundingClientRect()
      return e.clientY < head.top + head.height / 2 ? 'before' : 'after'
    }
    const accepts = (e, side) => !searching && projectDrag && e.dataTransfer?.types.includes(PROJECT_DRAG_TYPE) &&
      placeProject(orderedProjects, projectDrag.id, id, side, projectPreferences) !== projectPreferences
    return {
      onDragOver: (e) => {
        if (!projectDrag || !e.dataTransfer?.types.includes(PROJECT_DRAG_TYPE)) return
        const side = sideAt(e)
        if (!accepts(e, side)) {
          if (projectDrag.target === id) setProjectDrag({ id: projectDrag.id })
          return
        }
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (projectDrag.target !== id || projectDrag.side !== side) setProjectDrag({ id: projectDrag.id, target: id, side })
      },
      onDragLeave: (e) => {
        if (projectDrag?.target === id && !e.currentTarget.contains(e.relatedTarget)) setProjectDrag({ id: projectDrag.id })
      },
      onDrop: (e) => {
        const side = sideAt(e)
        if (!accepts(e, side) || e.dataTransfer.getData(PROJECT_DRAG_TYPE) !== projectDrag.id) return
        e.preventDefault()
        arrangeProjects(current => placeProject(orderedProjects, projectDrag.id, id, side, current))
        setProjectDrag(null)
      },
    }
  }

  // Right-click on a plugin's tile: open it, or open it in a new split.
  const viewMenuItems = (item) => {
    // Opened from here, in the project that is in front.
    const opened = () => pluginHost.noteOpened(item.key, contextProject)
    const split = (dir, before) => () => {
      opened()
      onSplit(item.key, dir, before)
    }
    return [
      {
        label: 'Open',
        icon: <PluginGlyph name={item.icon} size={14} />,
        onSelect: () => {
          opened()
          onSelect(item.key)
        },
      },
      ...(onSplit && !isMobile
        ? [
            { divider: true },
            { label: 'Split right', inline: true, icon: <ArrowRight size={14} />, disabled: canSplitChat && !canSplitChat(item.key, 'row', false), onSelect: split('row', false) },
            { label: 'Split down', inline: true, icon: <ArrowDown size={14} />, disabled: canSplitChat && !canSplitChat(item.key, 'col', false), onSelect: split('col', false) },
            { label: 'Split left', inline: true, icon: <ArrowLeft size={14} />, disabled: canSplitChat && !canSplitChat(item.key, 'row', true), onSelect: split('row', true) },
            { label: 'Split up', inline: true, icon: <ArrowUp size={14} />, disabled: canSplitChat && !canSplitChat(item.key, 'col', true), onSelect: split('col', true) },
          ]
        : []),
    ]
  }

  // Right-click on a chat: the same actions as the hover buttons, plus the
  // split directions - the same four words the pane header and the main
  // area's own menu use. `at` is where the menu opened: the move picker opens
  // there too, because the menu itself is gone by the time it is chosen.
  const menuItems = (row, at = null) => {
    const split = (dir, before) => () => onSplit(row.id, dir, before)
    const canSplit = onSplit && !isMobile
    // Read once, so the label and the icon cannot disagree about the row.
    const pinned = pins.includes(row.id)
    const group = groupsByChat.get(row.id)
    const shown = lists.get(group)?.shown ?? []
    const position = shown.findIndex((chat) => chat.id === row.id)
    const manual = chatOrders[`${mode}:${group}`]?.length > 0
    return [
      { label: 'Open', icon: <ChatCircle size={14} />, onSelect: () => onSelect(row.id) },
      // Pinning is an arrangement of the list, like Open is a way into the
      // chat: it sits at the top, before the edit and split rows, and it is
      // the one action whose label is the row's own state.
      {
        label: pinned ? 'Unpin' : 'Pin',
        icon: pinned ? <PushPinSlash size={14} /> : <PushPin size={14} />,
        onSelect: () => pinChat(row),
      },
      ...(!searching && position >= 0 ? [
        ...(shown.length > 1 ? [
          { label: 'Move up', icon: <ArrowUp size={14} />, disabled: position === 0, onSelect: () => moveChatWithinList(row.id, -1) },
          { label: 'Move down', icon: <ArrowDown size={14} />, disabled: position === shown.length - 1, onSelect: () => moveChatWithinList(row.id, 1) },
        ] : []),
        ...(manual ? [{ label: 'Sort by newest activity', icon: <ClockCounterClockwise size={14} />, onSelect: () => restoreChatOrder(group, row.id) }] : []),
      ] : []),
      // Marking by hand, in the direction the row is drawn in: a chat with a
      // quiet mark offers to clear it, a read one offers to bring the mark
      // back (the person saw it on another device, or wants a reminder to
      // return). It sits beside Open because it is a look-level action on the
      // row, above the edit and split rows; the write goes through the same
      // remember path every other seen change uses.
      {
        label: unread.has(row.id) ? 'Mark as read' : 'Mark as unread',
        icon: unread.has(row.id) ? <CheckCircle size={14} /> : <Circle size={14} />,
        onSelect: () =>
          remember(markSeen(seenRef.current, row.id, row.updatedAt, unread.has(row.id) ? 'read' : 'unread')),
      },
      // Renaming is the first thing a new user needs and the last thing they
      // find: `/rename` exists, and the row's name is what the list's search
      // matches on. The dialog belongs to the shell (it is the same one the
      // palette's row opens), so this only asks for it.
      ...(onRenameChat
        ? [
            {
              label: 'Rename',
              icon: <PencilSimple size={14} />,
              onSelect: () => onRenameChat(row.id),
            },
          ]
        : []),
      // Moving a chat between projects is a fact the daemon keeps, not a view
      // state: the row asks, the picker names the target, and the route does it.
      // Only offered once the projects list has answered - before that the picker
      // could only say "No project" and a move would be a guess.
      ...((phoneCloud ? catalogById.get(row.executor)?.projects : projectsAnswered) && !web
        ? [
            {
              label: 'Move to project',
              icon: <FolderSimple size={14} />,
              onSelect: () => {
                move.prepare(row)
                setMoving({ row, at })
              },
            },
          ]
        : []),

      // Where the copy can work, and only there: a chat with nothing to write
      // here gets no row rather than one that answers "nothing to copy" after
      // a press. canCopyChat is the palette's rule as well.
      ...(canCopyChat(chats?.[row.id])
        ? [
            {
              label: 'Copy as Markdown',
              icon: <ClipboardText size={14} />,
              onSelect: () => copyChat(row.id),
            },
          ]
        : []),
      ...(canSplit
        ? [
            { divider: true },
            { label: 'Split right', inline: true, icon: <ArrowRight size={14} />, disabled: canSplitChat && !canSplitChat(row.id, 'row', false), onSelect: split('row', false) },
            { label: 'Split down', inline: true, icon: <ArrowDown size={14} />, disabled: canSplitChat && !canSplitChat(row.id, 'col', false), onSelect: split('col', false) },
            { label: 'Split left', inline: true, icon: <ArrowLeft size={14} />, disabled: canSplitChat && !canSplitChat(row.id, 'row', true), onSelect: split('row', true) },
            { label: 'Split up', inline: true, icon: <ArrowUp size={14} />, disabled: canSplitChat && !canSplitChat(row.id, 'col', true), onSelect: split('col', true) },
          ]
        : []),
      { divider: true },
      ...(!web
        ? [{ label: 'Archive', icon: <Archive size={14} />, onSelect: () => archive(row.id) }]
        : []),
      // The daemon deletes synced chats only (it removes them from every
      // device); a private chat has no delete.
      ...(row.synced && !web
        ? [
            {
              label: 'Delete chat',
              icon: <TrashSimple size={14} />,
              danger: true,
              onSelect: () => setDeleting(row),
            },
          ]
        : []),
      {
        label: 'Copy title',
        icon: <Copy size={14} />,
        // The same answer its neighbour gives: a refused clipboard used to be
        // swallowed here, so this row did nothing and said nothing while the row
        // above it in the same menu explained exactly this case.
        onSelect: () => {
          const write = navigator.clipboard?.writeText?.(row.title)
          if (!write) {
            setCopyNote('Could not copy: this window has no clipboard.')
            return
          }
          write.then(() => setCopyNote('Copied the title.')).catch((err) => setCopyNote(errorCopy(err)))
        },
      },
    ]
  }

  // The line under a list that has more to show. A page control, not a chat
  // row: the list's one Tab stop stays on the rows, and this line is reachable
  // like the head's own buttons. It reveals the rest of this list for this
  // session. After the count, a hint says what the rows it leaves out are up
  // to, workers included - a failure in red, a running turn quietly - and an
  // unread row among them lifts the line one text tier, the list heads' quiet
  // mark (ported from br-sidebar b941184's dot on the line).
  const moreLine = (key, plan) => {
    const hint = moreHint(plan.hidden.flatMap(withTeam))
    return (
      <button
        type="button"
        className="sb-more"
        data-unread={listHasUnread(plan.hidden, unread) ? 'true' : undefined}
        onClick={() => showMore(key)}
      >
        Show {plan.next} more
        {hint && (
          <span className="sb-more-hint">
            {hint.map((part) => (
              <span
                key={part.kind}
                className={`project-count-part${part.kind === 'failed' ? ' is-failed' : ''}`}
              >
                {part.text}
              </span>
            ))}
          </span>
        )}
      </button>
    )
  }

  // A double click on a row's name opens the rename dialog, the same one the
  // menu's Rename opens (ported from br-sidebar 4160f65, which made the name a
  // field in place; main renames in the shell's dialog). Desktop only: a phone
  // has no double click, and the web console offers no rename. The two clicks
  // inside it still open the chat, so the dialog opens over the chat it names.
  const renameOnDoubleClick = (id) =>
    onRenameChat && !isMobile && !web
      ? (e) => {
          e.preventDefault()
          onRenameChat(id)
        }
      : undefined

  // A row, and under it its team when it leads one: the workers indented
  // behind a 1px line, foldable from the lead's caret.
  const chatRow = (row, group = null) => {
    const workers = nest.kids.get(row.id) ?? []
    if (!workers.length) return chatItem(row, 0, false, group)
    const open = teamOpen(row.id)
    return (
      <div key={row.id} className="chat-branch" data-insertion={rowDrop?.id === row.id ? rowDrop.side : undefined}>
        {chatItem(row, workers.length, open, group)}
        {open && <div className="chat-team">{workers.map((worker) => chatRow(worker))}</div>}
      </div>
    )
  }

  const openChatMenu = (row, anchor) => {
    const rect = anchor.getBoundingClientRect()
    setMenu({ anchor, chatId: row.id, items: menuItems(row, { x: rect.left, y: rect.bottom }) })
  }

  const chatItem = (row, workerCount, open, group) => (
    <div
      key={row.id}
      className={`chat-item${workerCount > 0 ? ' chat-item--lead' : ''}`}
      data-menu-open={menu?.chatId === row.id ? 'true' : undefined}
      data-insertion={!workerCount && rowDrop?.id === row.id ? rowDrop.side : undefined}
      data-dragging={dragging?.id === row.id ? 'true' : undefined}
      {...(group ? placementTarget(group, row.id) : {})}
      // A chat is a thing you can drag into a pane: the middle opens it
      // there, an edge band splits. Right-click and the palette still do
      // the same job for anyone who never drags.
      draggable={!phone}
      onDragStart={(e) => {
        // Both types: the private one is what the panes look for (a text
        // selection carries text/plain too), the prefixed one is what a
        // reader from an older build understands.
        e.dataTransfer.setData(CHAT_DRAG_TYPE, row.id)
        e.dataTransfer.setData('text/plain', chatDragPayload(row.id))
        e.dataTransfer.effectAllowed = 'move'
        setSidebarDraggedChat(row.id)
        setMenu(null)
        setDragging(row)
      }}
      onDragEnd={finishChatDrag}
      onContextMenu={(e) => {
        e.preventDefault()
        // The rows are built here, once, and kept with the menu. A menu must
        // not change under the person: the copy row is gated on the chat's
        // transcript being in this window, and a transcript arriving while the
        // menu is open would otherwise insert a row and shift every later one
        // (the menu highlights by index), moving the target under the keyboard.
        setMenu({
          x: e.clientX,
          y: e.clientY,
          chatId: row.id,
          items: menuItems(row, { x: e.clientX, y: e.clientY }),
        })
      }}
    >
      <button
        className={`chat-row${row.id === active && !searchOn ? ' active' : ''}`}
        // A lead's status speaks for its team too, folded or not.
        data-status={workerCount > 0 ? rolled(row) : row.status}
        // The quiet mark: one white-alpha tint step,
        // not a colour and not a number. The status column keeps its own
        // language, so "not read" and "waiting" cannot be mistaken.
        data-unread={unread.has(row.id) ? 'true' : undefined}
        // The row's tooltip while its stream is between attempts: the same
        // word the pane header shows, so a transcript that stopped is not read
        // as an agent still thinking. No dot, no status change.
        title={reconnecting?.[row.id] ? `${row.title} - ${RECONNECTING}` : undefined}
        // The list's single Tab stop lives on one row (see rovingRow); the
        // arrows walk the whole list from wherever focus is, Home and End go
        // to the ends, and Enter is the button's own.
        data-chat-row={row.id}
        tabIndex={rovingRow === row.id ? 0 : -1}
        aria-keyshortcuts="Shift+F10"
        onFocus={() => {
          setRovingId(row.id)
          // Remember whose row held the keyboard: the effect above uses this to
          // tell "the row went under the keyboard" from "the person moved on".
          focusedRow.current = row.id
          focusedRowNode.current = document.activeElement
        }}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault()
            e.stopPropagation()
            openChatMenu(row, e.currentTarget)
            return
          }
          const to = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : null
          if (to == null) return
          e.preventDefault()
          moveRoving(row.id, to)
        }}
        onClick={() => onSelect(row.id)}
      >
        {row.harness && <HarnessMark harness={row.harness} size={phone ? 20 : 15} />}
        <div className="chat-titles">
          <div className="chat-title-line">
            <span className="chat-title pv" onDoubleClick={renameOnDoubleClick(row.id)}>{row.title}</span>
            {mode === 'local' && row.synced && (
              // The mark describes the sync setting, not a confirmed delivery.
              <Cloud size={11} className="chat-synced" aria-label="Syncs to your devices" />
            )}
            {pins.includes(row.id) && (
              <span className="chat-pin" title="Pinned" aria-label="Pinned">
                <PushPin size={11} weight="fill" />
              </span>
            )}
          </div>
          {/* What the harness is holding, one line, read only. The sidebar
              never answers, approves or dismisses anything: a decision is
              answered in the chat, where the harness's own words, its
              options and (for an approval) what it wants to run are on
              screen together. A summary here that could act would be an
              approvals panel built out of a row, without any of that. */}
          {row.question && <span className="chat-question pv">{row.question}</span>}
          {group === PINNED && !row.device && folders.has(projectWorkspace(row)) && (
            <span className="chat-project-name pv" title={row.workspace}>{projectName(folders.get(projectWorkspace(row)))}</span>
          )}
          {(() => {
            const place = !row.device && row.workspace ? placeWords(placeOf(row.workspace)) : null
            return place?.worktree ? (
              <span className="chat-branch-name pv" title={place.title}>
                <GitBranch size={10} aria-hidden="true" /> {place.branch}
              </span>
            ) : null
          })()}
        </div>
        {mode === 'cloud' && row.device && (
          <span className="chat-device pv">{row.device}</span>
        )}
      </button>
      {/* A lead folds its workers away; its status keeps saying what is
          under it. */}
      {workerCount > 0 && (
        <button
          type="button"
          className="chat-fold"
          tabIndex={-1}
          title={open ? 'Fold its workers' : `Show its ${workerCount} worker${workerCount === 1 ? '' : 's'}`}
          aria-label={open ? 'Fold its workers' : 'Show its workers'}
          aria-expanded={open}
          onClick={() => {
            if (revealedBranch.has(row.id)) setRevealedChat(null)
            setFoldedTeams((f) => ({ ...f, [row.id]: open }))
          }}
        >
          <CaretDown size={10} className={`chat-fold-caret${open ? '' : ' closed'}`} />
        </button>
      )}
      {!phone && (
        <button
          type="button"
          className="chat-quick-pin"
          tabIndex={-1}
          title={pins.includes(row.id) ? 'Unpin chat' : 'Pin chat'}
          aria-label={pins.includes(row.id) ? `Unpin ${row.title}` : `Pin ${row.title}`}
          onClick={() => pinChat(row)}
        >
          {pins.includes(row.id) ? <PushPinSlash size={14} /> : <PushPin size={14} />}
        </button>
      )}
      <button
        type="button"
        className="chat-more"
        title={phone ? 'Chat actions' : 'Chat actions (Shift+F10)'}
        aria-label={`Actions for ${row.title}`}
        aria-haspopup="menu"
        aria-expanded={menu?.chatId === row.id}
        tabIndex={-1}
        onClick={(e) => openChatMenu(row, e.currentTarget)}
      >
        <DotsThree size={20} weight="bold" />
      </button>
    </div>
  )

  const modes = [
    ...(!isMobile && !web ? [['local', 'Local', House]] : []),
    ['cloud', 'Cloud', Cloud],
    ...(offersTeams ? [['teams', 'Teams', UsersThree]] : []),
  ]
  const selectedMode = teamsActive ? 'teams' : mode
  const modeSwitch = modes.length > 1 && (
    <div className="mode-switch" data-mode={selectedMode} role="group" aria-label="Connection mode"
      style={{ '--mode-count': modes.length, '--mode-index': modes.findIndex(([id]) => id === selectedMode) }}>
      <span className="mode-switch-thumb" aria-hidden="true" />
      {modes.map(([id, label, Icon]) => (
        <button type="button" key={id} className={selectedMode === id ? 'on' : ''} aria-pressed={selectedMode === id} onClick={() => onMode(id)}>
          <Icon size={15} weight="duotone" aria-hidden="true" />{label}
        </button>
      ))}
    </div>
  )
  if (teamsActive) return (
    <aside className={`sidebar${open ? '' : ' collapsed'}`} inert={phone && !open}>
      <div className="sb-actions">{modeSwitch}
        <button type="button" className="side-tile on" aria-current="page" onClick={() => onMode('teams')}><UsersThree size={18} aria-hidden="true" />OpenRemote Teams</button>
        <button type="button" className="side-tile" onClick={() => onSelect('account')}>Account</button>
      </div>
    </aside>
  )
  return (
    <aside className={`sidebar${open ? '' : ' collapsed'}`} inert={phone && !open}>
      <div className="sb-actions">
        {modeSwitch}
        {cloudNoticeSlot && <div className="cn-sidebar-slot" ref={cloudNoticeSlot} />}
        <button className="side-tile" onClick={() => onSelect('new')} title={hintNew('New chat')}>
          <Plus size={20} weight="bold" />
          New chat
        </button>
        <label className="side-tile search">
          <MagnifyingGlass size={16} weight="bold" className="search-icon" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearchOn(true)}
            onBlur={() => setSearchOn(false)}
            onKeyDown={(e) => {
              // Esc in the search clears it, then leaves it.
              if (e.key === 'Escape') {
                e.preventDefault()
                if (query) setQuery('')
                else e.currentTarget.blur()
              }
            }}
            placeholder="Search"
            aria-label="Search projects and chats"
            title={hintSearch('Search chats')}
            spellCheck={false}
          />
          {query && (
            <button className="search-clear" onClick={() => setQuery('')} title="Clear">
              <X size={12} weight="bold" />
            </button>
          )}
        </label>
        {filterProject && (
          <div className="sb-project-filter">
            <FolderSimple size={13} />
            <span className="pv">{projectName(filterProject)}</span>
            <button type="button" aria-label="Clear project filter" title="Clear project filter" onClick={() => setProjectFilter(null)}><X size={12} /></button>
          </div>
        )}
        {/* Plugins and automations act on this computer, so the desktop
            shows them in Local and Cloud alike (a phone runs no chats and
            has neither); Machines belongs to Cloud and reveals and
            collapses with the mode switch (the grid-rows transition). */}
        <div className={`machines-reveal${isMobile ? ' closed' : ''}`}>
          <div className="machines-clip">
            {!web && (
              <button
                className={`side-tile${active === 'plugins' && !searchOn ? ' on' : ''}`}
                onClick={() => onSelect('plugins')}
              >
                <PuzzlePiece size={18} weight="duotone" />
                Plugins
              </button>
            )}
            {/* The browser had one entry point, a globe among the floating icons, and a
                person looking for it found nothing. It is a tile now, beside the two views
                it works with, and the tile says whether the pane is open. */}
            {onBrowser && (
              <button
                className={`side-tile${browserOpen ? ' on' : ''}`}
                onClick={onBrowser}
                aria-pressed={Boolean(browserOpen)}
                title={
                  browserOpen
                    ? 'Close the browser pane'
                    : 'Open a browser beside the chat - its pages are the ones an agent can drive'
                }
              >
                <Globe size={17} weight="light" />
                Browser
              </button>
            )}
            {!web && (
              <button
                className={`side-tile${active === 'automations' && !searchOn ? ' on' : ''}`}
                onClick={() => onSelect('automations')}
              >
                <Repeat size={18} aria-hidden="true" />
                Automations
              </button>
            )}
          </div>
        </div>
        <div className={`machines-reveal sb-machines${mode === 'cloud' ? '' : ' closed'}`}>
          <div className="machines-clip">
            <button
              className={`side-tile${active === 'machines' && !searchOn ? ' on' : ''}`}
              onClick={() => onSelect('machines')}
            >
              <Desktop size={18} weight="duotone" />
              {machinesLabel}
            </button>
          </div>
        </div>
      </div>

      {/* Pinned between the actions and the scrolled list, not inside it: the
          row that went is gone from whichever group held it, so there is no
          stable place in the list to put its way back, and a line that
          scrolls out of view is a line nobody reads. */}
      {undo && (
        <div className="chat-undo" role="status">
          <span className="chat-undo-text pv">Archived “{undo.title}”</span>
          <button
            type="button"
            className="chat-undo-act"
            aria-label={`Undo archiving ${undo.title}`}
            onClick={undoArchive}
          >
            Undo
          </button>
        </div>
      )}

      {/* The copy's answer, in the same slot and the same voice as the archive
          line above: one sentence, announced rather than shown as a toast. It
          is the sidebar's own line, so it stays where the row that asked is. */}
      {copyNote && (
        <div className="chat-undo" role="status">
          <span className="chat-undo-text pv">{copyNote}</span>
        </div>
      )}

      <nav className="sb-list" aria-label={pluginViews.length > 0 ? 'Plugins, projects and chats' : 'Projects and chats'}>
        <div key={mode} className="sb-mode-fade">
        {/* The views plugins add, each a tile that opens in a pane. A plugin
            runs in this console, so the group shows in Local and Cloud alike;
            with no such plugin there is no group. */}
        {pluginViews.length > 0 && (
          <div className="sb-plugins" role="group" aria-label="Plugins">
            <div className="section-title sb-plugins-title">Plugins</div>
            {pluginViews.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`sb-plugin-row${item.key === active ? ' active' : ''}`}
                title={`${item.title} (${item.pluginName} plugin)`}
                onClick={() => {
                  pluginHost.noteOpened(item.key, contextProject)
                  onSelect(item.key)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setMenu({ x: e.clientX, y: e.clientY, items: viewMenuItems(item) })
                }}
              >
                <PluginGlyph name={item.icon} size={15} />
                <span className="sb-plugin-name">{item.title}</span>
              </button>
            ))}
          </div>
        )}
        {/* The one group that exists only while it has something in it: a
            chat whose harness is blocked on an answer is starving, and it
            should not be hunted for in a long list. Same row, same mark, same
            amber dot - the status word is what puts it here. */}
        {needs.count > 0 && (
          <section className="sb-needs" aria-label="Needs you">
            <div className="section-title sb-needs-head">
              Needs you
              <span className="sb-needs-count">{needs.count}</span>
            </div>
            {needs.chats.map((row) => chatRow({ ...row, status: 'waiting', question: lineFor(questions, row.id, row.updatedAt) }))}
          </section>
        )}

        {(pinned.length > 0 || canDropOnPins) && (
          <section className="sb-pinned" aria-label="Pinned chats">
            <div
              className="section-title sb-pinned-head"
              title={isMobile ? 'Choose Pin from a chat’s actions.' : 'Drag a chat here or choose Pin from its actions.'}
              data-pin-drop={rowDrop?.group === PINNED && rowDrop.id == null ? 'true' : undefined}
              {...placementTarget(PINNED)}
            >
              <PushPin size={13} aria-hidden="true" />
              Pinned
              {canDropOnPins && (
                <span className="sb-pin-drop-label">{groupsByChat.get(draggedRow.id) === PINNED ? 'Move to top' : 'Drop to pin'}</span>
              )}
            </div>
            {pinned.map((row) => chatRow(row, PINNED))}
          </section>
        )}

        <div className="section-title sb-projects-head">
          Projects
          <button type="button" className="sb-project-organize" aria-label="Organize projects" title="Organize projects" aria-haspopup="menu" onClick={e => {
            setMenu({ anchor: e.currentTarget, items: organizationItems() })
          }}><DotsThree size={20} weight="bold" /></button>
          {/* The one way a folder becomes a project - the same flow the
              home screen's Add project button opens. */}
          {!web && (
            <button
              type="button"
              className="sb-section-add"
              onClick={onAddProject}
              title="Add a project"
              aria-label="Add a project"
            >
              <Plus size={20} weight="bold" />
            </button>
          )}
        </div>
        {phoneProjectNotice && <p className="sb-empty" role="status">{phoneProjectNotice}</p>}
        {catalogNotices.map(notice => <p key={notice.id} className="sb-empty" role="status">{notice.text}</p>)}
        {!phoneProjectNotice && catalogNotices.length === 0 && grouped.projects.length === 0 && !searching && (
          <p className="sb-empty">
            {projectsAnswered ? 'No projects yet.' : 'Loading your projects…'}
          </p>
        )}
        {grouped.projects.map(({ project, items }, index) => {
          const isCollapsed = folded(project.id)
          const plan = projectPlans.get(project.id)
          const pinnedCount = pinnedIn.get(project.id) ?? 0
          // One reader of a project's name: projects.js owns the rule (and
          // answers "project" for a project whose folders are gone, where the
          // inline split this replaced would have thrown). A head whose name another
          // head also carries says which folder it is: two folders that end in the same
          // basename were otherwise identical rows, Remove and New chat included.
          const name = projectName(project)
          // A project whose folder is gone is not a live project called "project": its
          // chats have already fallen to the flat list, and there is nothing on disk to
          // point at, so the head says what it is.
          const folderIsGone = folderless(project)
          const shownName = folderIsGone ? 'A project with no folder' : name
          const startsMachine = project.projectMachine && grouped.projects[index - 1]?.project.projectMachine !== project.projectMachine
          const duplicated = sharedNames.has(name)
          const nameSuffix = duplicated ? project.folders?.[0] : null
          const isArmed = !phoneCloud && rowIsArmed(armed, project.id)
          const isPinned = projectPreferences.pins.includes(project.id)
          const canDragProject = !phone && !isArmed && !searching && orderedProjects.some(other =>
            other.id !== project.id && projectPreferences.pins.includes(other.id) === isPinned)
          // What the head says beside the name, or null when it has nothing to
          // add: the count answers a collapsed head, the waiting count is the
          // one fact the expanded list does not show at a glance. Both numbers
          // were counted in the grouping pass (projects.js). A folded head also
          // rolls up the failed and running chats under it, workers included,
          // so the fold never hides a failure.
          const held = projectLine({ chats: pinnedCount + items.reduce((n, row) => n + 1 + teamSize(row), 0), waiting: waitingIn.get(project.id) ?? 0, ...heldStates(items.flatMap(withTeam)) }, { collapsed: isCollapsed })
          return (
            <Fragment key={project.id}>
            {startsMachine && <p className="sb-empty pv">Projects on {catalogById.get(project.projectMachine)?.name || 'computer'}</p>}
            <section
              data-project-id={project.id}
              data-project-machine={project.projectMachine}
              data-menu-open={menu?.projectId === project.id ? 'true' : undefined}
              data-insertion={projectDrag?.target === project.id ? projectDrag.side : undefined}
              data-project-dragging={projectDrag?.id === project.id ? 'true' : undefined}
              className={`project${isArmed ? ' armed' : ''}${dropOn === project.id ? ' mv-drop' : ''}`}
              {...projectPlacementTarget(project.id)}
              // Focus or a click leaving the row is a decision to keep it:
              // the armed state never survives a look away.
              onBlur={(e) => {
                if (isArmed && !e.currentTarget.contains(e.relatedTarget)) {
                  setArmed(clearRow())
                }
              }}
            >
              <button
                className="project-head"
                {...dropTarget(project, project.id)}
                draggable={canDragProject}
                title={canDragProject ? 'Drag to reorder projects' : undefined}
                onDragStart={(e) => {
                  if (!canDragProject) { e.preventDefault(); return }
                  e.dataTransfer.setData(PROJECT_DRAG_TYPE, project.id)
                  e.dataTransfer.effectAllowed = 'move'
                  setMenu(null)
                  setProjectDrag({ id: project.id })
                }}
                onDragEnd={() => setProjectDrag(null)}
                // Something inside is unread: the mark is the quiet step, and it
                // never carries a count of its own. The line beside the name is
                // the head's own sentence about what the project holds, below.
                data-unread={unreadIn.has(project.id) ? 'true' : undefined}
                onClick={() => toggleProject(project.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setMenu({ x: e.clientX, y: e.clientY, projectId: project.id, items: projectMenuItems(project, shownName, folderIsGone) })
                }}
                aria-expanded={!isCollapsed}
              >
                <span className={`project-caret${isCollapsed ? ' closed' : ''}`}>
                  <CaretDown size={14} />
                </span>
                {isPinned && <PushPin size={14} className="sb-project-pin" aria-label="Pinned project" />}
                <span className="project-name pv">{shownName}</span>
                {nameSuffix && (
                  <span className="project-count-part project-folder pv" title={nameSuffix}>
                    {nameSuffix}
                  </span>
                )}
                {held && (
                  <span className="project-count">
                    {held.map((part) => (
                      <span
                        key={part.kind}
                        className={`project-count-part${part.kind === 'waiting' ? ' is-waiting' : ''}${part.kind === 'failed' ? ' is-failed' : ''}`}
                      >
                        {part.text}
                      </span>
                    ))}
                  </span>
                )}
              </button>
              {isArmed ? (
                <>
                  {/* The trash is replaced in place by the word that acts, so
                      a second press is a press on the same spot and cannot
                      land on the `+` two pixels away. It is always visible
                      while armed (a hover-only confirm is easy to miss) and
                      Escape keeps. The line under it says what the press
                      does; one fragment holds the pair, because a ternary
                      branch is one expression. */}
                  <button
                    type="button"
                    className="sb-unregister"
                    autoFocus
                    title="Remove this project from the list. Its chats move to Chats; the folder on disk is not touched."
                    aria-label={`Remove ${shownName}`}
                    aria-describedby="sb-unregister-note"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        setArmed(clearRow())
                      }
                    }}
                    onClick={async () => {
                      setArmed(clearRow())
                      try { await removeProject(project.id) } catch (err) { setCopyNote(errorCopy(err)) }
                    }}
                  >
                    Remove
                  </button>
                  <p className="sb-unregister-note" id="sb-unregister-note">
                    Its chats move to Chats. The folder on disk is not touched.
                  </p>
                </>
              ) : (
                <>
                  {/* Match keyboard order to the visible actions: menu,
                      then the new-chat shortcut at the far right. */}
                  <button
                    type="button"
                    className="sb-project-more"
                    title="Project actions"
                    aria-label={`Actions for project ${shownName}`}
                    aria-haspopup="menu"
                    aria-expanded={menu?.projectId === project.id}
                    onClick={e => {
                      setMenu({ anchor: e.currentTarget, projectId: project.id, items: projectMenuItems(project, shownName, folderIsGone) })
                    }}
                  >
                    <DotsThree size={20} weight="bold" />
                  </button>
                  <button
                    type="button"
                    className="sb-project-new"
                    title={`New chat in ${shownName}`}
                    aria-label={`New chat in ${shownName}`}
                    onClick={() => newChatInProject(project)}
                  >
                    <Plus size={20} weight="bold" />
                  </button>
                </>
              )}
              {!isCollapsed && (
                <div className="project-chat-list" data-project-reveal={!searching && revealedProject === project.id ? '' : undefined}>
                  {items.length === 0 && (
                    <p className="sb-empty sb-project-empty">
                      {folderIsGone
                        ? (phoneCloud ? "This project's folder is gone." : "This project's folder is gone. Remove the project to clear it.")
                        : pinnedCount > 0
                          ? 'Pinned chats are shown above.'
                          : query.trim()
                            ? 'No chats match this search.'
                            : sessionsAnswered
                            ? 'No chats yet.'
                            : 'Loading your chats…'}
                    </p>
                  )}
                  {plan.shown.map((row) => chatRow(row, projectGroup(project.id)))}
                  {plan.next > 0 && moreLine(project.id, plan)}
                </div>
              )}
            </section>
            </Fragment>
          )
        })}

        <div
          className={`section-title sb-chats-title${dropOn === 'flat' ? ' mv-drop' : ''}`}
          data-unread={listHasUnread(grouped.flat, unread) ? 'true' : undefined}
          {...dropTarget(null, 'flat')}
        >
          Chats
          <button
            type="button"
            className="sb-section-add"
            onClick={() => onSelect('new')}
            title={hintNew('New chat')}
            aria-label="New chat"
          >
            <Plus size={20} weight="bold" />
          </button>
        </div>
        {/* Only while there are chats to be outside a project: with every
            project at zero, the projects say it and this line would be a
            second sentence about nothing. */}
        {!searching && grouped.projects.length > 0 && grouped.flat.length === 0 && rows.length > 0 && (
          <p className="sb-empty">
            {pinned.some((row) => !folders.has(projectWorkspace(row))) ? 'Pinned chats are shown above.' : sessionsAnswered ? 'No chats outside projects.' : 'Loading your chats…'}
          </p>
        )}
        {flatPlan.shown.map((row) => chatRow(row, 'flat'))}
        {flatPlan.next > 0 && moreLine('flat', flatPlan)}

        {/* With a project registered and nothing running, the project's own row
            says it has no chats yet; the generic line would say it twice. An
            unanswered first poll is not "no chats yet": until the list has
            answered, the line says it is still reading. */}
        {!searching && rows.length === 0 && grouped.projects.length === 0 && (
          <p className="sb-empty">
            {!sessionsAnswered
              ? 'Loading your chats…'
              : query.trim()
                ? `No chats match “${query.trim()}”.`
                : mode === 'cloud'
                  ? 'No synced chats yet.'
                  : 'No chats yet.'}
          </p>
        )}
        {searching && grouped.projects.length === 0 && visible.length === 0 && sessionsAnswered && (
          <p className="sb-empty">{query.trim() ? `No projects or chats match “${query.trim()}”.` : 'No chats in this project yet.'}</p>
        )}
        </div>
      </nav>

      <SidebarFooter
        active={active}
        web={web}
        devices={devices}
        onSelect={onSelect}
        onWorkspaceLayout={onWorkspaceLayout}
        workspaceLayoutOpen={workspaceLayoutOpen}
      />
      {menu && (
        // The menu's own rows, held from the moment it opened: see the
        // onContextMenu above for why they are not rebuilt here.
        <ContextMenu x={menu.x} y={menu.y} anchor={menu.anchor} items={menu.items} compact={Boolean(menu.projectId || menu.chatId)} label={menu.projectId ? 'Project actions' : menu.chatId ? 'Conversation actions' : undefined} onClose={() => setMenu(null)} />
      )}
      {moving && (
        // The project picker the app already has, opened where the row's menu
        // was: "No project" first, then this machine's projects, the chat's
        // own marked. The daemon decides, and its words are what a failure
        // shows.
        <PickerMenu
          label="Move to project"
          portal={phone}
          items={moveTargets(movingPlace)}
          note={movingPlace.note}
          selectedId={currentProject(moving.row, movingPlace)}
          anchor={moving.at ?? undefined}
          onChoose={moveTo}
          onClose={() => setMoving(null)}
        />
      )}
      {move.modal}
      {deleting && (
        <DeleteChatModal
          title={deleting.title}
          onClose={() => setDeleting(null)}
          onDelete={async () => {
            await deleteChat(deleting.id)
            if (deleting.id === active) onSelect('new')
          }}
        />
      )}
    </aside>
  )
}
