// QR pairing uses the same console as account sign-in, but does not create
// an account device or send an account token to the pairing relay.
const API = 'https://api.moreweb.space/v1/openremote'
const prefix = 'openremote-guest-v1'
const roomPattern = /^[A-Za-z0-9_-]{22}$/
const secretPattern = /^[A-Za-z0-9_-]{43}$/
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const encode = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
const decode = (input) => Uint8Array.from(atob(input.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export function pairingRoute(location, history) {
  const room = new URLSearchParams(location.search).get('pair')
  if (!roomPattern.test(room ?? '')) return null
  const invite = location.hash.slice(1)
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  return { room, invite: secretPattern.test(invite) ? invite : null }
}

export function createPairedLink(room, {
  fetcher = fetch, storage = localStorage, api = API,
} = {}) {
  if (!roomPattern.test(room)) throw new Error('Invalid pairing link.')
  const storageKey = 'openremote-pairing:' + room
  let phone
  let candidate
  let clockOffset = 0
  try {
    const prior = JSON.parse(storage.getItem(storageKey))
    if (uuidPattern.test(prior?.id) && secretPattern.test(prior?.secret)) phone = prior
  } catch {}

  async function exchange(keyId, secret, payload, signal) {
    const key = await crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['encrypt', 'decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const nonce = encode(iv)
    const data = encoder.encode(JSON.stringify(payload))
    if (data.length > 1400) throw Object.assign(new Error('This request is too long for a paired connection.'), { status: 413 })
    const ciphertext = await crypto.subtle.encrypt({
      name: 'AES-GCM', iv, additionalData: encoder.encode(prefix + '/request/' + keyId),
    }, key, data)
    const response = await fetcher(api + '/g/' + room, {
      method: 'POST',
      body: JSON.stringify({ key: keyId, nonce, ciphertext: encode(ciphertext) }),
      headers: { 'Content-Type': 'application/octet-stream' },
      credentials: 'omit', cache: 'no-store', redirect: 'error',
      signal: signal ?? AbortSignal.timeout(25000),
    })
    if (!response.ok) {
      const message = response.status === 404
        ? (keyId === 'invite' ? 'That code has expired, was already used, or came from an older version. Update OpenRemote on the computer and scan a new code.' : 'This phone no longer has access. Scan a new code.')
        : response.status === 429 ? 'The connection is busy. Try again in a moment.'
          : 'Could not reach the computer. Make sure OpenRemote is running and try again.'
      throw Object.assign(new Error(message), { status: response.status })
    }
    const packet = await response.json()
    const clear = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: decode(packet.nonce),
      additionalData: encoder.encode(prefix + '/response/' + nonce),
    }, key, decode(packet.ciphertext))
    const answer = JSON.parse(decoder.decode(clear))
    if (answer.error) throw new Error(answer.error)
    return answer
  }
  const home = (credential) => exchange(credential.id, credential.secret, { op: 'home' })
  const workspace = (method, path, body, signal) => exchange(phone.id, phone.secret, {
    op: 'workspace', method, path, body, issued_at: Date.now() + clockOffset,
  }, signal)
  const validateWorkspace = (answer) => {
    if (answer.workspace !== true) {
      throw new Error('Update OpenRemote on the computer and scan a new QR code to open the web console.')
    }
    clockOffset = answer.server_time - Date.now()
    return { id: room, name: answer.computer.name, kind: 'machine', online: true }
  }
  return {
    get saved() { return Boolean(phone) },
    async connect(invite, name) {
      if (!invite) {
        if (!phone) throw new Error('Scan a code from Mobile in OpenRemote to connect.')
        return validateWorkspace(await home(phone))
      }
      candidate ??= { id: crypto.randomUUID(), secret: encode(crypto.getRandomValues(new Uint8Array(32))) }
      let answer
      try {
        answer = await exchange('invite', invite, { op: 'pair_workspace', phone: candidate.id, secret: candidate.secret, name })
      } catch (error) {
        // Only this browser has the key to recover a pairing whose reply was lost.
        try { answer = await home(candidate) } catch { throw error }
      }
      const machine = validateWorkspace(answer)
      phone = candidate
      candidate = null
      try { storage.setItem(storageKey, JSON.stringify(phone)) } catch {}
      return machine
    },
    forget() {
      storage.removeItem(storageKey)
      phone = null
    },
    fetchFor(machineId) {
      if (machineId !== room) throw new Error('This pairing is for a different computer.')
      return async (input, options = {}) => {
        if (!phone) throw new Error('This phone is not paired.')
        const url = new URL(input)
        const method = options.method ?? 'GET'
        const body = options.body ? JSON.parse(options.body) : null
        const createId = method === 'POST' && url.pathname === '/sessions' ? body?.request_id : null
        const statusPath = createId && '/paired/create/' + encodeURIComponent(createId)
        let answer
        try {
          answer = await workspace(method, url.pathname + url.search, body, options.signal)
        } catch (error) {
          if (!statusPath || options.signal?.aborted || error.status === 413) throw error
          // Never send the create a second time after an ambiguous reply.
          answer = await workspace('GET', statusPath, null, options.signal)
        }
        while (statusPath && answer.status === 202) {
          await new Promise((resolve) => setTimeout(resolve, 1400))
          options.signal?.throwIfAborted()
          answer = await workspace('GET', statusPath, null, options.signal)
        }
        return new Response(answer.status === 204 ? null : JSON.stringify(answer.body ?? null), {
          status: answer.status, headers: { 'Content-Type': 'application/json' },
        })
      }
    },
  }
}
