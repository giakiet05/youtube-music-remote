# Playlist browsing

This feature requires the enhanced Pear Desktop playlist API. Stock Pear can
still use the existing remote controls, but its missing playlist endpoints show
an explanatory message instead of an empty library.

## Use

1. Start the enhanced Pear Desktop and sign in to YouTube Music **on the laptop**.
2. Enable its API Server plugin. Keep authorization enabled when using it over
   the network. Allow the remote's existing client approval prompt if requested.
3. In the remote's **Settings → Connection**, choose a profile and set the
   laptop's reachable host and the enhanced API's configured port.
4. Tap the playlist icon in the queue toolbar. Open a playlist to see its songs;
   browsing does not change playback.
5. Tap an available song. The remote submits the playlist ID, video ID and the
   row's original global index. Pear retains the playlist for subsequent songs.
6. “Request accepted” acknowledges submission. “Playing … on Pear Desktop” is
   shown only after the song endpoint reports the expected video and playlist
   with playback active. If it cannot confirm, check the desktop player.

Use **Load more** to fetch another page. Duplicate songs remain separate rows;
missing/unavailable songs keep their positions and cannot be tapped. Retry keeps
loaded rows. **Refresh from start** discards expired continuations and starts
again at the first page. Refresh after editing a playlist on YouTube Music.

Metadata is cached separately for each host, port and connection profile. Tokens
are held in memory per connection/profile and are reacquired after restarting the
remote. The global HTTP client used for GitHub update requests receives no player
authorization interceptor. WebSocket connections use Pear's token query parameter
when authorization is enabled; no-auth sockets omit it. No Google login, cookies or session export is needed
on the phone.

## Tailscale

The enhanced desktop API must listen on an address reachable from the phone,
such as the laptop's Tailscale address, and its configured port must be allowed by
the tailnet/network policy. A listener bound to `127.0.0.1` is accessible only on
the laptop; the phone's `127.0.0.1` refers to the phone itself. Configure the API
listener in Pear explicitly. Keep the installed stock player and its connection
profile available as a fallback.

## Review build

Set `PLAYLIST_REVIEW_BUILD=1` for **both prebuild and build/export**. It produces:

- Name: **YT Music Remote Playlists**
- Android application ID: `com.giakiet05.youtubemusicremote.playlists`
- Separate storage/settings; configure the connection again in this variant.
- Overlay and package-install permissions blocked. The upstream self-updater is
  disabled, since its APK has a different identity/signature.

It installs alongside the original app. Do not uninstall the original or expect
this locally signed APK to replace its official signed release. Local release
builds use the generated development signing certificate; they are review
artifacts, not production releases. No device installation runs automatically.

From the repository root, with the dependencies and Android SDK already present:

```bash
node .yarn/releases/yarn-4.18.1.cjs install --immutable
PLAYLIST_REVIEW_BUILD=1 node node_modules/expo/bin/cli prebuild --platform android --no-install
cd android
PLAYLIST_REVIEW_BUILD=1 ./gradlew :app:assembleRelease --max-workers=2 -Pandroid.builder.sdkDownload=false
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`. The generated
Android directory is ignored by Git. Inspect the prebuild changes before using
this command in a checkout containing hand-maintained native changes.

For a machine with a different **already installed** NDK/build-tools/CMake than
Expo's defaults, the optional `tools/installed-android-toolchain.gradle` reads
`PLAYLIST_ANDROID_NDK` and sets that NDK before Expo applies its defaults. Pass
`-I ../tools/installed-android-toolchain.gradle`,
`-Pandroid.buildToolsVersion=<installed-version>`, and
`-Pandroid.cmakeVersion=<installed-version>` to Gradle. Keep
`-Pandroid.builder.sdkDownload=false` to fail rather than install SDK components.
The selected versions must be compatible with the locked React Native/Expo
release. Build an individual ABI with `-PreactNativeArchitectures=arm64-v8a`
when reviewing on a typical ARM64 phone.

## Development and checks

```bash
node node_modules/expo/bin/cli start --web --localhost --max-workers 2
node node_modules/jest/bin/jest.js --config jest.playlists.config.cjs --runInBand
node node_modules/typescript/bin/tsc --noEmit
node node_modules/eslint/bin/eslint.js .
```

The focused test config uses the already installed TypeScript compiler and the
matching renderer already supplied by `jest-expo`. It avoids the upstream native
preset's missing `@react-native/jest-preset` peer dependency. No dependency
versions are changed. Contract tests cover schema validation, opaque cursors,
global indices, duplicates, unavailable rows, auth scoping and no-auth mode. UI
and query tests cover loading/errors/retry, serialized pagination, profile/host
cache isolation, refresh and accepted versus observed playback.
