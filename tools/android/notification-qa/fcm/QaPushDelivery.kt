package com.resicheck.connect.notifications

import android.content.Context
import com.resicheck.connect.demo.ConnectSecureSessionStore
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.util.UUID
import org.json.JSONObject

// Only the disposable QA gateway may handle these credentials.
object QaPushDelivery {
    private val eventId = Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")

    private fun post(path: String, bearer: String?, body: JSONObject): String? {
        val conn = URL("http://127.0.0.1:56481/" + path).openConnection(Proxy.NO_PROXY) as HttpURLConnection
        return try {
            conn.requestMethod = "POST"
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 2000
            conn.readTimeout = 3000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            if (bearer != null) conn.setRequestProperty("Authorization", "Bearer " + bearer)
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode != 200 && conn.responseCode != 204) null
            else conn.inputStream.bufferedReader().use { it.readText().trim() }
        } finally { conn.disconnect() }
    }

    private fun refresh(record: ConnectSecureSessionStore.Record): QaSessionOwner.Rotation? {
        val result = post("auth/token?grant_type=refresh_token", null,
            JSONObject().put("refresh_token", record.refreshToken)) ?: return null
        val response = JSONObject(result)
        val user = response.getJSONObject("user")
        if (user.getString("id") != record.userId || user.getString("role") != "authenticated" ||
            !response.getString("token_type").equals("bearer", ignoreCase = true)) return null
        val next = ConnectSecureSessionStore.Record.create(record.projectRef, record.userId, response.getString("refresh_token"))
        val access = QaSessionOwner.Access.from(response.getString("access_token"), record.userId) ?: return null
        return QaSessionOwner.Rotation(next, access)
    }

    fun enroll(owner: QaSessionOwner, session: QaSessionOwner.Access, token: String) {
        if (owner.active() !== session) return
        try {
            post("rpc/request_connect_android_push", session.bearer,
                JSONObject().put("p_token", token).put("p_important_only", false))
        } catch (_: Exception) { /* Retry through the next authenticated binding. */ }
    }

    fun receive(context: Context, data: Map<String, String>) {
        val item = data.entries.singleOrNull() ?: return
        if (item.key !in setOf("enrollment_challenge", "event_id") || !eventId.matches(item.value)) return
        try {
            val owner = QaSessionOwner.get(context)
            val ticket = owner.forDelivery(::refresh) ?: return
            if (item.key == "enrollment_challenge") {
                post("rpc/confirm_connect_android_push", ticket.bearer, JSONObject().put("p_challenge", item.value))
                return
            }
            if (post("rpc/can_display_connect_android_push", ticket.bearer, JSONObject().put("p_event", item.value)) == "true") {
                owner.ifCurrent(ticket) { ConnectNotificationPresenter.post(context, UUID.fromString(item.value)) }
            }
        } catch (_: Exception) { /* Missing storage, invalid response or unavailable server: keep the notice hidden. */ }
    }
}
