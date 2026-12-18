package expo.modules.pearremote

/** Runs native state/command/security checks without adding a test-framework dependency. */
fun main() {
  var checks = 0
  /** Checks a condition and includes a specific failure name in Gradle output. */
  fun expect(name: String, condition: Boolean) {
    check(condition) { name }
    checks += 1
  }
  val playing = RemoteSnapshot(connected = true, videoId = "fixture", durationMs = 90000, positionMs = 10000,
    playing = true, observedAtMs = 1000, volume = 40)
  expect("progress uses monotonic milliseconds", playing.positionAt(2500) == 11500L)
  expect("progress clamps to track duration", playing.positionAt(200000) == 90000L)
  expect("paused progress never extrapolates", playing.copy(playing = false).positionAt(10000) == 10000L)
  expect("offline progress never extrapolates", playing.disconnected("Offline").positionAt(10000) == 10000L)
  expect("offline state never advertises playing", !playing.disconnected("Offline").playing)
  expect("offline volume is unknown", playing.disconnected("Offline").volume == null)
  expect("resume is explicit", commandRequest(RemoteCommand.PLAY, null, playing).path == "/play")
  expect("pause is explicit", commandRequest(RemoteCommand.PAUSE, null, playing).path == "/pause")
  expect("next preserves the existing queue", commandRequest(RemoteCommand.NEXT, null, playing).path == "/next")
  expect("previous preserves the existing queue", commandRequest(RemoteCommand.PREVIOUS, null, playing).path == "/previous")
  expect("seek retains fractional seconds", commandRequest(RemoteCommand.SEEK, 45250, playing).numberValue == 45.25)
  expect("seek is bounded below", commandRequest(RemoteCommand.SEEK, -1, playing).numberValue == 0.0)
  expect("seek is bounded above", commandRequest(RemoteCommand.SEEK, 999999, playing).numberValue == 90.0)
  expect("volume is remote and bounded", commandRequest(RemoteCommand.VOLUME, 120, playing).numberValue == 100L)
  expect("unknown volume cannot be fabricated", runCatching { commandRequest(RemoteCommand.VOLUME, 10, playing.copy(volume = null)) }.isFailure)
  expect("muted volume is not misrepresented", runCatching { commandRequest(RemoteCommand.VOLUME, 10, playing.copy(muted = true)) }.isFailure)
  expect("offline commands are rejected", runCatching { commandRequest(RemoteCommand.PLAY, null, playing.disconnected("Offline")) }.isFailure)
  expect("empty tracks cannot be seeked", runCatching { commandRequest(RemoteCommand.SEEK, 10, playing.copy(durationMs = 0)) }.isFailure)
  expect("valid player origin accepted", PlayerOrigin.parse("https://player.example:443/").value == "https://player.example:443")
  for (invalid in listOf("https://user:secret@player.example", "https://player.example?token=fixture", "https://player.example/api", "file:///etc/passwd", "http://player:0", "http://player/#secret")) {
    expect("unsafe origin rejected", runCatching { PlayerOrigin.parse(invalid) }.isFailure)
  }
  val gate = CommandGate()
  expect("offline delivery is denied", !gate.begin(RemoteCommand.PLAY, 1000, false))
  expect("first connected command admitted", gate.begin(RemoteCommand.NEXT, 1000, true))
  expect("concurrent duplicate denied", !gate.begin(RemoteCommand.NEXT, 1100, true))
  gate.finish()
  expect("duplicate event after completion denied", !gate.begin(RemoteCommand.NEXT, 1200, true))
  expect("later intentional command admitted", gate.begin(RemoteCommand.NEXT, 1500, true))
  gate.finish()
  expect("different command admitted", gate.begin(RemoteCommand.PAUSE, 1501, true))
  expect("reconnect starts with bounded backoff", reconnectDelay(0) == 1000L)
  expect("reconnect delay doubles", reconnectDelay(2) == 4000L)
  expect("reconnect delay caps", reconnectDelay(1000) == 30000L)
  println("RemoteMediaLogicTest: $checks checks passed")
}
