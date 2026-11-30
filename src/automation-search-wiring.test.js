import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const source = (file) => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
const view = source('AutomationsView.jsx')

test('search feeds one ordered ledger and uses the same App labels as its rows', () => {
  assert.equal((view.match(/aria-label="Search rules"/g) ?? []).length, 1)
  assert.match(view, /searchRules\(rules, query, harnesses\)/)
  assert.match(view, /shown\.map\(\(rule\) => \(\s*<AutomationRule/)
  assert.match(view, /ruleCountLine\(shown\.length, rules\.length\)/)
})

test('Escape clears search before leaving the field', () => {
  assert.match(view, /if \(e\.key !== 'Escape'\) return/)
  assert.match(view, /if \(query\) setQuery\(''\)/)
  assert.match(view, /else e\.currentTarget\.blur\(\)/)
  assert.match(view, /aria-label="Clear search"/)
})

test('loading, read failure, empty rules, and no matches are separate', () => {
  assert.match(view, /const loading = !automationsAnswered && !automationsError/)
  assert.match(view, /loading \? <LoadingIndicator/)
  assert.match(view, /Could not load rules\. OpenRemote will retry\./)
  assert.match(view, /rules\.length === 0 \? \(\s*<div className="am-empty">/)
  assert.match(view, /ruleEmptyLine\(query\)/)
})

test('machine availability stays visible without gating the rule list', () => {
  assert.match(view, /const machineRow = machineNotice\(\{/)
  assert.match(view, /answered: machinesAnswered,/)
  assert.match(view, /signedIn: signedIn\(cloud\),/)
  assert.match(view, /kb\.run\(machineRow\.action === 'account' \? 'view-account' : 'view-machines'\)/)
  assert.match(view, /\{machineRow && \([\s\S]*?<\/div>\s*\)\}\s*\{rules\.length === 0/)
})

test('the creation chooser only drafts; a save goes through the shared editor', () => {
  const starter = source('AutomationStarter.jsx')
  assert.match(view, /<AutomationStarter[\s\S]*onDraft=\{\(draft\) => \{\s*setStarting\(false\)\s*setEditing\(draft\)/)
  assert.match(view, /<AutomationForm[^>]*rule=\{editing\}/)
  assert.doesNotMatch(starter, /saveAutomation|runAutomation/)
  assert.match(starter, /CONNECTOR_KINDS\.includes\(draft\.trigger\.kind\)/)
  assert.match(source('AutomationForm.jsx'), /'Save rule' : 'Create rule'/)
})
