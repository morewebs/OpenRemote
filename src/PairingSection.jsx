import { memo, useEffect, useRef, useState } from 'react'
import {
  Check, CopySimple, DeviceMobile, GlobeSimple, QrCode, ShieldCheck, Timer,
} from '@phosphor-icons/react'
import LoadingIndicator from './LoadingIndicator.jsx'
import { pairedLabel, pairingApi, pairingError, phoneName, remainingLabel } from './pairing.js'
import { qrRows } from './qr.js'
import './pairing.css'

const api = pairingApi()
const POLL_MS = 3000
const QUIET = 4

const GuestCode = memo(function GuestCode({ url }) {
  let rows
  try {
    rows = qrRows(url)
  } catch {
    return <div className="guest-code guest-code--fallback">Use the pairing link instead.</div>
  }
  const side = rows.length + QUIET * 2
  const path = rows.flatMap((row, y) => row.flatMap((on, x) => on ? [`M${x + QUIET},${y + QUIET}h1v1h-1z`] : [])).join('')
  return (
    <svg className="guest-code" viewBox={`0 0 ${side} ${side}`} role="img" aria-label="Guest pairing QR code">
      <rect width={side} height={side} fill="#fff" />
      <path d={path} fill="#111" shapeRendering="crispEdges" />
    </svg>
  )
})

