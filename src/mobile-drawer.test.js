// The phone drawer keeps the page and the sidebar as two siblings: the sheet
// (the whole page, sliding right when the drawer opens) and the sidebar,
// fixed at the left edge. On Android a tap on the sidebar was answered by the
// sheet in its composited pre-animation position, so the first press looked
// dead and the second landed. The sidebar is the thing the person is
// touching after they open the drawer, so it stands above the sheet in the
// stack while open. As soon as it closes it must go back below the
// sheet, so the returning page covers it instead of sliding underneath it.

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./sidebar.css', import.meta.url), 'utf8')
const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8')

function blockFor(selector) {
  // Anchor to the start of the line: a selector can sit inside a
  // comma-separated list under a different prefix (the reduced-motion
  // block names the same suffixes), and the first raw substring would
  // land there instead of on the rule itself.
  const positions = [',', ' {'].map((end) => css.indexOf('\n' + selector + end)).filter((at) => at >= 0)
  const at = positions.length ? Math.min(...positions) : -1
  assert.notEqual(at, -1, `${selector} has a rule`)
  const open = css.indexOf('{', at)
  const close = css.indexOf('}', open)
  return css.slice(open + 1, close)
}

function zIndexOf(rule) {
  const match = rule.match(/z-index:\s*(\d+)/)
  return match ? Number(match[1]) : null
}

test('the open mobile sidebar stands above the sheet it reveals', () => {
  const sidebar = blockFor('.app-frame.is-mobile.drawer-open .sidebar')
  const sheet = zIndexOf(blockFor('.app-frame.is-mobile .app-sheet'))
  assert.ok(
    sheet !== null && (zIndexOf(sidebar) ?? zIndexOf(blockFor('.app-frame.is-mobile .sidebar'))) > sheet,
    'the open sidebar must outrank the sheet',
  )
})

test('a closed drawer hides the sidebar from the tap and focus paths', () => {
  const sidebar = blockFor('.app-frame.is-mobile .sidebar')
  assert.match(
    sidebar,
    /visibility:\s*hidden/,
    'the sidebar is hidden until the drawer opens, not just below an opaque page',
  )
})

test('opening the drawer shows the sidebar at once', () => {
  const open = blockFor('.app-frame.is-mobile.drawer-open .sidebar')
  assert.match(open, /visibility:\s*visible/, 'the row a person taps is the sidebar itself')
})

test('a swipe reveals the sidebar beneath the moving page, without exposing its controls', () => {
  const dragging = blockFor('.app-frame.is-mobile.drawer-dragging .sidebar')
  const sheet = blockFor('.app-frame.is-mobile .app-sheet')
  assert.match(dragging, /visibility:\s*visible/)
  assert.match(dragging, /transition:\s*none/)
  assert.match(dragging, /pointer-events:\s*none/)
  const dragZ = zIndexOf(dragging)
  assert.ok(dragZ !== null && dragZ < zIndexOf(sheet), 'only the part uncovered by the page is shown')
})

test('the sidebar leaves after the sheet has slid back', () => {
  const open = blockFor('.app-frame.is-mobile.drawer-open .sidebar')
  const closed = blockFor('.app-frame.is-mobile .sidebar')
  assert.match(open, /transition:\s*visibility 0s 0s/, 'it is there the moment the drawer starts opening')
  assert.match(closed, /transition:\s*visibility 0s 0\.32s/, 'it waits until the sheet has covered it again')
  const sheet = blockFor('.app-frame.is-mobile .app-sheet')
  const closedZ = zIndexOf(closed)
  assert.ok(closedZ !== null && closedZ < zIndexOf(sheet), 'the returning sheet covers the still-visible sidebar')
})

test('a swipe can start on either the sidebar or the sheet without blocking vertical scroll', () => {
  assert.match(app, /className={`app-frame[^\n]+\n\s*{\.\.\.drawerSwipe}/)
  assert.match(blockFor('.app-frame.is-mobile .sidebar *'), /touch-action:\s*pan-y/)
})
