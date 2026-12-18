# ADR-0001: Native Android remote media session

> Status: Accepted<br>
> Date: 2026-12-17<br>
> Governing architecture: [Android controls](../03-architecture.md#android-controls)

## Context and drivers

The requested controls must work with React backgrounded and the phone locked,
while audio continues on the laptop. No new dependency is approved. The user
explicitly requested Android platform MediaSession/remote playback integration.
The Expo prebuild output must remain reproducible.

## Considered options

- A local Expo module using platform MediaSession and a connected-device foreground
  service: uses installed capabilities and owns network/lifecycle independently;
  requires Kotlin and physical-device lifecycle verification.
- A new third-party media service library: can reduce platform plumbing but needs
  dependency approval and review of its remote-only behavior and lifecycle.

## Decision

Use the local `pear-remote-media` Expo module, discovered by Expo autolinking.
Its unexported service owns a scoped authenticated client, player stream,
reconnection, metadata and command callbacks. React only configures and observes
it after explicit opt-in. The service type is `connectedDevice` because this
controls an external device over a network. It declares the qualifying normal
`CHANGE_NETWORK_STATE` permission but never changes network state.

> In the context of an Expo network remote, facing locked-screen operation and
> an existing-dependencies constraint, we decided for a native platform media
> service to achieve independent remote controls, accepting platform maintenance
> and device testing, because Android provides the required remote session APIs.

## Consequences and validation

Audio stays on Pear; Android sees remote playback and observed remote volume.
Tokens remain scoped in native memory, artwork uses a separate unauthenticated
client, and commands are never replayed automatically after a connection failure.
A visible foreground notification, explicit opt-in and notification permission
are required. Force-stop ends controls; launching the app can resume the opt-in.

Native state/command and real loopback transport checks pass. The compatible
release was installed and physically tested on Samsung Android 17: background
and screen-off/keyguard-locked commands changed authoritative Pear state; scoped
SystemUI taps, seek, remote volume, profile isolation, explicit disable and
endpoint failure/recovery passed. The locked screenshot capture was blank and
is not visual evidence; recorded UI nodes, action results and Pear observations
establish those interactions. Permission denial and forced credential revocation
retain automated-only coverage. Revisit if physical lifecycle tests fail or
Android's remote service requirements change.

References: [MediaSession](https://developer.android.com/reference/android/media/session/MediaSession),
[foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types).
