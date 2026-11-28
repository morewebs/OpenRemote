# Local automation parity implementation plan

> For agentic workers: use the executing-plans workflow for an inline implementation.

**Goal:** Bring the useful parts of Cloudroom's automation workflows to OpenRemote's local rules without any hosted compute.

**Architecture:** Keep the existing rule routes and runner. Store a bounded ledger of attempts per rule, with state derived from the first chat turn instead of model-authored status. Add presets and history to the existing automation surfaces.

**Tech stack:** Rust, Axum, React, Vite.

**Spec:** [Cloudroom automation documentation](https://www.cloudroom.dev/docs/automations) and [release notes](https://www.cloudroom.dev/changelog) describe the behaviors being compared. The OpenRemote UI and permission model stay unchanged outside the new controls.

## Constraints and checks

- Keep existing daily and webhook rule payloads readable. Include no hosted provisioning, credential forwarding, or peer routes.
- Failures and interrupted runs must not look completed. Restart must not replay uncertain work.
- Run-now and incoming webhooks must not start a second turn while a run is active.
- Edits must not reset the webhook key, interval anchor, or run history.
- Templates open an editable draft, not an active rule. Use local maintenance prompts and the user's selected App, workspace, and permissions.

## Durable history and safe recurrence

- [ ] Exercise the existing POST run and GET rules endpoints with held and completed fixture turns. Expect a second concurrent request to return 409, and the first to become completed with start time, finish time, chat, and cost when reported.
- [ ] Store bounded run records in the rule model and settle them from persisted turn events. Reconcile running records on open without claiming successful output. Preserve server-managed fields on edit.
- [ ] Exercise opt-in pause after three consecutive failures and re-enable behavior.
- [ ] Support a one-minute interval and a one-time date without changing the daily or webhook shapes.

## Review before saving

- [ ] Provide reusable local maintenance presets and optional priority. Keep name, task, workspace, and App editable before any save.
- [ ] Expand a rule's run history inline. Show timestamps and outcomes; open the chat when present and show cost only when reported.
- [ ] Run console tests/build and daemon automation tests; document what remains outside this slice.
