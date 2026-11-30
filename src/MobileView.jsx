import { useState } from 'react'
import { CaretRight, Cloud, DeviceMobile } from '@phosphor-icons/react'
import { isMobile } from './platform.js'
import MachineModal from './MachineModal.jsx'
import CloudStateRow from './CloudStateRow.jsx'
import PairingSection from './PairingSection.jsx'
import LoadingIndicator from './LoadingIndicator.jsx'
import { useConsole } from './state/console.jsx'
import { usePrivacyMode } from './privacy.js'
import { isPhone, platformLabel, selfLabel, signedIn } from './cloud.js'
import './devices.css'
import './panels.css'

function NoPhonesYet() {
  return (
    <div className="pn-list pn-list--tight">
      <div className="pn-row">
        <div>
          <div className="pn-name">No phones in your Cloud yet.</div>
          <div className="pn-detail">
            {isMobile
              ? 'A Cloud phone lists the chats you sync and can drive your machines.'
              : 'Install OpenRemote on the phone and sign in with the same account. It lists the chats you sync and can drive your machines.'}
          </div>
        </div>
      </div>
    </div>
  )
}

function CheckingPhones() {
  return <LoadingIndicator label="Loading Cloud phones" size="small" />
}

export default function MobileView({ onOpenChat }) {
  const privacy = usePrivacyMode()
  const { devices, devicesAnswered, thisDevice, cloud, connection } = useConsole()
  const [openId, setOpenId] = useState(null)
  const inCloud = signedIn(cloud)
  const phones = (devices ?? []).filter(isPhone)
  const open = phones.find((d) => d.id === openId) ?? null
  const stalled = !devicesAnswered && connection?.state === 'error'

  return (
    <div className="devices mobile-view">
      <div className="mobile-shell">
        <header className="dv-head">
          <h1 className="dv-title">Mobile</h1>
          <p className="dv-meta">Manage the phones that can connect to OpenRemote.</p>
        </header>

        {!isMobile && <PairingSection />}

        <section className="mobile-cloud" aria-labelledby="cloud-phones-heading">
          <header className="mobile-cloud-head">
            <span className="mobile-device-icon" aria-hidden="true"><Cloud size={21} /></span>
            <div>
              <h2 id="cloud-phones-heading">Cloud phones</h2>
              <p>Phones signed in to your account can access synced chats and control machines.</p>
            </div>
          </header>

          {!inCloud ? (
            <div className="pn-list pn-list--tight">
              <CloudStateRow one={isMobile ? 'phone' : 'computer'} />
            </div>
          ) : !devicesAnswered ? (
            stalled ? (
              <p className="guest-feedback guest-error" role="alert">
                OpenRemote could not list your Cloud phones. {connection?.error ?? 'Try again when the connection is back.'}
              </p>
            ) : (
              <CheckingPhones />
            )
          ) : phones.length === 0 ? (
            <NoPhonesYet />
          ) : (
            <ul className="mobile-cloud-list">
              {phones.map((device) => (
                <li key={device.id}>
                  <button type="button" className="mobile-device" onClick={() => setOpenId(device.id)}
                    title={privacy ? undefined : device.name}>
                    <span className="mobile-device-icon" aria-hidden="true"><DeviceMobile size={19} /></span>
                    <span className="mobile-device-copy">
                      <span className="mobile-device-name">
                        <span className="pv">{device.name}</span>
                        {device.id === thisDevice && <span className="dv-badge">{selfLabel(device)}</span>}
                      </span>
                      <span className="mobile-device-detail">
                        {[platformLabel(device.platform), device.app_version].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="guest-status">
                      <span className={`dv-dot dv-dot--${device.online ? 'online' : 'offline'}`} />
                      {device.online ? 'Online' : 'Offline'}
                    </span>
                    <CaretRight className="mobile-device-chevron" size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {open && (
        <MachineModal device={open} onOpenChat={onOpenChat} onClose={() => setOpenId(null)} />
      )}
    </div>
  )
}