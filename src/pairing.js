// Phone pairing on the desktop side: the client for the daemon's pairing
// routes, and the small rules the surface needs in words.
//
// The daemon owns the live invite, the outbound relay connection, and the
// enrolled phones. The console only calls the owner API on loopback.

import { loadConnection } from './api/daemon.js'

const TIMEOUT_MS = 10000

async function call(method, path) {
  const { url, token } = loadConnection()
  if (!url || !token) {
    throw new Error('The console is not connected to its daemon yet.')
  }
  // Manual entry often omits the scheme; without one, fetch reads the
  // address as a relative path and fails confusingly.
  const base = /^https?:\/\//.test(url) ? url : `http://${url}`
  let response
  try {
    response = await fetch(`${base.replace(/\/+$/, '')}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('The daemon did not answer in time')
    }
    throw err
  }
  const text = await response.text()
  let json = null
  let unreadable = false
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    unreadable = true
  }
  if (!response.ok) {
    // The daemon writes a sentence a person can read; keep it, and carry
    // the status so the surface can tell "no such phone" from "not now".
    const error = new Error(json?.error ?? `HTTP ${response.status}`)
    error.status = response.status
    throw error
  }
  // A success whose body could not be read is not an empty answer: a cut-off body used
  // to arrive as `{}`, which the section drew as "No phones paired" while the daemon may
  // have listed several. The same guard as api/daemon.js, for the same reason.
  if (unreadable) {
    const error = new Error('The daemon answered, but its answer could not be read')
    error.status = response.status
    throw error
  }
  return json ?? {}
}

async function guestView(method, path) {
  const result = await call(method, path)
  if (!Array.isArray(result.phones) || typeof result.invite_active !== 'boolean'
    || typeof result.relay_online !== 'boolean') {
    throw new Error('OpenRemote could not read its relay guest state. Make sure the app and daemon are up to date.')
  }
  return result
}

// Minting a new code replaces the previous one, so don't retry writes here.
export function pairingApi() {
  return {
    start: async () => {
      const result = await guestView('POST', '/pairing/workspace-code')
      if (typeof result.url !== 'string' || !Number.isFinite(result.expires_at)) {
        throw new Error('OpenRemote could not read the new pairing code. Try again.')
      }
      return result
    },
    cancel: () => guestView('POST', '/pairing/cancel'),
    phones: () => guestView('GET', '/pairing/phones'),
    revoke: (id) => guestView('POST', `/pairing/phones/${encodeURIComponent(id)}/revoke`),
  }
}

// The characters `is_invisible` in daemon/crates/openremote-daemon/src/pairing.rs
// drops from a name before it stores one: the control characters (Cc) and the
// format characters (Cf), the soft hyphen, the bidi embeddings, overrides and
// isolates, the zero-width joiners, the byte-order mark. A right-to-left
// override left in a device name reorders the rest of the row it is drawn in,
// on the desktop's phone list and on the phone's own page, so both surfaces
// drop the same set or they disagree about what a name is. Written out as
// ranges, like the daemon's table, rather than as \p{Cf}: a property depends
// on the engine's Unicode version and could drift from that table while still
// looking identical in review.
//
// The five whitespace controls (tab, newline, vertical tab, form feed, carriage
// return) are the one omission, and they are left out on purpose: this console
// draws those as a single space, which is its one-line rule, while the daemon
// drops them. A name the daemon stored has already had them dropped, so a name
// that reaches this function with one in it is not a name the daemon keeps, and
// the two rules cannot meet on the same name and disagree about it.
const INVISIBLE = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\u{110BD}\u{110CD}\u{13430}-\u{1343F}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0001}\u{E0020}-\u{E007F}]/gu

/**
 * A phone name as this console will show it, mirroring `clean_name`: the
 * invisible characters stripped, at most 40 characters, then trimmed, then
 * `Phone` when nothing is left. Stripping rather than replacing is the
 * daemon's rule too, so a hidden character can never become a visible column
 * of its own, and the 40 comes before the trim as it does there, so a name of
 * forty invisibles plus a word keeps the word.
 */
export function phoneName(raw) {
  const stripped = String(raw ?? '').replace(INVISIBLE, '')
  // Rust counts characters where a JS string counts UTF-16 units, so 40 emoji
  // is 40 on the daemon and 20 here without the array step.
  const capped = Array.from(stripped).slice(0, 40).join('')
  const clean = capped.replace(/\s+/g, ' ').trim()
  return clean || 'Phone'
}

/** How long the code has left, as a clock: 4:07, or Expired. */
export function remainingLabel(expiresAt, now = Date.now()) {
  // Rounded up, so the label never claims less time than the code has: rounding to the
  // nearest second called a code with 0.4 s left "Expired" while it still worked, and
  // printed "1:00" for one with 59.6 s, a minute the person did not get.
  const left = Math.max(0, Math.ceil((Number(expiresAt) - now) / 1000))
  if (!Number.isFinite(left) || left <= 0) return 'Expired'
  const minutes = Math.floor(left / 60)
  const seconds = String(left % 60).padStart(2, '0')
  return `Expires in ${minutes}:${seconds}`
}

/** When a phone joined, in the console's own shorthand. */
export function pairedLabel(phone, now = Date.now()) {
  const pairedAt = Number(phone?.paired_at)
  if (!Number.isFinite(pairedAt) || pairedAt <= 0) return 'Paired'
  const minutes = Math.round((now - pairedAt) / 60_000)
  if (minutes < 1) return 'Paired just now'
  if (minutes < 60) return `Paired ${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Paired ${hours} h ago`
  return `Paired ${Math.round(hours / 24)} d ago`
}

/**
 * A failure in the words the surface shows. The daemon's own sentence wins
 * when there is one: it knows whether the relay or local storage failed.
 */
export function pairingError(err) {
  if (err?.status === 404) return err.message || 'That phone is not paired with this computer.'
  if (err?.status === 409) return err.message || 'This computer cannot pair a phone right now.'
  if (err?.message === 'The daemon did not answer in time') {
    return 'The daemon did not answer in time. Try again.'
  }
  if (err?.message === 'The console is not connected to its daemon yet.') return err.message
  if (err instanceof TypeError) return 'The console could not reach its daemon.'
  return err?.message || 'Pairing failed.'
}
