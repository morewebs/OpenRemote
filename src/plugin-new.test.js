import assert from 'node:assert/strict'
import test from 'node:test'
import { newPluginEntries, visibleNewPlugins, readNewPluginPrefs, saveNewPluginPrefs } from './plugin-new.js'

const worktrunk = { id: 'worktrunk@openremote', marketplace: 'openremote', tags: ['worktree', 'new'] }
const ordinary = { id: 'dictation@openremote', marketplace: 'openremote', tags: ['dictation'] }
const other = { id: 'worktrunk@third-party', marketplace: 'third-party', tags: ['new'] }
const catalog = [ordinary, other, worktrunk]

test('only explicitly featured official plugins are shown by default', () => {
  assert.deepEqual(newPluginEntries(catalog), [worktrunk])
  assert.deepEqual(visibleNewPlugins(newPluginEntries(catalog), readNewPluginPrefs()), [worktrunk])
  assert.deepEqual(newPluginEntries([ordinary, other]), [])
})

test('hiding an entry or the section never changes the regular catalog', () => {
  const featured = newPluginEntries(catalog)
  assert.deepEqual(visibleNewPlugins(featured, { hidden: false, dismissed: [worktrunk.id] }), [])
  assert.deepEqual(visibleNewPlugins(featured, { hidden: true, dismissed: [] }), [])
  assert.deepEqual(visibleNewPlugins(featured, { hidden: false, dismissed: [] }), [worktrunk])
  assert.deepEqual(catalog, [ordinary, other, worktrunk])
})

test('preferences round-trip, and malformed or unavailable storage is safe', () => {
  let value
  const storage = { getItem: () => value, setItem: (_key, next) => { value = next } }
  const prefs = { hidden: true, dismissed: [worktrunk.id] }
  saveNewPluginPrefs(prefs, storage)
  assert.deepEqual(readNewPluginPrefs(storage), prefs)
  value = '{"hidden":"true","dismissed":[12,null,"worktrunk@openremote","worktrunk@openremote"]}'
  assert.deepEqual(readNewPluginPrefs(storage), { hidden: false, dismissed: [worktrunk.id] })
  value = 'not JSON'
  assert.deepEqual(readNewPluginPrefs(storage), { hidden: false, dismissed: [] })
  const blocked = { getItem() { throw Error('denied') }, setItem() { throw Error('denied') } }
  assert.deepEqual(readNewPluginPrefs(blocked), { hidden: false, dismissed: [] })
  assert.doesNotThrow(() => saveNewPluginPrefs(prefs, blocked))
})
