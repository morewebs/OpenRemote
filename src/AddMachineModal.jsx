// The one-time command installs OpenRemote on a Linux computer and joins it to Cloud.
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ArrowSquareOut, CaretDown, Check, Copy, Terminal, X } from '@phosphor-icons/react'
import { useConsole } from './state/console.jsx'
import { useBack } from './use-back.js'
import { useDialog } from './dialog-focus.js'
import { consoleError, errorCopy } from './error-copy.js'
import { copySignInLink } from './cloud-sign-in.js'
import { openExternal, webLink } from './platform.js'
import './add-machine.css'

export default function AddMachineModal({ onClose }) {
  useBack(true, onClose)
  const panelRef = useRef(null)
  const titleId = useId()
  const commandId = useId()
  const linkHelpId = useId()
  useDialog(panelRef, onClose)
  const { cloud, createEnrollment, devices, refreshCloud, signInCloud } = useConsole()
  const [enrollment, setEnrollment] = useState(null)
  const [error, setError] = useState(null)
  const [needsAccount, setNeedsAccount] = useState(false)
  const [signInPage, setSignInPage] = useState(null)
  const [startingSignIn, setStartingSignIn] = useState(false)
  const [linkCopy, setLinkCopy] = useState(null)
  const [copyState, setCopyState] = useState('idle')
  const [showCommand, setShowCommand] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const known = useRef(null)
  // StrictMode replays the mount effect. Never mint a second working command for it.
  const minted = useRef(false)
  const minting = useRef(false)
  const currentCommand = useRef(null)

  const mint = async () => {
    if (minting.current) return
    minting.current = true
    known.current = new Set((devices ?? []).map((d) => d.id))
    currentCommand.current = null
    setError(null)
    setNeedsAccount(false)
    setEnrollment(null)
    setCopyState('idle')
    setShowCommand(false)
    try {
      const result = await createEnrollment()
      if (typeof result?.install_command !== 'string' || !result.install_command.trim()) {
        throw consoleError('The daemon did not return an install command.')
      }
      currentCommand.current = result
      setSignInPage(null)
      setNow(Date.now())
      setEnrollment(result)
    } catch (err) {
      if (err?.code === 'cloud_sign_in_required') {
        setNeedsAccount(true)
        setSignInPage(null)
        setError(signInPage
          ? 'Cloud didn’t accept the new sign-in. Sign in again to get an install command.'
          : 'Sign in to OpenRemote Cloud to get an install command.')
      } else {
        setError(errorCopy(err))
      }
    } finally {
      minting.current = false
    }
  }

  const mintFromEffect = useEffectEvent(mint)
  useEffect(() => {
    if (minted.current) return
    minted.current = true
    mintFromEffect()
  }, [])

  // The relay can stay online while the account credential needs renewal.
  // Only a completed browser callback advances this revision.
  const signInRevision = cloud?.sign_in_revision
  const signInBaseline = signInPage?.revision
  useEffect(() => {
    if (needsAccount && Number.isSafeInteger(signInBaseline) && signInRevision > signInBaseline) {
      mintFromEffect()
    }
  }, [needsAccount, signInBaseline, signInRevision])

  const startSignIn = async () => {
    setStartingSignIn(true)
    setSignInPage(null)
    setLinkCopy(null)
    setError(null)
    try {
      const started = await signInCloud()
      const url = webLink(started?.authorize_url)
      if (!url) throw consoleError('No Cloud sign-in link was returned.')
      setSignInPage({ url, opened: Boolean(started.opened), revision: started.sign_in_revision })
      if (!Number.isSafeInteger(started.sign_in_revision)) {
        setError('Update or restart OpenRemote to finish adding a machine automatically.')
      }
    } catch (err) {
      setError(errorCopy(err))
    } finally {
      setStartingSignIn(false)
    }
  }

  const openSignInPage = async () => {
    const page = signInPage
    let opened = false
    try {
      opened = await openExternal(page.url, { signIn: true })
    } catch {
      // The same link remains available to copy.
    }
    setSignInPage((current) => current?.url === page.url ? { ...current, opened } : current)
  }

  const copyLink = async () => {
    const { url } = signInPage
    const copied = await copySignInLink(url, navigator.clipboard)
    setLinkCopy({ url, copied })
  }

  const joined = enrollment && (devices ?? []).find((d) => !known.current.has(d.id) && d.created_via === 'enrollment')
  const expired = enrollment && enrollment.expires_at > 0 && now / 1000 >= enrollment.expires_at
  const ready = enrollment && !expired

  // Check for arrivals more often than the console's normal poll while setting up.
  useEffect(() => {
    if (joined || (!enrollment && !signInPage)) return
    const tick = setInterval(() => {
      setNow(Date.now())
      refreshCloud()
    }, 2000)
    return () => clearInterval(tick)
  }, [enrollment, joined, refreshCloud, signInPage])

  const copy = async () => {
    if (enrollment.expires_at > 0 && Date.now() / 1000 >= enrollment.expires_at) {
      setNow(Date.now())
      return
    }
    try {
      await navigator.clipboard.writeText(enrollment.install_command)
      if (currentCommand.current === enrollment) setCopyState('copied')
    } catch {
      if (currentCommand.current === enrollment) {
        setCopyState('failed')
        setShowCommand(true)
      }
    }
  }

  return (
    <div
      className="dv-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="dv-modal enroll-machine"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="enroll-machine-head">
          <h2 className="dv-modal-title" id={titleId}>{joined ? 'Machine added' : 'Add a machine'}</h2>
          <button type="button" className="dv-modal-close" onClick={onClose} aria-label="Close">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        {joined ? (
          <>
            <p className="enroll-machine-description" role="status">
              <span className="pv">{joined.name}</span> joined your Cloud and can now run chats for your other devices.
            </p>
            <footer className="enroll-machine-actions">
              <button type="button" className="enroll-machine-action" onClick={onClose}>Done</button>
            </footer>
          </>
        ) : (
          <>
            {needsAccount ? (
              <>
                <p className="enroll-machine-description" role={error ? 'alert' : 'status'}>
                  {error || (startingSignIn
                    ? 'Opening Cloud sign-in…'
                    : signInPage?.opened
                      ? 'Finish signing in in your browser. The install command will appear here automatically.'
                      : 'Open the sign-in page or copy the link. The install command will appear here after you sign in.')}
                </p>
                <div className="enroll-machine-actions">
                  {signInPage ? (
                    <>
                      <button type="button" className={signInPage.opened ? 'enroll-machine-reveal' : 'enroll-machine-action'} onClick={openSignInPage}>
                        <ArrowSquareOut size={14} aria-hidden="true" /> Open page
                      </button>
                      <button type="button" className="enroll-machine-reveal" onClick={copyLink}>
                        <Copy size={14} aria-hidden="true" /> Copy link
                      </button>
                      <button type="button" className="enroll-machine-reveal" onClick={startSignIn}>New sign-in link</button>
                    </>
                  ) : (
                    <button type="button" className="enroll-machine-action" onClick={startSignIn} disabled={startingSignIn}>
                      <ArrowSquareOut size={15} aria-hidden="true" /> Sign in to Cloud
                    </button>
                  )}
                </div>
                {signInPage && linkCopy?.url === signInPage.url && (
                  linkCopy.copied ? <p className="enroll-machine-status" role="status">Link copied.</p> : (
                    <div className="enroll-machine-link">
                      <p id={linkHelpId} role="alert">Couldn’t copy automatically. Select the link to copy it.</p>
                      <input aria-describedby={linkHelpId} aria-label="Cloud sign-in link" value={signInPage.url} readOnly />
                    </div>
                  )
                )}
              </>
            ) : (
              <>
                <p className="enroll-machine-description">Run the install command in a terminal on the Linux computer you want to add.</p>
                {ready && (
                  <div className="enroll-machine-terminal">
                    <div className="enroll-machine-terminal-head">
                      <Terminal size={20} className="enroll-machine-terminal-icon" aria-hidden="true" />
                      <div>
                        <strong>Install command</strong>
                        <p>Single use · Expires after one hour</p>
                      </div>
                      <button
                        type="button"
                        className="enroll-machine-reveal"
                        aria-label={showCommand ? 'Hide install command' : 'View install command'}
                        aria-expanded={showCommand}
                        aria-controls={commandId}
                        onClick={() => setShowCommand((shown) => !shown)}
                      >
                        {showCommand ? 'Hide' : 'View'}
                        <CaretDown size={12} aria-hidden="true" />
                      </button>
                    </div>
                    <div className="enroll-machine-command" id={commandId} hidden={!showCommand}>
                      <textarea
                        aria-label="Install command"
                        readOnly
                        spellCheck={false}
                        rows={4}
                        value={enrollment.install_command}
                      />
                      <p>Keep this command private.</p>
                    </div>
                  </div>
                )}
                <div className="enroll-machine-actions">
                  {ready ? (
                    <button type="button" className="enroll-machine-action" onClick={copy}>
                      {copyState === 'copied' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                      {copyState === 'copied' ? 'Copied' : 'Copy command'}
                    </button>
                  ) : (expired || error) && (
                    <button type="button" className="enroll-machine-action" onClick={mint}>
                      {expired ? 'Get a new command' : 'Try again'}
                    </button>
                  )}
                </div>
                <p className={`enroll-machine-status${ready && copyState !== 'failed' ? ' is-waiting' : ''}`} role={error ? 'alert' : 'status'}>
                  {error || (expired
                    ? 'The command expired.'
                    : !ready
                      ? 'Preparing your install command…'
                      : copyState === 'failed'
                        ? 'Couldn’t copy automatically. You can copy the command manually.'
                        : copyState === 'copied'
                          ? 'Command copied. Waiting for the machine to join.'
                          : 'Waiting for the machine to join.')}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
