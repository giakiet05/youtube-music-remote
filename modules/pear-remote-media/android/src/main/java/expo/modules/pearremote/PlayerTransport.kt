package expo.modules.pearremote

import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/** Creates the native player transport without redirecting or replaying uncertain commands.
 * Idle REST sockets are discarded because server keep-alive can expire before the next health poll.
 * Active WebSocket connections remain active; uncertain writes are never retried.
 * @return A client owned by one captured player connection; callers close its resources.
 */
internal fun createPlayerTransport(): OkHttpClient = OkHttpClient.Builder()
  .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
  .connectTimeout(4, TimeUnit.SECONDS).readTimeout(6, TimeUnit.SECONDS)
  .callTimeout(15, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false)
  .retryOnConnectionFailure(false).pingInterval(15, TimeUnit.SECONDS).build()
