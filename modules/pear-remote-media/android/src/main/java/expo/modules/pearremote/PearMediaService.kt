package expo.modules.pearremote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Native-only remote controller; never creates an audio player or requests local audio focus. */
class PearMediaService : Service() {
  companion object {
    const val CONFIGURE = "pear.remote.CONFIGURE"
    const val RECONNECT = "pear.remote.RECONNECT"
    const val DISCONNECT = "pear.remote.DISCONNECT"
    private const val CHANNEL = "pear-remote-media"
    private const val NOTIFICATION = 57139
    @Volatile var status: Map<String, Any> = mapOf("running" to false, "state" to "disabled")
      private set

    /** Reads an explicit notification stop across a React/runtime recreation. */
    fun userStopped(context: Context) = context.getSharedPreferences(CHANNEL, MODE_PRIVATE).getBoolean("userStopped", false)

    /** Remembers only the user's stop choice; no origin or credentials are persisted here. */
    fun rememberStop(context: Context, stopped: Boolean) {
      context.getSharedPreferences(CHANNEL, MODE_PRIVATE).edit().putBoolean("userStopped", stopped).apply()
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private val requests = Executors.newSingleThreadExecutor()
  private val images = Executors.newSingleThreadExecutor()
  private val imageHttp = OkHttpClient.Builder().connectTimeout(3, TimeUnit.SECONDS)
    .readTimeout(4, TimeUnit.SECONDS).callTimeout(6, TimeUnit.SECONDS)
    .followRedirects(false).followSslRedirects(false).build()
  private val commands = CommandGate()
  private lateinit var session: MediaSession
  private lateinit var notifications: NotificationManager
  private var running = false
  private var origin: PlayerOrigin? = null
  private var device = "Pear Desktop"
  private var connectionKey = ""
  private var client: PearClient? = null
  private var socket: WebSocket? = null
  @Volatile private var generation = 0L
  private var connecting = false
  private var refreshing = false
  private var reconnectAttempt = 0
  private var reconnectTask: Runnable? = null
  private var lastHttpAt = 0L
  private var lastFreshAt = 0L
  private var lastStreamAt = 0L
  private var snapshot = RemoteSnapshot()
  private var artwork: Bitmap? = null
  private var artworkKey: String? = null
  private var volumeProvider: VolumeProvider? = null
  private var variableVolume = false
  private var defaultNetwork: Network? = null
  private var connectivity: ConnectivityManager? = null

  private val networkCallback = object : ConnectivityManager.NetworkCallback() {
    /** Reconnects through the system-selected network without changing network/VPN settings. */
    override fun onAvailable(network: Network) {
      main.post {
        val changed = defaultNetwork != null && defaultNetwork != network
        defaultNetwork = network
        if (running && changed) disconnected("Network changed", true)
      }
    }

    /** Immediately withdraws playing state when the active network is lost. */
    override fun onLost(network: Network) {
      main.post {
        if (defaultNetwork == network && running) {
          defaultNetwork = null
          disconnected("Waiting for network", false)
        }
      }
    }
  }

  private val pulse = object : Runnable {
    /** Bounds stale state and performs a low-frequency authoritative resynchronization. */
    override fun run() {
      if (!running) return
      if (!notifications.areNotificationsEnabled()) { stopControls(false); return }
      val now = SystemClock.elapsedRealtime()
      if (snapshot.connected && now - lastFreshAt > 20000) disconnected("Player state timed out", false)
      else if (snapshot.connected && now - lastHttpAt >= 10000 && !refreshing) refreshSnapshot(generation)
      main.postDelayed(this, 1000)
    }
  }

  /** Creates one platform media session and owned network/executor resources. */
  override fun onCreate() {
    super.onCreate()
    notifications = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      notifications.createNotificationChannel(NotificationChannel(CHANNEL, "Remote media controls", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Controls the selected laptop. Audio stays on Pear Desktop."
        setShowBadge(false)
      })
    }
    session = MediaSession(this, "PearRemoteMedia")
    session.setSessionActivity(openApp())
    session.setCallback(object : MediaSession.Callback() {
      /** Sends explicit, idempotent resume to the remote player. */
      override fun onPlay() = send(RemoteCommand.PLAY)
      /** Sends explicit, idempotent pause to the remote player. */
      override fun onPause() = send(RemoteCommand.PAUSE)
      /** Advances the laptop's existing playlist/queue once. */
      override fun onSkipToNext() = send(RemoteCommand.NEXT)
      /** Goes to the preceding laptop queue entry once. */
      override fun onSkipToPrevious() = send(RemoteCommand.PREVIOUS)
      /** Converts the system's millisecond seek into Pear's seconds contract. */
      override fun onSeekTo(pos: Long) = send(RemoteCommand.SEEK, pos)
      /** Disconnects phone controls without stopping laptop playback. */
      override fun onStop() = stopControls(true)
    }, main)
    publishVolume(snapshot)
    session.isActive = true
    connectivity = getSystemService(ConnectivityManager::class.java)
    try {
      connectivity?.registerDefaultNetworkCallback(networkCallback)
    } catch (_: SecurityException) {
      // API request failures still detect lost connectivity when the callback is unavailable.
      connectivity = null
    }
  }

  /** Starts only from an explicit foreground opt-in or this session's immutable action intents. */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      CONFIGURE -> {
        val requested = try { PlayerOrigin.parse(intent.getStringExtra("origin").orEmpty()) }
          catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
        val requestedDevice = intent.getStringExtra("device").orEmpty().take(120).ifBlank { "Pear Desktop" }
        val requestedKey = "${requested.value}|$requestedDevice"
        if (running && connectionKey == requestedKey) {
          if (!snapshot.connected && !connecting) connectNow()
          return START_NOT_STICKY
        }
        origin = requested
        device = requestedDevice
        connectionKey = requestedKey
        running = true
        snapshot = RemoteSnapshot()
        val notification = notification()
        try {
          if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
          else startForeground(NOTIFICATION, notification)
        } catch (_: SecurityException) {
          status = mapOf("running" to false, "state" to "permissionDenied")
          stopSelf()
          return START_NOT_STICKY
        }
        main.removeCallbacks(pulse)
        main.post(pulse)
        disconnected("Connecting to $device", true)
      }
      DISCONNECT -> stopControls(true)
      RECONNECT -> if (running) disconnected("Reconnecting", true) else stopSelf()
      "PLAY" -> send(RemoteCommand.PLAY)
      "PAUSE" -> send(RemoteCommand.PAUSE)
      "PREVIOUS" -> send(RemoteCommand.PREVIOUS)
      "NEXT" -> send(RemoteCommand.NEXT)
      else -> if (!running) stopSelf()
    }
    return START_NOT_STICKY
  }

  /** Starts a new connection generation; stale callbacks can never update another selected player. */
  private fun connectNow() {
    val target = origin ?: return
    if (!running || connecting) return
    reconnectTask?.let { main.removeCallbacks(it) }
    generation += 1
    val expected = generation
    socket?.cancel()
    client?.close()
    connecting = true
    refreshing = false
    val connection = PearClient(target) { SystemClock.elapsedRealtime() }
    client = connection
    publish(snapshot.disconnected("Connecting to $device"))
    requests.execute {
      try {
        val observed = connection.snapshot()
        main.post {
          if (expected != generation || !running) return@post
          connecting = false
          lastFreshAt = SystemClock.elapsedRealtime()
          lastHttpAt = lastFreshAt
          lastStreamAt = 0
          publish(observed)
          socket = connection.socket(object : WebSocketListener() {
            /** Accepts only the active connection's validated player events. */
            override fun onMessage(webSocket: WebSocket, text: String) {
              main.post {
                if (expected != generation || !running) return@post
                try {
                  val event = JSONObject(text)
                  val next = applyPlayerEvent(snapshot, event, SystemClock.elapsedRealtime())
                  if (event.optString("type") == "PLAYER_INFO") reconnectAttempt = 0
                  lastFreshAt = SystemClock.elapsedRealtime()
                  lastStreamAt = lastFreshAt
                  publish(next)
                } catch (_: Exception) {
                  disconnected("Incompatible player state", false)
                }
              }
            }

            /** Invalidates stale playing state immediately after socket failure. */
            override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) {
              main.post { if (expected == generation && running) {
                Log.w("PearRemoteMedia", JSONObject().put("event", "stream_failure").put("type", error.javaClass.simpleName).put("cause", error.cause?.javaClass?.simpleName).put("httpStatus", response?.code).toString())
                disconnected("Cannot reach $device", false)
              } }
            }

            /** Acknowledges a peer close and withdraws stale transport controls promptly. */
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
              webSocket.close(code, null)
              main.post { if (expected == generation && running) disconnected(if (code == 1008) "Approve this remote in Pear Desktop" else "Player disconnected", false) }
            }

            /** Treats an authorization rejection or closed renderer as disconnected. */
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
              main.post { if (expected == generation && running) disconnected(if (code == 1008) "Approve this remote in Pear Desktop" else "Player disconnected", false) }
            }
          })
        }
      } catch (error: Exception) {
        main.post {
          if (expected == generation && running) {
            connecting = false
            Log.w("PearRemoteMedia", JSONObject().put("event", "connect_failure").put("type", error.javaClass.simpleName).put("httpStatus", (error as? PlayerRequestFailure)?.status).toString())
            disconnected(when {
              error is PlayerRequestFailure && error.status in setOf(401, 403) -> "Approve this remote in Pear Desktop"
              error is PlayerRequestFailure && error.status in setOf(404, 405) -> "Update Pear Desktop to enable media controls"
              else -> "Cannot reach $device"
            }, false)
          }
        }
      }
    }
  }

  /** Withdraws transport actions and schedules bounded reconnection, without replaying commands. */
  private fun disconnected(reason: String, immediate: Boolean) {
    generation += 1
    connecting = false
    refreshing = false
    socket?.cancel()
    socket = null
    client?.close()
    publish(snapshot.disconnected(reason))
    reconnectTask?.let { main.removeCallbacks(it) }
    val task = Runnable { connectNow() }
    reconnectTask = task
    if (running) main.postDelayed(task, if (immediate) 0 else reconnectDelay(reconnectAttempt++))
  }

  /** Refreshes observed state after commands and periodically while the stream is active. */
  private fun refreshSnapshot(expected: Long) {
    val connection = client ?: return
    if (refreshing || !running) return
    refreshing = true
    val startedAt = SystemClock.elapsedRealtime()
    requests.execute {
      try {
        val observed = connection.snapshot()
        main.post {
          if (expected != generation || !running) return@post
          refreshing = false
          lastHttpAt = SystemClock.elapsedRealtime()
          lastFreshAt = lastHttpAt
          if (lastStreamAt <= startedAt) publish(observed)
        }
      } catch (error: Exception) {
        main.post { if (expected == generation && running) {
          Log.w("PearRemoteMedia", JSONObject().put("event", "snapshot_failure").put("type", error.javaClass.simpleName).put("cause", error.cause?.javaClass?.simpleName).put("httpStatus", (error as? PlayerRequestFailure)?.status).toString())
          refreshing = false; disconnected("Cannot reach $device", false)
        } }
      }
    }
  }

  /** Dispatches one admitted command through the captured player, then observes authoritative state. */
  private fun send(command: RemoteCommand, argument: Long? = null) {
    Log.i("PearRemoteMedia", JSONObject().put("event", "command_received").put("command", command.name).put("running", running).put("connected", snapshot.connected).put("argument", argument).toString())
    val connection = client ?: return
    if (!running || !commands.begin(command, SystemClock.elapsedRealtime(), snapshot.connected)) return
    val expected = generation
    Log.i("PearRemoteMedia", JSONObject().put("event", "command_admitted").put("command", command.name).put("generation", expected).toString())
    val operation = try { commandRequest(command, argument, snapshot) }
      catch (_: IllegalArgumentException) { commands.finish(); return }
    requests.execute {
      try {
        if (expected == generation) {
          connection.command(operation)
          Log.i("PearRemoteMedia", JSONObject().put("event", "command_submitted").put("command", command.name).put("generation", expected).put("field", operation.numberKey).put("value", operation.numberValue).toString())
        }
        main.post { if (expected == generation && running) refreshSnapshot(expected) }
      } catch (error: Exception) {
        Log.w("PearRemoteMedia", JSONObject().put("event", "command_failure").put("command", command.name).put("type", error.javaClass.simpleName).put("httpStatus", (error as? PlayerRequestFailure)?.status).toString())
        main.post { if (expected == generation && running) disconnected("Command not confirmed. Check Pear Desktop.", false) }
      } finally {
        commands.finish()
      }
    }
  }

  /** Publishes observed metadata/state to Android; position events never imply local playback. */
  private fun publish(next: RemoteSnapshot, artChanged: Boolean = false) {
    val before = snapshot
    snapshot = next
    status = mapOf("running" to running, "state" to if (next.connected) "connected" else if (connecting) "connecting" else "disconnected",
      "message" to (next.problem ?: "Controlling $device"), "device" to device)
    val metadataChanged = before.videoId != next.videoId || before.title != next.title || before.artist != next.artist || before.durationMs != next.durationMs || before.connected != next.connected || before.problem != next.problem
    if (artworkKey != next.artwork || !next.connected) {
      artworkKey = if (next.connected) next.artwork else null
      artwork = null
      artworkKey?.let { loadArtwork(it, generation) }
    }
    if (metadataChanged || artChanged || before.observedAtMs == 0L) {
      session.setMetadata(MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_MEDIA_ID, next.videoId)
        .putString(MediaMetadata.METADATA_KEY_TITLE, if (next.connected) next.title else next.problem ?: "Player disconnected")
        .putString(MediaMetadata.METADATA_KEY_ARTIST, if (next.connected) next.artist else device)
        .putLong(MediaMetadata.METADATA_KEY_DURATION, next.durationMs)
        .apply { artwork?.let { putBitmap(MediaMetadata.METADATA_KEY_ART, it) } }.build())
    }
    var actions = PlaybackState.ACTION_STOP
    if (next.connected) {
      actions = actions or PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS
      if (next.durationMs > 0) actions = actions or PlaybackState.ACTION_SEEK_TO
    }
    val state = when {
      !next.connected && connecting -> PlaybackState.STATE_CONNECTING
      !next.connected -> PlaybackState.STATE_ERROR
      next.videoId.isEmpty() -> PlaybackState.STATE_NONE
      next.playing -> PlaybackState.STATE_PLAYING
      else -> PlaybackState.STATE_PAUSED
    }
    session.setPlaybackState(PlaybackState.Builder().setActions(actions)
      .setState(state, next.positionAt(SystemClock.elapsedRealtime()), if (next.connected && next.playing) 1f else 0f, SystemClock.elapsedRealtime())
      .apply { if (!next.connected) setErrorMessage(next.problem ?: "Player disconnected") }.build())
    publishVolume(next)
    if (running && (metadataChanged || artChanged || before.playing != next.playing || before.problem != next.problem)) notifications.notify(NOTIFICATION, notification())
  }

  /** Exposes only known, unmuted laptop volume as adjustable remote volume. */
  private fun publishVolume(state: RemoteSnapshot) {
    val variable = state.connected && state.volume != null && !state.muted
    if (volumeProvider == null || variable != variableVolume) {
      variableVolume = variable
      volumeProvider = object : VolumeProvider(if (variable) VOLUME_CONTROL_ABSOLUTE else VOLUME_CONTROL_FIXED, 100, if (state.muted) 0 else state.volume ?: 0) {
        /** Sets laptop volume; no phone audio stream is modified. */
        override fun onSetVolumeTo(volume: Int) { main.post { send(RemoteCommand.VOLUME, volume.toLong()) } }
        /** Adjusts the last observed laptop volume, never optimistic local volume. */
        override fun onAdjustVolume(direction: Int) { main.post { snapshot.volume?.let { send(RemoteCommand.VOLUME, (it + direction.coerceIn(-1, 1) * 5).toLong()) } } }
      }
      session.setPlaybackToRemote(volumeProvider!!)
    } else volumeProvider?.setCurrentVolume(if (state.muted) 0 else state.volume ?: 0)
  }

  /** Creates a standard public MediaStyle notification with immutable, explicit service actions. */
  private fun notification(): Notification {
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else {
      // Android 24-25 has no channel-based constructor; use it only on those releases.
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    builder.setSmallIcon(android.R.drawable.ic_media_play).setContentIntent(openApp()).setShowWhen(false)
      .setVisibility(Notification.VISIBILITY_PUBLIC).setOnlyAlertOnce(true).setOngoing(true)
      .setCategory(Notification.CATEGORY_TRANSPORT).setSubText(device)
      .setContentTitle(if (snapshot.connected) snapshot.title else snapshot.problem ?: "Connecting to Pear Desktop")
      .setContentText(if (snapshot.connected) snapshot.artist else "Audio stays on the laptop")
    val style = Notification.MediaStyle().setMediaSession(session.sessionToken)
    if (snapshot.connected) {
      builder.addAction(Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_media_previous), "Previous", action("PREVIOUS")).build())
      builder.addAction(Notification.Action.Builder(Icon.createWithResource(this, if (snapshot.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play),
        if (snapshot.playing) "Pause" else "Resume", action(if (snapshot.playing) "PAUSE" else "PLAY")).build())
      builder.addAction(Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_media_next), "Next", action("NEXT")).build())
      style.setShowActionsInCompactView(0, 1, 2)
    } else builder.addAction(Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_popup_sync), "Reconnect", action(RECONNECT)).build())
    builder.addAction(Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel), "Disconnect controls", action(DISCONNECT)).build())
    artwork?.let { builder.setLargeIcon(it) }
    return builder.setStyle(style).build()
  }

  /** Returns a token-free route back to this application's existing launch activity. */
  private fun openApp(): PendingIntent {
    val intent = packageManager.getLaunchIntentForPackage(packageName) ?: Intent()
    intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Creates an unexported action that cannot retarget another player or contain credentials. */
  private fun action(name: String): PendingIntent = PendingIntent.getService(this, name.hashCode(),
    Intent(this, PearMediaService::class.java).setAction(name), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  /** Downloads bounded HTTPS artwork with a separate unauthenticated client and generation guards. */
  private fun loadArtwork(url: String, expected: Long) {
    images.execute {
      var bitmap: Bitmap? = null
      try {
        imageHttp.newCall(Request.Builder().url(url).build()).execute().use { response ->
          if (!response.isSuccessful || response.body?.contentType()?.type != "image") return@use
          val body = response.body ?: return@use
          body.byteStream().use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            while (true) {
              val size = input.read(buffer)
              if (size == -1) break
              if (output.size() + size > 2 * 1024 * 1024) return@use
              output.write(buffer, 0, size)
            }
            val bytes = output.toByteArray()
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / sample > 512 || bounds.outHeight / sample > 512) sample *= 2
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
          }
        }
      } catch (_: Exception) {
        // Missing artwork does not disable playback controls or expose download URLs.
        bitmap = null
      }
      main.post { if (expected == generation && running && artworkKey == url) { artwork = bitmap; publish(snapshot, true) } }
    }
  }

  /** Stops only the remote service and persists explicit user dismissal. */
  private fun stopControls(fromUser: Boolean) {
    if (fromUser) rememberStop(this, true)
    running = false
    generation += 1
    status = mapOf("running" to false, "state" to "disabled")
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  /** Releases this session and all owned resources; no laptop playback command is sent. */
  override fun onDestroy() {
    running = false
    generation += 1
    main.removeCallbacksAndMessages(null)
    socket?.cancel()
    client?.close()
    imageHttp.dispatcher.cancelAll()
    imageHttp.dispatcher.executorService.shutdown()
    requests.shutdownNow()
    images.shutdownNow()
    connectivity?.let { try { it.unregisterNetworkCallback(networkCallback) } catch (_: IllegalArgumentException) { connectivity = null } }
    session.isActive = false
    session.release()
    stopForeground(STOP_FOREGROUND_REMOVE)
    status = mapOf("running" to false, "state" to "disabled")
    super.onDestroy()
  }

  /** The service is controlled by its own intents and MediaSession, never an exported binder. */
  override fun onBind(intent: Intent?): IBinder? = null
}
