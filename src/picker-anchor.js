// Button menus use the trigger's live bounds. Pointer-driven menus without
// a trigger (for example, a right-click on a row) use their supplied point.

// A screen point a mouse actually produced. 0,0 is the signature of a
// synthesized click: no control sits at the very corner of the window under a
// real cursor, so the pair is safe to read as "no point".
export function isRealPoint(anchor) {
  if (!anchor) return false
  const { left, top } = anchor
  return Number.isFinite(left) && Number.isFinite(top) && (left !== 0 || top !== 0)
}

export function spotBelow(rect) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null
  return { left: Math.round(rect.left), top: Math.round(rect.bottom + 6) }
}

// The anchor a picker should use: the pointer when there was one, the trigger's
// own place when there was not, and the window's corner only when neither is
// known (a menu opened from code, with nothing focused to hang off).
export function resolvePickerSpot(anchor, triggerRect) {
  if (isRealPoint(anchor)) return anchor
  return spotBelow(triggerRect) ?? { left: 8, top: 8 }
}

// Measure the untransformed box and start from its anchor every time. Reading
// the animated rect back as the next position makes a menu drift on rerenders.
// Above menus keep their CSS translation, so top remains its transform origin.
export function fitPicker(spot, size, viewport, place = 'below') {
  const maxHeight = Math.max(0, viewport.height - 16)
  const height = Math.min(size.height, maxHeight)
  const offset = place === 'above' ? height + 8 : 0
  const minTop = (viewport.offsetTop ?? 0) + 8
  const maxTop = minTop + maxHeight - height
  return {
    left: Math.max(8, Math.min(spot.left, viewport.width - size.width - 8)),
    top: Math.max(minTop, Math.min(spot.top - offset, maxTop)) + offset,
    maxHeight,
  }
}

// Keep the gap even when neither side can fit the whole menu; the list
// scrolls in the available space rather than sliding over its own trigger.
export function fitTriggerPicker(trigger, size, viewport, { prefer = 'below', align = 'left' } = {}) {
  if (!(trigger?.width > 0 && trigger?.height > 0)) return null
  const gap = 4
  const viewTop = viewport.offsetTop ?? 0
  const viewLeft = viewport.offsetLeft ?? 0
  const viewBottom = viewTop + viewport.height - 8
  const above = Math.min(trigger.top - gap, viewBottom)
  const below = Math.max(trigger.bottom + gap, viewTop + 8)
  const room = { above: above - viewTop - 8, below: viewBottom - below }
  const other = prefer === 'above' ? 'below' : 'above'
  const place = room[prefer] >= size.height || (room[other] < size.height && room[prefer] >= room[other]) ? prefer : other
  const maxHeight = Math.max(0, room[place])
  const alignOffset = align === 'center' ? (trigger.width - size.width) / 2 : align === 'right' ? trigger.width - size.width : 0
  const left = Math.max(viewLeft + 8, Math.min(trigger.left + alignOffset, viewLeft + viewport.width - size.width - 8))
  const visualTop = place === 'above' ? above - Math.min(size.height, maxHeight) : below
  // PickerMenu and Effort keep the existing above-menu CSS translation.
  return { left, top: place === 'above' ? above + 8 : below, visualTop, place, maxHeight }
}

// In compact composers a keyboard shortcut or a second-level action can
// have a hidden chip; use the visible Model or Chat options control instead.
export function composerPickerTrigger(box, kind) {
  const chip = box?.querySelector(`[data-picker="${kind}"]`)
  if (chip?.getClientRects().length && !chip.disabled) return chip
  const compact = box?.querySelector(kind === 'model' ? '.nc-compact-model' : '.nc-compact-options')
  return compact?.getClientRects().length && !compact.disabled ? compact : null
}
