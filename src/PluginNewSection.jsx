import { useEffect, useId, useState } from 'react'
import PluginCard from './PluginCard.jsx'
import { pluginTitle } from './plugins.js'
import { readNewPluginPrefs, saveNewPluginPrefs, visibleNewPlugins } from './plugin-new.js'

export default function PluginNewSection({ entries, sharedTitles, onInstall, onInspect }) {
  const titleId = useId()
  const [prefs, setPrefs] = useState(readNewPluginPrefs)
  useEffect(() => saveNewPluginPrefs(prefs), [prefs])

  if (!entries.length) return null

  const shown = visibleNewPlugins(entries, prefs)
  const toggleEntry = (id, show) => setPrefs((current) => ({
    ...current,
    dismissed: show ? current.dismissed.filter((item) => item !== id) : [...current.dismissed, id],
  }))

  return (
    <div className="pg-section" role={shown.length ? 'region' : undefined} aria-labelledby={shown.length ? titleId : undefined}>
      <div className={shown.length ? 'pg-section-head' : 'pg-new-options-row'}>
        {shown.length > 0 && (
          <>
            <h3 id={titleId} className="pg-section-title">NEW!</h3>
            <span className="pg-section-count">{shown.length}</span>
          </>
        )}
        <details className="pg-new-options">
          <summary>NEW! options</summary>
          <label>
            <input
              type="checkbox"
              checked={!prefs.hidden}
              onChange={(e) => {
                const hidden = !e.target.checked
                setPrefs((current) => ({ ...current, hidden }))
              }}
            />
            <span>Show NEW! section</span>
          </label>
          <fieldset>
            <legend>Include in NEW!</legend>
            {entries.map((entry) => (
              <label key={entry.id}>
                <input
                  type="checkbox"
                  checked={!prefs.dismissed.includes(entry.id)}
                  onChange={(e) => toggleEntry(entry.id, e.target.checked)}
                />
                <span>{pluginTitle(entry.display_name ?? entry.name)}</span>
              </label>
            ))}
          </fieldset>
        </details>
      </div>
      {shown.length > 0 && (
        <div className="pg-catalog-grid">
          {shown.map((entry) => (
            <PluginCard
              key={entry.id}
              entry={entry}
              showSource={sharedTitles.has(entry)}
              onInstall={onInstall}
              onInspect={onInspect}
            />
          ))}
        </div>
      )}
    </div>
  )
}
