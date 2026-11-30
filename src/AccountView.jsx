import { useId } from 'react'
import { CaretRight, Cloud, Desktop, DeviceMobile, Devices, UserCircle, UsersThree } from '@phosphor-icons/react'
import { useConsole } from './state/console.jsx'
import { kindLabel, platformLabel, signedIn } from './cloud.js'
import { isMobile } from './platform.js'
import { list, text } from './shape.js'
import CloudStateRow from './CloudStateRow.jsx'
import './account.css'

export default function AccountView({ onOpenMachines, onOpenTeams, onOpenAppAccounts }) {
  const { cloud, connection, devices, devicesAnswered, thisDevice } = useConsole()
  const id = useId()
  const inCloud = signedIn(cloud)
  const one = isMobile ? 'phone' : 'computer'
  const DeviceIcon = isMobile ? DeviceMobile : Desktop
  const registered = list(devices).filter((device) => device?.id)
  // The registry knows the version; Cloud also knows this device before the
  // registry answers, so the identity does not have to wait for both polls.
  const me = registered.find((device) => device.id === thisDevice) ?? cloud?.device
  const version = text(me?.app_version)
  const deviceDetails = me
    ? [platformLabel(me.platform), kindLabel(me), version && `Version ${version}`].filter(Boolean)
    : []
  const onlineCount = registered.filter((device) => device.online).length

  return (
    <div className="panel account-panel">
      <div className="account-content">
        <header className="account-header">
          <h1>Account</h1>
          <p>Manage your OpenRemote sign-in, teams, and connected devices.</p>
        </header>

        <section className="account-cloud" aria-labelledby={id + '-cloud'}>
          <div className="account-cloud-heading">
            <span className="account-cloud-icon"><Cloud size={21} aria-hidden="true" /></span>
            <h2 id={id + '-cloud'}>Cloud account</h2>
          </div>
          <CloudStateRow one={one} />
        </section>

        <section className="account-link" aria-labelledby={id + '-teams'}>
          <div className="account-link-copy">
            <UsersThree size={20} aria-hidden="true" />
            <div><h2 id={id + '-teams'}>Teams</h2><p>Join a team or manage members and invitations.</p></div>
          </div>
          <button type="button" className="pn-btn" onClick={onOpenTeams}>Open Teams <CaretRight size={13} aria-hidden="true" /></button>
        </section>

        {onOpenAppAccounts && (
          <section className="account-link" aria-labelledby={id + '-apps'}>
            <div className="account-link-copy">
              <UserCircle size={20} aria-hidden="true" />
              <div><h2 id={id + '-apps'}>App accounts</h2><p>Provider sign-ins, managed on the computer that runs each App.</p></div>
            </div>
            <button type="button" className="pn-btn" onClick={onOpenAppAccounts}>Manage Apps <CaretRight size={13} aria-hidden="true" /></button>
          </section>
        )}

        {(me || inCloud) && (
          <section className="account-devices" aria-labelledby={id + '-devices'}>
            <h2 id={id + '-devices'}>Devices</h2>
            {me && (
              <div className="account-device-row">
                <DeviceIcon className="account-device-icon" size={19} aria-hidden="true" />
                <div>
                  <h3>This {one}</h3>
                  <p className="account-device-name pv">{text(me.name) || 'Unnamed device'}</p>
                  <ul className="account-device-meta" role="list" aria-label="Device details">
                    {deviceDetails.map((detail) => <li key={detail}>{detail}</li>)}
                  </ul>
                </div>
              </div>
            )}
            {inCloud && (
              <div className="account-device-row">
                <Devices className="account-device-icon" size={19} aria-hidden="true" />
                <div>
                  <h3>Your device list</h3>
                  {devicesAnswered ? (
                    <dl className="account-device-stats">
                      <div>
                        <dt>Registered</dt>
                        <dd>{registered.length}</dd>
                      </div>
                      <div>
                        <dt>Online</dt>
                        <dd>{onlineCount}</dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="account-device-meta">
                      {connection.state === 'error' ? 'Could not load devices.' : 'Checking your devices…'}
                    </p>
                  )}
                </div>
                <button type="button" className="account-machines" onClick={onOpenMachines}>
                  Open Machines <CaretRight size={13} aria-hidden="true" />
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
