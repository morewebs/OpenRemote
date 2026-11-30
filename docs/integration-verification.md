# Integration verification

OpenRemote distinguishes fixture, native-client, and live-service evidence. A fixture can
prove the route, serialization, state, and permission behavior without
proving that a third-party account or the latest version of its App behaves
the same way. Keep the levels separate when reporting a release check.

| Surface | Local evidence | What still needs a live check |
| --- | --- | --- |
| Agent teams | `e2e_team`: lead-to-worker handoff across Apps, staged MCP discovery, waits without duplicate delivery, user-set limits, and sibling discovery without sibling read or stop access. The CLI check below uses the actual installed MCP clients. | Model-guided selection and live approvals inside each App. |
| Built-in browser | `e2e_browser` drives real MCP and sidecar protocols with a stand-in browser; import and sync have separate suites. A Windows WebView2 probe also exercises a fixture page through the real desktop app and sidecar. | Android devices and other desktop engines. A page changing between snapshot chunks asks for a fresh snapshot, not a guess at the next offset. |
| Chats and context | Each App's driver has fixtures for its protocol; `e2e_composer` covers scoped chat mentions, skills, and commands; `e2e_context` covers context reporting and compaction events. | Current provider authentication, live tool approvals, and actual token accounting. |
| External MCP and plugins | `e2e_mcp_servers` covers registration and launch settings. Plugin suites cover review, scope, runtime, compaction of large catalogs, and same-name calls after compaction. The SSH example has its own protocol suite. | Live external MCP credentials, marketplace availability, and a real SSH host. |
| Automations | `e2e_automations` covers clock, run-now, overlap handling, authenticated webhooks, and run history through the daemon. | Production schedules, webhooks, and cross-machine execution with real accounts. |
| Devices, Cloud, and Guest | `fake-cloud` exercises sign-in, relayed sessions, reconnect, and browser settings/bookmark sync. [Guest pairing](guest-pairing.md) has a separate local gateway and browser check. | Production relay/auth, a physical phone, and installed builds on other platforms. |

## Repeat the local sweep

From the repo root:

```sh
npm test
npm run build
node scripts/check-tab-acl.mjs
node scripts/check-tab-acl.mjs --self-test
cd daemon
cargo build --locked -p fixture-agent
cargo test --locked -- --test-threads=4
cargo test --locked -p openremote-daemon --lib what_a_chat_pays -- --nocapture
cargo clippy --all-targets --locked -- -D warnings
cargo fmt --all --check
```

Also run `cargo test --locked` and `cargo fmt --all --check` in
`src-tauri`. The shell test requires the sidecar file expected by Tauri.
Use an isolated shell target if a running desktop app holds the copied
sidecar. On Windows with limited paging space, set `CARGO_BUILD_JOBS=2`,
`CARGO_PROFILE_DEV_DEBUG=0`, and `CARGO_INCREMENTAL=0` for the Rust gates.
Avoid building in a shared target while its test executables are running.

The stable release workflow runs the daemon integration regression gate
before bundling or publishing. It does not require provider credentials.

## Installed MCP clients, no accounts or model turns

Build the debug daemon and fixture agent, then run the probe with each
installed CLI on PATH (or pass `--claude` and `--codex` executable paths):

```sh
cargo build --manifest-path daemon/Cargo.toml --locked -p openremote-daemon -p fixture-agent
node scripts/check-mcp-clients.mjs
```

The probe checks Claude Code connects in staged mode. Codex must discover
all 32 direct plugin tool names, keep the read-only hint, and read one
exact schema via the real app-server. It uses a disposable workspace and
settings and doesn't send model prompts. Treat a version mismatch or
missing executable as a failed check, not a skip.

## Live sign-off before tagging a stable release

On the candidate build, record the commit, platform/build, CLI version,
and pass/fail for each row. Use disposable test accounts and workspaces;
never record tokens, pairing codes, transcripts, or private URLs. The
local CI gate does not replace this step.

| Check | Ready when |
| --- | --- |
| Claude Code and Codex | On each App's normal asking mode, start a chat in a scratch folder. Ask it to open a local fixture page, read its snapshot, and start one worker for an independent task. Confirm tools are discoverable, deny the first write and observe no action, then allow one bounded action. Confirm the worker reports once and the lead gets its report. In Claude Code, check the staged list grows after browser or team use. |
| Plugin-heavy chat | Enable disposable fixture plugins whose definitions exceed the rich budget. Ask for a task requiring a named tool. Check the model uses `plugin_tool_info` as needed and runs the original name; after denying one tool, check that denial doesn't transfer into an approval for another. Record available request-usage evidence without retaining payloads. |
| External MCP | Connect a disposable third-party test account or approved test server. Verify one read, an explicit deny where approval is expected, and a clear failure after removing the credential. |
| Cloud and Android | Install the candidate APK on a physical test phone. Join an isolated Cloud account with a test desktop or machine, run a small chat, reconnect after a network interruption, and confirm a local-only chat and unshared private tab never appear remotely. Separately, pair as a guest in the phone's browser over cellular while the desktop is signed out. |

If a required device, test account, or provider authorization is missing,
record that row as blocked and do not call the release fully verified.

## Native browser on Windows

For the native browser probe, use an isolated dev profile with a fixture App
and local HTML. Through the chat's MCP stdio server, open the fixture, check
tool discovery, read a long snapshot across the cursor, and click a control
by ref. Take over the tab in the user-facing service and confirm clicks are
refused until hand-back; then confirm the input is trusted, the changed page
invalidates its old cursor, and a screenshot comes back as an image. Never
test this against a user's logged-in page or shared browser profile.

See [prompt budget](prompt-budget.md) for what OpenRemote adds to context
and what those numbers do not measure. This is not a global transcript
budget: bulk tool output, compact plugin names, external MCP schemas, and
the App's own tools can still consume context.
