import { ArrowUpRight } from '@phosphor-icons/react'

const STATUS_LABELS = {
  running: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
  interrupted: 'Interrupted',
  unknown: 'Outcome unknown',
}
const START = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const COST = new Intl.NumberFormat(undefined, {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6,
})

function duration(run) {
  if (run.status === 'unknown' || !Number.isFinite(run.started_at) || !Number.isFinite(run.finished_at)) return null
  const seconds = Math.max(0, Math.floor((run.finished_at - run.started_at) / 1000))
  if (seconds < 1) return 'Less than 1 s'
  if (seconds < 60) return `${seconds} s`
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

export function AutomationRunRow({ run, ruleName, onOpenChat, sessionIds, children }) {
  const elapsed = duration(run)
  const at = new Date(run.started_at ?? NaN)
  const known = Number.isFinite(at.getTime())
  return (
    <li className="am-run-row">
      <div className="am-run-info">
        {ruleName && <strong className="pv">{ruleName}</strong>}
        <span className="am-run-meta">
          {known ? <time dateTime={at.toISOString()}>{START.format(at)}</time> : <span>Unknown start time</span>}
          {elapsed && <span>{elapsed}</span>}
          {Number.isFinite(run.cost_usd) && <span title="Cost reported by the App">{COST.format(run.cost_usd)}</span>}
        </span>
      </div>
      <div className="am-run-status" data-status={run.status}>{STATUS_LABELS[run.status] ?? 'Outcome unknown'}</div>
      {(children || sessionIds.has(run.chat)) && (
        <div className="am-run-actions">
          {children}
          {sessionIds.has(run.chat) && (
            <button type="button" className="am-icon" onClick={() => onOpenChat?.(run.chat)} title="Open run chat" aria-label="Open run chat">
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  )
}

export default function AutomationRunHistory({ runs, onOpenChat, sessionIds }) {
  return (
    <div className="am-run-history">
      <h3>Run history</h3>
      {runs?.length ? (
        <ol className="am-run-list">
          {runs.map((run) => <AutomationRunRow key={run.id} {...{ run, onOpenChat, sessionIds }} />)}
        </ol>
      ) : <p>No recorded runs.</p>}
    </div>
  )
}
