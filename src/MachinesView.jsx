// Machines: every computer in the user's Cloud. A machine runs chats for
// the other devices; a desktop that isn't one only syncs. This computer
// comes first, with the switch that makes it a machine.

import { useEffect, useState } from 'react'
import { CaretRight, Desktop, DeviceMobile, HardDrives, Plus, WarningCircle } from '@phosphor-icons/react'
import MachineModal from './MachineModal.jsx'
import AddMachineModal from './AddMachineModal.jsx'
import { useConsole } from './state/console.jsx'
import { usePrivacyMode } from './privacy.js'
import { isPhone, kindLabel, platformLabel, selfLabel } from './cloud.js'
import { list as asList, text } from './shape.js'
import './devices.css'
import './machines.css'
import { errorCopy } from './error-copy.js'

function HostDiagram() {
  return (
    <svg className="machines-host-diagram" viewBox="0 0 184 88" fill="none" aria-hidden="true">
      <path className="machines-host-link" d="M53 44h37a12 12 0 0 0 12-12v-3a9 9 0 0 1 9-9h25M90 44a12 12 0 0 1 12 12v3a9 9 0 0 0 9 9h25" />
      <rect x="7" y="21" width="46" height="46" rx="11" fill="currentColor" fillOpacity=".08" />
      <path d="M19 34h22v7H19zM19 47h22v7H19zM24 37.5h1M24 50.5h1M35 37.5h2M35 50.5h2" />
      <rect x="136" y="9" width="31" height="20" rx="3" />
      <path d="M151.5 29v5m-6 0h12" />
      <rect x="136" y="53" width="19" height="29" rx="4" />
      <path d="M144 77h3" />
      <circle cx="90" cy="44" r="3" fill="currentColor" />
    </svg>
  )
}

function DeviceRow({ device, isSelf, privacy, onOpen }) {
  const name = text(device.name) || 'Unnamed device'
  const Icon = isPhone(device) ? DeviceMobile : device.kind === 'machine' ? HardDrives : Desktop
  const platform = platformLabel(text(device.platform)) || 'Unknown platform'
  const version = text(device.app_version)
  const keyChanged = device.problem === 'key_changed'
  return (
    <li>
      <button
        type="button"
        className="machines-row"
        aria-haspopup="dialog"
        title={privacy ? undefined : name}
        onClick={onOpen}
      >
        <span className="machines-row-icon" aria-hidden="true"><Icon size={20} weight="duotone" /></span>
        <span className="machines-identity">
          <span className="machines-name">
            <span className="pv">{name}</span>
            {isSelf && <span className="machines-self-label">{selfLabel(device)}</span>}
          </span>
          <span className="machines-kind">{kindLabel(device)}</span>
        </span>
        <span className="machines-spec">
          <span>{platform === 'web' ? 'Web' : platform}</span>
          {version && version !== 'web' && <span className="machines-version">{version}</span>}
        </span>
        <span className={`machines-status${keyChanged ? ' is-warning' : device.online ? ' is-online' : ''}`}>
          {keyChanged ? (
            <><WarningCircle size={14} aria-hidden="true" /> Key changed</>
          ) : (
            <><span className="machines-dot" aria-hidden="true" /> {device.online ? 'Online' : 'Offline'}</>
          )}
        </span>
        <CaretRight className="machines-chevron" size={14} aria-hidden="true" />
      </button>
    </li>
  )
}

