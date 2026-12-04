package com.resicheck.connect.notifications

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.NativeModule
import com.resicheck.connect.demo.ConnectSecureSessionModule
import com.facebook.react.bridge.ReactMethod
import com.google.firebase.messaging.FirebaseMessaging
import java.util.concurrent.Executors

class QaPushModule private constructor(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object {
        private val worker = Executors.newSingleThreadExecutor()
        fun modules(context: ReactApplicationContext): List<NativeModule> = listOf(
            QaPushModule(context), ConnectSecureSessionModule(context, QaSessionOwner.get(context))
        )
    }
    private val owner = QaSessionOwner.get(context)
    override fun getName() = "ConnectQaPush"

    @ReactMethod fun bind(accessToken: String?) {
        val ticket = try { owner.bind(accessToken) } catch (_: Exception) { null } ?: return
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            worker.execute { QaPushDelivery.enroll(owner, ticket, token) }
        }
    }

    override fun invalidate() {
        owner.bind(null)
        super.invalidate()
    }
}
