export const REVIEW_KEY = 'openremote-reviewed-automation-runs'

function collectRuns(rules, include) {
  return (rules ?? [])
    .flatMap((rule) => (rule.runs ?? [])
      .filter(include)
      .map((run) => ({ ruleName: rule.name, run })))
    .sort((a, b) => (b.run.finished_at ?? b.run.started_at) - (a.run.finished_at ?? a.run.started_at))
}

export function reviewRows(rules, reviewed, showAll = false) {
  return collectRuns(rules, (run) => run.status !== 'running' && (showAll || !reviewed.has(run.id)))
}

export function activityRows(rules, reviewed, showAll) {
  return showAll ? collectRuns(rules, () => true) : reviewRows(rules, reviewed)
}

export function readReviewedRuns(storage) {
  try {
    const list = JSON.parse((storage ?? globalThis.localStorage)?.getItem(REVIEW_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

export function writeReviewedRuns(reviewed, storage) {
  try {
    const target = storage ?? globalThis.localStorage
    if (!target) return false
    target.setItem(REVIEW_KEY, JSON.stringify([...reviewed]))
    return true
  } catch {
    return false
  }
}
