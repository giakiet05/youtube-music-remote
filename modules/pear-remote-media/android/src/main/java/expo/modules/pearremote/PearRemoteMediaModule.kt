package expo.modules.pearremote

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Small Expo bridge; the foreground service keeps functioning when JavaScript is suspended. */
class PearRemoteMediaModule : Module() {
  /** Exposes foreground opt-in, explicit disable and token-free status inspection. */
  override fun definition() = ModuleDefinition {
    Name("PearRemoteMedia")

    AsyncFunction("start") { rawOrigin: String, label: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Application context unavailable")
      val origin = PlayerOrigin.parse(rawOrigin)
      val notifications = context.getSystemService(NotificationManager::class.java)
      if (!notifications.areNotificationsEnabled() || (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) {
        return@AsyncFunction mapOf("running" to false, "state" to "permissionDenied", "message" to "Allow notifications to enable lock-screen controls")
      }
      check(appContext.currentActivity != null && !appContext.currentActivity!!.isFinishing) { "Open the remote before enabling media controls" }
      PearMediaService.rememberStop(context, false)
      val intent = Intent(context, PearMediaService::class.java).setAction(PearMediaService.CONFIGURE)
        .putExtra("origin", origin.value).putExtra("device", label)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      mapOf("running" to true, "state" to "connecting", "message" to "Connecting to $label")
    }

    AsyncFunction("stop") {
      val context = appContext.reactContext
      if (context != null) {
        PearMediaService.rememberStop(context, true)
        context.stopService(Intent(context, PearMediaService::class.java))
      }
    }

    Function("getStatus") {
      val context = appContext.reactContext
      PearMediaService.status + mapOf("userStopped" to (context?.let { PearMediaService.userStopped(it) } ?: false))
    }
  }
}
