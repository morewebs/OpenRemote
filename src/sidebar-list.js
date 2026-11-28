// Sidebar arrangement is a device-local view preference, not chat metadata.
// A saved ID can be missing from this view (archived, waiting or on another
// device), so displaying and reordering a list never prunes those IDs.

import { heldStates } from './projects.js'

const PIN_KEY = 'openremote-pinned-chats'
const ORDER_KEY = 'openremote-chat-order'
const validIds = (value) => [...new Set((Array.isArray(value) ? value : []).filter((id) => typeof id === 'string' && id))]

// Five per project: a head, its chats and the next head within one glance; a
// sixth row is where the column starts pushing the next project out of view.
// The flat Chats list is the catch-all, so it pages at fifteen, the number the
// design used before this rule existed.
export const PROJECT_PAGE = 5
export const CHATS_PAGE = 15

/** Pins in shelf order, repaired: strings only, no duplicates. */
export function loadPins() {
  try {
    return validIds(JSON.parse(localStorage.getItem(PIN_KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function storePins(pins) {
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(validIds(pins)))
  } catch {
    /* storage unavailable: the pins last this run */
  }
}

/**
 * The list after a press on "Pin" or "Unpin": a new pin goes to the front
 * (newest first), an old one leaves, and a press with no id is the same list.
 */
export function togglePin(pins, id) {
  const list = Array.isArray(pins) ? pins : []
  if (typeof id !== 'string' || !id) return list
  return list.includes(id) ? list.filter((x) => x !== id) : [id, ...list]
}

/** The rows among `rows` that a pin names, in pin order; a pin with no row is skipped. */
export function pinnedRows(rows, pins) {
  const byId = new Map((rows ?? []).map((row) => [row.id, row]))
  return (pins ?? []).map((id) => byId.get(id)).filter(Boolean)
}

/** Waiting rows have already been taken out by the caller. */
export function splitPinnedRows(rows, pins) {
  const kept = new Set(pins)
  return { pinned: pinnedRows(rows, pins), regular: rows.filter((row) => !kept.has(row.id)) }
}

function normalizeOrders(value) {
  const entries = []
  for (const [key, ids] of Object.entries(value ?? {})) {
    if (!/^(local|cloud):(flat|project:.+)$/.test(key)) continue
    const order = validIds(ids)
    if (order.length) entries.push([key, order])
  }
  return Object.fromEntries(entries)
}

export function loadChatOrders() {
  try { return normalizeOrders(JSON.parse(localStorage.getItem(ORDER_KEY) ?? '{}')) } catch { return {} }
}

export function storeChatOrders(orders) {
  try { localStorage.setItem(ORDER_KEY, JSON.stringify(normalizeOrders(orders))) } catch { /* Keep the in-memory order. */ }
}

// Activity still orders unplaced chats, after the rows the user has arranged.
export function arrangeChatRows(rows, order) {
  if (!order?.length) return rows
  const rank = new Map(order.map((id, i) => [id, i]))
  return [...rows].sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length))
}

function placeId(ids, id, target, side, insert = false) {
  if (!id || id === target || (target != null && !['before', 'after'].includes(side))) return ids
  const at = ids.indexOf(id)
  if (at < 0 && !insert) return ids
  const next = ids.filter((other) => other !== id)
  const anchor = target == null ? 0 : next.indexOf(target)
  if (anchor < 0) return ids
  const to = anchor + Number(target != null && side === 'after')
  if (to === at) return ids
  next.splice(to, 0, id)
  return next
}

export function placePin(pins, id, target = null, side = 'before') {
  return placeId(pins, id, target, side, true)
}

export function reorderChatRows(order, rows, id, target, side) {
  const displayed = arrangeChatRows(rows, order).map((row) => row.id)
  if (!target || placeId(displayed, id, target, side) === displayed) return order
  const known = new Set(order)
  return placeId([...order, ...displayed.filter((chatId) => !known.has(chatId))], id, target, side)
}

/** Placing a row never changes its project; that is a separate drop target. */
export function chatDropIntent(source, target, searching = false) {
  if (searching || !source?.id || !target?.group || source.id === target.id) return null
  if (target.id != null && !['before', 'after'].includes(target.side)) return null
  if (target.group === 'pinned') return source.waiting ? null : 'pin'
  return source.group === target.group && target.id ? 'reorder' : null
}

/**
 * One regular list as the sidebar draws it, after splitting out pinned rows.
 * Show the first `page`, or all of them once the person asked for more
 * (`expanded`, for this session); any row `keep` names stays visible wherever
 * it sits. `next` is how many rows are left
 * out, so the "Show N more" line never names a number the press will not show,
 * and `hidden` are those rows, for the line's hint (`moreHint`).
 */
export function planList(items, { page = PROJECT_PAGE, expanded = false, keep = () => false } = {}) {
  const list = items ?? []
  const limit = expanded ? list.length : Math.max(0, page)
  const shown = list.filter((row, i) => i < limit || keep(row))
  const shownIds = new Set(shown.map((row) => row.id))
  const hidden = list.filter((row) => !shownIds.has(row.id))
  return { shown, hidden, next: hidden.length }
}

/**
 * What the rows a "Show N more" line leaves out are up to, as the parts the
 * line draws after its count - `{ kind: 'failed' | 'running', text }` - or
 * null when none of them failed or runs. A long list never hides a failure
 * behind its page (ported from br-sidebar b941184's dot on the line, in the
 * words a folded project's head uses). Waiting chats are never paged away:
 * they sit in the group above.
 */
export function moreHint(rows) {
  const { failed, running } = heldStates(rows)
  const parts = []
  if (failed > 0) parts.push({ kind: 'failed', text: `${failed} failed` })
  if (running > 0) parts.push({ kind: 'running', text: `${running} running` })
  return parts.length ? parts : null
}
