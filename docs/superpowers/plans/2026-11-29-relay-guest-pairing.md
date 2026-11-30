# Relay Guest Pairing Implementation Plan

> **For agentic workers:** Implement inline and verify both repositories before rollout.

**Goal:** Pair a phone from the Mobile screen over the moreweb relay without an account or a LAN listener.

**Architecture:** The desktop opens an outbound guest-only WebSocket when it has a live invite or saved guests. The moreweb gateway serves the browser companion and forwards bounded opaque requests between the phone and that socket. The QR fragment contains a short-lived AES-GCM invite key. A successful scan enrolls an independent phone key for the existing read-only companion view.

**Constraints:** Do not expand account mesh access or expose the desktop API. Do not migrate LAN bearer credentials to a public service. Only the desktop owner can mint, cancel, list, or remove guests. Neither invites nor phone credentials travel to the relay in plaintext.

- [x] Build the isolated guest transport and browser companion in the moreweb daemon; test ownership, payload bounds, offline behavior, and forwarding.
- [x] Wire the desktop GuestHost to the existing loopback control routes; test invite lifetime, single use, persistence, revocation, response binding, and projection.
- [x] Refactor Mobile into Guest access and Cloud phones. Use one scanner target, concise permission copy, and compact device rows. Do not open a relay connection or mint a code just by visiting the view.
- [x] Verify the desktop, gateway, and Chromium together against a loopback gateway; run repository checks.
- [ ] Deploy the gateway first and verify a physical phone on a different network before releasing the desktop.
