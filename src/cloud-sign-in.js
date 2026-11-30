// The daemon already created the pending authorization. A browser failure
// cannot undo it, but the same link can still be opened by hand.
export async function finishSignInHandoff(started, openPage) {
  if (!openPage || !started?.authorize_url) return started
  let opened = false
  try {
    opened = await openPage(started.authorize_url, { signIn: true })
  } catch {
    // The sign-in surfaces show the link instead.
  }
  return { ...started, opened }
}

export async function copySignInLink(link, clipboard) {
  try {
    if (!clipboard?.writeText) return false
    await clipboard.writeText(link)
    return true
  } catch {
    return false
  }
}
