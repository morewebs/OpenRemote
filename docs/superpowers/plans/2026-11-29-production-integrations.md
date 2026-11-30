# Production Integration Hardening

**Goal:** Stop plugin schemas from flooding chat context without changing what is installed, who can access a tool, or the tool name a user approves. Make the remaining provider and device release checks reproducible.

**Architecture:** Keep direct, fully described tools for small catalogs. For a large catalog, expose compact definitions under the original names and retrieve one bounded definition at a time with a read-only tool. Keep both code paths behind the existing scoped daemon route. Exercise actual CLI clients locally, with isolated configuration and no model requests, then document the remaining live checks.

## Checks

- [x] Reproduce a catalog of valid plugins that exceeds 12 KiB over real MCP stdio. Verify each original tool id and read-only annotation, reduced overhead, and exact scoped schema lookup.
- [x] Verify original direct calls, revoked/hidden tools, separate projects, large metadata pages, and both staged and ordinary MCP listing modes without adding any approval grants.
- [x] Add a no-account CLI probe, regression gate in the stable release workflow, and a release checklist for model turns, approvals, Cloud, and an installed Android app. A local check does not count as live provider evidence.
- [x] Run local gates and record the exact live blockers. No production signing, push, installation on a personal device, or provider spending.

## Verification

- The regression failed on the original catalog size and passed after
  compaction. The 32-tool list is below 8 KiB and still callable by the
  original names.
- Claude Code 2.1.330 connected to the staged server. Codex 0.167.0
  discovered the 32 original names and read an exact schema through its
  app-server. Both used isolated configs without a model turn.
- 799 daemon and 1,768 console tests passed. The live Freebuff test was
  ignored by design. Vite build, Rust formatting and lints, release workflow
  lint, and browser capability check passed.
- The Android x86_64 Rust library compiled. This Windows host refused
  Tauri's Android JNI symlink, so no APK was packaged. ADB reported no
  attached phone; the tool environment rejected a disposable emulator launch.
- Live provider approvals, third-party auth, and physical phone/production
  Cloud sign-off remain open. See [integration verification](../../integration-verification.md).
