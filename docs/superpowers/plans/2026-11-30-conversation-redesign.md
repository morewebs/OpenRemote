# OpenRemote Conversation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the pill-and-timeline chat with a reading column that clearly distinguishes replies, background work, and requests for input.

**Architecture:** Keep the transcript projection and send callbacks. Change how the existing ChatView renders and styles those items; only extend the projection's display labels, not its folding or persistence rules.

**Tech Stack:** React, CSS, Phosphor icons, Node tests, Chrome/WebView2.

**Spec:** Current request and reference screenshots. OpenRemote's own treatment: no continuous dot rail; one inset branch only when work is expanded. Reuse the app's theme (near-black canvas, charcoal paper, light ink, muted slate text, existing focus accent), Inter for prose and Geist Mono for technical details.

## Global Constraints

- Keep existing chat menu, attachments, Markdown, decisions, failure details, expand/collapse, and run/settings actions.
- Completed activity stays folded initially; active updates remain visible. Summaries use counts, never estimated timings.
- Scope conversation styles to ChatView and its header. Do not change the sidebar or new-chat setup.
- No dependencies, daemon protocol changes, or release.

## Review Focus

- At 320 px and in a split pane, no horizontal overflow; model, options and run actions remain usable.
- Pending decisions remain visible and selectable, and submitted ones are not actionable.
- Expanded work and file diffs are still readable; command output stays out of the default transcript.
- Failure diagnostics and focus treatment remain visible on demand.

### Task 1: Flat transcript and activity rows

- [ ] Add unit tests for `activitySummary(items)` in `src/quiet-rail.test.js` (commands, updates, failed tools, thought-only); run them to see them fail.
- [ ] Add the summary in `src/quiet-rail.js`. In `src/ChatView.jsx` and `src/chatview.css` align replies and activity, add flat disclosure controls, and group adjacent file changes into a bordered list.
- [ ] Run focused rail/view tests and verify that expanding each disclosure still reveals its details.

### Task 2: Input states and composer

- [ ] Use full-width neutral option rows for questions and separate compact buttons for approvals. Keep existing callbacks and settled records.
- [ ] Align the compact composer with the reading column and restyle conversation-only toolbar controls. Keep the input and run actions reachable in narrow panes.
- [ ] Replay a representative chat in the actual view at desktop, 393 px and 320 px including a failed command, file change, and pending decision. Check the native dev window plus the full suite and builds.
