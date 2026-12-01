import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import '../../src/base.css'

const calls = { opens: [], copies: [], starts: 0, inputs: [], stops: 0 }
const web = new URLSearchParams(location.search).has('web')
const fixture = { calls, beat: null, blocked: false, copyBlocked: false, setApp: null }
window.fixture = fixture
if (web) {
  window.open = () => fixture.blocked ? null : {
    location: { replace: (url) => calls.opens.push(url) },
  }
} else {
  mockWindows('main')
  mockIPC((cmd, args) => {
    if (cmd !== 'browser_open_external') throw new Error('Unexpected command: ' + cmd)
    if (fixture.blocked) throw new Error('No browser available')
    calls.opens.push(args.url)
  })
}
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
  writeText: async (value) => {
    if (fixture.copyBlocked) throw new Error('Clipboard unavailable')
    calls.copies.push(value)
  },
} })

const { ConsoleContext } = await import('../../src/state/console.jsx')
const { default: SignInModal } = await import('../../src/SignInModal.jsx')
const run = (onBeat, managed = false) => {
  calls.starts++
  fixture.beat = (view) => onBeat(managed ? { run_id: 'fixture', ...view } : view)
}
let managedView = { run_id: 'fixture', running: true, lines: [] }
const context = {
  signIn: (_id, { onBeat }) => {
    run(onBeat)
    return { cancel() {}, promise: Promise.resolve() }
  },
  feedSignIn: async (_id, value) => calls.inputs.push(value),
  stopSignIn: async () => calls.stops++,
  apiFor: () => ({
    startAppAccountSignIn: async () => {
      run((view) => { managedView = view }, true)
      return managedView
    },
    appAccountSignInView: async () => managedView,
    stopAppAccountSignIn: async () => calls.stops++,
  }),
}

function Fixture() {
  const [app, setApp] = useState(null)
  fixture.setApp = setApp
  return (
    <ConsoleContext.Provider value={context}>
      {app && <SignInModal key={app.id} harnessId={app.id} accountId={app.accountId} onDone={() => setApp(null)} />}
    </ConsoleContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(<StrictMode><Fixture /></StrictMode>)
