import { useEffect, useState } from 'react'
import { ArrowCircleUp, ArrowClockwise, CheckCircle, CircleNotch } from '@phosphor-icons/react'
import { invoke } from '@tauri-apps/api/core'
import { androidUpdateActions } from './android-updates.js'
import { openExternal } from './platform.js'

const distribution = import.meta.env.VITE_ANDROID_DISTRIBUTION
const nightly = distribution === 'github-nightly'
const actions = androidUpdateActions(distribution, { invoke, openUrl: openExternal })

export default function AndroidUpdateBadge({ version }) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ status: 'checking' })
  const [installing, setInstalling] = useState(false)
  const [installNote, setInstallNote] = useState(null)
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15_000)
    setState({ status: 'checking' })
    actions.check(version, { signal: controller.signal })
      .then((update) => { if (active) setState({ status: update ? 'available' : 'current', update }) })
      .catch(() => { if (active) setState({ status: 'error' }) })
      .finally(() => clearTimeout(timeout))
    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [version, attempt])

  const retry = () => setAttempt((n) => n + 1)
  const install = async () => {
    setInstalling(true)
    setInstallNote(null)
    try {
      const result = await actions.install(state.update)
      if (result.permissionRequired) setInstallNote('Allow OpenRemote Nightly to install apps, then tap Update again.')
    } catch (error) {
      setInstallNote(typeof error === 'string' ? error : 'Could not open the installer. Tap Update to retry.')
    } finally {
      setInstalling(false)
    }
  }
  return (
    <span className="ab-update-status" role="status" aria-live="polite">
      {state.status === 'checking' ? (
        <span className="ab-update-badge" aria-busy="true">
          <CircleNotch className="ab-update-spinner" size={16} aria-hidden="true" /> Checking…
        </span>
      ) : state.status === 'current' ? (
        <span className="ab-update-badge">
          <CheckCircle size={16} weight="fill" aria-hidden="true" /> Up to date
        </span>
      ) : state.status === 'available' ? (
        <button
          type="button"
          className="ab-update-badge ab-update-badge--available"
          title={`Download OpenRemote ${state.update.version}. Android will ask you to install the APK.`}
          aria-label={`Update to OpenRemote ${state.update.version}`}
          disabled={installing}
          onClick={install}
        >
          {installing
            ? <><CircleNotch className="ab-update-spinner" size={16} aria-hidden="true" /> Downloading…</>
            : <><ArrowCircleUp size={16} weight="fill" aria-hidden="true" /> {nightly ? 'Install update' : 'Update available'}</>}
        </button>
      ) : (
        <button type="button" className="ab-update-badge" onClick={retry} title="Couldn't check for updates. Tap to retry.">
          <ArrowClockwise size={16} aria-hidden="true" /> Retry check
        </button>
      )}
      {installNote && <span className="ab-update-note">{installNote}</span>}
    </span>
  )
}
