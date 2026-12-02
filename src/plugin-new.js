const KEY = 'openremote-new-plugins'
const DEFAULT = { hidden: false, dismissed: [] }

export function newPluginEntries(entries) {
  return entries.filter((entry) => entry.marketplace === 'openremote' && entry.tags?.includes('new'))
}

export function visibleNewPlugins(entries, { hidden, dismissed }) {
  if (hidden) return []
  const excluded = new Set(dismissed)
  return entries.filter((entry) => !excluded.has(entry.id))
}

export function readNewPluginPrefs(storage) {
  try {
    const prefs = JSON.parse((storage ?? globalThis.localStorage).getItem(KEY))
    return {
      hidden: prefs?.hidden === true,
      dismissed: Array.isArray(prefs?.dismissed)
        ? [...new Set(prefs.dismissed.filter((id) => typeof id === 'string'))]
        : [],
    }
  } catch {
    return DEFAULT
  }
}

export function saveNewPluginPrefs(prefs, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Keep the choices for this visit if the console cannot save them.
  }
}
