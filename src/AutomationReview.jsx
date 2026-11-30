import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ListChecks } from '@phosphor-icons/react'
import { AutomationRunRow } from './AutomationRunHistory.jsx'
import { REVIEW_KEY, activityRows, readReviewedRuns, reviewRows, writeReviewedRuns } from './automation-review.js'

const REVIEW_CHANGED = 'openremote:automation-review-changed'

export function useRunReview(rules) {
  const [reviewed, setReviewed] = useState(() => readReviewedRuns())
  const [notSaved, setNotSaved] = useState(false)
  const pending = useMemo(() => reviewRows(rules, reviewed), [rules, reviewed])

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
  }
  return { reviewed, pending, markReviewed, notSaved }
}

export default function AutomationReview({ rules, review, sessionIds, onOpenChat, showAll, setShowAll }) {
  const toReview = useRef(null)
  const { reviewed, pending, notSaved, markReviewed } = review
  const rows = showAll ? activityRows(rules, reviewed, true) : pending
  const mark = (ids) => {
    markReviewed(ids)
    if (!showAll) toReview.current?.focus()
  }

  return (
    <div className="am-review">
      <header className="am-activity-head">
        <h2>Recent runs</h2>
        <p>Check what each rule did and open the chat it started.</p>
      </header>
      <div className="am-review-controls">
        <div className="am-review-filters" role="group" aria-label="Run activity filters">
          <button type="button" ref={toReview} aria-pressed={!showAll} onClick={() => setShowAll(false)}>To review <span>{pending.length}</span></button>
          <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>All runs</button>
        </div>
        {pending.length > 0 && (
          <button type="button" className="am-button" onClick={() => mark(pending.map(({ run }) => run.id))}>
            <Check size={15} aria-hidden="true" /> Mark all reviewed
          </button>
        )}
      </div>
      {notSaved && <p className="am-alert" role="status">Review marks could not be saved for next time.</p>}
      {rows.length ? (
        <ol className="am-run-list am-run-list--global">
          {rows.map(({ ruleName, run }) => (
            <AutomationRunRow key={run.id} {...{ run, ruleName, onOpenChat, sessionIds }}>
              {run.status !== 'running' && (reviewed.has(run.id) ? <span className="am-reviewed"><Check size={14} aria-hidden="true" /> Reviewed</span> : (
                <button type="button" className="am-button" onClick={() => {
                  mark([run.id])
                  if (showAll) toReview.current?.focus()
                }}>Mark reviewed</button>
              ))}
            </AutomationRunRow>
          ))}
        </ol>
      ) : (
        <div className="am-empty" role="status">
          <ListChecks size={30} aria-hidden="true" />
          <h3>{showAll ? 'No runs yet' : 'Nothing to review'}</h3>
          <p>{showAll ? 'Runs will appear here as they start.' : 'Finished runs appear here until you mark them reviewed.'}</p>
        </div>
      )}
    </div>
  )
}
