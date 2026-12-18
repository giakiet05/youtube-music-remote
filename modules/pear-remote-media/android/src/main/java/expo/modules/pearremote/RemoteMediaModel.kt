package expo.modules.pearremote

import java.net.URI

/** Immutable last-observed laptop state; positions use milliseconds and a monotonic clock. */
data class RemoteSnapshot(
  val connected: Boolean = false,
  val videoId: String = "",
  val title: String = "Connecting to Pear Desktop",
  val artist: String = "",
  val artwork: String? = null,
  val durationMs: Long = 0,
  val positionMs: Long = 0,
  val playing: Boolean = false,
  val observedAtMs: Long = 0,
  val volume: Int? = null,
  val muted: Boolean = false,
  val problem: String? = null,
) {
  /** Returns an extrapolated remote position, clamped to the known duration. */
  fun positionAt(nowMs: Long): Long {
    val elapsed = if (connected && playing) (nowMs - observedAtMs).coerceAtLeast(0) else 0
    return (positionMs + elapsed).coerceIn(0, durationMs.coerceAtLeast(0))
  }

  /** Marks stale state offline without advertising continued laptop playback. */
  fun disconnected(reason: String) = copy(connected = false, playing = false, volume = null, problem = reason)
}

/** Validated origin, excluding credentials, paths, fragments and query strings. */
data class PlayerOrigin(val value: String) {
  companion object {
    /** Validates a configured origin; throws for non-HTTP origins or embedded secrets/paths. */
    fun parse(raw: String): PlayerOrigin {
      val uri = try { URI(raw) } catch (_: Exception) { throw IllegalArgumentException("Invalid player origin") }
      require(uri.scheme in setOf("http", "https") && !uri.host.isNullOrBlank()) { "Invalid player origin" }
      require(uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null && uri.rawPath.orEmpty() in setOf("", "/")) { "Only a player origin is allowed" }
      require(uri.port == -1 || uri.port in 1..65535) { "Invalid player port" }
      return PlayerOrigin(raw.trimEnd('/'))
    }
  }
}

/** Allowlisted command independent of notification, media-key or React UI origins. */
enum class RemoteCommand { PLAY, PAUSE, PREVIOUS, NEXT, SEEK, VOLUME }

/** HTTP command body, retaining numeric units expected by Pear. */
data class CommandRequest(val path: String, val numberKey: String? = null, val numberValue: Number? = null)

/** Maps media commands to explicit Pear operations; rejects unavailable or invalid seeks. */
fun commandRequest(command: RemoteCommand, argument: Long?, snapshot: RemoteSnapshot): CommandRequest {
  require(snapshot.connected) { "Player is disconnected" }
  return when (command) {
    RemoteCommand.PLAY -> CommandRequest("/play")
    RemoteCommand.PAUSE -> CommandRequest("/pause")
    RemoteCommand.PREVIOUS -> CommandRequest("/previous")
    RemoteCommand.NEXT -> CommandRequest("/next")
    RemoteCommand.SEEK -> {
      require(snapshot.durationMs > 0 && argument != null) { "Seeking is unavailable" }
      CommandRequest("/seek-to", "seconds", argument.coerceIn(0, snapshot.durationMs) / 1000.0)
    }
    RemoteCommand.VOLUME -> {
      require(snapshot.volume != null && !snapshot.muted && argument != null) { "Remote volume is unavailable" }
      CommandRequest("/volume", "volume", argument.coerceIn(0, 100))
    }
  }
}

/** Serial command admission prevents duplicate media-button delivery while an operation is pending. */
class CommandGate {
  private var busy = false
  private var previous: RemoteCommand? = null
  private var previousAt = Long.MIN_VALUE

  /** Admits one connected, non-duplicate command; callers must call finish after completion. */
  @Synchronized fun begin(command: RemoteCommand, nowMs: Long, connected: Boolean): Boolean {
    if (!connected || busy || (previous == command && nowMs - previousAt < 400)) return false
    busy = true
    previous = command
    previousAt = nowMs
    return true
  }

  /** Releases admission even when transport fails; no automatic command replay occurs. */
  @Synchronized fun finish() { busy = false }
}

/** Computes bounded reconnect delays without replaying any playback command. */
fun reconnectDelay(attempt: Int): Long = (1000L shl attempt.coerceIn(0, 5)).coerceAtMost(30000L)
