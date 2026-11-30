import { useMemo, useRef, useState } from 'react'
import { ArrowRight, FileText, Plus, TextAa, X } from '@phosphor-icons/react'
import { automationPresets, presetDraft, suggestPresets } from './automation-presets.js'
import { CONNECTOR_KINDS } from './automation.js'
import { useDialog } from './dialog-focus.js'
import { pickable } from './harness-manager.js'
import { parsePill } from './pill.js'
import { projectName } from './projects.js'
import { messageBound } from './send-bound.js'
import { useConsole } from './state/console.jsx'
import { useBack } from './use-back.js'

const PRESETS = automationPresets()

export default function AutomationStarter({ onClose, onDraft }) {
  const { automations, capabilities, machines, projects, sessions } = useConsole()
  const panelRef = useRef(null)
  const [description, setDescription] = useState('')
  const [notice, setNotice] = useState('')
  const [scan, setScan] = useState(false)
  const descriptionRef = useRef(null)
  useBack(true, onClose)
  useDialog(panelRef, onClose)

  const suggestions = useMemo(() => scan ? suggestPresets({ sessions, projects, rules: automations }) : [],
    [scan, sessions, projects, automations])
  const bound = messageBound(description)

  const makeDraft = (event) => {
    event.preventDefault()
    if (!description.trim() || bound) return
    const projectRows = (projects ?? []).filter((project) => project.folders?.[0])
    const list = (machines ?? []).map((row) => row.machine).filter(Boolean)
    const { draft, reply } = parsePill(`Create a rule: ${description.trim()}`, {
      machines: list,
      projects: projectRows.map(projectName),
      defaults: {
        harness: capabilities?.harnesses?.find(pickable)?.id,
        machineId: list.find((machine) => machine.this_machine)?.id,
      },
    })
    if (!draft || CONNECTOR_KINDS.includes(draft.trigger.kind)) {
      setNotice(reply ?? 'Use a daily schedule or a webhook in the description. For other timing options, start from scratch.')
      descriptionRef.current?.focus()
      return
    }
    const project = projectRows.find((item) => projectName(item) === draft.project) ?? projectRows[0]
    onDraft({
      name: draft.name,
      trigger: draft.trigger.kind === 'webhook' ? { kind: 'webhook' } : { kind: 'schedule', time: draft.trigger.time },
      harness: draft.harness,
      machine: draft.machineId,
      workspace: project?.folders[0] ?? '',
      task: draft.task,
    })
  }

  return (
    <div className="dv-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="dv-modal am-starter-modal" ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="New rule">
        <header className="am-modal-head">
          <div><h2>New rule</h2><p>Choose how to start. You’ll review the rule before saving.</p></div>
          <button type="button" className="dv-modal-close" aria-label="Close new rule" onClick={onClose}><X size={16} /></button>
        </header>

        <div className="am-modal-body">
          <button type="button" className="am-starter-row am-starter-blank" onClick={() => onDraft({})} autoFocus>
            <Plus size={19} aria-hidden="true" />
            <span><strong>Start from scratch</strong><small>Set the trigger, project, and task yourself.</small></span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>

          <section className="am-starter-section">
            <h3><TextAa size={17} aria-hidden="true" /> Describe a rule</h3>
            <form onSubmit={makeDraft}>
              <textarea ref={descriptionRef} rows={2} aria-label="Describe when the rule runs and what it does" value={description}
                onChange={(event) => { setDescription(event.target.value); setNotice('') }} spellCheck={false}
                placeholder="Every day at 09:00, open a chat to summarize changes." />
              {(notice || bound) && <p className="am-starter-notice" role="status">{bound || notice}</p>}
              <button type="submit" className="am-button" disabled={!description.trim() || Boolean(bound)}>
                Review draft <ArrowRight size={14} aria-hidden="true" />
              </button>
            </form>
          </section>

          <section className="am-starter-section">
            <h3><FileText size={17} aria-hidden="true" /> Templates</h3>
            <div className="am-template-list">
              {PRESETS.map((preset) => (
                <button key={preset.id} type="button" className="am-starter-row" onClick={() => onDraft(presetDraft(preset))}>
                  <span><strong>{preset.name}</strong><small>{preset.description}</small></span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>

          <details className="am-suggestions" onToggle={(event) => setScan(event.currentTarget.open)}>
            <summary tabIndex={0}>Suggestions from local chats</summary>
            <p>Checks recent chat titles on this computer. Nothing is sent or started.</p>
            {scan && (suggestions.length ? (
              <div className="am-template-list">
                {suggestions.map(({ key, workspace, preset, count }) => (
                  <button key={key} type="button" className="am-starter-row" onClick={() => onDraft({ ...presetDraft(preset), workspace })}>
                    <span><strong>{preset.name}</strong><small className="pv">{workspace} · {count} matching chat titles</small></span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : <p>No repeated tasks found in registered projects.</p>)}
          </details>
        </div>
      </div>
    </div>
  )
}
