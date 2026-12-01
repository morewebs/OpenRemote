// One device of the user's Cloud: what it is and a link to its Apps. Removing a
// device takes it out of the Cloud: the chats it ran stay on it until they
// are deleted there, and its Local chats stay. Leaving Cloud from this
// computer is the one that deletes anything now - the synced copies held
// here - and the confirm says how many.

import { useRef, useState } from 'react'
import { Trash, X } from '@phosphor-icons/react'
import HarnessManagerModal from './HarnessManagerModal.jsx'
import { useConsole } from './state/console.jsx'
import { useBack } from './use-back.js'
import { useDialog } from './dialog-focus.js'
import { isPhone, kindLabel, platformLabel, selfLabel } from './cloud.js'
import { errorCopy } from './error-copy.js'

function seen(device) {
  if (device.online) return 'Online now'
  if (!device.last_seen_at) return 'Offline'
  const when = new Date(device.last_seen_at * 1000)
  return `Offline · last seen ${when.toLocaleString()}`
}

export default function MachineModal({ device, onClose }) {
  useBack(true, onClose)
  const panelRef = useRef(null)
  useDialog(panelRef, onClose)
  const { sessions, thisDevice, setDeviceKind, removeDevice } = useConsole()
  const [managingApps, setManagingApps] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const isMe = device.id === thisDevice
  const canManageApps = !isPhone(device) && (isMe || device.kind === 'machine')
  // Leaving Cloud here deletes all synced copies, even those that run elsewhere.
  // Removing another device only concerns that device's chats.
  let affectedChats = 0
  if (confirmRemove) {
    for (const { executor } of sessions ?? []) {
      if (isMe ? executor : executor === device.id) affectedChats++
    }
  }
  const chatCount = (n) => `${n} synced ${n === 1 ? 'chat' : 'chats'}`

  const act = async (action) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorCopy(err))
    } finally {
      setBusy(false)
    }
  }

  const canChangeKind = device.created_via !== 'enrollment'

  return (
    <div
      className="dv-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="dv-modal dv-devmodal" ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={device.name}>
        <div className="dv-modal-head">
          <h2 className="dv-modal-title pv">{device.name}</h2>
          <button className="dv-modal-close" onClick={onClose} title="Close">
            <X size={14} weight="bold" />
          </button>
        </div>
        <p className="dv-modal-hint">
          {[platformLabel(device.platform), kindLabel(device), device.app_version]
            .filter(Boolean)
            .join(' · ')}
          {' · '}
          {isMe ? selfLabel(device) : seen(device)}
        </p>
        {device.problem === 'key_changed' && (
          <p className="dv-error">
            This device's key changed since it joined, so nothing connects to it. Remove it and add it again.
          </p>
        )}

        {canManageApps && (
          <div className="dv-label-row">
            <span>Apps</span>
            <button type="button" className="dv-act" onClick={() => setManagingApps(true)}>Manage apps</button>
          </div>
        )}

        {error && <p className="dv-error">{error}</p>}

        <div className="dv-actions">
          {canChangeKind && !isMe && !isPhone(device) && (
            <button
              className={`dv-act${device.kind === 'machine' ? '' : ' primary'}`}
              disabled={busy}
              onClick={() => act(() => setDeviceKind(device.id, device.kind === 'machine' ? 'desktop' : 'machine'))}
              title={device.kind === 'machine' ? 'Your other devices stop starting chats on it; it stays in your Cloud' : 'Let your other devices run chats on it'}
            >
              {device.kind === 'machine' ? 'Stop running chats for other devices' : 'Make it a machine'}
            </button>
          )}
          {confirmRemove ? (
            <>
              {/* The safe answer first: the eye, the cursor and the Tab order
                  all reach "Keep" before the press that leaves. */}
              <button className="dv-act" onClick={() => setConfirmRemove(false)}>
                Keep
              </button>
              <button
                className="dv-act"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await removeDevice(device.id)
                    onClose()
                  })
                }
              >
                <Trash size={14} />
                {isMe ? 'Leave Cloud' : 'Remove'}
              </button>
            </>
          ) : (
            <button
              className="dv-act"
              onClick={() => setConfirmRemove(true)}
              title={
                isMe
                  ? `Take ${selfLabel(device).toLowerCase()} out of your Cloud`
                  : 'Take it out of your Cloud. The chats it ran stay on it, and its Local chats stay.'
              }
            >
              <Trash size={14} />
              {isMe ? `Remove ${selfLabel(device).toLowerCase()}` : 'Remove'}
            </button>
          )}
        </div>
        {confirmRemove && (
          <p className="dv-modal-hint">
            {isMe && isPhone(device)
              ? `This phone leaves your Cloud and deletes its ${chatCount(affectedChats)} here. Its Local chats stay.`
              : isMe
                ? `This computer leaves your Cloud and deletes its ${chatCount(affectedChats)} here. Its Local chats stay.`
                : affectedChats === 0
                  ? <><span className="pv">{device.name}</span> leaves your Cloud. Its copies of synced chats stay on it until they are deleted there. Its Local chats stay.</>
                  : <><span className="pv">{device.name}</span> leaves your Cloud. Its {chatCount(affectedChats)} stay on it until they are deleted there, and they stay listed in Cloud chats. Its Local chats stay.</>}
          </p>
        )}
      </div>
      {managingApps && (
        <HarnessManagerModal
          initialDeviceId={isMe ? null : device.id}
          onClose={() => setManagingApps(false)}
          stacked
        />
      )}
    </div>
  )
}
