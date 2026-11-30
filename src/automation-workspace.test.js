import assert from 'node:assert/strict'
import test from 'node:test'
import { activityRows } from './automation-review.js'
import { nextScheduledRule } from './next-run.js'
import { ruleCannotRun } from './rule-run.js'

test('the schedule summary picks the earliest runnable rule without changing list order', () => {
  const now = 1_800_000_000_000
  const rule = (id, offset, extra) => ({
    id, name: id, enabled: true, trigger: { kind: 'schedule', once_at: now + offset }, ...extra,
  })
  const rules = [
    rule('later', 120_000),
    rule('offline', 0, { machine: 'desk' }),
    rule('paused', 0, { enabled: false }),
    rule('running', 0, { runs: [{ status: 'running' }] }),
    rule('webhook', 0, { trigger: { kind: 'webhook' } }),
    rule('next', 60_000),
  ]
  const machines = [{ machine: { id: 'desk', status: 'offline' } }]
  const canRun = (candidate) => ruleCannotRun(candidate, machines) === null
  assert.deepEqual(nextScheduledRule(rules, canRun, now), { rule: rules[5], at: now + 60_000 })
  assert.equal(rules[0].id, 'later')
  assert.equal(nextScheduledRule(rules.slice(1, 5), canRun, now), null)
})

test('running entries appear in All runs only and reviewed entries stay in the log', () => {
  const rules = [{ name: 'Digest', runs: [
    { id: 'working', status: 'running', started_at: 30 },
    { id: 'failed', status: 'failed', started_at: 20, finished_at: 25 },
    { id: 'done', status: 'completed', started_at: 1, finished_at: 10 },
  ] }]
  const reviewed = new Set(['done'])
  const ids = (showAll) => activityRows(rules, reviewed, showAll).map(({ run }) => run.id)
  assert.deepEqual(ids(false), ['failed'])
  assert.deepEqual(ids(true), ['working', 'failed', 'done'])
})
