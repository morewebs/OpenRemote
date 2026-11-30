export function teamRoles(role) {
  if (role === 'owner') return ['member', 'viewer', 'admin']
  if (role === 'admin') return ['member', 'viewer']
  return []
}

export function mayRemove(self, actor, row) {
  return row.role !== 'owner' &&
    (row.email.toLowerCase() === self?.toLowerCase() || teamRoles(actor).includes(row.role))
}

export function teamChoice(teams, requested) {
  return teams.find((team) => team.id === requested) ?? teams[0] ?? null
}

export function teamAnswer(payload) {
  if (!Array.isArray(payload?.teams) || payload.teams.some((team) =>
    !team || typeof team.name !== 'string' || typeof team.id !== 'string')) {
    throw new Error('The team directory returned an incomplete response.')
  }
  return payload.teams
}

export function teamsProblem(error, listing = false) {
  if (error?.status === 404 && listing) return 'Teams is not available on this Cloud server yet.'
  return error?.message || 'Could not reach OpenRemote Teams. Try again.'
}
