import { useEffect, useId, useRef, useState } from 'react'
import { ArrowClockwise, ArrowSquareOut, CaretDown, Check, Copy, Globe, X } from '@phosphor-icons/react'
import { useConsole } from './state/console.jsx'
import { useBack } from './use-back.js'
import { useDialog } from './dialog-focus.js'
import { errorCopy } from './error-copy.js'
import { addressLabel, appDeviceCode, readSignInWords } from './signin-words.js'
import { harnessName } from './harness-names.js'
import { HarnessMark } from './brand-marks.jsx'
import { relayAppAccountSignIn } from './app-accounts.js'
import { openAppSignInPage } from './app-signin.js'
import './signin.css'

export default function SignInModal(props) {
  const [attempt, setAttempt] = useState(0)
  return <SignInAttempt
    key={JSON.stringify([props.harnessId, props.deviceId, props.accountId, attempt])}
    {...props}
    onRetry={() => setAttempt((n) => n + 1)}
  />
}

function SignInAttempt({ harnessId, onDone, onRetry, deviceId = null, accountId = null, accountLabel = null, machineName = null }) {
  const { apiFor, devices, signIn, feedSignIn, stopSignIn } = useConsole()
  const titleId = useId()
  const descriptionId = useId()
  const transcriptId = useId()
  const panelRef = useRef(null)
  const relayRef = useRef(null)
  const autoOpened = useRef(false)
  const openRequest = useRef(0)
  const transcriptRef = useRef(null)
  const [view, setView] = useState(null)
  const [error, setError] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [answer, setAnswer] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [browser, setBrowser] = useState(null)
  const [copy, setCopy] = useState({})
  const [showWords, setShowWords] = useState(false)
  const copyRequest = useRef({})

  useEffect(() => {
    let cancelled = false
    // React can discard an effect before it ever paints. Don't start that
    // login, and never let a cancelled relay update a later attempt.
    Promise.resolve().then(() => {
      if (cancelled) return
      const onBeat = (beat) => { if (!cancelled) setView(beat) }
      const relay = accountId
        ? relayAppAccountSignIn(apiFor(deviceId), harnessId, accountId, onBeat)
        : signIn(harnessId, { onBeat, deviceId })
      relayRef.current = relay
      return relay.promise
    }).catch((err) => {
      if (!cancelled && !err?.cancelled) setError(errorCopy(err))
    })
    return () => {
      cancelled = true
      relayRef.current?.cancel()
      relayRef.current = null
    }
    // A login belongs to the attempt, not the current provider render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [harnessId, deviceId, accountId])

  useEffect(() => {
    if (showWords) transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight })
  }, [showWords, view?.lines?.length])

  const name = harnessName(harnessId)
  const settled = view?.done
  const ended = !!(settled || error)
  const read = readSignInWords(view?.lines)
  const address = ended || stopping ? null : read.address
  const autoAddress = address && read.autoAddress
  const deviceCode = address ? appDeviceCode(read.words, !!accountId) : null
  const where = machineName ?? devices?.find((device) => device.id === deviceId)?.name
  const expired = !settled?.ok && /timed out|expir/i.test(settled?.text ?? '')
  const stopped = settled?.text === 'stopped'
  const needsAnswer = !ended && !accountId && !deviceCode && !!view &&
    (read.words.some((line) => /\b(?:paste|enter)\b.*\bcode\b/i.test(line)) || (harnessId === 'claude' && !!address))

  const openAddress = async (target) => {
    const request = ++openRequest.current
    setBrowser({ address: target, status: 'opening' })
    let opened = false
    try { opened = await openAppSignInPage(target) } catch { /* Leave the manual options available. */ }
    if (openRequest.current === request) {
      setBrowser({ address: target, status: opened ? 'opened' : 'blocked' })
    }
  }

  useEffect(() => {
    if (!autoAddress || autoOpened.current) return
    autoOpened.current = true
    void openAddress(autoAddress)
  }, [autoAddress])

  const copyValue = async (kind, value) => {
    const request = Symbol()
    copyRequest.current[kind] = request
    let ok = false
    try {
      await navigator.clipboard.writeText(value)
      ok = true
    } catch { /* Show the original value for manual copying. */ }
    if (copyRequest.current[kind] === request) {
      setCopy((current) => ({ ...current, [kind]: { value, ok } }))
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!answer.trim() || submitting) return
    setSubmitting(true)
    setActionError(null)
    try {
      await feedSignIn(harnessId, answer.trim(), deviceId)
      setAnswer('')
    } catch (err) {
      setActionError(errorCopy(err))
    } finally {
      setSubmitting(false)
    }
  }

  const stop = () => accountId ? relayRef.current?.stop() : stopSignIn(harnessId, deviceId)
  const stopAttempt = async () => {
    setStopping(true)
    setActionError(null)
    try {
      await stop()
    } catch (err) {
      setActionError(errorCopy(err))
    } finally {
      setStopping(false)
    }
  }
  const close = () => {
    if (!ended && !stopping && !accountId && relayRef.current) stop().catch(() => {})
    onDone()
  }

  useBack(true, close)
  useDialog(panelRef, close)

  const title = settled?.ok ? `Signed in to ${name}`
    : expired ? 'Sign-in link expired'
      : stopped ? 'Sign-in stopped'
        : ended ? `Couldn't sign in to ${name}` : `Sign in to ${name}`
  const description = expired ? 'Start a new attempt to get a fresh link.'
    : settled?.ok ? 'You can return to OpenRemote.'
      : stopped ? 'You can start a new sign-in whenever you’re ready.'
        : ended ? (error || 'The App ended this attempt. Try again, or check the sign-in details.')
          : stopping ? 'Stopping this sign-in attempt.'
            : address ? deviceCode ? 'Enter the code below on the sign-in page.'
              : needsAnswer ? 'Sign in in your browser, then paste the authorization code here.'
                : 'Finish signing in in your browser, then return here.'
              : 'Waiting for the App to provide a sign-in link.'
  const browserStatus = browser?.address === address ? browser?.status : null
  const browserMessage = browserStatus === 'opened' ? 'Opened in your browser'
    : browserStatus === 'opening' ? 'Opening your browser…'
      : browserStatus === 'blocked' ? 'Couldn’t open the browser. Try again or copy the link.'
        : 'Open the page or copy the link.'
  const linkCopy = copy.link?.value === address ? copy.link : null
  const codeCopied = copy.code?.value === deviceCode && copy.code?.ok

  return (
    <div className="si-backdrop" onMouseDown={(e) => {
      if (e.target === e.currentTarget && ended) close()
    }}>
      <div className="si-modal" ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
        <header className="si-head">
          <div className="si-brand" aria-hidden="true"><HarnessMark harness={harnessId} size={22} /></div>
          <div className="si-heading">
            <h2 className="si-title" id={titleId}>{title}</h2>
            <p className="si-hint" id={descriptionId} role="status">{description}</p>
            {(accountLabel || where) && <p className="si-context">{[accountLabel, where].filter(Boolean).join(' · ')}</p>}
          </div>
          <button type="button" className="si-close" onClick={close} aria-label="Close sign-in" title="Close sign-in">
            <X size={17} />
          </button>
        </header>

        {address && (
          <section className="si-handoff" aria-label="Browser sign-in">
            <div className="si-destination">
              <Globe className="si-globe" size={20} aria-hidden="true" />
              <div className="si-destination-text">
                <div className="si-host">{addressLabel(address)}</div>
                <div className="si-browser-status" role="status">{browserMessage}</div>
              </div>
            </div>
            <div className="si-actions">
              <button type="button" className="si-button si-button--primary" onClick={() => openAddress(address)}>
                <ArrowSquareOut size={17} aria-hidden="true" /> Open page
              </button>
              <button type="button" className="si-button" onClick={() => copyValue('link', address)}>
                {linkCopy?.ok ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                {linkCopy?.ok ? 'Link copied' : 'Copy link'}
              </button>
            </div>
            {linkCopy?.ok === false && (
              <label className="si-field">
                Copy this link manually
                <input className="si-input" readOnly value={address} onFocus={(event) => event.target.select()} />
              </label>
            )}
          </section>
        )}

        {deviceCode && (
          <div className="si-device-code">
            <div className="si-field">One-time code <code>{deviceCode}</code></div>
            <button type="button" className="si-button" onClick={() => copyValue('code', deviceCode)}>
              {codeCopied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {codeCopied ? 'Code copied' : 'Copy code'}
            </button>
          </div>
        )}
        {copy.code?.value === deviceCode && copy.code?.ok === false &&
          <p className="si-hint" role="status">Couldn’t copy the code. Select and copy it manually.</p>}

        {needsAnswer && (
          <form className="si-answer" onSubmit={submit}>
            <label className="si-field">
              Authorization code
              <input className="si-input" value={answer} onChange={(e) => setAnswer(e.target.value)}
                placeholder="Paste your code here" spellCheck={false} autoComplete="off" disabled={stopping} />
            </label>
            <button type="submit" className="si-button" disabled={!answer.trim() || submitting || stopping}>
              {submitting ? 'Submitting…' : 'Submit code'}
            </button>
          </form>
        )}

        {actionError && <p className="si-hint si-hint--error" role="alert">{actionError}</p>}
        {showWords && !accountId && (
          <div id={transcriptId} className="si-transcript" ref={transcriptRef} role="region" aria-label="Sign-in details" tabIndex={0}>
            {read.words.map((line, i) => <div key={i}>{line}</div>)}
            {settled && !settled.ok && settled.text && <div>{settled.text}</div>}
          </div>
        )}

        <footer className="si-footer">
          {!accountId && (read.words.length > 0 || (settled && !settled.ok)) && (
            <button type="button" className="si-text-button" aria-expanded={showWords}
              aria-controls={showWords ? transcriptId : undefined} onClick={() => setShowWords(!showWords)}>
              <CaretDown size={14} aria-hidden="true" /> Sign-in details
            </button>
          )}
          <div className="si-footer-actions">
            {ended ? settled?.ok ? (
              <button type="button" className="si-button si-button--primary" onClick={close}>Done</button>
            ) : (
              <>
                <button type="button" className="si-button" onClick={close}>Close</button>
                <button type="button" className="si-button si-button--primary" onClick={onRetry}>
                  <ArrowClockwise size={16} aria-hidden="true" /> Try again
                </button>
              </>
            ) : (!accountId || view?.run_id) && (
              <button type="button" className="si-text-button" onClick={stopAttempt} disabled={stopping}>
                {stopping ? 'Stopping…' : 'Cancel sign-in'}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
