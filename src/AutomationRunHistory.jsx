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
  if (run.status === 'unknown' || !Number.isFinite(run.finished_at)) return null
  const seconds = Math.max(0, Math.floor((run.finished_at - run.started_at) / 1000))
  if (seconds < 1) return 'Less than 1 s'
  if (seconds < 60) return `${seconds} s`
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

export function AutomationRunRow({ run, ruleName, onOpenChat, sessionIds, children }) {
  const elapsed = duration(run)
  return (
    <li>
      {ruleName && <strong className="am-review-rule pv">{ruleName}</strong>}
      <time dateTime={new Date(run.started_at).toISOString()}>{START.format(run.started_at)}</time>
      <span className={`am-run-status am-run-status--${run.status}`}>{STATUS_LABELS[run.status] ?? 'Outcome unknown'}</span>
      {elapsed && <span>{elapsed}</span>}
      {Number.isFinite(run.cost_usd) && <span title="Cost reported by the App">{COST.format(run.cost_usd)}</span>}
      {sessionIds.has(run.chat) && (
        <button type="button" className="am-icon" onClick={() => onOpenChat?.(run.chat)} title="Open run chat" aria-label="Open run chat">
          <ArrowUpRight size={13} />
        </button>
      )}
      {children}
    </li>
  )
}

export default function AutomationRunHistory({ runs, onOpenChat, sessionIds }) {
  if (!runs?.length) return null
  const latest = runs[0]
  return (
    <details className="am-run-history">
      <summary>Run history <span>{STATUS_LABELS[latest.status] ?? 'Outcome unknown'}</span></summary>
      <ol className="am-run-list">
        {runs.map((run) => <AutomationRunRow key={run.id} {...{ run, onOpenChat, sessionIds }} />)}
      </ol>
    </details>
  )
}
