package com.resicheck.connect.notifications

import android.content.Context
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import org.json.JSONObject

// Only compiled by the disposable Android fixture with its loopback API gateway.
// Process death discards the binding; the next authenticated app visit enrolls again.
object QaPushSession {
    private val worker = Executors.newSingleThreadExecutor()
    private val eventId = Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
    @Volatile private var current: String? = null

    @Synchronized fun bind(bearer: String?) {
        if (current == bearer) return
        current = bearer
        if (bearer != null) {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                worker.execute { enroll(bearer, token) }
            }
        }
    }

    fun tokenChanged(token: String) {
        current?.let { enroll(it, token) }
    }

    private fun enroll(session: String, token: String) {
        if (current != session) return
        rpc(session, "request_connect_android_push", JSONObject().put("p_token",token).put("p_important_only",false))
    }

    private fun rpc(session: String, name: String, body: JSONObject): String? {
        val conn = URL("http://127.0.0.1:56481/rpc/" + name).openConnection(Proxy.NO_PROXY) as HttpURLConnection
        return try {
            conn.requestMethod = "POST"
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 2000
            conn.readTimeout = 3000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type","application/json")
            conn.setRequestProperty("Authorization","Bearer " + session)
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) null
            else conn.inputStream.bufferedReader().use { it.readText() }.trim()
        } catch (_: IOException) { null } finally { conn.disconnect() }
    }

    fun receive(context: Context, data: Map<String,String>) {
        val session = current ?: return
        val item = data.entries.singleOrNull() ?: return
        if (!eventId.matches(item.value)) return
        when (item.key) {
            "enrollment_challenge" -> rpc(session,"confirm_connect_android_push",JSONObject().put("p_challenge",item.value))
            "event_id" -> {
                if (rpc(session,"can_display_connect_android_push",JSONObject().put("p_event",item.value)) != "true") return
                synchronized(this) {
                    if (current == session) ConnectNotificationPresenter.post(context,UUID.fromString(item.value))
                }
            }
        }
    }
}

class QaConnectMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) = QaPushSession.tokenChanged(token)
    override fun onMessageReceived(message: RemoteMessage) {
        if (message.notification == null) QaPushSession.receive(this,message.data)
    }
}
