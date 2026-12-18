package expo.modules.pearremote

import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/** A deterministic peer that expires reused HTTP connections and drops command acknowledgements. */
private class ExpiringPeer : AutoCloseable {
  private val server = ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"))
  private val workers = Executors.newCachedThreadPool { work -> Thread(work).apply { isDaemon = true } }
  private val sockets = ConcurrentLinkedQueue<Socket>()
  private val nextConnection = AtomicInteger()
  val reads = ConcurrentLinkedQueue<Int>()
  val commands = AtomicInteger()
  val failures = ConcurrentLinkedQueue<Exception>()
  @Volatile private var closed = false
  val origin = "http://127.0.0.1:${server.localPort}"

  init {
    workers.execute {
      while (!closed) {
        try {
          val socket = server.accept()
          sockets.add(socket)
          val id = nextConnection.incrementAndGet()
          workers.execute { serve(socket, id) }
        } catch (error: IOException) {
          if (!closed) failures.add(error)
        }
      }
    }
  }

  /** Responds once per TCP connection; a second exchange models a peer expiring an idle socket. */
  private fun serve(socket: Socket, id: Int) {
    try {
      socket.use {
        it.soTimeout = 3000
        val input = it.getInputStream().bufferedReader()
        var served = false
        while (!closed) {
          val request = input.readLine() ?: return
          while (!input.readLine().isNullOrEmpty()) { /* Consume only synthetic request headers. */ }
          if (request.startsWith("POST ")) { commands.incrementAndGet(); return }
          reads.add(id)
          if (served) return
          served = true
          it.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: keep-alive\r\n\r\n{}".toByteArray())
          it.getOutputStream().flush()
        }
      }
    } catch (error: IOException) {
      if (!closed) failures.add(error)
    }
  }

  /** Closes only this loopback fixture's sockets/executors after verification. */
  override fun close() {
    closed = true
    server.close()
    sockets.forEach { it.close() }
    workers.shutdownNow()
  }
}

/** Runs actual installed OkHttp against an expiring peer without a new test dependency. */
object RemoteTransportChecks {
  /** Verifies reliable independent reads and exactly one uncertain command delivery.
   * @param args Unused JavaExec arguments.
   * @throws IllegalStateException If stale connections or automatic command replay regress.
   */
  @JvmStatic fun main(args: Array<String>) {
    val client = createPlayerTransport()
    try {
      ExpiringPeer().use { peer ->
        repeat(2) {
          client.newCall(Request.Builder().url("${peer.origin}/player").build()).execute().use { response ->
            check(response.code == 200 && response.body?.string() == "{}") { "Fresh player read failed" }
          }
        }
        check(peer.reads.size == 2 && peer.reads.toSet().size == 2) { "Player reads reused an expiring connection" }
        var rejected = false
        try {
          client.newCall(Request.Builder().url("${peer.origin}/play").post(ByteArray(0).toRequestBody()).build()).execute().use { response ->
            response.close()
          }
        } catch (_: IOException) { rejected = true }
        check(rejected) { "An unacknowledged command was reported successful" }
        Thread.sleep(100)
        check(peer.commands.get() == 1) { "An uncertain command was replayed" }
        check(!client.retryOnConnectionFailure && !client.followRedirects && !client.followSslRedirects) { "Player transport weakened delivery or origin boundaries" }
        check(peer.failures.isEmpty()) { "Loopback transport fixture failed" }
        println("RemoteTransportChecks: 5 checks passed")
      }
    } finally {
      client.dispatcher.cancelAll()
      client.connectionPool.evictAll()
      client.dispatcher.executorService.shutdown()
    }
  }
}
