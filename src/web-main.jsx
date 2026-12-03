// The web console's entry: sign in, and enter the desktop console's Cloud
// mode. The browser has no daemon and no harnesses; it is a device of the
// account, and every chat runs on a machine the person picked.
//
// The desktop entry is unchanged: there the shell starts the daemon and
// reports its address. Here the page reaches the user's own machines the way
// another device would: through the account's relay, asking only what a peer
// may ask a machine for.

import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/geist-mono/400.css'
import 'katex/dist/katex.min.css'
// The tokens and the page reset, which the desktop gets from the sidebar's
// sheet and this entry gets on its own: without them every view falls back to
// the browser's serif.
import './base.css'
import './privacy.css'
import Splash from './Splash.jsx'
import LoadingStatus from './web/LoadingStatus.jsx'
import { restoreBootPrefs } from './settings.js'
import { openLinksOutside } from './platform.js'
import { loadPeer, browserDeviceName } from './web/peer.js'
import { cloudTarget, PRODUCTION } from './web/cloud.js'
import { accountTokens } from './web/account-session.js'
import { clearDevice, clearTokens, configureDashboardSession, loadDevice, loadTokens, saveDevice } from './web/session.js'
import WebShell from './web/WebShell.jsx'
import SignInSurface from './web/SignInSurface.jsx'
import PairedEntry from './web/PairedEntry.jsx'
import { pairingRoute } from './web/paired-link.js'
import RootBoundary from './RootBoundary.jsx'
import { dashboardContext, relayPopupCallback } from './web/dashboard-embed.js'
import { configureIdentityScope } from './peer/identity.js'

// Before first paint: the persisted reduce-motion, density and privacy mode,
// so the page never flashes animated, mis-spaced or readable.
restoreBootPrefs(document, window.location)
openLinksOutside(document)
function WebRoot({ embeddedAccount, dashboard }) {
  const [route, setRoute] = useState({ step: 'booting' })
  const [peer, setPeer] = useState(null)
  const [tokens, setTokens] = useState(null)
  const sessionEpoch = useRef(0)
  const target = embeddedAccount ? PRODUCTION : cloudTarget({
    search: window.location.search,
    env: window.__OPENREMOTE_CLOUD__,
  })

  // A machine picked on an earlier visit is worth exactly as much as the link
  // that carried it: without the link, or without the account tokens that got
  // this page that far, the front door is the honest place to stand again.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const link = await loadPeer()
      if (cancelled) return
      setPeer(link)
      const saved = loadDevice()
      let savedTokens = loadTokens()
      if (dashboard?.machine || !link || !saved || !savedTokens) {
        setRoute({ step: 'signin' })
        return
      }
      try {
        savedTokens = await accountTokens(target)
        await link.ensureDevice({
          api: target.api,
          accessToken: savedTokens.access,
          name: browserDeviceName(),
        })
      } catch {
        if (!cancelled) setRoute({ step: 'signin' })
        return
      }
      if (!cancelled) {
        setTokens(savedTokens)
        setRoute({ step: 'shell', machine: saved })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [target.api, target.issuer, dashboard?.machine])

  const linked = async (machine) => {
    const epoch = sessionEpoch.current
    const link = peer ?? (await loadPeer())
    let savedTokens = loadTokens()
    if (epoch !== sessionEpoch.current || !link || !savedTokens) {
      return false
    }
    setPeer(link)
    try {
      savedTokens = await accountTokens(target)
      await link.ensureDevice({
        api: target.api,
        accessToken: savedTokens.access,
        name: browserDeviceName(),
      })
    } catch {
      return false
    }
    savedTokens = loadTokens()
    if (epoch !== sessionEpoch.current || !savedTokens) return false
    saveDevice({ id: machine.id, name: machine.name })
    setTokens(savedTokens)
    setRoute({ step: 'shell', machine })
    return true
  }

  const signOut = () => {
    sessionEpoch.current++
    clearTokens()
    clearDevice()
    peer?.close?.()
    setTokens(null)
    setRoute({ step: 'signin' })
  }

  if (route.step === 'shell' && peer && tokens) {
    return (
      <StrictMode>
        <WebShell
          machine={route.machine}
          peer={peer}
          tokens={tokens}
          target={target}
          onSignOut={signOut}
          openDevices={dashboard?.openDevices}
          composerScope={embeddedAccount ? `dashboard:${embeddedAccount}` : null}
        />
      </StrictMode>
    )
  }
  return (
    <StrictMode>
      {route.step === 'booting' && <LoadingStatus full>Restoring your workspace...</LoadingStatus>}
      {route.step === 'signin' && <SignInSurface onLinked={linked} onSignOut={signOut} embeddedAccount={embeddedAccount} openDevices={dashboard?.openDevices} requestedMachine={dashboard?.machine} />}
      <Splash />
    </StrictMode>
  )
}

async function boot() {
  if (relayPopupCallback()) return
  const root = createRoot(document.getElementById('root'))
  try {
    const dashboard = await dashboardContext()
    const embeddedAccount = dashboard?.account ?? null
    configureDashboardSession(embeddedAccount)
    configureIdentityScope(embeddedAccount)
    const pairing = !embeddedAccount && pairingRoute(window.location, window.history)
    root.render(
      <RootBoundary>
        {pairing ? <PairedEntry pairing={pairing} /> : <WebRoot embeddedAccount={embeddedAccount} dashboard={dashboard} />}
      </RootBoundary>,
    )
  } catch {
    root.render(<main role="alert" className="web-embed-error">Open the console from your Moreweb Dashboard to continue.</main>)
  }
}

boot()
