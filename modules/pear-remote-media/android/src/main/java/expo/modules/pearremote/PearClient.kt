package expo.modules.pearremote

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.IOException
import kotlin.math.roundToLong

/** Safe transport failure carrying no response bodies, URLs or credentials. */
class PlayerRequestFailure(val status: Int) : IOException("Player request failed ($status)")

/** Origin-bound native client; its in-memory token never reaches artwork or other hosts. */
class PearClient(private val origin: PlayerOrigin, private val clock: () -> Long) {
  private val http = createPlayerTransport()
  private var token = ""

  /** Executes an allowlisted API request, renewing authorization once on an explicit 401. */
  @Synchronized private fun request(path: String, body: JSONObject? = null, post: Boolean = false): JSONObject? {
    require(path.startsWith("/") && !path.startsWith("//")) { "Invalid API path" }
    for (attempt in 0..1) {
      val builder = Request.Builder().url("${origin.value}/api/v1$path")
      if (token.isNotEmpty()) builder.header("Authorization", "Bearer $token")
      if (post) builder.post((body?.toString() ?: "{}").toRequestBody("application/json".toMediaType()))
      http.newCall(builder.build()).execute().use { response ->
        if (response.code == 401 && attempt == 0) {
          authenticate()
        } else {
          if (!response.isSuccessful) throw PlayerRequestFailure(response.code)
          if (response.code == 204) return null
          val content = response.body?.string().orEmpty()
          return if (content.isBlank()) null else JSONObject(content)
        }
      }
    }
    throw PlayerRequestFailure(401)
  }

  /** Obtains the existing remote client authorization without reading saved application tokens. */
  private fun authenticate() {
    val request = Request.Builder().url("${origin.value}/auth/1")
      .post("{}".toRequestBody("application/json".toMediaType())).build()
    http.newCall(request).execute().use { response ->
      if (!response.isSuccessful) throw PlayerRequestFailure(response.code)
      val value = JSONObject(response.body?.string().orEmpty()).getString("accessToken")
      if (value.isBlank()) throw IOException("Invalid player authorization response")
      token = value
    }
  }

  /** Reads the enhanced desktop's authoritative media-element snapshot in one request. */
  fun snapshot(): RemoteSnapshot {
    val state = request("/player") ?: throw IOException("Missing player snapshot")
    return parsePlayerSnapshot(state, clock())
  }

  /** Sends a single explicit operation. Network failures are never retried as playback commands. */
  fun command(command: CommandRequest) {
    val body = if (command.numberKey != null) JSONObject().put(command.numberKey, command.numberValue) else null
    request(command.path, body, true)
  }

  /** Opens the current player's authenticated state stream; callers redact the URL from diagnostics. */
  @Synchronized fun socket(listener: WebSocketListener): WebSocket {
    val host = origin.value.replaceFirst(Regex("^http"), "ws")
    val url = okhttp3.HttpUrl.Builder()
      .scheme(if (host.startsWith("wss:")) "https" else "http")
      .host(java.net.URI(origin.value).host)
      .port(java.net.URI(origin.value).port.takeIf { it > 0 } ?: if (host.startsWith("wss:")) 443 else 80)
      .addPathSegments("api/v1/ws")
      .apply { if (token.isNotBlank()) addQueryParameter("token", token) }.build()
    return http.newWebSocket(Request.Builder().url(url).build(), listener)
  }

  /** Cancels owned requests/sockets when switching players or disabling controls. */
  fun close() {
    token = ""
    http.dispatcher.cancelAll()
    http.connectionPool.evictAll()
    http.dispatcher.executorService.shutdown()
  }
}

/** Converts a desktop song into a validated native metadata snapshot. */
fun parseSong(song: JSONObject, nowMs: Long): RemoteSnapshot {
  val duration = song.getDouble("songDuration")
  val position = song.optDouble("elapsedSeconds", 0.0)
  require(duration.isFinite() && duration >= 0 && position.isFinite() && position >= 0) { "Invalid remote position" }
  return RemoteSnapshot(
    connected = true, videoId = song.getString("videoId"), title = song.getString("title"),
    artist = song.getString("artist"), artwork = song.optString("imageSrc").takeIf { it.startsWith("https://") },
    durationMs = (duration * 1000).roundToLong(), positionMs = (position * 1000).roundToLong(),
    playing = !song.optBoolean("isPaused", true), observedAtMs = nowMs,
  )
}

/** Parses live player state, keeping server seconds separate from Android milliseconds. */
fun parsePlayerSnapshot(state: JSONObject, nowMs: Long): RemoteSnapshot {
  val playing = state.getBoolean("isPlaying")
  val position = state.getDouble("position")
  val volume = state.getDouble("volume")
  require(position.isFinite() && position >= 0 && volume.isFinite() && volume in 0.0..100.0) { "Invalid player snapshot" }
  val song = state.optJSONObject("song")
  require(!playing || song != null) { "Missing active player metadata" }
  val base = if (song == null) RemoteSnapshot(connected = true, title = "No song selected", observedAtMs = nowMs)
    else parseSong(song, nowMs)
  return base.copy(playing = playing && base.videoId.isNotEmpty(), positionMs = (position * 1000).roundToLong(),
    volume = volume.toInt(), muted = state.getBoolean("muted"))
}

/** Applies allowlisted WebSocket events without manufacturing playing state from position events. */
fun applyPlayerEvent(current: RemoteSnapshot, event: JSONObject, nowMs: Long): RemoteSnapshot {
  val position = event.optDouble("position", current.positionAt(nowMs) / 1000.0)
  require(position.isFinite() && position >= 0) { "Invalid remote position" }
  val base = current.copy(connected = true, observedAtMs = nowMs, positionMs = (position * 1000).roundToLong(), problem = null)
  return when (event.getString("type")) {
    "PLAYER_INFO" -> {
      val song = event.optJSONObject("song")
      val metadata = if (song != null) parseSong(song, nowMs) else RemoteSnapshot(connected = true, title = "No song selected")
      metadata.copy(playing = event.getBoolean("isPlaying"), positionMs = base.positionMs, observedAtMs = nowMs,
        volume = event.optInt("volume", -1).takeIf { it in 0..100 }, muted = event.optBoolean("muted"))
    }
    "VIDEO_CHANGED" -> event.optJSONObject("song")?.let { parseSong(it, nowMs).copy(positionMs = base.positionMs, volume = current.volume, muted = current.muted) } ?: base.copy(videoId = "", playing = false)
    "PLAYER_STATE_CHANGED" -> base.copy(playing = event.getBoolean("isPlaying"))
    "POSITION_CHANGED" -> base
    "VOLUME_CHANGED" -> base.copy(volume = event.getInt("volume").takeIf { it in 0..100 }, muted = event.getBoolean("muted"))
    else -> current
  }
}
