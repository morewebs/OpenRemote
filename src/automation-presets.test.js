import assert from 'node:assert/strict'
import test from 'node:test'
import { automationPresets, presetDraft, suggestPresets } from './automation-presets.js'
import { nextRunAt } from './next-run.js'

test('a preset supplies an editable draft without choosing execution or granting permissions', () => {
  const template = automationPresets().find(({ id }) => id === 'test-health')
  const draft = presetDraft(template)
  assert.deepEqual(draft.trigger, { kind: 'schedule', time: '10:00' })
  assert.equal(draft.priority, 'essential')
  assert.equal(draft.pause_on_failures, true)
  for (const key of ['id', 'harness', 'machine', 'workspace', 'permission_mode']) {
    assert.equal(draft[key], undefined)
  }
  draft.trigger.time = '12:00'
  assert.equal(template.trigger.time, '10:00')
})

test('a one-time schedule uses its stored timestamp and waits for active runs', () => {
  const at = Date.UTC(2026, 10, 29, 10)
  const rule = { trigger: { kind: 'schedule', once_at: at }, enabled: true }
  assert.equal(nextRunAt(rule, at - 1000), at)
  assert.equal(nextRunAt({ ...rule, enabled: false }, at), null)
  assert.equal(nextRunAt({ ...rule, runs: [{ status: 'running' }] }, at), null)
})

test('suggestions require repeated local chat titles in one registered folder', () => {
  const projects = [{ folders: ['/work/app', '/work/other'] }]
  const sessions = [
    { id: 'one', workspace: '/work/app', title: 'Investigate flaky tests' },
    { id: 'two', workspace: '/work/app', title: 'Read test failures' },
    { id: 'three', workspace: '/work/other', title: 'Update dependencies' },
    { id: 'four', workspace: '/work/other', title: 'Check lockfile', executor: 'another-device' },
    { id: 'five', workspace: '/unregistered', title: 'Review tests' },
  ]
  const suggestions = suggestPresets({ sessions, projects })
  assert.deepEqual(suggestions.map(({ preset, workspace, count }) => [preset.id, workspace, count]), [
    ['test-health', '/work/app', 2],
  ])
  const draft = { ...presetDraft(suggestions[0].preset), workspace: '/work/app' }
  assert.deepEqual(suggestPresets({ sessions, projects, rules: [draft] }), [])
})
