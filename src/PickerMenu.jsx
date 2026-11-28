import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ClockCounterClockwise, MagnifyingGlass, X, ArrowLeft } from '@phosphor-icons/react'
import { isMobile } from './platform.js'
import { useBack } from './use-back.js'
import { fitPicker, fitTriggerPicker, isRealPoint, resolvePickerSpot } from './picker-anchor.js'
import './pickermenu.css'
import { useDialog } from './dialog-focus.js'

/**
 * The cozy dropdown engine shared by the model / harness / device pickers.
 * Opens next to its trigger, searches, groups (optional), keyboard-navigates,
 * clamps to the viewport, scrolls internally.
 *
 * A row may carry the catalog's own two extra facts, both rendered as the
 * harness sent them: `detail`, a muted second line under the name (a model's
 * cost tier), and `note`, the row's hover sentence.
 */
export default function PickerMenu({
  label,
  searchPlaceholder,
  items,
  groups, // [{ label, items }] or null for a flat list
  selectedId,
  onChoose,
  onClose,
  anchor, // { left, top }, for point menus without a button
  opener, // explicit trigger for shortcuts and menus opened from another menu
  portal = false, // escape the phone sheet, except when a dialog owns the menu
  renderIcon,
  renderTrailing,
  renderSubline, // a muted second line inside the item (efforts, paths)
  wide, // room for sublines without cramped trailing text
  footer, // a pinned action row under the list; renders in the empty state too
  note, // one line under the search field, for a list the caller knows is stale
  hideSearch = false,
  leaving = false,
  place = 'below',
  align = 'left',
  presentation = 'picker',
  onBack = null,
}) {
  const actions = presentation === 'actions'
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [side, setSide] = useState(place)
  const panelRef = useRef(null)
  const ref = panelRef
  const searchRef = useRef(null)
  // The element that opened this menu, kept for two uses: its rect places a menu opened
  // from the keyboard, and it takes the keyboard back when the menu closes. Both are
  // knowable only during the first render, while the trigger still holds focus, which
  // is why the ref is filled from the state initialiser rather than an effect.
  const triggerRef = useRef(null)
  const openerRef = useRef(null)
  // Capture the opener before focus moves into the menu, but measure it live
  // so resizing and scrolling do not separate the menu from its button.
  const [spot] = useState(() => {
    const active = typeof document === 'undefined' ? null : document.activeElement
    triggerRef.current = active && active !== document.body ? active : null
    const button = active?.closest?.('[aria-haspopup="listbox"], [data-picker]')
    const rect = button?.getBoundingClientRect()
    const opensHere = rect && (!isRealPoint(anchor) || button.getAttribute('aria-expanded') === 'true' ||
      (anchor.left >= rect.left && anchor.left <= rect.right && anchor.top >= rect.top && anchor.top <= rect.bottom))
    openerRef.current = opener ?? (opensHere ? button : null)
    return resolvePickerSpot(anchor, triggerRef.current?.getBoundingClientRect?.() ?? null)
  })

  const filtered = (() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    // A caller's row can carry its label under another field, or none yet
    // while the list loads: a nameless row is an empty match, never a throw
    // on the first keystroke.
    return items.filter((i) => String(i.name ?? '').toLowerCase().includes(q))
  })()

  useBack(true, onClose)
  useDialog(panelRef, onClose, { open: actions && isMobile, esc: false })

  useEffect(() => {
    // On a phone the keyboard would cover the list it's searching; the
    // search field is a tap away.
    if (!hideSearch && !isMobile) searchRef.current?.focus()
    else ref.current?.focus()
    // The trigger is what held focus when this menu opened (see the comment above):
    // without this, closing the menu left focus on the document body, so a person who
    // chose with Enter had lost their place in the page.
    const returnTo = triggerRef.current ?? openerRef.current
    const close = (e) => {
      if (ref.current && ref.current.contains(e.target)) return
      // The chip that opened this menu handles a second press itself. Closing
      // here would run first, and the click would open the menu again.
      if (openerRef.current?.contains(e.target) || e.target.closest?.('[data-picker]')) return
      // In the capture phase, because React delegates its handlers at the root: a
      // dialog's backdrop close ran before a bubble-phase window listener in the same
      // press, so clicking the backdrop to dismiss this menu also closed the dialog
      // that hosted it. The menu takes the press and stops it here.
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('mousedown', close, true)
    return () => {
      window.removeEventListener('mousedown', close, true)
      if (returnTo?.isConnected) returnTo.focus?.({ preventScroll: true })
    }
  }, [onClose])

  useEffect(() => {
    setCursor(Math.max(0, filtered.findIndex((i) => i.id === selectedId)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  useLayoutEffect(() => {
    if (!ref.current) return undefined
    const el = ref.current
    const keepInView = () => {
      if (!el.isConnected) return
      const visual = window.visualViewport
      const viewport = {
        width: visual?.width ?? window.innerWidth,
        height: visual?.height ?? window.innerHeight,
        offsetTop: visual?.offsetTop ?? 0,
        offsetLeft: visual?.offsetLeft ?? 0,
      }
      const heightLimit = Math.max(0, Math.min(actions ? 620 : 380, viewport.height - 16))
      el.style.maxHeight = `${heightLimit}px`
      if (actions && isMobile) {
        el.style.left = '0px'
        el.style.top = `${viewport.offsetTop + viewport.height - el.getBoundingClientRect().height}px`
        return
      }
      el.style.maxWidth = `${Math.max(0, viewport.width - 16)}px`
      const size = el.getBoundingClientRect()
      const anchored = fitTriggerPicker(openerRef.current?.getBoundingClientRect(), size, viewport, { prefer: place, align })
      const position = anchored ?? fitPicker(spot, size, viewport, place)
      if (anchored) el.style.maxHeight = `${Math.min(heightLimit, anchored.maxHeight)}px`
      el.style.left = `${position.left}px`
      el.style.top = `${position.top}px`
      setSide(anchored?.place ?? place)
    }
    keepInView()
    // Fonts and async rows can change the height after the first layout.
    const observer = new ResizeObserver(keepInView)
    observer.observe(el)
    const trigger = openerRef.current
    if (trigger) observer.observe(trigger)
    const onScroll = (event) => {
      if (!el.contains(event.target)) keepInView()
    }
    if (trigger) document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', keepInView)
    window.visualViewport?.addEventListener('resize', keepInView)
    window.visualViewport?.addEventListener('scroll', keepInView)
    return () => {
      observer.disconnect()
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', keepInView)
      window.visualViewport?.removeEventListener('resize', keepInView)
      window.visualViewport?.removeEventListener('scroll', keepInView)
    }
  })

  useEffect(() => {
    ref.current?.querySelector('.nc-item.cursor')?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  // Keys are handled at the menu root, not on the search input: Tab can
  // move focus to the footer row, and Escape / arrows / Enter keep
  // working from wherever focus sits inside the menu. Enter on a
  // focused footer button is its own native click - the item Enter
  // here only fires when the input still holds focus.
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      if (onBack) onBack()
      else onClose()
      return
    }
    if (!hideSearch && e.target !== searchRef.current) return
    if (actions && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const rows = [...ref.current.querySelectorAll('.nc-item')]
      const at = rows.indexOf(document.activeElement)
      const step = e.key === 'ArrowDown' ? 1 : -1
      let next = at < 0 ? (step > 0 ? 0 : rows.length - 1) : at
      for (let n = 0; n < rows.length; n++) {
        if (at >= 0 || n > 0) next = (next + step + rows.length) % rows.length
        if (!rows[next].disabled) break
      }
      setCursor(next)
      rows[next]?.focus()
      return
    }
    if (actions && e.target.tagName === 'BUTTON' && e.key === 'Enter') return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => Math.min(filtered.length - 1, c + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => Math.max(0, c - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = filtered[cursor]
      if (item && !item.disabled) onChoose(item.id)
    }
  }

  const grouped = groups
    ? (() => {
        const byLabel = new Map()
        for (const item of filtered) {
          const g = item.group ?? ''
          if (!byLabel.has(g)) byLabel.set(g, [])
          byLabel.get(g).push(item)
        }
        return [...byLabel.entries()].map(([label, items]) => ({ label, items }))
      })()
    : [{ label: null, items: filtered }]

  let flatIndex = -1

  // The empty state reads differently by cause: a search that found
  // nothing names the query; a list with nothing in it yet says so
  // plainly ("no harnesses yet" is the moment the footer row carries
  // the action). A label ending in a consonant and a y takes "ies".
  const plural = (word) => {
    const lower = word.toLowerCase()
    if (lower.endsWith('s')) return `${lower}es`
    if (/[^aeiou]y$/.test(lower)) return `${lower.slice(0, -1)}ies`
    return `${lower}s`
  }
  const emptyLine = query.trim()
    ? `No ${plural(label)} match "${query}"`
    : `No ${plural(label)} yet`

  const menu = (
    <div
      ref={panelRef}
      className={`nc-menu${isMobile ? ' is-phone' : ''}${wide ? ' nc-menu--wide' : ''}${leaving ? ' is-out' : ''}${side === 'above' ? ' is-above' : ''}${actions ? ' ca-add-menu' : ''}`}
      role={actions ? (isMobile ? 'dialog' : 'menu') : 'listbox'}
      aria-modal={actions && isMobile ? true : undefined}
      tabIndex={-1}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {actions && (isMobile || onBack) && <div className="ca-add-heading">
        {onBack ? <button type="button" onClick={onBack} aria-label="Back to Add to chat"><ArrowLeft size={20} /></button> : <span className="ca-add-heading-space" />}
        <span>{label}</span>
        <button type="button" onClick={onClose} aria-label="Close Add to chat"><X size={20} /></button>
      </div>}
      {!hideSearch && <label className="nc-search">
        <MagnifyingGlass size={13} />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(0)
          }}
          placeholder={searchPlaceholder}
          spellCheck={false}
        />
      </label>}
      {note && <p className="nc-note">{note}</p>}
      <div className="nc-items" role={actions && isMobile ? 'menu' : undefined} aria-label={actions && isMobile ? label : undefined}>
        {grouped.map((group) => (
          <div key={group.label ?? 'all'} className={`nc-group${actions && group.items.every(i => i.tile) ? ' ca-add-tiles' : ''}`}>
            {group.label && !actions && (
              <div className="nc-group-label">
                {group.label === 'Installed' && <ClockCounterClockwise size={10} />}
                {group.label}
              </div>
            )}
            {group.items.map((item) => {
              flatIndex++
              const i = flatIndex
              return (
                <button
                  key={item.id}
                  className={`nc-item${item.detail ? ' has-detail' : ''}${
                    item.id === selectedId ? ' selected' : ''
                  }${i === cursor ? ' cursor' : ''}`}
                  role={actions ? 'menuitem' : 'option'}
                  aria-selected={actions ? undefined : item.id === selectedId}
                  disabled={item.disabled || undefined}
                  title={item.note || undefined}
                  onClick={() => onChoose(item.id)}
                  onMouseEnter={() => setCursor(i)}
                >
                  <span className="nc-item-main">
                    {renderIcon?.(item)}
                    {/* an item marked veiled carries the user's own name for a thing
                        (a project, a machine): privacy mode blurs it */}
                    <span className={item.veiled ? 'nc-item-name pv' : 'nc-item-name'}>{item.name}</span>
                    {/* the catalog's second fact about the row (a model's cost
                        tier): ordered after the marks so it takes the full
                        width under them, see nc-item-detail */}
                    {item.detail && <span className="nc-item-detail">{item.detail}</span>}
                    {renderTrailing?.(item)}
                    {item.id === selectedId && <Check size={13} className="nc-check" />}
                  </span>
                  {renderSubline?.(item)}
                </button>
              )
            })}
          </div>
        ))}
        {filtered.length === 0 && <div className="nc-empty">{emptyLine}</div>}
      </div>
      {footer && <div className="nc-footer">{footer}</div>}
    </div>
  )
  // The phone sheet moves over its sidebar. Its popups must escape that
  // stacking context; desktop menus stay inside their dialog's focus scope.
  const content = actions && isMobile ? <><div className="ca-add-backdrop" onMouseDown={onClose} aria-hidden="true" />{menu}</> : menu
  // Pane containment keeps content responsive, but also contains fixed-position
  // descendants. Pane pickers escape it so their viewport anchors stay correct.
  return portal || triggerRef.current?.closest?.('.split-body') ? createPortal(content, document.body) : content
}
