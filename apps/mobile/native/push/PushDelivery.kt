package com.resicheck.connect.notifications

import android.content.Context
import com.resicheck.connect.demo.ConnectSecureSessionStore
import java.net.URL
import java.util.UUID
import org.json.JSONObject

// Closed origin. No redirects and no message contents in the provider payload.
object PushDelivery {
    private val eventId = Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")

    fun enabled(context: Context): Boolean =
        context.getSystemService(android.app.NotificationManager::class.java)?.areNotificationsEnabled() == true

    private fun post(path: String, bearer: String?, body: JSONObject): String? {
        val conn = URL("https://ibdlvlwdzmsrbqadrudb.supabase.co/" + path).openConnection() as javax.net.ssl.HttpsURLConnection
        return try {
            conn.requestMethod = "POST"
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 2000
            conn.readTimeout = 3000
            conn.doOutput = true
            conn.setRequestProperty("apikey", PushConfig.PUBLIC_KEY)
            conn.setRequestProperty("Content-Type", "application/json")
            if (bearer != null) conn.setRequestProperty("Authorization", "Bearer " + bearer)
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode != 200 && conn.responseCode != 204) null
            else conn.inputStream.bufferedReader().use { it.readText().trim() }
        } finally { conn.disconnect() }
    }

    private fun refresh(record: ConnectSecureSessionStore.Record): PushSessionOwner.Rotation? {
        val result = post("auth/v1/token?grant_type=refresh_token", null,
            JSONObject().put("refresh_token", record.refreshToken)) ?: return null
        val response = JSONObject(result)
        val user = response.getJSONObject("user")
        if (user.getString("id") != record.userId || user.getString("role") != "authenticated" ||
            !response.getString("token_type").equals("bearer", ignoreCase = true)) return null
        val next = ConnectSecureSessionStore.Record.create(record.projectRef, record.userId, response.getString("refresh_token"))
        val access = PushSessionOwner.Access.from(response.getString("access_token"), record.userId) ?: return null
        return PushSessionOwner.Rotation(next, access)
    }

    fun enroll(owner: PushSessionOwner, session: PushSessionOwner.Access, token: String) {
        if (owner.active() !== session) return
        try {
            post("rest/v1/rpc/request_connect_android_push", session.bearer,
                JSONObject().put("p_token", token).put("p_important_only", false))
        } catch (_: Exception) { /* Retry through the next authenticated binding. */ }
    }

    fun receive(context: Context, data: Map<String, String>) {
        if (!enabled(context)) return
        val item = data.entries.singleOrNull() ?: return
        if (item.key !in setOf("enrollment_challenge", "event_id") || !eventId.matches(item.value)) return
        try {
            val owner = PushSessionOwner.get(context)
            val ticket = owner.forDelivery(::refresh) ?: return
            if (item.key == "enrollment_challenge") {
                post("rest/v1/rpc/confirm_connect_android_push", ticket.bearer, JSONObject().put("p_challenge", item.value))
                return
            }
            if (post("rest/v1/rpc/can_display_connect_android_push", ticket.bearer, JSONObject().put("p_event", item.value)) == "true") {
                owner.ifCurrent(ticket) { ConnectNotificationPresenter.post(context, UUID.fromString(item.value)) }
            }
        } catch (_: Exception) { /* Missing storage, invalid response or unavailable server: keep the notice hidden. */ }
    }
}
