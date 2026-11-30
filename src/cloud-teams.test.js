import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mayRemove, teamAnswer, teamChoice, teamRoles, teamsProblem } from './cloud-teams.js'

test('only the owner can grant administrator access, and nobody can remove the owner', () => {
  assert.deepEqual(teamRoles('owner'), ['member', 'viewer', 'admin'])
  assert.deepEqual(teamRoles('admin'), ['member', 'viewer'])
  assert.deepEqual(teamRoles('viewer'), [])
  const self = 'someone@example.test'
  assert.equal(mayRemove(self, 'owner', { email: self, role: 'owner' }), false)
  assert.equal(mayRemove(self, 'admin', { email: 'other@example.test', role: 'admin' }), false)
  assert.equal(mayRemove(self, 'viewer', { email: self, role: 'viewer' }), true)
})

test('an old gateway is an unavailable directory, not a directory with no memberships', () => {
  assert.throws(() => teamAnswer(null), /incomplete response/)
  assert.deepEqual(teamAnswer({ teams: [] }), [])
  assert.match(teamsProblem({ status: 404 }, true), /not available/)
})

test('the active team falls back only to a membership still present', () => {
  const teams = [{ id: 'other' }, { id: 'current' }]
  assert.equal(teamChoice(teams, 'current').id, 'current')
  assert.equal(teamChoice(teams, 'removed').id, 'other')
  assert.equal(teamChoice([], 'removed'), null)
})
