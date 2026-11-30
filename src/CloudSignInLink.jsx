import { useState } from 'react'
import { Copy } from '@phosphor-icons/react'
import { copySignInLink } from './cloud-sign-in.js'

export const SIGN_IN_LINK_GUIDANCE = 'The sign-in page did not open. Copy the link below and open it in your browser on this device.'

export default function CloudSignInLink({ link, inRow = false }) {
  const [result, setResult] = useState(null)
  const copy = async () => {
    setResult(await copySignInLink(link, navigator.clipboard) ? 'copied' : 'failed')
  }
  return (
    <>
      <div className={inRow ? 'pn-row' : 'cm-linkbox'}>
        <code className={inRow ? 'pn-command pn-sign-in-link' : 'cm-linktext'}>{link}</code>
        <button type="button" className={inRow ? 'pn-btn' : 'cm-back cm-copy'} onClick={copy}>
          {!inRow && <Copy size={13} />}
          Copy link
        </button>
      </div>
      {result && (
        <p className={inRow ? 'pn-error' : 'cm-error'} role={result === 'failed' ? 'alert' : 'status'}>
          {result === 'failed' ? 'The link could not be copied. Select it above and copy it by hand.' : 'Link copied.'}
        </p>
      )}
    </>
  )
}
