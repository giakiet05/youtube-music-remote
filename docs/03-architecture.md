# Remote extensions

## Android controls

The React UI retains existing player settings and browsing state. The local Expo
module under `modules/pear-remote-media` implements a separate native network
controller so React background suspension does not own media-session lifetime.
An explicit settings switch starts/stops the unexported foreground service.
The service publishes observed Pear state to Android and sends explicit commands
through its captured player connection. It performs no local audio playback.
See [ADR-0001](adr/0001-native-remote-media.md) for the accepted decision and trade-offs.

## Browsing

The existing per-profile player client supplies authorization. Runtime-validated
browse documents flow through connection-scoped infinite queries to shared rows,
menus and detail screens. Commands preserve server playlist/album context,
global song indices and occurrence IDs. Mutation acknowledgement and observed
confirmation are separate. No Google credentials belong on the phone.

## Architecture Decision Records

| Record                                      | Decision                    | Status   | Affected areas                                 |
| ------------------------------------------- | --------------------------- | -------- | ---------------------------------------------- |
| [ADR-0001](adr/0001-native-remote-media.md) | Native remote media service | Accepted | Android lifecycle, networking, system controls |
