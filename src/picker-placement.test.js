import assert from 'node:assert/strict'
import test from 'node:test'
import * as placement from './picker-anchor.js'

test('a menu above the mobile composer leaves an eight pixel gap', () => {
  const result = placement.fitPicker({ left: 16, top: 700 }, { width: 340, height: 300 }, { width: 412, height: 844 }, 'above')
  assert.deepEqual(result, { left: 16, top: 700, maxHeight: 828 })
  assert.equal(result.top - 300 - 8, 392)
})

test('menus clamp both edges on a narrow or keyboard-reduced viewport', () => {
  for (const spot of [{left:-40,top:-10},{left:400,top:800}]) {
    for (const place of ['above','below']) {
      const size = { width: 300, height: 250 }
      const viewport = {width:320,height:300,offsetTop:40}
      const result = placement.fitPicker(spot,size,viewport,place)
      const visualTop = result.top - (place === 'above' ? size.height + 8 : 0)
      assert.ok(result.left >= 8 && result.left + size.width <= 312)
      assert.ok(visualTop >= 48 && visualTop + size.height <= 332)
    }
  }
})

test('placement always starts from the anchor, so rerenders cannot move the menu', () => {
  const spot = {left:16,top:720}
  const size = {width:340,height:280}
  const viewport = {width:412,height:844}
  const first = placement.fitPicker(spot,size,viewport,'below')
  assert.equal(first.top,556)
  for(let i=0;i<10;i++) assert.deepEqual(placement.fitPicker(spot,size,viewport,'below'),first)
})

test('a centered picker clears its chip by four pixels, not the whole composer', () => {
  const anchor = { left: 970, top: 562, bottom: 585, width: 40, height: 23 }
  const size = { width: 264, height: 95 }
  const viewport = { width: 1920, height: 1032 }
  const result = placement.fitTriggerPicker(anchor, size, viewport, { prefer: 'above', align: 'center' })
  assert.equal(result.place, 'above')
  assert.equal(result.left + size.width / 2, anchor.left + anchor.width / 2)
  assert.equal(result.visualTop + size.height, anchor.top - 4)
})

test('a picker flips below when there is no room above and clamps at the right edge', () => {
  const result = placement.fitTriggerPicker(
    { left: 360, top: 125, bottom: 149, width: 40, height: 24 },
    { width: 264, height: 95 },
    { width: 420, height: 320, offsetTop: 48 },
    { prefer: 'above' },
  )
  assert.equal(result.place, 'below')
  assert.equal(result.left, 148)
  assert.equal(result.visualTop, 153)
})

test('an oversized picker scrolls rather than overlapping the trigger', () => {
  const result = placement.fitTriggerPicker(
    { left: 48, top: 185, bottom: 209, width: 90, height: 24 },
    { width: 264, height: 250 },
    { width: 390, height: 300, offsetTop: 20 },
  )
  assert.equal(result.place, 'above')
  assert.equal(result.left, 48)
  assert.equal(result.visualTop, 28)
  assert.equal(result.maxHeight, 153)
  assert.equal(result.visualTop + result.maxHeight, 181)
})

test('scrolling a trigger out of view keeps its picker inside the viewport', () => {
  const result = placement.fitTriggerPicker(
    { left: 48, top: 1000, bottom: 1024, width: 90, height: 24 },
    { width: 264, height: 100 },
    { width: 390, height: 320 },
  )
  assert.equal(result.place, 'above')
  assert.equal(result.visualTop, 212)
})
