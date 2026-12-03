// The dashboard chooses the account; OpenRemote still receives its own OAuth
// grant and checks the account at the issuer. No tokens cross the frame seam.
export const DASHBOARD_ORIGIN = 'https://dash.moreweb.space'
const READY = 'moreweb:openremote:ready'
const INIT = 'moreweb:openremote:account'
const REGISTERED_DEVICES = 'moreweb:openremote:devices'
const POPUP_STATE = 'openremote-dashboard-popup'
const STATE = /^[A-Za-z0-9_-]{22}$/
const channelName = (state) => 'openremote-dashboard:' + state

export function dashboardContext(win = window, timeout = 10000) {
  if (win.parent === win) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const receive = (event) => {
      if (event.origin !== DASHBOARD_ORIGIN || event.source !== win.parent ||
          event.data?.type !== INIT || typeof event.data.account !== 'string' ||
          !event.data.account || event.data.account.length > 200) return
      finish()
      resolve({
        account: event.data.account,
        // Only offer the action if this parent implements it. The web console
        // and dashboard roll out separately and old pages may still be open.
        openDevices: event.data.devicesPage === true
          ? () => win.parent.postMessage({ type: REGISTERED_DEVICES }, DASHBOARD_ORIGIN)
          : null,
        machine: event.data.devicesPage === true && typeof event.data.machine === 'string' ? event.data.machine : null,
      })
    }
    const timer = win.setTimeout(() => {
      finish()
      reject(new Error('Open the console from your Moreweb Dashboard to continue.'))
    }, timeout)
    const finish = () => {
      win.clearTimeout(timer)
      win.removeEventListener('message', receive)
    }
    win.addEventListener('message', receive)
    win.parent.postMessage({ type: READY, machineRoute: true }, DASHBOARD_ORIGIN)
  })
}

export function relayPopupCallback(win = window) {
  if (win.parent !== win) return false
  let expected
  try { expected = win.sessionStorage.getItem(POPUP_STATE) } catch { return false }
  if (!expected || !STATE.test(expected)) return false
  const params = new URLSearchParams(win.location.search)
  if (params.get('state') !== expected || !(params.has('code') || params.has('error'))) return false
  win.sessionStorage.removeItem(POPUP_STATE)
  const channel = new win.BroadcastChannel(channelName(expected))
  channel.postMessage(win.location.search)
  channel.close()
  win.history.replaceState(null, '', win.location.pathname)
  // Browser-opened OAuth windows normally close themselves. The text is
  // still useful in browsers that deny the close after an identity redirect.
  const status = win.document.createElement('p')
  status.setAttribute('role', 'status')
  status.textContent = 'Return to your Moreweb Dashboard. You can close this window.'
  win.document.body.replaceChildren(status)
  win.close()
  return true
}

export function dashboardPopup(state, win = window) {
  if (!STATE.test(state) || typeof win.BroadcastChannel !== 'function') {
    throw new Error('This browser cannot open the sign-in window. Open the console in a new tab instead.')
  }
  const popup = win.open('about:blank', '_blank', 'popup,width=560,height=760')
  if (!popup) throw new Error('Allow pop-ups for OpenRemote, then try again.')
  let channel
  try {
    popup.sessionStorage.setItem(POPUP_STATE, state)
    popup.opener = null
    channel = new win.BroadcastChannel(channelName(state))
  } catch (error) {
    popup.close()
    throw error
  }
  let cancelled = false
  let stop = null
  const abort = () => Object.assign(new Error('Console connection cancelled.'), { name: 'AbortError' })
  return {
    close() {
      cancelled = true
      stop?.()
      channel.close()
      popup.close()
    },
    authorize(url) {
      if (cancelled) return Promise.reject(abort())
      return new Promise((resolve, reject) => {
        const finish = () => {
          win.clearTimeout(timer)
          channel.close()
          stop = null
        }
        const timer = win.setTimeout(() => {
          finish()
          popup.close()
          reject(new Error('The sign-in window did not finish. Try again.'))
        }, 120000)
        stop = () => { finish(); reject(abort()) }
        channel.onmessage = ({ data }) => {
          if (typeof data !== 'string' || !data.startsWith('?')) return
          const params = new URLSearchParams(data)
          if (params.get('state') !== state || !(params.has('code') || params.has('error'))) return
          finish()
          resolve(params)
        }
        try { popup.location.replace(url) } catch (error) { finish(); reject(error) }
      })
    },
  }
}

export async function assertDashboardAccount(expected, issuer, access, fetcher = fetch) {
  if (!expected) return
  const res = await fetcher(issuer + '/oauth/userinfo', {
    headers: { Authorization: 'Bearer ' + access },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error('Moreweb could not verify the console account. Try connecting again.')
  const account = await res.json()
  if (account?.sub !== expected) {
    throw new Error('Use the same Moreweb account that is signed in to your dashboard.')
  }
}
