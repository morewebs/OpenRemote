import { useId } from 'react'
import { CaretDown, Shield, Warning } from '@phosphor-icons/react'
import { CLAUDE_PART_LABEL, POWER_LABEL, RUNTIME_LABEL, SCOPE_HINT, SCOPE_LABEL, contributionLines } from './plugins.js'
import { projectName } from './projects.js'

function InstallPermissions({ manifest, newPowers }) {
  const AccessIcon = manifest.not_sandboxed ? Warning : Shield
  return (
    <section className="pg-detail-access" data-warning={manifest.not_sandboxed || undefined} aria-label="Permissions">
      <AccessIcon className="pg-detail-access-icon" size={19} aria-hidden="true" />
      <div>
        <h3>Permissions</h3>
        {manifest.not_sandboxed && (
          <p className="pg-detail-warning">Runs outside the sandbox with your account’s permissions. Install only if you trust this source.</p>
        )}
        {newPowers.length > 0 && <p>This update requests new permissions, marked below.</p>}
        {manifest.powers.length > 0 ? (
          <ul className="pg-powers">
            {manifest.powers.map((power) => (
              <li key={power}>
                {POWER_LABEL[power] ?? power}
                {newPowers.includes(power) && <span className="pg-new">new</span>}
              </li>
            ))}
          </ul>
        ) : <p>No extra permissions declared.</p>}
      </div>
    </section>
  )
}

function InstallScope({ scopes, scope, project, projects, onScope, onProject, busy }) {
  const id = useId()
  const hasProjectScope = scope === 'project' || scope === 'project_local'
  return (
    <div className="pg-install-scope">
      <fieldset disabled={busy} aria-describedby={id + '-hint'}>
        <legend>Install for</legend>
        <div className="pg-install-options">
          {scopes.map((s) => (
            <label className="pg-install-option" key={s}>
              <input type="radio" name={id + '-scope'} value={s} checked={s === scope} disabled={busy} onChange={() => onScope(s)} />
              <span>{SCOPE_LABEL[s] ?? s}</span>
            </label>
          ))}
        </div>
        <p id={id + '-hint'}>{SCOPE_HINT[scope]}</p>
      </fieldset>
      {hasProjectScope && (projects.length ? (
        <fieldset disabled={busy}>
          <legend>Choose a project</legend>
          <div className="pg-install-options">
            {projects.map((p) => (
              <label className="pg-install-option" key={p.id}>
                <input type="radio" name={id + '-project'} value={p.id} checked={p.id === project} disabled={busy} onChange={() => onProject(p.id)} />
                <span>{projectName(p)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : <p>Add a project before installing to a project.</p>)}
    </div>
  )
}

function InstallFacts({ manifest }) {
  const adds = contributionLines(manifest.contributes)
  return (
    <details className="pg-detail-technical pg-install-facts">
      <summary tabIndex={0}>
        Plugin details
        <CaretDown size={14} aria-hidden="true" />
      </summary>
      {manifest.description && <p className="pg-detail-description">{manifest.description}</p>}
      <dl>
        <div>
          <dt>Runtime</dt>
          <dd>{RUNTIME_LABEL[manifest.runtime] ?? manifest.runtime}</dd>
        </div>
        {manifest.claude_parts.length > 0 && (
          <div>
            <dt>Includes</dt>
            <dd>{manifest.claude_parts.map((part) => CLAUDE_PART_LABEL[part] ?? part).join(', ')}</dd>
          </div>
        )}
        {adds.length > 0 && (
          <div>
            <dt>Adds</dt>
            <dd><ul className="pg-powers">{adds.map((line) => <li key={line}>{line}</li>)}</ul></dd>
          </div>
        )}
        {manifest.entry && (
          <div>
            <dt>Entry point</dt>
            <dd><code className="pg-command pv">{manifest.entry}</code></dd>
          </div>
        )}
      </dl>
    </details>
  )
}

export default function PluginInstallReview({ staged, scope, project, projects, onScope, onProject, busy, error }) {
  const { manifest } = staged
  return (
    <div className="pg-detail-body pg-install-body">
      {staged.replaces != null && (
        <p className="pg-note">
          {staged.replaces ? 'Replaces your installed version ' + staged.replaces + '.' : 'Replaces your installed copy.'}
        </p>
      )}
      <InstallPermissions manifest={manifest} newPowers={staged.new_powers ?? []} />

      {(manifest.adapted?.length > 0 || manifest.left_out?.length > 0) && (
        <section className="pg-install-notes" aria-label="Compatibility changes">
          <h3>Compatibility changes</h3>
          {manifest.adapted?.length > 0 && (
            <div>
              <h4>Adapted</h4>
              <ul className="pg-powers">
                {manifest.adapted.map((note) => (
                  <li key={note}>{note}.</li>
                ))}
              </ul>
            </div>
          )}
          {manifest.left_out?.length > 0 && (
            <div>
              <h4>Left out</h4>
              <ul className="pg-powers">
                {manifest.left_out.map((note) => (
                  <li key={note}>{note}.</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      {staged.command && (
        <section className="pg-install-notes" aria-label="Startup command">
          <h3>Runs when a Claude chat starts</h3>
          <code className="pg-command pg-command--block pv">{staged.command.command}</code>
        </section>
      )}

      <InstallScope scopes={staged.scopes ?? ['machine']} scope={scope} project={project}
        projects={projects ?? []} onScope={onScope} onProject={onProject} busy={busy} />
      <InstallFacts manifest={manifest} />
      {error && <p className="pn-error" role="alert">{error}</p>}
    </div>
  )
}
