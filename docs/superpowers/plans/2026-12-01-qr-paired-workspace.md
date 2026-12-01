# QR pairing in the OpenRemote Web console

**Goal:** The QR opens the same OpenRemote Web interface as account sign-in,
not a separate guest dashboard.

**Architecture:** Route the QR into the current web build and reuse WebShell
and WebConsoleProvider. Give them a paired transport instead of account
credentials. The desktop enforces an explicit owner-granted, single-computer
scope. Existing and old-code pairings never inherit the new grant.

- [x] Connect the Web entry, provider, and existing shared components.
- [x] Replace the gateway HTML with a fixed redirect and origin-scoped POST.
- [x] Gate the paired session, transcript, App and text mutation routes.
- [ ] Verify the real phone-width browser flow against a throwaway desktop.
- [ ] Deploy web, gateway, and desktop in dependency order.
