# Integration Sweep Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans when implementing the checks and fixes inline.

**Goal:** Verify the OpenRemote integration paths and reduce what the built-in tools add to agent context by default.

**Architecture:** Preserve the existing MCP, sidecar, and App contracts. Verify changes over actual MCP stdio and daemon routes with fixture agents and browsers, without contacting the user's live accounts.

**Tech stack:** Rust daemon and Tauri shell, MCP JSON-RPC, Vite console.

**Spec:** The integration sweep request and the existing behavioral contract in `docs/prompt-budget.md`.

## Global constraints

- Preserve tool names, permissions, and the full worker transcript. Add no dependencies.
- Keep browser data marked untrusted. Do not require live accounts or change real profiles.
- Keep staging limited to clients already known to re-list MCP tools.

## Review focus

- A depth-limited worker must discover permitted siblings without acquiring child-management, read, or stop rights.
- Short reports and snapshots should arrive intact. Long ones need an explicit path to the rest.
- Unicode and page boundaries must not lose or repeat text on an unchanged page.
- Preserve staged notifications, unsupported browser behavior, and legacy tool names.
- Separate fixture coverage from native WebView and live provider coverage.

## Checks and changes

- [x] **Team:** Reproduce missing sibling tools over MCP, then fix listing, message routing discoverability, and compact worker handoff and report delivery. Verify read/stop still refuse sibling IDs.
- [x] **Browser:** Test that optional labels aren't required and long snapshots have a bounded page and continuation. Keep native tab/lease handling and adapters unchanged.
- [x] **Shared MCP:** Shorten initialize instructions and tool descriptions, consult the daemon's published port, and run the tool-list budget check.
- [x] **Other integrations:** Run console, daemon, and shell gates. Record fixture versus live coverage for Apps, external MCP, plugins, automations, and device sync.

The anchor browser and team regressions failed before the fixes and passed
after. The native Windows probe used real WebView2 and a fresh sidecar data
folder, with fixture Apps and a local page. See
[`docs/integration-verification.md`](../../integration-verification.md)
for the integration matrix and what still requires live testing.

Final Windows results: 1,768 console tests, 796 daemon workspace tests,
58 shell tests, and 39 SSH example tests passed. The live Freebuff test
was ignored by design. The Vite and Windows debug shell builds, Rust lints,
format checks, browser capability check, and native probe passed.
