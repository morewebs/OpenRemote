import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const pairing = text('./PairingSection.jsx')
const mobile = text('./MobileView.jsx')

test('visiting Mobile reads guests but only an explicit click mints an invite', () => {
  assert.match(pairing, /await api\.phones\(\)/)
  assert.match(pairing, /onClick=\{\(\) => change\('start'\)\}/)
  assert.doesNotMatch(pairing, /\bapi\.start\(|useEffect\(\(\) => change\('start'\)/)
  assert.match(pairing, /active && <GuestCode url=\{live\.url\}/)
  assert.match(pairing, /onClick=\{\(\) => change\('cancel'\)\}/)
})

test('only a successful guest list can show the empty state', () => {
  assert.match(pairing, /!guests\s*\? <LoadingIndicator[\s\S]*guests\.length === 0 \? <p[^>]+>No paired phones yet/)
  assert.match(pairing, /if \(!disposed\) setListError\(pairingError\(err\)\)/)
})

test('account-free guest pairing is separate from Cloud and never starts on Android', () => {
  assert.match(mobile, /\{!isMobile && <PairingSection \/>\}/)
  assert.match(mobile, /id="cloud-phones-heading">Cloud phones/)
  assert.match(pairing, /any network without signing in/)
  assert.doesNotMatch(pairing, /Same network only|not encrypted|CloudStateRow/i)
})
