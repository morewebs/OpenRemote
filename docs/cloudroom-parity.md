# Cloudroom comparison: local workflows

Checked 28 November 2026 against OpenRemote main and the installed Cloudroom 174.0.0 package. This is a feature comparison, not a copy of Cloudroom's UI.

## Evidence and limits

- [Cloudroom's local threads guide](https://www.cloudroom.dev/docs/local-threads) documents worktrees, terminal and review panels, file preview, browser, imports and local automations.
- [Automations](https://www.cloudroom.dev/docs/automations), [side chats](https://www.cloudroom.dev/docs/side-chats), and the [changelog](https://www.cloudroom.dev/changelog) document scheduling, templates and priorities, chat branching, and account features. These are public product claims, not firsthand observations.
- The installed Windows executable reports 174.0.0. REA partial evidence `ev_164c6248a04a1d5cabd46b3d479832a202458d47c5b83a86db5e19c2c3aab019` identifies the shipped Electron package. Its analysis timed out and reported two integrity mismatches in unpacked resources, so it is not evidence of working features.
- A direct walkthrough on Windows, after Computer Use access was restored, confirmed the Loops workspace has Overview, Review, Templates, and Scans; the template view groups rules by priority and category and advertises App, model, effort, and cadence. New offers scheduled, one-off, webhook, and chat-based drafting. Choosing the scheduled route prefilled an unsent prompt rather than creating a rule immediately.
- The Review tab has unread and all views plus a bulk review action. Scans offers a workflow analysis of past chats and a separate CVE/leaked-key scan. Provider usage displays reporting windows and reset times per connected account. New threads offer Local, Local Worktree, and Cloud; the chat toolbar exposes Side chat and a separate workspace panel. No scan, new agent, or loop was started, so the runtime behavior behind those actions and plan gates remains unverified.

## What the comparison found

| Workflow | OpenRemote status |
| --- | --- |
| Local agents, follow-ups, stop and resume, browser, chat attachments | Already available. |
| Own-machine handoff | Already available via chat transfer. Not a hosted sandbox, and it does not provision one. |
| Child chats and agent teams | Already present. This is not identical to Cloudroom's CLI controls or cross-App coordination. |
| App accounts | Managed App accounts are already present. A cross-App quota dashboard or quota-based automatic fallback was not established. |
| Rules with daily/interval or webhook triggers, effort and next run | Already present before this change. |
| Per-rule run history and overlap prevention | Added locally. The latest 30 runs show outcome, elapsed time, and cost where the App reported it. Run now or a webhook cannot start a second run for the same rule while one is active. A restart marks uncertain work unknown. |
| Review inbox | Added to Automations. Shows terminal runs across rules, with unread and all views and individual or bulk review marks. Review marks live in the console profile and do not archive or alter chats. |
| Automatic failure pause | Added as an option. Three consecutive failed runs pause the rule; enabling it starts a new streak. |
| Presets and priority | Added local maintenance templates, Essential and Recommended labels, and an editable draft. Templates do not create or start a rule on their own. |
| One-minute and one-time local schedules | Added. A one-time schedule switches off when accepted, including Run now. A repeating rule does not backfill every elapsed interval. |
| Cron with timezone, script-only or script-gated runs, model rotation, reviewer chaining, and result-based archiving | Not implemented in this slice. |
| Rule suggestions | Added an opt-in local title scan for repeated tasks in the same registered folder. It does not read transcripts or import history from external Apps. |
| Cloudroom's separate CVE and leaked-key scan | Observed as a separate entry point; not run or implemented. |
| Consolidated quotas and cost comparisons, additional App adapters | Not implemented in this slice. |
| Side chats with quoted context and send-back, automatic per-chat worktrees, an integrated terminal, import parity, and a full local control CLI | Not implemented in this slice. OpenRemote's existing split layouts, browser and Changes view cover parts of the workspace UI, not these whole workflows. |
| Vendor-hosted agents, sandbox/credit provisioning, access to the host from a hosted sandbox, hosted secret handoff | Out of scope. No hosted execution or expansion of peer permissions was added. |
