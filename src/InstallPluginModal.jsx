// Install a plugin: say where it is (a folder, a git repo, an archive) or
// pick it in Discover, read what it is - its runtime, the powers it asks
// for, what it adds, whether it runs outside a sandbox - choose who it is
// for, and only then approve. Nothing is installed until the Install
// button; closing before that leaves nothing behind. A plugin a
// marketplace makes with a command shows the command first: nothing runs
// until the user has seen it. A plugin a project's repo carries, or one
// the account has on its other devices, comes in as `source` and is read
// at once, for this computer's own approval. A plugin written for another
// app's plugin layout also says what the install rewrites for Claude Code
// and what it leaves out, so the review matches what will run.

import { useEffect, useRef, useState } from 'react'
import { X } from '@phosphor-icons/react'
import LoadingIndicator from './LoadingIndicator.jsx'
import PluginIcon from './PluginIcon.jsx'
import PluginInstallReview from './PluginInstallReview.jsx'
import { useConsole } from './state/console.jsx'
import { canPickFolder, pickFile, pickFolder } from './pick-folder.js'
import {
  defaultScope,
  entrySource,
  installFailedNote,
  pluginTitle,
  sourceRequest,
} from './plugins.js'
import { checkSource } from './form-checks.js'
import { errorCopy } from './error-copy.js'
import { useDialog } from './dialog-focus.js'
import './devices.css'
import './plugins.css'

const KINDS = [
  { id: 'folder', label: 'Folder', placeholder: 'The plugin folder on this computer' },
  { id: 'git', label: 'Git repo', placeholder: 'https://github.com/owner/plugin' },
  { id: 'archive', label: 'Archive', placeholder: 'A .zip or .tar.gz - a file or a link' },
]

