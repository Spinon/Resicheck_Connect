package com.resicheck.connect.notifications

import android.content.Context
import android.util.Base64
import com.resicheck.connect.demo.ConnectSecureSessionStore
import com.resicheck.connect.demo.ConnectSessionAccess
import org.json.JSONObject

// One instance per default Android process. The UI keeps its original CAS contract.
class PushSessionOwner private constructor(private val store: ConnectSessionAccess) : ConnectSessionAccess {
    companion object {
        private var processOwner: PushSessionOwner? = null
        @Synchronized fun get(context: Context): PushSessionOwner {
            check(ConnectSecureSessionStore.PROJECT_REF == "ibdlvlwdzmsrbqadrudb" &&
                context.packageName == "com.resicheck.connect.pendingonlinephone")
            return processOwner ?: PushSessionOwner(ConnectSecureSessionStore(context.applicationContext)).also { processOwner = it }
        }
    }

    class Access private constructor(val bearer: String, val user: String, val expires: Long) {
        companion object {
            fun from(bearer: String, expectedUser: String): Access? {
                val parts = bearer.split('.')
                if (bearer.length > 8192 || parts.size != 3) return null
                val claims = JSONObject(String(Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_WRAP), Charsets.UTF_8))
                val expires = claims.getLong("exp")
                if (claims.optString("iss") != "https://ibdlvlwdzmsrbqadrudb.supabase.co/auth/v1" ||
                    claims.optString("role") != "authenticated" || claims.optString("session_id").isBlank()) return null
                if (claims.getString("sub") != expectedUser || expires <= System.currentTimeMillis() / 1000) return null
                // Claims only narrow local use. The RPC authenticates this bearer for each event.
                return Access(bearer, expectedUser, expires)
            }
        }
    }

    class Rotation(val record: ConnectSecureSessionStore.Record, val access: Access)
    private val rotation = Any()
    private var uiStarted = false
    private var uiEpoch: Long? = null
    private var uiUser: String? = null
    private var current: Access? = null

    @Synchronized private fun fenceForUi() {
        uiStarted = true
        current = null
    }

    override fun claim(): ConnectSecureSessionStore.Claim {
        fenceForUi()
        // Let a refresh already sent to Auth persist its rotation before the UI reads it.
        return synchronized(rotation) {
            synchronized(this) {
                store.claim().also { uiEpoch = it.epoch; uiUser = null; current = null }
            }
        }
    }

    @Synchronized override fun save(expectedEpoch: Long, record: ConnectSecureSessionStore.Record): Boolean {
        if (uiEpoch != expectedEpoch || !store.save(expectedEpoch, record)) return false
        uiUser = record.userId
        current = null
        return true
    }

    @Synchronized override fun clear(expectedEpoch: Long): Boolean {
        if (expectedEpoch != uiEpoch) return false
        fenceForUi()
        uiUser = null
        return store.clear(expectedEpoch).also { if (it) uiEpoch = null }
    }

    @Synchronized fun bind(bearer: String?): Access? {
        fenceForUi()
        val user = uiUser ?: return null
        current = bearer?.let { Access.from(it, user) }
        return current
    }

    @Synchronized fun active(): Access? =
        current?.takeIf { it.expires > System.currentTimeMillis() / 1000 }

    fun forDelivery(refresh: (ConnectSecureSessionStore.Record) -> Rotation?): Access? = synchronized(rotation) {
        synchronized(this) {
            val warm = active()
            if (warm != null || uiStarted) return warm
        }
        val claim = store.claim()
        val previous = claim.record ?: return null
        val fresh = refresh(previous) ?: return null
        if (fresh.record.userId != previous.userId || fresh.access.user != previous.userId ||
            !store.save(claim.epoch, fresh.record)) return null
        synchronized(this) {
            if (uiStarted) return null
            current = fresh.access
            return active()
        }
    }

    @Synchronized fun ifCurrent(ticket: Access, action: () -> Unit) {
        if (active() === ticket) action()
    }
}