export default function MachinesView({ openDevice = null }) {
  const privacy = usePrivacyMode()
  const { devices, devicesAnswered, thisDevice, cloud, setDeviceKind } = useConsole()
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState(null)
  // The command palette's machine row lands here with that machine open.
  useEffect(() => {
    if (openDevice) setOpenId(openDevice.id)
  }, [openDevice?.nonce])
  const [error, setError] = useState(null)
  // The same rule the machine picker follows: a device row is daemon data,
  // so the list can be the wrong shape and a name can be missing. One bad row
  // must not throw the view that lists every machine.
  const list = asList(devices).sort(
    (a, b) => Number(b.id === thisDevice) - Number(a.id === thisDevice) || text(a.name).localeCompare(text(b.name)),
  )
  // This device's own row. The account view answers even while the device list
  // has not, and it carries the same id, name, kind and platform, so the self
  // row is not withheld from a person just because the list is still coming.
  // Unknown is not empty: an unanswered list is not an account with no devices,
  // and it must not hide the way to enrol this computer.
  const me = list.find((d) => d.id === thisDevice) ?? cloud?.device ?? null
  const hosting = me?.kind === 'machine'
  const onlineCount = list.filter((d) => d.online).length
  const open = list.find((d) => d.id === openId) ?? null

  // One flip at a time: the daemon's answer takes a moment, and a second
  // click while the first is out reads the same stale kind and sends the same
  // request twice, which is how a toggle ends up flipped back.
  const [busy, setBusy] = useState(false)
  const toggleMine = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await setDeviceKind(me.id, me.kind === 'machine' ? 'desktop' : 'machine')
    } catch (err) {
      setError(errorCopy(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="machines">
      <div className="machines-content">
        <header className="machines-head">
          <div>
            <h1>Machines</h1>
            <p>A machine runs chats for your other devices in Cloud.</p>
          </div>
          <button type="button" className="machines-action machines-add" aria-haspopup="dialog" onClick={() => setAdding(true)}>
            <Plus size={16} weight="bold" aria-hidden="true" />
            Add a machine
          </button>
        </header>
        {/* A phone runs no chats, so it is never offered as a machine. */}
        {me && me.created_via !== 'enrollment' && !isPhone(me) && (
          <section className={`machines-host${hosting ? ' is-hosting' : ''}`} aria-labelledby="machines-host-title">
            <div className="machines-host-copy">
              <div className="machines-host-heading">
                <h2 id="machines-host-title">This computer</h2>
                <span className="machines-host-state" role="status">
                  <span className="machines-host-badge" aria-hidden="true">
                    <svg viewBox="0 0 20 20" fill="none">
                      {hosting ? (
                        <path d="M7.5 10h2.25a2 2 0 0 0 2-2V7h1.75m-6 3h2.25a2 2 0 0 1 2 2v1h1.75" />
                      ) : (
                        <path d="M7.5 10h2m2.25-3h1.75m-1.75 6h1.75" />
                      )}
                      <circle className="machines-host-badge-source" cx="5.5" cy="10" r="2" />
                      <circle cx="15" cy="7" r="1.5" />
                      <circle cx="15" cy="13" r="1.5" />
                    </svg>
                  </span>
                  {hosting ? 'Hosting on' : 'Hosting off'}
                </span>
              </div>
              <p>
                {hosting
                  ? 'Your other devices can start and continue chats here while OpenRemote is open.'
                  : 'Turn on hosting to let your other devices run chats here while OpenRemote is open.'}
              </p>
              {error && <p className="machines-error" role="alert">{error}</p>}
            </div>
            <HostDiagram />
            <button type="button" className="machines-action" disabled={busy} onClick={toggleMine}>
              {hosting ? 'Stop hosting' : 'Start hosting'}
            </button>
          </section>
        )}
        <section className="machines-directory" aria-labelledby="machines-directory-title">
          <div className="machines-directory-head">
            <h2 id="machines-directory-title">Cloud devices</h2>
            <p className="machines-count" role="status">
              {devicesAnswered
                ? `${list.length} ${list.length === 1 ? 'device' : 'devices'}`
                : 'Checking your devices…'}
              {devicesAnswered && (
                <span className={`machines-count-online${onlineCount > 0 ? ' is-online' : ''}`}>
                  <span className="machines-dot" aria-hidden="true" /> {onlineCount} online
                </span>
              )}
            </p>
          </div>
          {list.length > 0 && (
            <div className="machines-roster">
              <div className="machines-columns" aria-hidden="true">
                <span>Device</span>
                <span>Platform</span>
                <span>Status</span>
              </div>
              <ul className="machines-list" aria-labelledby="machines-directory-title">
                {list.map((device) => (
                  <DeviceRow
                    key={device.id}
                    device={device}
                    isSelf={device.id === thisDevice}
                    privacy={privacy}
                    onOpen={() => setOpenId(device.id)}
                  />
                ))}
              </ul>
            </div>
          )}
          {devicesAnswered && list.length === 0 && (
            <p className="machines-empty">No Cloud devices yet. Add a machine to run chats from your other devices.</p>
          )}
        </section>
      </div>
      {adding && <AddMachineModal onClose={() => setAdding(false)} />}
      {open && <MachineModal device={open} onClose={() => setOpenId(null)} />}
    </div>
  )
}
