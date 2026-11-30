import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CaretRight, SquaresFour, UsersThree } from '@phosphor-icons/react'
import { seg } from './shape.js'
import { mayRemove, teamAnswer, teamChoice, teamRoles, teamsProblem } from './cloud-teams.js'
import './cloud-teams.css'
import './panels.css'

// All results are tied to the sign-in that requested them. An old request
// cannot bring back a team list after sign-out or an account change.
export function useTeams(request, accountId) {
  const [state, setState] = useState(null)
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision((n) => n + 1), [])
  useEffect(() => {
    if (!request || !accountId) return
    let active = true
    let call = null
    const refresh = async () => {
      call?.abort()
      const controller = new AbortController()
      call = controller
      try {
        const teams = teamAnswer(await request('GET', '', null, controller.signal))
        if (active && !controller.signal.aborted) setState({ accountId, teams })
      } catch (error) {
        if (active && !controller.signal.aborted) setState({ accountId, error: teamsProblem(error, true) })
      }
    }
    refresh()
    const timer = setInterval(refresh, 30000)
    return () => {
      active = false
      call?.abort()
      clearInterval(timer)
    }
  }, [request, accountId, revision])
  const current = accountId && state?.accountId === accountId ? state : null
  return { request, reload, state: current, teams: current?.teams ?? [] }
}

