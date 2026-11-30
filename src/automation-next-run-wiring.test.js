import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (file) => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')

test('the ledger and overview read the same next-run calculation', () => {
  const row = read('AutomationRule.jsx')
  const view = read('AutomationsView.jsx')
  assert.match(row, /const nextRun = !blocked \? nextRunLabel\(rule, now\) : null/)
  assert.match(row, /ranLabel\(rule\)/)
  assert.match(view, /nextRunLabel\(next\.rule, now\)/)
  assert.match(view, /nextScheduledRule\(rules, \(rule\) => ruleCannotRun/)
})
