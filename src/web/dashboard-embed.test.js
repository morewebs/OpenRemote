import assert from 'node:assert/strict'
import test from 'node:test'
import { assertDashboardAccount, dashboardAccount, DASHBOARD_ORIGIN } from './dashboard-embed.js'
import { configureDashboardSession, loadTokens, saveTokens } from './session.js'

test('embedded console only takes an account from its trusted parent window', async () => {
  let receive
  const parent = { postMessage: (data, origin) => {
    assert.equal(origin, DASHBOARD_ORIGIN)
    assert.equal(data.type, 'moreweb:openremote:ready')
  } }
  const win = {
    parent,
    setTimeout,
    clearTimeout,
    addEventListener: (_type, listener) => { receive = listener },
    removeEventListener: () => { receive = undefined },
  }
  const account = dashboardAccount(win)
  const init = (sub) => ({ type: 'moreweb:openremote:account', account: sub })
  receive({ origin: 'https://other.example', source: parent, data: init('other') })
  receive({ origin: DASHBOARD_ORIGIN, source: {}, data: init('other') })
  receive({ origin: DASHBOARD_ORIGIN, source: parent, data: init('customer') })
  assert.equal(await account, 'customer')
  assert.equal(receive, undefined)
  const standalone = {}
  standalone.parent = standalone
  assert.equal(await dashboardAccount(standalone), null)
})

test('console authorization must belong to the dashboard account', async () => {
  const request = async (url, opts) => {
    assert.equal(url, 'https://auth.moreweb.space/v1/auth/oauth/userinfo')
    assert.equal(opts.headers.Authorization, 'Bearer fixture')
    return Response.json({ sub: 'account-a' })
  }
  await assertDashboardAccount('account-a', 'https://auth.moreweb.space/v1/auth', 'fixture', request)
  await assert.rejects(
    assertDashboardAccount('account-b', 'https://auth.moreweb.space/v1/auth', 'fixture', request),
    /same Moreweb account/,
  )
})

test('standalone and different dashboard accounts cannot load each other’s tokens', () => {
  const storage = new Map()
  globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) }
  saveTokens({ access: 'standalone' })
  configureDashboardSession('a')
  assert.equal(loadTokens(), null)
  saveTokens({ access: 'account-a' })
  configureDashboardSession('b')
  assert.equal(loadTokens(), null)
  configureDashboardSession('a')
  assert.equal(loadTokens().access, 'account-a')
  configureDashboardSession(null)
  assert.equal(loadTokens().access, 'standalone')
})