export default function PairingSection() {
  const [snapshot, setSnapshot] = useState(null)
  const [live, setLive] = useState(null)
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [listError, setListError] = useState(null)
  const [status, setStatus] = useState(null)
  const [copied, setCopied] = useState(false)
  const [showLink, setShowLink] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [allowWorkspace, setAllowWorkspace] = useState(false)
  const actionFocus = useRef(null)
  const scanHeading = useRef(null)
  const createButton = useRef(null)
  const guests = snapshot?.phones

  useEffect(() => {
    if (busy) return undefined
    let disposed = false
    let timer
    const read = async () => {
      try {
        const next = await api.phones()
        if (disposed) return
        setSnapshot(next)
        setListError(null)
        if (live && !next.invite_active) {
          const joined = next.phones.find((phone) => !live.known.has(phone.id))
          setStatus(joined ? `${phoneName(joined.name)} paired with this computer.`
            : 'This code is no longer active. Create a new one to connect a phone.')
          setLive(null)
        }
      } catch (err) {
        if (!disposed) setListError(pairingError(err))
      } finally {
        if (!disposed) timer = setTimeout(read, POLL_MS)
      }
    }
    read()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [busy, live])

  useEffect(() => {
    if (!live) return undefined
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [live])

  const clock = live && remainingLabel(live.expires_at, now)
  const active = live && clock !== 'Expired'
  useEffect(() => {
    if (busy || !actionFocus.current) return
    const target = actionFocus.current === 'scan' ? scanHeading : createButton
    actionFocus.current = null
    target.current?.focus()
  }, [busy, active])

  async function change(action, id) {
    setBusy(action)
    setError(null)
    setStatus(null)
    try {
      const answer = await api[action](id)
      setSnapshot(answer)
      setListError(null)
      if (action === 'start') {
        setAllowWorkspace(false)
        actionFocus.current = 'scan'
        setCopied(false)
        setShowLink(false)
        setNow(Date.now())
        setLive({ ...answer, known: new Set(answer.phones.map((phone) => phone.id)) })
      } else if (action === 'cancel') {
        actionFocus.current = 'create'
        setLive(null)
        setStatus('Pairing code canceled.')
      }
    } catch (err) {
      if (action !== 'revoke' || err?.status !== 404) setError(pairingError(err))
    } finally {
      setBusy(null)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(live.url)
      setCopied(true)
    } catch {
      setShowLink(true)
    }
  }

  return (
    <section className="guest-access" aria-labelledby="guest-heading">
      <header className="guest-section-head">
        <span className="guest-mark" aria-hidden="true"><ShieldCheck size={21} weight="duotone" /></span>
        <div>
          <h2 id="guest-heading">QR pairing</h2>
          <p>Connect a phone from any network without signing in.</p>
        </div>
      </header>

      <div className={active ? 'guest-pair guest-pair--scan' : 'guest-pair'}>
        {active && <GuestCode url={live.url} />}
        <div className="guest-pair-body">
          <div className="guest-relay"><GlobeSimple size={15} aria-hidden="true" /> moreweb relay</div>
          <h3 ref={scanHeading} tabIndex={active ? -1 : undefined}>
            {active ? 'Scan with your phone’s camera' : 'Pair a phone'}
          </h3>
          {active ? (
            <>
              <p>Open the link on your phone and choose <strong>Connect phone</strong>.</p>
              <div className="guest-clock">
                <Timer size={15} aria-hidden="true" /> {clock}
              </div>
              {snapshot && !snapshot.relay_online && <p role="status">Reconnecting to the relay…</p>}
              <div className="guest-actions">
                <button type="button" className="pn-btn" disabled={!!busy} onClick={copyLink}>
                  {copied ? <Check size={15} /> : <CopySimple size={15} />} {copied ? 'Link copied' : 'Copy link'}
                </button>
                <button type="button" className="pn-btn" disabled={!!busy} onClick={() => change('cancel')}>
                  Cancel code
                </button>
              </div>
              {showLink && (
                <input className="guest-link pv" aria-label="Pairing link" readOnly value={live.url}
                  onFocus={(event) => event.target.select()} />
              )}
            </>
          ) : (
            <>
              <p>Use the OpenRemote Web console without signing in. Share the code only with someone you trust to use this computer’s Apps and chats.</p>
              <label className="guest-workspace-consent">
                <input type="checkbox" checked={allowWorkspace}
                  onChange={(event) => setAllowWorkspace(event.target.checked)} />
                Allow this phone to read and send messages to local chats
              </label>
              <div className="guest-actions">
                <button type="button" className="pn-btn guest-primary" ref={createButton}
                  disabled={!!busy || !allowWorkspace} onClick={() => change('start')}>
                  {busy === 'start' ? <LoadingIndicator label="Creating code" size="small" /> : (
                    <><QrCode size={16} aria-hidden="true" /> {live ? 'Create a new code' : 'Create pairing code'}</>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {status && <p className="guest-feedback guest-success" role="status">{status}</p>}
      {error && <p className="guest-feedback guest-error" role="alert">{error}</p>}

      <div className="guest-roster">
        <div className="guest-roster-head">
          <h3>Paired phones</h3>
          {guests?.length > 0 && !listError && (
            <span className="guest-status">
              <span className={`dv-dot dv-dot--${snapshot.relay_online ? 'online' : 'offline'}`} />
              {snapshot.relay_online ? 'Relay connected' : 'Relay disconnected'}
            </span>
          )}
        </div>
        {listError ? <p className="guest-feedback guest-error" role="alert">{listError}</p>
          : snapshot?.notice ? <p className="guest-feedback" role="status">{snapshot.notice}</p>
          : !guests ? <LoadingIndicator label="Loading paired phones" size="small" />
          : guests.length === 0 ? <p className="guest-empty">No paired phones yet.</p> : null}
        {guests?.length > 0 && (
          <ul className="guest-list">
            {guests.map((phone) => (
              <li key={phone.id} className="mobile-device">
                <span className="mobile-device-icon"><DeviceMobile size={19} aria-hidden="true" /></span>
                <span className="mobile-device-copy">
                  <span className="mobile-device-name pv">{phoneName(phone.name)}</span>
                  <span className="mobile-device-detail">{pairedLabel(phone, Date.now())}</span>
                </span>
                <span className="guest-actions"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setConfirm(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && confirm === phone.id) {
                      event.stopPropagation()
                      setConfirm(null)
                    }
                  }}>
                  {confirm === phone.id ? (
                    <>
                      <button type="button" className="pn-btn" autoFocus
                        onClick={() => setConfirm(null)}>Keep</button>
                      <button type="button" className="pn-btn pn-btn--danger" disabled={!!busy}
                        onClick={() => { setConfirm(null); change('revoke', phone.id) }}>Remove access</button>
                    </>
                  ) : (
                    <button type="button" className="pn-btn" disabled={!!busy}
                      onClick={() => setConfirm(phone.id)}>Remove</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
