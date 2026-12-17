package com.resicheck.connect.notifications

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.NativeModule
import com.resicheck.connect.demo.ConnectSecureSessionModule
import com.facebook.react.bridge.ReactMethod
import com.google.firebase.messaging.FirebaseMessaging
import java.util.concurrent.Executors

class PushModule private constructor(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object {
        private val worker = Executors.newSingleThreadExecutor()
        fun modules(context: ReactApplicationContext): List<NativeModule> = listOf(
            PushModule(context), ConnectSecureSessionModule(context, PushSessionOwner.get(context))
        )
    }
    private val owner = PushSessionOwner.get(context)
    override fun getName() = "ConnectPush"

    @ReactMethod fun bind(accessToken: String?) {
        val ticket = try { owner.bind(accessToken) } catch (_: Exception) { null } ?: return
        if (!PushDelivery.enabled(reactApplicationContext)) return
        try {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                worker.execute { PushDelivery.enroll(owner, ticket, token) }
            }.addOnFailureListener { /* Optional delivery. Never log transport or device identity. */ }
        } catch (_: Exception) { /* Chat is independent of Google Play services. */ }
    }

    override fun invalidate() {
        owner.bind(null)
        super.invalidate()
    }
}
