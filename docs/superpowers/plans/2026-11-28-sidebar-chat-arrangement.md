# Sidebar Chat Arrangement Implementation Plan

> **For agentic workers:** Use the executing-plans workflow to implement and verify the following steps.

**Goal:** Keep important chats reachable and let people put their chats in an order that stays put.

**Architecture:** Pins and manual order are device-local view preferences. Project moves still use the existing working-folder confirmation and daemon route; placing a row never changes its working folder.

**Tech stack:** React, native HTML drag-and-drop on desktop, CSS, and Node's test runner.

**Spec:** OpenRemote sidebar audit: existing pins disappear inside folded projects and recents can't be arranged; row actions lack a reliable keyboard entry.

## Global constraints

- Keep the existing dark sidebar, compact density, one keyboard tab stop for chat rows, and mobile-size action targets.
- Keep Needs you first. Draw each chat once; pinned chats return to the shelf after a wait clears.
- Keep saved pins; no daemon, sync, project-membership, or chat data changes for layout actions.

## Review focus

- A filtered list doesn't define manual order. Pin there from the menu, but reorder from the unfiltered sidebar.
- Waiting, archived, or otherwise missing chats don't lose their saved rank.
- Team workers keep their regular project when individually pinning the lead, and a pinned worker isn't hidden in a folded team.
- The active row can be outside the first page. After rearranging it, don't hide the moved row or lose keyboard focus.
- Project moves and split-pane drops must remain distinct from row-level placement.

## Tasks

- [x] Add storage and pure ordering/drop rules in `src/sidebar-list.js`; cover missing IDs, pin insertion, no-op drops, and malformed preferences with `node --test src/sidebar-list.test.js`.
- [x] Wire the Pinned section, placement lines, quick pin, keyboard menu, and touch-friendly move actions in `src/Sidebar.jsx` and `src/sidebar.css`. Verify the built UI with the mock backend, including reload, focus, project-drop confirmation, and the touch drawer.
- [x] Run `npm test` (1,753 passed), `npm run build`, and `npm run build:web`.
