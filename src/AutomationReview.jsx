import { useEffect, useRef, useState } from 'react'
import { AutomationRunRow } from './AutomationRunHistory.jsx'
import { REVIEW_KEY, readReviewedRuns, reviewRows, writeReviewedRuns } from './automation-review.js'

const REVIEW_CHANGED = 'openremote:automation-review-changed'

export default function AutomationReview({ rules, sessionIds, onOpenChat }) {
  const [open, setOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [reviewed, setReviewed] = useState(() => readReviewedRuns())
  const [notSaved, setNotSaved] = useState(false)
  const toReview = useRef(null)
  const pending = reviewRows(rules, reviewed)
  const rows = showAll && open ? reviewRows(rules, reviewed, true) : pending

  useEffect(() => {
    const refresh = (event) => {
      if (event.type === REVIEW_CHANGED || event.key === REVIEW_KEY) setReviewed(readReviewedRuns())
    }
    window.addEventListener('storage', refresh)
    window.addEventListener(REVIEW_CHANGED, refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener(REVIEW_CHANGED, refresh)
    }
  }, [])

  const markReviewed = (ids) => {
    const next = new Set([...reviewed, ...readReviewedRuns(), ...ids])
    setReviewed(next)
    const saved = writeReviewedRuns(next)
    setNotSaved(!saved)
    if (saved) window.dispatchEvent(new Event(REVIEW_CHANGED))
    if (!showAll) toReview.current?.focus()
  }

  return (
    <details className="am-presets am-review" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Review runs <span>{pending.length} to review</span></summary>
      {open && (
        <>
          <div className="am-review-controls" role="group" aria-label="Run review filters">
            <button type="button" className="dv-act" ref={toReview} aria-pressed={!showAll} onClick={() => setShowAll(false)}>To review</button>
            <button type="button" className="dv-act" aria-pressed={showAll} onClick={() => setShowAll(true)}>All runs</button>
            <button type="button" className="dv-act" disabled={!pending.length} onClick={() => markReviewed(pending.map(({ run }) => run.id))}>Mark all reviewed</button>
          </div>
          {notSaved && <p className="am-suggestion-note" role="status">Review marks could not be saved for next time.</p>}
          {rows.length ? (
            <ol className="am-run-list">
              {rows.map(({ ruleName, run }) => (
                <AutomationRunRow key={run.id} {...{ run, ruleName, onOpenChat, sessionIds }}>
                  {reviewed.has(run.id) ? <span>Reviewed</span> : (
                    <button type="button" className="dv-act" onClick={() => markReviewed([run.id])}>Mark reviewed</button>
                  )}
                </AutomationRunRow>
              ))}
            </ol>
          ) : (
            <p className="am-suggestion-note" role="status">
              {showAll ? 'No finished runs yet.' : 'No runs waiting for review.'}
            </p>
          )}
        </>
      )}
    </details>
  )
}