function TeamDetail({ team, request, self, refreshDirectory, revision }) {
  const id = useId()
  const [section, setSection] = useState('apps')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const [pending, setPending] = useState('')
  const [armed, setArmed] = useState(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('member')
  const [invitation, setInvitation] = useState(null)
  const [notice, setNotice] = useState('')
  const path = '/' + seg(team.id)
  useEffect(() => {
    const controller = new AbortController()
    request('GET', path, null, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(result?.members)) throw new Error('The member list is incomplete.')
      setError(null)
      setData(result)
      setInvitation((current) => current && result.invites?.some((invite) => invite.id === current.id) ? current : null)
    }).catch((reason) => {
      if (!controller.signal.aborted) {
        setData(null)
        setInvitation(null)
        setError(teamsProblem(reason))
      }
    })
    return () => controller.abort()
  }, [path, request, version, revision])

  async function change(key, perform, next) {
    if (pending) return
    setPending(key)
    setNotice('')
    try {
      const result = await perform()
      next?.(result)
      setVersion((n) => n + 1)
      refreshDirectory()
    } catch (reason) {
      setNotice(teamsProblem(reason))
    } finally {
      setPending('')
      setArmed(null)
    }
  }
  if (error) return <div role="status">{error} <button type="button" className="pn-btn" onClick={() => { setError(null); setVersion((n) => n + 1) }}>Retry</button></div>
  if (!data) return <p role="status">Loading team...</p>
  const roles = teamRoles(data.role)
  return (
    <section className="teams-detail" aria-labelledby={id + '-name'}>
      <div className="teams-detail-head">
        <div>
          <h2 id={id + '-name'}>{data.name}</h2>
          <p>{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</p>
        </div>
        <span className="teams-role">{data.role}</span>
      </div>
      <nav className="teams-sections" aria-label="Team workspace">
        <button type="button" aria-pressed={section === 'apps'} aria-controls={id + '-apps'} onClick={() => setSection('apps')}>Apps</button>
        <button type="button" aria-pressed={section === 'members'} aria-controls={id + '-members'} onClick={() => setSection('members')}>Members</button>
      </nav>
      <div className="teams-apps-empty" id={id + '-apps'} hidden={section !== 'apps'}>
        <SquaresFour size={20} aria-hidden="true" />
        <div>
          <h3>No team Apps available yet</h3>
          <p>Apps like Claude Code will appear here when they’re connected to this team. Personal Apps and accounts stay in Local and Cloud.</p>
        </div>
      </div>
      <div id={id + '-members'} hidden={section !== 'members'}>
      <ul className="teams-rows" aria-label="Team members">
        {data.members.map((row) => {
          const you = row.email.toLowerCase() === self?.toLowerCase()
          const verb = you ? 'Leave team' : 'Remove'
          const selected = armed === row.account_id
          return (
            <li key={row.account_id}>
              <div><strong className="pv">{row.email}</strong><small className="teams-role">{row.role}{you ? ' (you)' : ''}</small></div>
              {mayRemove(self, data.role, row) && (
                selected ? (
                  <div className="teams-confirm">
                    <button type="button" className="pn-btn pn-btn--danger" disabled={!!pending} onClick={() => change(row.account_id, () => request('DELETE', path + '/members/' + seg(row.account_id)))}>Confirm {you ? 'leaving' : 'removal'}</button>
                    <button type="button" className="pn-btn" onClick={() => setArmed(null)}>Cancel</button>
                  </div>
                ) : <button type="button" className="pn-btn" disabled={!!pending} onClick={() => setArmed(row.account_id)} aria-label={you ? verb : `Remove ${row.email}`}>{verb}</button>
              )}
            </li>
          )
        })}
      </ul>
      {roles.length > 0 && (
        <section className="teams-invitations" aria-labelledby={id + '-invites'}>
          <h3 id={id + '-invites'}>Invitations</h3>
          <p>Send the code privately to the address you enter below. It works once, with that sign-in email, and expires in 24 hours.</p>
          <form onSubmit={(event) => {
            event.preventDefault()
            if (!email.trim()) return
            change('invite', () => request('POST', path + '/invites', { email: email.trim(), role: roles.includes(role) ? role : 'member' }), (value) => {
              setEmail('')
              setInvitation(value)
            })
          }}>
            <label htmlFor={id + '-email'}>Teammate’s email</label>
            <div className="teams-form-row">
              <input id={id + '-email'} type="email" autoComplete="off" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
              <button type="submit" className="pn-btn primary" disabled={!!pending}>Create invite</button>
            </div>
            <fieldset className="teams-invite-roles">
              <legend>Invite as</legend>
              {roles.map((option) => <label className="teams-role" key={option}><input type="radio" name={id + '-role'} checked={option === (roles.includes(role) ? role : 'member')} onChange={() => setRole(option)} />{option}</label>)}
            </fieldset>
          </form>
          {invitation?.code && (
            <div className="teams-code" role="status">
              <div><strong>Invite for <span className="pv">{invitation.email}</span></strong><code className="pv">{invitation.code}</code></div>
              <button type="button" className="pn-btn" onClick={async () => {
                try { await navigator.clipboard.writeText(invitation.code); setNotice('Invite code copied.') }
                catch { setNotice('Select and copy the code above.') }
              }}>Copy code</button>
            </div>
          )}
          <ul className="teams-rows" aria-label="Pending invitations">
            {(data.invites ?? []).map((invite) => (
              <li key={invite.id}>
                <div><strong className="pv">{invite.email}</strong><small>{invite.role} invitation pending</small></div>
                {roles.includes(invite.role) && <button type="button" className="pn-btn" disabled={!!pending} onClick={() => change(invite.id, () => request('DELETE', path + '/invites/' + seg(invite.id)), () => {
                  if (invite.id === invitation?.id) setInvitation(null)
                  setNotice('Invite revoked.')
                })}>Revoke invite</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
      </div>
    </section>
  )
}

export default function TeamsView({ directory, email, signedIn, onAccount, headingId }) {
  const id = useId()
  const [active, setActive] = useState(null)
  const [form, setForm] = useState(null)
  const [value, setValue] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const createId = useRef(null)
  const formField = useRef(null)
  const { state, teams, request, reload } = directory
  const selected = teamChoice(teams, active)
  useEffect(() => { if (form) formField.current?.focus() }, [form])
  const show = (next) => {
    createId.current = null
    setError('')
    setValue('')
    setForm(next)
  }
  const submit = async (event) => {
    event.preventDefault()
    if (!value.trim() || pending) return
    setError('')
    setPending(true)
    try {
      if (form === 'create') createId.current ??= globalThis.crypto?.randomUUID?.()
      const team = form === 'create'
        ? await request('POST', '', { name: value.trim(), request_id: createId.current })
        : await request('POST', '/invites/accept', { code: value.trim() })
      setActive(team.id)
      show(null)
      reload()
    } catch (reason) {
      setError(teamsProblem(reason))
      if (form === 'join') reload()
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="panel teams-panel">
      <div className="teams-content">
        <header className="teams-header">
          <div className="teams-mark"><UsersThree size={23} aria-hidden="true" /></div>
          <div><h1 id={headingId}>OpenRemote Teams</h1><p>Your team’s Apps and members, separate from your personal workspace.</p></div>
        </header>
        {!signedIn ? (
          <section className="teams-empty">
            <h2>Sign in to use Teams</h2><p>Use your own OpenRemote account to create a team or accept an invitation.</p>
            {onAccount && <button type="button" className="pn-btn primary" onClick={onAccount}>Open Account</button>}
          </section>
        ) : !state ? (
          <p role="status">Loading your teams...</p>
        ) : state.error ? (
          <p role="status">{state.error} <button type="button" className="pn-btn" onClick={reload}>Retry</button></p>
        ) : (
          <>
            <div className="teams-toolbar">
              <h2>Your teams</h2>
              <div>
                <button type="button" className="pn-btn" aria-expanded={form === 'join'} disabled={pending} onClick={() => show(form === 'join' ? null : 'join')}>Join with code</button>
                <button type="button" className="pn-btn primary" aria-expanded={form === 'create'} disabled={pending} onClick={() => show(form === 'create' ? null : 'create')}>Create team</button>
              </div>
            </div>
            {form && (
              <form className="teams-action" onSubmit={submit}>
                <label htmlFor={id + '-field'}>{form === 'create' ? 'Team name' : 'Invite code'}</label>
                <div className="teams-form-row">
                  <input ref={formField} id={id + '-field'} value={value} required disabled={pending} maxLength={80} autoComplete="off" spellCheck={form === 'create'} onChange={(event) => { createId.current = null; setValue(event.target.value) }} />
                  <button type="submit" className="pn-btn primary" disabled={pending}>{pending ? 'Working...' : form === 'create' ? 'Create' : 'Join team'}</button>
                </div>
                {error && <p role="alert">{error}</p>}
              </form>
            )}
            {selected ? (
              <div className="teams-layout">
                <nav aria-label="Your teams" className="teams-list">
                  {teams.map((team) => <button type="button" className="teams-choice" key={team.id} aria-current={selected.id === team.id ? 'page' : undefined} onClick={() => setActive(team.id)}><span>{team.name}</span><CaretRight size={14} aria-hidden="true" /></button>)}
                </nav>
                <TeamDetail key={selected.id} team={selected} self={email} request={request} refreshDirectory={reload} revision={state} />
              </div>
            ) : (
              <section className="teams-empty">
                <h3>No teams yet</h3>
                <p>Create a team for your coworkers, or join one using the code they sent you.</p>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
