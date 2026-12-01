import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { DaemonApi } from '../../src/api/daemon.js'
import { ConsoleContext } from '../../src/state/console.jsx'
import AddMachineModal from '../../src/AddMachineModal.jsx'
import '../../src/base.css'
import '../../src/devices.css'

const failure = new URLSearchParams(location.search).get('failure')
const fixture = { calls: [], copies: [], opens: [], signedIn: false, revision: 4, opened: true, copyBlocked: false, autoOpen: null }
window.fixture = fixture
const authorize = 'https://account.example.test/authorize'
const command = 'sh -s -- fixture-install-code'
window.open = (url) => { fixture.opens.push(url); return {} }
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
  writeText: async (value) => {
    if (fixture.copyBlocked) throw new Error('Clipboard unavailable')
    fixture.copies.push(value)
  },
} })
const api = new DaemonApi(location.origin, 'fixture', '', async (target, { method, body }) => {
  const { pathname } = new URL(target)
  fixture.calls.push([method, pathname])
  if (pathname === '/cloud/enrollments') {
    if (failure === 'daemon') return new Response('unauthorized', { status: 401 })
    if (failure === 'service') return Response.json({ error: 'The service is unavailable' }, { status: 503 })
    if (!fixture.signedIn) {
      return Response.json({ error: 'sign in to OpenRemote Cloud again to change your devices' }, { status: 401 })
    }
    return Response.json({ install_command: command, expires_at: Date.now() / 1000 + 3600 }, { status: 201 })
  }
  if (pathname === '/cloud/signin') {
    fixture.autoOpen = JSON.parse(body).open
    return Response.json({ authorize_url: authorize, opened: fixture.opened, sign_in_revision: fixture.revision })
  }
  throw new Error('Unexpected fixture route: ' + pathname)
})

const context = {
  createEnrollment: () => api.createEnrollment(),
  signInCloud: () => api.cloudSignIn(),
  devices: [],
  refreshCloud: () => {},
}
function Fixture() {
  const [cloud, setCloud] = useState({ state: 'online', sign_in_revision: fixture.revision })
  fixture.publish = (revision, state = 'online') => setCloud({ state, sign_in_revision: revision })
  fixture.completeSignIn = () => {
    fixture.signedIn = true
    fixture.publish(++fixture.revision)
  }
  return (
    <ConsoleContext.Provider value={{ ...context, cloud }}>
      <AddMachineModal onClose={() => {}} />
    </ConsoleContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(<StrictMode><Fixture /></StrictMode>)
