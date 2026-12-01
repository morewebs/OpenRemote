// The harness's sign-in words, read rather than rewritten.
//
// A CLI prints a wall of text when it wants a person to sign in: a notice
// about the local server it started, an authorize address that can be several
// hundred characters long, sometimes a hint for headless machines. The console
// keeps every word the harness said - it never paraphrases - and lifts the two
// things a person acts on: the address to open, and the aside they might need.
// Pure, so the reading is tested without a DOM.

// An address in running text, with the punctuation a sentence puts after it
// taken off: a full stop is part of the sentence, not part of the URL.
const ADDRESS = /https?:\/\/[^\s"'<>]+/gi
const TRAILING = /[.,;:!?)\]]+$/
const LOOPBACK = /(?:^(?:localhost\.?|0\.0\.0\.0|\[::1\]|\[::\])$|^127\.)/i

// The callback server the App just started is not the page to open. Prefer
// authorization or device verification URLs to help links in the transcript.
function findAddress(words) {
  let best = null
  for (const line of words ?? []) {
    if (typeof line !== 'string') continue
    for (const match of line.match(ADDRESS) ?? []) {
      const address = match.replace(TRAILING, '')
      let url
      try { url = new URL(address) } catch { continue }
      if (LOOPBACK.test(url.hostname) || url.username || url.password) continue
      const oauth = url.searchParams.has('redirect_uri') || url.searchParams.has('code_challenge')
      const signIn = /\b(?:oauth2?|auth|authorize|device|login|sign-?in|verify|activate)\b/i.test(url.pathname)
      const instruction = /\b(?:sign[ -]?in|log[ -]?in|authenticate|authorize|verification)\b/i.test(line.replace(ADDRESS, ''))
      const rank = oauth ? 3 : signIn ? 2 : instruction ? 1 : 0
      if (!best || rank > best.rank || (rank === best.rank && address.length > best.address.length)) {
        best = { address, rank }
      }
    }
  }
  return best
}

export function addressToOpen(words) {
  return findAddress(words)?.address ?? null
}

export function appDeviceCode(words, managed) {
  for (const [index, raw] of words.entries()) {
    const line = raw.trim()
    const prompted = /\b(?:one-time|verification|device|enter)\b.*\bcode\b/i
    const inline = line.match(/:\s*([A-Z0-9][A-Z0-9-]{5,15})$/)
    if (inline && prompted.test(line.slice(0, inline.index))) return inline[1]
    if (/^[A-Z0-9][A-Z0-9-]{5,15}$/.test(line) &&
      (managed || prompted.test(words[index - 1] ?? ''))) return line
  }
  return null
}

// What a person needs to know before the address: the harness's own aside about
// a machine with no desktop, which changes what they should do. Returned
// verbatim, because it is the CLI's sentence.
export function asideAbout(words) {
  for (const line of words ?? []) {
    if (typeof line !== 'string') continue
    if (/\b(headless|remote)\b/i.test(line)) return line.trim()
  }
  return null
}

// The address as a person reads it: the host it belongs to, because the rest
// is a query string no one can hold in their head.
export function addressLabel(address) {
  const text = String(address ?? '')
  const match = text.match(/^https?:\/\/([^/?#]+)/i)
  return match ? match[1] : text
}

// The whole reading: the address, the aside, and every line as it came.
export function readSignInWords(lines) {
  const words = Array.isArray(lines) ? lines.filter((line) => typeof line === 'string') : []
  const found = findAddress(words)
  const address = found?.address ?? null
  const autoAddress = found?.rank > 0 && /^https:\/\//i.test(address) ? address : null
  return { address, autoAddress, aside: asideAbout(words), words }
}
