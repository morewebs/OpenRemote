import { useId, useState } from 'react'
import { ArrowUpRight, CalendarDots, CaretRight, LinkSimple, PencilSimple, Play, Stop, TrashSimple, WarningCircle } from '@phosphor-icons/react'
import AutomationRunHistory from './AutomationRunHistory.jsx'
import { PRIORITY_LABELS, whenSentence } from './automation.js'
import { harnessLabel } from './harness-names.js'
import { pickable } from './harness-manager.js'
import { nextRunLabel } from './next-run.js'
import { projectName } from './projects.js'
import { ranLabel } from './ran-label.js'
import { armRow, rowIsArmed } from './row-confirm.js'
import { ruleBlockedRowLine, ruleCannotRun, ruleCannotRunTitle, ruleControl, ruleMachineState } from './rule-run.js'
import { chatTitle } from './shape.js'
import { useArmedRow } from './use-armed-row.js'

export default function AutomationRule({
  rule, daemonUrl, harnesses, projects, machines, machinesAnswered, now, busyId, actionError, chats, sessions, sessionIds,
  expanded, disclosureRef, onToggle, onEdit, onRun, onStop, onEnable, onRemove, onOpenChat,
}) {
  const detailId = useId()
  const [armed, setArmed] = useState(null)
  const [showHook, setShowHook] = useState(false)
  const armWatch = useArmedRow(armed, setArmed)
  const blocked = ruleCannotRun(rule, machines, { answered: machinesAnswered })
  const control = ruleControl(rule, { chats, sessions })
  const machine = ruleMachineState(rule, machines)
  const appName = harnessLabel(rule.harness, harnesses)
  const machineHere = machine.state === 'here' || (machines ?? []).some((m) => m.machine?.this_machine && m.machine.id === rule.machine)
  const missingApp = harnesses != null && machineHere && !harnesses.some((h) => h.id === rule.harness && pickable(h))
  const project = (projects ?? []).find((p) => p.folders.includes(rule.workspace))
  const webhook = rule.trigger?.kind === 'webhook'
  const hookUrl = webhook && rule.trigger.key && daemonUrl
    ? `${daemonUrl}/hooks/${encodeURIComponent(rule.id)}?key=${encodeURIComponent(rule.trigger.key)}` : null
  const blockedReason = ruleBlockedRowLine(blocked)
  const nextRun = !blocked ? nextRunLabel(rule, now) : null
  const timing = control === 'stop' || blocked === 'in-progress' ? 'In progress'
    : !rule.enabled ? 'Paused'
    : blockedReason ? blocked === 'not-answered' ? 'Checking machine' : 'Waiting for machine'
    : webhook ? 'On webhook'
    : nextRun ? nextRun[0].toUpperCase() + nextRun.slice(1) : 'Not scheduled'
  const stopName = chatTitle({
    title: chats?.[rule.last_chat]?.title ?? (sessions ?? []).find((s) => s.id === rule.last_chat)?.title,
  })
  const pending = busyId === rule.id
  const Trigger = webhook ? LinkSimple : CalendarDots

  return (
    <li className="am-rule" data-expanded={expanded || undefined}>
      <div className="am-rule-main">
        <button type="button" className="am-rule-disclosure" ref={disclosureRef} aria-controls={detailId}
          aria-expanded={expanded} onClick={() => { setShowHook(false); onToggle() }}>
          <CaretRight size={13} className="am-rule-caret" aria-hidden="true" />
          <span className="am-trigger-icon"><Trigger size={18} aria-hidden="true" /></span>
          <span className="am-rule-body">
            <span className="am-name pv">{rule.name}</span>
            <span className="am-rule-meta">
              <span>{whenSentence(rule.trigger)}</span>
              <span>{appName}</span>
              {PRIORITY_LABELS[rule.priority] && <span>{PRIORITY_LABELS[rule.priority]}</span>}
            </span>
          </span>
        </button>
        <div className="am-timing">
          <span className="am-timing-main" data-tone={control === 'stop' || blocked === 'in-progress' ? 'active' : blockedReason ? 'warn' : undefined}>{timing}</span>
          <span className="am-timing-last">{ranLabel(rule)}</span>
        </div>
        <div className="am-actions">
          {control === 'stop' ? (
            <button type="button" className="am-button am-run" title={`Stop "${stopName}"`} disabled={busyId != null} onClick={onStop}>
              <Stop size={13} weight="fill" aria-hidden="true" />{pending ? 'Working…' : 'Stop'}
            </button>
          ) : (
            <button type="button" className="am-button am-run" title={ruleCannotRunTitle(blocked)}
              disabled={blocked !== null || busyId != null} onClick={onRun}>
              <Play size={13} weight="fill" aria-hidden="true" />{pending ? 'Working…' : 'Run now'}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <p className="am-rule-note am-action-error" role="alert"><WarningCircle size={14} aria-hidden="true" />{actionError}</p>
      )}
      {rule.enabled && (missingApp || blockedReason) && (
        <p className="am-rule-note">
          <WarningCircle size={14} aria-hidden="true" />
          {blockedReason ? ruleCannotRunTitle(blocked) + '.' : `${appName} is not installed on this computer.`}
        </p>
      )}
      {!rule.enabled && rule.pause_on_failures && rule.consecutive_failures >= 3 && (
        <p className="am-rule-note"><WarningCircle size={14} aria-hidden="true" />Paused after three consecutive failures.</p>
      )}

      <div id={detailId} className="am-rule-detail" hidden={!expanded}>
        {expanded && (
          <>
            <div className="am-detail-grid">
              <div>
                <h3>Task</h3>
                <p className="am-task pv">{rule.task || 'No task recorded.'}</p>
              </div>
              <div>
                <h3>Runs on</h3>
                <p className="am-destination"><span className="pv">{machine.label}</span>
                  {rule.workspace && <span className="pv" title={rule.workspace}>{project ? projectName(project) : rule.workspace}</span>}
                </p>
              </div>
            </div>
            {hookUrl && (
              <div className="am-webhook">
                <button type="button" className="am-button" aria-expanded={showHook} onClick={() => setShowHook(!showHook)}>
                  {showHook ? 'Hide webhook URL' : 'Show webhook URL'}
                </button>
                {showHook && (
                  <>
                    <p>Works only on this computer. The key acts as a password.</p>
                    <input className="am-hook pv" aria-label="Webhook URL" readOnly value={hookUrl} onFocus={(e) => e.currentTarget.select()} />
                  </>
                )}
              </div>
            )}
            <AutomationRunHistory runs={rule.runs} onOpenChat={onOpenChat} sessionIds={sessionIds} />
            <div className="am-detail-actions">
              <button type="button" className="am-button" disabled={pending} onClick={onEdit}><PencilSimple size={14} aria-hidden="true" /> Edit rule</button>
              <button type="button" className="am-button" disabled={busyId != null} onClick={onEnable}>{rule.enabled ? 'Pause rule' : 'Enable rule'}</button>
              {sessionIds.has(rule.last_chat) && (
                <button type="button" className="am-button" onClick={() => onOpenChat?.(rule.last_chat)}>
                  Last chat <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              )}
              {rowIsArmed(armed, rule.id) ? (
                <button type="button" className="am-button am-remove am-remove--armed"
                  ref={armWatch.buttonRef} onBlur={armWatch.onBlur} disabled={busyId != null}
                  onClick={async () => { await onRemove(); setArmed(null) }}
                  title="The rule and its schedule go, and there is no undo">
                  {pending ? 'Removing…' : 'Remove it and its schedule'}
                </button>
              ) : (
                <button type="button" className="am-button am-remove" disabled={busyId != null}
                  onClick={() => setArmed((current) => armRow(current, rule.id))}>
                  <TrashSimple size={14} aria-hidden="true" /> Remove
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  )
}
