// Account: the moreweb account this browser is a device of, and its machines.

import LoadingStatus from './LoadingStatus.jsx'
import { useConsole } from '../state/console.jsx'
import { kindLabel, platformLabel } from '../cloud.js'
import '../devices.css'
import '../panels.css'

export default function WebAccountView({ onSignOut, onOpenTeams, pairedMachine }) {
  const { cloud, devices, thisDevice, devicesAnswered } = useConsole()
  const list = Array.isArray(devices) ? devices : []
  const me = list.find((device) => device.id === thisDevice) ?? cloud?.device ?? null
  const machines = list.filter((device) => device.kind === 'machine')
  const online = machines.filter((device) => device.online).length
  return (
    <div className="panel">
      <header className="dv-head">
        <div>
          <h1 className="dv-title">{pairedMachine ? 'Connection' : 'Account'}</h1>
          <p className="dv-meta">{pairedMachine?.name ?? cloud?.account?.email ?? 'Signed in'}</p>
        </div>
      </header>
      {!devicesAnswered && <LoadingStatus>Loading your account...</LoadingStatus>}
      <h2 className="pn-section">This browser</h2>
      <p className="pn-lead">
        {pairedMachine
          ? 'This browser is paired to one computer. Remove access in Mobile on the computer.'
          : "This browser is one of your account's devices. Your chats stay on your machines; this page shows them and sends what you type."}
      </p>
      <div className="pn-list pn-list--tight">
        {me && (
          <div className="pn-row">
            <div>
              <div className="pn-name pv">{me.name}</div>
              <div className="pn-detail">
                {[platformLabel(me.platform), kindLabel(me)].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
        )}
        <div className="pn-row">
          <div>
            <div className="pn-name">
              {pairedMachine ? 'Paired browser' : `${list.length} ${list.length === 1 ? 'device' : 'devices'}`}
            </div>
            <div className="pn-detail">
              {pairedMachine ? pairedMachine.name : `${machines.length} ${machines.length === 1 ? 'machine' : 'machines'} · ${online} online`}
            </div>
          </div>
          <button type="button" className="pn-btn" onClick={onSignOut}>
            {pairedMachine ? 'Forget this pairing' : 'Sign out'}
          </button>
        </div>
      </div>
      {!pairedMachine && <>
        <h2 className="pn-section">Teams</h2>
        <button type="button" className="pn-btn" onClick={onOpenTeams}>Open Teams</button>
      </>}
    </div>
  )
}
