# OpenRemote Teams access implementation plan

**Goal:** Let separately signed-in users create, join, and administer a team without giving its members access to one another's personal devices.

**Architecture:** The moreweb gateway owns the team directory and makes membership decisions in the same database transaction as each change. Native OpenRemote reaches it through the local daemon's existing account session. The web console uses its existing account request path.

**Spec:** `docs/superpowers/specs/2026-11-30-openremote-teams-design.md`, Team access. Runner and provider routing are separate follow-on slices, not exposed by this panel.

1. Add gateway integration coverage for two accounts, a wrong account, the enrolled-device credential, replay, and removal. Add `/v1/openremote/teams` routes and transactional storage. Invite codes are short-lived, single-use secrets that the admin shares directly with the intended person. Accept requires both the code and a signed-in account matching the target email. This slice does not send email or assume OAuth proves mailbox ownership.
2. Add a local-only `/cloud/teams` adapter that uses an account token, not the peer mesh. Add a matching web client that reuses authenticated requests. Verify neither adapter sends provider credentials or treats missing support as an empty team list.
3. Open Teams from Account, show creation and join forms, team membership, invitation status, and role-appropriate removal. Keep selection within the directory; do not impersonate a Team chat workspace until the dedicated runner exists. Verify the account flow at desktop and phone widths.

An older or unavailable gateway must not prevent personal chat or personal Cloud operation. Keep the team work separate from unrelated changes already in both repositories. Do not deploy either service or make paid provider calls.
