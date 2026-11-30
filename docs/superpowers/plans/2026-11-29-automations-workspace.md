# Automations Workspace Implementation Plan

> **For agentic workers:** Use executing-plans for inline implementation. Steps use checkbox syntax for tracking.

**Goal:** Make it easy to see what will run, inspect what happened, and build a rule without mixing those jobs on one screen.

**Architecture:** Keep the daemon, request bodies, and stored rules as-is. An Automations workspace owns selection and mutations; rule details, run activity, and draft entry are separate surfaces.

**Tech stack:** React, existing Phosphor icons, CSS container queries, shared dialog and PickerMenu primitives.

**Spec:** Rebuild OpenRemote's Automations UI from scratch while keeping the current workflows and data.

## Global constraints

- Keep the app's dark palette, Inter UI type, and Geist Mono for time and technical values. No new dependency, network route, prerequisite, or motion delay.
- Every way to create a draft opens the same editor before anything is saved. Keep the staged chat draft and Run now palette routes.
- Local and Cloud use the same layout. Use pane size, not window size, for stacking. Keep keyboard focus visible and respect both reduced-motion settings.

## Design

```text
Automations                                      + New rule
Rules   Run activity
| Next scheduled run       | Enabled | Paused |
Rules                                  Search
Rule and schedule             Next run         Run now
  Expanded: Task, destination, run history, edit/pause/remove
```

Use the existing canvas (#121212), surface (#171717), text (#e8e8e8), muted text (#a3a3a3), accent (#a39bb8) and green (#4cb487). The scheduled-run line is the one emphasized surface, not a generic collection of metric cards. Align timing in one column and keep everyday actions at the point of use.

## Review focus

- A paused, offline, active, or webhook rule must not appear as the next scheduled run.
- A failed mutation must leave the rule and the visible error in place; repeat clicks must not submit twice.
- Run review must not mark an active run as reviewed or lose local marks on tab changes.
- Cancel or an invalid description must not create a rule, and editing must not change model or destination on its own.
- Empty, no results, and not yet loaded must have different answers, also in a narrow pane.

## Tasks

- [x] Build the Rules ledger in `AutomationsView.jsx` and `AutomationRule.jsx`. Test `nextScheduledRule(rules, canRun, now)` with paused, offline, active, webhook, and valid schedules in `automation-workspace.test.js`. Keep search ordered and expose details, Run now, Stop, and two-step removal.
- [x] Build the New rule chooser in `AutomationStarter.jsx` and restructure `AutomationForm.jsx` as Trigger, Destination, Task, and Advanced settings. Verify blank and template flows, invalid description, dirty cancel, and exact-minute edit in the browser.
- [x] Move review into a separate Run activity view. Test that `activityRows(rules, reviewed, showAll)` includes active runs only in All runs. Verify per-run review and local persistence.
- [x] Run the node suite and production build. Exercise both pane widths in the mock console and inspect screenshots. Keep verification and diffs scoped to the workspace redesign.
