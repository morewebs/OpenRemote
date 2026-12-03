// The web console's shell, wired: the desktop views, Cloud only, no Tauri and
// no second renderer. Source text, like the repo's other wiring checks.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')

test('the web entry mounts the desktop shell, not the old web-only view', () => {
  const main = read('../web-main.jsx')
  assert.match(main, /import WebShell from '\.\/web\/WebShell\.jsx'/)
  assert.match(main, /<WebShell/)
  assert.doesNotMatch(main, /DeviceView/)
})

test('the shell reuses the desktop sidebar, New chat and chat view', () => {
  const shell = read('WebShell.jsx')
  assert.match(shell, /import Sidebar from '\.\.\/Sidebar\.jsx'/)
  assert.match(shell, /import NewChat from '\.\.\/NewChat\.jsx'/)
  assert.match(shell, /import ChatView from '\.\.\/ChatView\.jsx'/)
  assert.match(shell, /mode="cloud"/)
  assert.match(shell, /machinesOnly/)
  assert.match(shell, /watchChats/)
  assert.doesNotMatch(shell, /from '\.\.\/TitleBar\.jsx'/)
  assert.doesNotMatch(shell, /@tauri-apps/)
})

test('the web provider shares the desktop console context', () => {
  const provider = read('console.jsx')
  assert.match(provider, /ConsoleContext/)
  assert.match(provider, /from '\.\.\/state\/console\.jsx'/)
  assert.match(provider, /WebConsoleProvider/)
})

test('the reused views know they are on the web', () => {
  const sidebar = read('../Sidebar.jsx')
  assert.match(sidebar, /web = false/)
  assert.match(sidebar, /!web/)
  const chat = read('../ChatView.jsx')
  assert.match(chat, /web = false/)
  const compose = read('../NewChat.jsx')
  assert.match(compose, /machinesOnly = false/)
  assert.match(compose, /defaultTarget = null/)
})

test('narrow browsers reuse the native phone layout without becoming a native app', () => {
  const shell = read('WebShell.jsx')
  assert.match(shell, /useMobileDrawer\(phone, sidebarOpen, setSidebarOpen\)/)
  assert.match(shell, /<PhoneLayoutContext\.Provider value=\{phone\}>/)
  assert.match(shell, /className="app-sheet"/)
  assert.match(shell, /inert=\{phone && sidebarOpen\}/)
  assert.match(read('../NewChat.jsx'), /phone \? ' is-phone'/)
  assert.match(read('../ChatView.jsx'), /const compactControls = compact \|\| phone/)
  assert.match(read('../phone-layout.js'), /return isMobile \|\| narrowWeb/)
  assert.doesNotMatch(read('../platform.js'), /matchMedia/)
})


test('dashboard drafts and carried attachments stay in the dashboard account scope', () => {
  assert.match(read('../web-main.jsx'), /composerScope=\{embeddedAccount \?/)
  const shell = read('WebShell.jsx')
  assert.equal(shell.match(/composerScope=\{composerScope\}/g)?.length, 3)
  assert.match(shell, /scopedComposerKey\('new', composerScope\)/)
  assert.match(shell, /moveAttachments\(composerKey, newComposerKey\)/)
})