export default function InstallPluginModal({ onClose, entry = null, source = null }) {
  const { stagePlugin, installStagedPlugin, cancelStagedPlugin, projects } = useConsole()
  const [kind, setKind] = useState('folder')
  const [value, setValue] = useState('')
  // The source's own shape, said under the field once the person has left it:
  // a link is not a folder, a bare word is neither a repo nor an archive. The
  // button refuses the same shapes, so the field and the button agree.
  const sourceProblem = checkSource(kind, value)
  const [sourceTouched, setSourceTouched] = useState(false)
  const [busy, setBusy] = useState(Boolean(entry || source))
  const inFlight = useRef(false)
  const [staged, setStaged] = useState(null)
  // Who it is for, chosen in the review: a scope, and a project for the
  // two project scopes.
  const [scope, setScope] = useState('machine')
  const [project, setProject] = useState(null)
  const [needsCommand, setNeedsCommand] = useState(null)
  const [error, setError] = useState(null)
  const stagedRef = useRef(null)
  stagedRef.current = staged
  const panelRef = useRef(null)

  // Closing before approval drops the staged copy: nothing is left behind.
  // While a read or an install is in flight the stage belongs to that call,
  // so closing is refused: cancelling it here would pull the copy out from
  // under the install (and the failure would land after the dialog was
  // gone, where nobody could see it). Esc, the X and a backdrop click all
  // come through here, so one guard covers the three.
  const close = () => {
    if (busy) return
    const pending = stagedRef.current
    if (pending) cancelStagedPlugin(pending.stage_id).catch(() => {})
    onClose()
  }

  // Esc is the same close: a staged copy is cancelled on the way out. The rest
  // of the dialog behaviour (focus in, Tab kept inside, the app inert behind,
  // focus back on the opener) comes from the family's shared plumbing.
  useDialog(panelRef, close)

  const read = async (source) => {
    if (!source) return
    // One read at a time, for the same reason close() refuses while busy: the
    // stage belongs to the call that started it. A second Enter while the first
    // is out would stage a second copy and leave the first one's id lost, so
    // the guard lives here, where the key path and the button both arrive,
    // rather than only on the button.
    // The initial loading UI does not mean a request has already started.
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const reply = await stagePlugin(source)
      if (reply.result?.needs_command) {
        setNeedsCommand(reply.result.needs_command)
      } else {
        setNeedsCommand(null)
        setStaged(reply.result)
        setScope(defaultScope(reply.result))
        setProject(reply.result?.for_project ?? reply.result?.installed_project ?? projects?.[0]?.id ?? null)
      }
    } catch (err) {
      setError(errorCopy(err))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  // From Discover, a project's repo or the account: read it straight away.
  useEffect(() => {
    if (entry) read(entrySource(entry))
    else if (source) read(source)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const forProject = scope === 'project' || scope === 'project_local'

  const install = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      await installStagedPlugin(staged.stage_id, { scope, project: forProject ? project : undefined })
      setStaged(null)
      onClose()
    } catch (err) {
      // The daemon takes the staged copy when the install starts, so a
      // failed attempt leaves nothing that could install again: the
      // review closes and the screen behind it reads the source once
      // more. Its value is still in state, so that is one press.
      setStaged(null)
      setError(installFailedNote(errorCopy(err)))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const browse = async () => {
    const path = kind === 'folder' ? await pickFolder('Choose the plugin folder') : await pickFile('Choose the plugin archive')
    if (path) setValue(path)
  }

  const manifest = staged?.manifest
  const name = entry?.display_name ?? entry?.name ?? source?.name ?? manifest?.name
  const updating = staged?.replaces != null
  const marketplace = staged?.marketplace === 'local' ? null : staged?.marketplace
  const title = manifest
    ? `${updating ? 'Update' : 'Install'} ${pluginTitle(manifest.name)}?`
    : needsCommand
      ? 'Run this command?'
      : entry || source
        ? `Install ${name ?? 'the plugin'}`
        : 'Install a plugin'

  // What the X says while the guard refuses it. A disabled control with a
  // plain "Close" title is the dead UI the console promised not to ship: it
  // looks live, does nothing, and never says why.
  const closeTitle = busy
    ? 'Wait for this step to finish or fail - closing now would cancel it'
    : 'Close'

  return (
    <div
      className="dv-modal-backdrop"
      onMouseDown={(e) => {
        // Deliberate no-op while busy, not a dead handler: the backdrop comes
        // through the same close() as the X and Esc, and that one refuses to
        // abandon a read or an install. The note under the title and the
        // disabled X are what tell the user why the three paths are inert.
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className={manifest ? 'dv-modal dv-modal--form pg-install-review' : 'dv-modal dv-modal--form'}
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={manifest ? 'pg-detail-header' : 'dv-modal-head'}>
          {manifest ? (
            <>
              <PluginIcon name={manifest.name} id={entry?.id} category={entry?.category} icon={entry?.icon_data_url} size={46} />
              <div className="pg-detail-identity">
                <h2>{title}</h2>
                {(manifest.version || marketplace) && (
                  <p className="pg-install-meta">
                    {manifest.version && <span>Version {manifest.version}</span>}
                    {marketplace && <span>{marketplace}</span>}
                  </p>
                )}
              </div>
            </>
          ) : <h2 className="dv-modal-title">{title}</h2>}
          <button
            className="dv-modal-close"
            onClick={close}
            disabled={busy}
            title={closeTitle}
            aria-label={closeTitle}
          >
            <X size={14} weight="bold" />
          </button>
        </div>

        {busy && (
          <LoadingIndicator
            label={manifest ? (updating ? 'Updating the plugin' : 'Installing the plugin')
              : needsCommand ? 'Running the plugin preparation command' : 'Reading the plugin for review'}
          />
        )}

        {manifest ? (
          <>
            <PluginInstallReview
              staged={staged}
              scope={scope}
              project={project}
              projects={projects}
              onScope={setScope}
              onProject={setProject}
              busy={busy}
              error={error}
            />
            <footer className="pg-detail-footer pg-install-footer">
              <button type="button" className="dv-act" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="dv-act pg-detail-primary" onClick={install} disabled={busy || (forProject && !project)}>
                {busy ? (updating ? 'Updating…' : 'Installing…') : updating ? 'Update plugin' : 'Install plugin'}
              </button>
            </footer>
          </>
        ) : needsCommand ? (
          <>
            <p className="dv-modal-hint">
              {name} is made by running this command on this computer. It runs as you, not
              sandboxed, and once installed it runs again each time a Claude chat starts.
            </p>
            <code className="pg-command pg-command--block pv">{needsCommand.command}</code>
            {error && <p className="pn-error">{error}</p>}
            <div className="pg-review-actions">
              <button type="button" className="pn-btn" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="dv-act"
                disabled={busy}
                onClick={() => read(entrySource(entry, needsCommand.command))}
              >
                {busy ? 'Running…' : 'Run it and read the plugin'}
              </button>
            </div>
          </>
        ) : entry || source ? (
          <>
            {!busy && <p className="dv-modal-hint">Nothing is installed until you have seen what it asks for.</p>}
            {error && <p className="pn-error">{error}</p>}
            {!busy && (
              <div className="pg-review-actions">
                <button type="button" className="pn-btn" onClick={close}>
                  Close
                </button>
                <button type="button" className="dv-act" onClick={() => read(entry ? entrySource(entry) : source)}>
                  Try again
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="dv-modal-hint">Nothing is installed until you have seen what it asks for.</p>
            <div className="pn-pick">
              {KINDS.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  className={k.id === kind ? 'on' : ''}
                  onClick={() => {
                    setKind(k.id)
                    setError(null)
                  }}
                >
                  <span className="pn-pick-name">{k.label}</span>
                </button>
              ))}
            </div>
            <label className="dv-host">
              {KINDS.find((k) => k.id === kind).label}
              <span className="pg-source-row">
                <input
                  className="dv-command"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onBlur={() => setSourceTouched(true)}
                  onKeyDown={(e) => {
                    // Enter is the button beside the field: it obeys the same
                    // shape check, or the sentence under the field is a lie.
                    if (e.key === 'Enter' && !sourceProblem) read(sourceRequest(kind, value))
                  }}
                  placeholder={KINDS.find((k) => k.id === kind).placeholder}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={sourceTouched && sourceProblem ? 'true' : undefined}
                  aria-describedby={sourceTouched && sourceProblem ? 'pg-source-problem' : undefined}
                />
                {canPickFolder && kind !== 'git' && (
                  <button type="button" className="pn-btn" onClick={browse}>
                    Browse
                  </button>
                )}
              </span>
            </label>
            {/* A shape the console can judge on its own, said once the person
                has left the field: the daemon still decides whether the thing
                exists, so only a shape that certainly cannot work is refused. */}
            {sourceTouched && sourceProblem && (
              <p className="pn-note" id="pg-source-problem" role="alert">
                {sourceProblem}
              </p>
            )}
            {error && <p className="pn-error">{error}</p>}
            <button
              type="button"
              className="dv-act dv-connect"
              disabled={!sourceRequest(kind, value) || Boolean(sourceProblem) || busy}
              onClick={() => {
                if (sourceProblem) return
                read(sourceRequest(kind, value))
              }}
            >
              {busy ? 'Reading…' : 'Read the plugin'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
