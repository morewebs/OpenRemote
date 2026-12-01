# QR pairing in OpenRemote Web

On the computer, open **Mobile → QR pairing**. Confirm that the phone can read
and send messages to local chats, then choose **Create pairing code**. Scan
with your phone's camera and choose **Connect phone** in OpenRemote Web.

The QR opens the same sidebar, New Chat view, transcript and composer as
sign-in at `openremote.moreweb.space/app/`. The connection is to one
computer. An account is not created or required. Keep OpenRemote running on
the computer; either device can be on a different network.

Only pair a phone you trust. It can read chats that run on this computer and
send messages using the Apps and permissions already configured there. It
cannot reach other account devices, Teams, provider credentials, file
browsing, or approval decisions. The paired transport currently supports
text messages, not attachments. Remove the phone under **Paired phones** to
revoke access. Forgetting the pairing on the phone only removes the browser's
copy.

Old pairing records do not automatically gain workspace access. Update
OpenRemote and scan a new code if you previously used the read-only QR view.

## Connection boundary

- The owner-only desktop API creates a short-lived, single-use invite.
  The QR fragment holds the invite secret and is erased from browser history.
  The gateway redirect carries only a public routing ID.
- The browser and desktop encrypt each request and response with AES-GCM.
  The relay routes opaque packets to the paired computer. The browser never
  receives the desktop's API credential or an account token.
- The desktop checks the grant and the target chat on every call. Its
  paired-workspace allowlist is separate from the account mesh. A paired
  browser cannot choose an arbitrary API route, workspace path or permissions.
- The gateway accepts browser requests from the OpenRemote Web origin.
  The relay retains no chat data.

## Ship and verify

1. Build and deploy the web bundle to the OpenRemote product site.
2. Deploy the gateway's QR redirect and origin-scoped relay.
3. Publish the desktop update. Older desktop builds cannot grant workspace access.
4. Run the gateway's `test_openremote_guest` integration suite. Set
   `OPENREMOTE_GUEST_PROBE` to `scripts/check-guest-pairing.mjs` and
   `OPENREMOTE_GUEST_BROWSER` to Chrome or Edge to include the browser test.
   The probe starts a real Web console and an isolated desktop profile, then
   uses the chat sidebar and composer. To smoke-test production with the
   same throwaway desktop profile, run the probe with `--production-smoke`.
