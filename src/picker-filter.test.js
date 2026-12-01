import assert from 'node:assert/strict'
import test from 'node:test'
import { filterPickerItems } from './picker-filter.js'

test('empty searches preserve all rows in their original order', () => {
  const items = [{ id: 1 }, { id: 2, name: 'A project' }]
  assert.equal(filterPickerItems(items, '  '), items)
})

test('picker search is case-insensitive and safely skips missing names', () => {
  const project = { name: 'Alpha' }
  assert.deepEqual(filterPickerItems([{ id: 1 }, project], '  alPHA '), [project])
})

test('picker search can distinguish rows with the same name by their extra context', () => {
  const studio = { name: 'app', searchText: 'C:\\Studio\\app' }
  const lab = { name: 'app', searchText: 'D:\\Lab\\app' }
  assert.deepEqual(filterPickerItems([studio, lab], 'lab'), [lab])
  assert.deepEqual(filterPickerItems([studio, lab], 'app'), [studio, lab])
})
