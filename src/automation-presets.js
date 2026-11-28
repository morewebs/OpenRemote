const presets = [
  {
    id: 'dependency-review',
    name: 'Dependency review',
    description: 'Surface outdated dependencies and the smallest useful upgrade.',
    priority: 'essential',
    trigger: { kind: 'schedule', time: '09:00' },
    task: 'Review the dependency manifests and lockfiles for this project. Report dependencies that need attention, why they matter, and the smallest practical upgrade. Do not change files or install anything.',
  },
  {
    id: 'test-health',
    name: 'Test health',
    description: 'Summarize failing or flaky tests from existing local results.',
    priority: 'essential',
    trigger: { kind: 'schedule', time: '10:00' },
    task: 'Read the latest available test reports in this workspace. Summarize failures and possible flakes with test names and report paths. If no reports are available, say so. Do not change files or run new commands.',
  },
  {
    id: 'project-digest',
    name: 'Project digest',
    description: 'Get a short handoff from recent local commits and working changes.',
    priority: 'recommended',
    trigger: { kind: 'schedule', every_minutes: 1440 },
    task: 'Summarize recent local commits and outstanding changes in this workspace. Group changes by topic and flag anything still needing review. Do not modify files, make commits, or publish anything.',
  },
]

const titlePatterns = {
  'dependency-review': /\b(?:dependenc(?:y|ies)|lockfiles?|outdated packages?)\b/i,
  'test-health': /\b(?:tests?|test reports?|flaky)\b/i,
  'project-digest': /\b(?:handoff|changelog|release notes?|weekly digest)\b/i,
}

export function automationPresets() {
  return presets.map((preset) => ({ ...preset, trigger: { ...preset.trigger } }))
}

export function presetDraft(preset) {
  return {
    name: preset.name,
    task: preset.task,
    trigger: { ...preset.trigger },
    priority: preset.priority,
    pause_on_failures: true,
  }
}

// A suggestion is a local title pattern, not a transcript analysis or a
// model call. Require repeated work in the same registered folder.
export function suggestPresets({ sessions = [], projects = [], rules = [] }) {
  const folders = new Set(projects.flatMap((project) => project.folders ?? []))
  const counts = new Map()
  const recent = sessions
    .filter((session) => session.executor == null && folders.has(session.workspace) && typeof session.title === 'string')
    .sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0))
    .slice(0, 100)
  for (const { workspace, title } of recent) {
    for (const preset of presets) {
      if (!titlePatterns[preset.id].test(title)) continue
      const key = JSON.stringify([workspace, preset.id])
      const previous = counts.get(key)
      counts.set(key, { key, workspace, preset, count: (previous?.count ?? 0) + 1 })
    }
  }
  return [...counts.values()]
    .filter(({ workspace, preset, count }) => count >= 2 && !rules.some(
      (rule) => rule.workspace === workspace && (rule.name === preset.name || rule.task === preset.task),
    ))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((suggestion) => ({ ...suggestion, preset: { ...suggestion.preset, trigger: { ...suggestion.preset.trigger } } }))
}
