import { hasTauri, openExternal } from './platform.js'

export async function openAppSignInPage(address) {
  if (hasTauri) return openExternal(address)
  // Passing "noopener" to window.open returns null even on success. A blank
  // tab lets us distinguish popup blocking, then detach it before navigating.
  const tab = window.open('about:blank', '_blank')
  if (!tab) return false
  try {
    tab.opener = null
    tab.location.replace(address)
    return true
  } catch (error) {
    tab.close()
    throw error
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Desktop and web both need the first view and every later beat. Read
// sequentially so a slow request can't deliver a stale view after completion.
export function relayAppSignIn(api, appId, { onBeat, onSettled, wait = delay } = {}) {
  const controller = new AbortController()
  const { signal } = controller
  const promise = (async () => {
    let response
    try {
      response = await api.startSignIn(appId)
    } catch (error) {
      if (signal.aborted || error?.status !== 409) throw error
      await api.stopSignIn(appId)
      await wait(400)
      if (signal.aborted) return
      response = await api.startSignIn(appId)
    }

    let view = response?.result ?? response
    let misses = 0
    while (!signal.aborted) {
      if (view) {
        onBeat?.(view)
        if (view.done) {
          await onSettled?.()
          return view
        }
      }
      await wait(800)
      if (signal.aborted) return
      try {
        view = await api.signInView(appId, signal)
        misses = 0
      } catch (error) {
        if (signal.aborted) return
        if (++misses >= 40) throw error
        view = null
      }
    }
  })()
  return { promise, cancel: () => controller.abort() }
}
