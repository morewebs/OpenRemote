import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

const START = 10
const COMMIT = 48

function clearDrag(drag) {
  drag.frame.classList.remove('drawer-dragging')
  drag.sheet.style.removeProperty('--drawer-transform')
}

// The sheet follows one finger. While it moves, the sidebar is painted
// underneath it but can't take the gesture or an accidental tap.
export function useMobileDrawer(enabled, open, setOpen) {
  const active = useRef(null)
  useLayoutEffect(() => () => {
    if (active.current) clearDrag(active.current)
    active.current = null
  }, [enabled, open])

  if (!enabled) return undefined

  const finish = (event, cancelled = false) => {
    const drag = active.current
    if (!drag || drag.id !== event.pointerId) return
    active.current = null
    if (!drag.claimed) return
    if (!cancelled) {
      const dx = event.clientX - drag.x
      const next = open ? dx > -COMMIT : dx > COMMIT
      // Commit the resting position before removing the live transform,
      // so CSS eases straight to it, not back to the previous side first.
      if (next !== open) flushSync(() => setOpen(next))
    }
    clearDrag(drag)
  }

  return {
    onPointerDown(event) {
      const frame = event.currentTarget
      if (active.current || !event.isPrimary || event.pointerType === 'mouse' || event.button !== 0 ||
        !frame.contains(event.target) || event.target.closest?.(
          'input, textarea, select, [contenteditable], [role="dialog"], [role="listbox"], [role="menu"]',
        )) return
      const sheet = frame.querySelector('.app-sheet')
      const sidebar = frame.querySelector('.sidebar')
      const width = sidebar?.offsetWidth
      if (!width || (!sheet.contains(event.target) && !(open && sidebar.contains(event.target)))) return
      const origin = sheet.getBoundingClientRect().left - frame.getBoundingClientRect().left
      active.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin, width, frame, sheet, claimed: false }
    },
    onPointerMove(event) {
      const drag = active.current
      if (!drag || drag.id !== event.pointerId) return
      const dx = event.clientX - drag.x
      const dy = event.clientY - drag.y
      if (!drag.claimed) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= START) return
        if (Math.abs(dy) >= Math.abs(dx) || (open ? dx >= 0 : dx <= 0)) {
          active.current = null
          return
        }
        drag.claimed = true
        // Capture before the drawer layer moves under the sheet. The release
        // must not click the row, toggle or backdrop where the drag began.
        drag.frame.setPointerCapture(event.pointerId)
        drag.frame.classList.add('drawer-dragging')
      }
      const offset = Math.max(0, Math.min(drag.width, drag.origin + dx))
      drag.sheet.style.setProperty('--drawer-transform', `translate3d(${offset}px, 0, 0)`)
    },
    onPointerUp: event => finish(event),
    onPointerCancel: event => finish(event, true),
    onLostPointerCapture(event) {
      if (event.target === event.currentTarget) finish(event, true)
    },
  }
}
