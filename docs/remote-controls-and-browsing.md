# Remote media controls and browsing

Use an enhanced Pear Desktop with the browsing and authoritative `/api/v1/player`
APIs. Sign in on the laptop only. Configure a reachable laptop host and API port
in the remote's existing connection profile; approve Pear's remote client prompt.
A loopback-only listener cannot serve the phone. For Tailscale, both devices must
be connected and the desktop API must listen on the laptop's reachable tailnet
address. Keep authorization enabled. No addresses or account IDs are built in.

## Android system controls

In **Settings → General → Lock-screen and notification controls**, enable the switch and
allow notifications. Approve the native remote client on Pear if prompted.
The standard media notification shows laptop metadata/artwork, observed
playing/paused state and seek progress. Previous/next, pause/resume, seek and
known unmuted remote volume operate on the laptop. Tapping the notification
returns to the app. Lock-screen metadata is public only after this opt-in;
Android's own lock-screen visibility settings still apply.

**Disconnect controls** in the notification stops this phone's service and
honors that choice when React resumes. It does not pause the laptop. Disable the
settings switch to stop controls. If notifications are denied, the settings row
explains how to enable them; no control service starts. Offline state withdraws
playing/actions and reconnects with bounded backoff. Requests are sent once;
failed commands are not replayed. The native client renews authorization on 401.
Force-stop/process termination ends the service; opening the app can restart an
enabled service. The remote service registers no boot receiver and uses no wake-lock loop or local audio.

Additional Android normal permissions are `FOREGROUND_SERVICE`,
`FOREGROUND_SERVICE_CONNECTED_DEVICE` and `CHANGE_NETWORK_STATE`; the last is a
qualifying platform declaration and is not used to change networks. Existing
Internet/network-state permissions remain. The enable action requests the existing `POST_NOTIFICATIONS` permission and
handles denial; the upstream app also retains its existing startup notification
permission request. Overlay and package-install permissions remain
blocked in the review variant. No new third-party dependency is added.

## Browse music

The queue toolbar's **Browse music** entry opens:

- **Home:** account recommendations/mixes and **Recently played**.
- **Library:** playlists, liked songs, saved albums and followed artists.
- **Search:** songs/albums/artists/playlists, separate category filters and pages.

Album pages show artwork, artist links, durations, Play all/Shuffle and selected
song playback in album context. Artist pages expose popular songs and navigable
albums/singles. Browsing alone sends no playback commands. **Load more** retains
opaque continuations; **Refresh from start** discards stale pages. Loading, empty,
unsupported API, expired cursor and network failures have explicit feedback and
retry. Metadata and filters are isolated by connection profile/host/port.

Song menus provide Play now/Play next/Add to queue/Add to playlist. Library can
create private playlists. Editable playlist pages expose rename, exact-occurrence
remove with confirmation, and move up/down. Repeated songs keep distinct server
occurrence IDs and global indices; unavailable positions remain visible. Move
requires adjacent loaded occurrences; no unknown position is guessed. Album and
playlist Save/Remove saved and artist Follow/Unfollow use observed membership.
Submitted but unverified writes tell the user to refresh, rather than claiming
success. Accepted playback becomes confirmed only after `/player` reports the
expected video/context active. Existing queue, playlist and search entries remain.

## Build and verification

See [review identity/build instructions](playlists.md#review-build). Use
`PLAYLIST_REVIEW_BUILD=1` for prebuild and build. The local Expo module is preserved
by prebuild; do not hand-edit generated `android/` for this feature. Update the
existing review app with `adb -s <authorized-serial> install -r <apk>` only when
installation is authorized. Its application ID and compatible local signing
certificate preserve review-app settings; the original app remains separate.

```bash
node node_modules/jest/bin/jest.js --config jest.playlists.config.cjs --runInBand
node node_modules/typescript/bin/tsc --noEmit
node node_modules/eslint/bin/eslint.js .
cd android
./gradlew :pear-remote-media:verifyRemoteMedia :pear-remote-media:verifyRemoteTransport
```

The model check task needs only the installed Kotlin standard library. A separate
transport task reuses installed OkHttp/Okio dependencies against a loopback peer.
It verifies fresh reads after connection expiry and no replay of ambiguous writes.
The model task checks
monotonic progress, defensive bounds, remote command mapping, duplicate-command
admission, connection-origin safety and reconnect delays. JS tests cover runtime
contracts, page/cache isolation, contextual selections, UI menus/exact edits,
mutation verification, accepted versus observed state and background React
lifecycle. Typecheck currently retains upstream Searchbar's web `outline` error.
Verification completed with 106 focused JavaScript tests, 34 native state/command
checks and five real loopback transport checks. A compatible release was installed
on Samsung Android 17, preserving existing settings. Background and screen-off
locked controls, scoped SystemUI taps, metadata/artwork/progress, notification
return-to-app, seek, remote volume, profile isolation, explicit disable and
closed-endpoint recovery matched authoritative Pear state. A 40-second screen-off
playback check retained accurate progress. Permission denial and forced credential
revocation retain automated-only coverage. The attempted locked screenshot was
blank and is not visual proof; UI-node/action records and independent Pear reads
were used for that verification.

On this Samsung, hardware volume controls Pear during playback and the local
phone stream while paused. The output chip can say “This phone” despite remote
playback; audio still stays on the laptop. Its card hides the optional Disconnect
action, so use the app settings switch to disconnect. The explicit stop marker
and no automatic React restart also have automated coverage.

Native HTTP deliberately retains no idle pooled connections. Pear may close an
idle HTTP connection before the next ten-second health read; reusing it with
automatic retries disabled caused EOF failures on the physical device. Fresh
connections avoid that race while active WebSockets remain open. POST commands
are still sent once. Transport diagnostics record only controlled operation
names, numeric arguments, exception class names and HTTP status codes, never
URLs, response bodies or authorization data.
