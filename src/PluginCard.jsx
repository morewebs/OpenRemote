// A Discover entry has separate controls for opening details and installing.

import { useId } from 'react'
import PluginIcon from './PluginIcon.jsx'
import { entryState, notSandboxed, pluginTitle } from './plugins.js'

export function PluginCard({ entry, onInstall, onInspect, showSource = false }) {
  const id = useId()
  if (!entry) return null

  const displayName = pluginTitle(entry.display_name ?? entry.name ?? '')
  const state = entryState(entry)
  const isNotSandboxed = Boolean(entry.not_sandboxed) || notSandboxed(entry)
  const source = showSource && (entry.marketplace || entry.from || entry.author)
  const describedBy = [
    entry.description && `${id}-description`,
    source && `${id}-source`,
    isNotSandboxed && `${id}-warning`,
  ].filter(Boolean).join(' ') || undefined

  return (
    <div className="pg-card">
      <button
        type="button"
        className="pg-card-main"
        aria-haspopup="dialog"
        aria-labelledby={id}
        aria-describedby={describedBy}
        onClick={() => onInspect?.(entry)}
      >
        <PluginIcon name={displayName} id={entry.id} category={entry.category} icon={entry.icon_data_url} size={36} />
        <span className="pg-card-body">
          <span className="pg-card-name" id={id}>{displayName}</span>
          {entry.description && (
            <span className="pg-card-desc" id={`${id}-description`}>{entry.description}</span>
          )}
          {(source || isNotSandboxed) && (
            <span className="pg-card-meta">
              {source && <span className="pg-card-meta-text" id={`${id}-source`}>{source}</span>}
              {isNotSandboxed && (
                <span className="pg-chip pg-warn" id={`${id}-warning`} title="Runs as you, not sandboxed">
                  Not sandboxed
                </span>
              )}
            </span>
          )}
        </span>
      </button>
      <div className="pg-card-action">
        {state === 'available' && (
          <button
            type="button"
            className="pn-btn pg-card-btn pg-card-btn--install"
            aria-label={`Install ${displayName}`}
            onClick={() => onInstall?.(entry)}
          >
            Install
          </button>
        )}
        {state === 'update' && (
          <button
            type="button"
            className="pn-btn pg-card-btn pg-card-btn--update"
            aria-label={`Update ${displayName}`}
            onClick={() => onInstall?.(entry)}
          >
            Update
          </button>
        )}
        {state === 'installed' && (
          <span className="pg-card-status pg-card-status--installed">Installed</span>
        )}
        {state === 'unavailable' && (
          <span className="pg-card-status" title={entry.why_not || undefined}>
            Can&apos;t install
          </span>
        )}
      </div>
    </div>
  )
}

export default PluginCard
