# Guest pairing over the moreweb relay

On the computer, open **Mobile → Guest access → Create pairing code**.
Scan with the phone's camera and choose **Connect as guest**. The two devices
can use different networks; both need internet access. No login, app install
on the phone, inbound port, or firewall exception is required. Keep OpenRemote
running on the computer. Guest access is separate from Cloud phones.

Guests can read the computer's name, enabled Apps, and up to 25 recent chat
titles with their App labels. They cannot open chats, read messages, see
workspace paths, control the machine, or call the desktop or Cloud APIs.
The guest list is specific to this computer. Remove a phone there to revoke
its access; clearing or forgetting on the phone removes only its browser copy.

## Trust and lifecycle

- Only the desktop owner's loopback API can create, cancel, or revoke access.
  Opening Mobile does not mint an invite. A new invite replaces the previous
  one. It expires after five minutes and is consumed only by a successful,
  saved pairing. Treat the QR and copied link like a password until then.
- The QR's random 256-bit invite key is in the URL fragment, not its path or
  query. The phone removes the fragment from history before pairing. It
  generates a separate key for future requests and shares that key with the
  computer inside the encrypted exchange. Desktop keys and guest records
  live in the owner-only `guest-phones.json`; the browser keeps its own
  credential in local storage for this computer's guest URL.
- The desktop connects out using WSS. On top of TLS, the browser and desktop
  encrypt payloads with AES-256-GCM. Request and response messages bind their
  purpose and a response binds to its request's nonce. The relay can see
  addresses, the opaque routing ID, timing and sizes, but not the contents
  or phone key during normal forwarding. There is no payload persistence.
  The phone still trusts moreweb to serve the correct companion code over
  HTTPS; that origin, the desktop, and the phone must not be compromised.
- Guest relay state is in memory, separate from the account relay. It has
  bounded frame sizes, timeouts, queues, connection caps, and per-source
  limits (the production loopback gateway trusts Cloudflare's source IP).
  Old LAN pairings cannot be reused. Those saved records are left untouched
  and no LAN listener is started; pair those phones again with the new code.

## Rollout and verification

1. Deploy the moreweb gateway changes first, keeping the existing account
   relay and registry routes as they are. Guest uses the HTTPS page and
   binary POST at `/v1/openremote/g/{room}`, and a host-only WebSocket at
   `/v1/openremote/g/{room}/host`. If the gateway is too old or unreachable,
   the desktop reports a relay error; it does not fall back to LAN.
2. For local QA, run the Windows daemon and real loopback gateway together
   using the gateway's `test_openremote_guest` suite. Run the normal test
   first, then its opt-in Chromium check with:
   - `OPENREMOTE_GUEST_PROBE`: path to `scripts/check-guest-pairing.mjs`.
   - `OPENREMOTE_GUEST_BROWSER`: path to Chrome or Edge. Without it the probe
     runs the served script with Web Crypto but doesn't check browser layout.
   - Built `openremote-daemon` and `fixture-agent` in `daemon/target/debug`
     (or set `OPENREMOTE_GUEST_DAEMON` to the alternate daemon path).
   - Optional `OPENREMOTE_GUEST_UI_URL`: loopback Vite URL to test the Mobile
     screen as well.
   - From the moreweb gateway repo:
     `cargo test --locked --test test_openremote_guest desktop_and_guest_companion_flow -- --ignored --nocapture`.
3. Before shipping the desktop, scan from a physical phone using cellular
   data while the desktop is on another network and signed out. Verify
   pairing, refresh after restarting the desktop, and removal. Verify a
   Cloud phone still appears separately when signed in.
