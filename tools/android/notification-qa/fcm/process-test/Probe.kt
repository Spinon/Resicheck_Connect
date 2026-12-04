package com.resicheck.connect.notifications

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.PromiseImpl
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.resicheck.connect.qa.app271local.ConnectSecureSessionModule
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import com.resicheck.connect.qa.app271local.ConnectSecureSessionStore
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Source of a separate testOnly package; absent from both app manifests. */
class Probe : BroadcastReceiver() {
    private fun bridged(call: (Promise) -> Unit): Any? {
        var result: Any? = null
        call(PromiseImpl({ args -> result = args.single() }, { error("UI session bridge rejected the operation") }))
        return result
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (context.packageName != "com.resicheck.connect.pendingonlineqa.coldprobe" ||
            context.applicationInfo.flags and ApplicationInfo.FLAG_TEST_ONLY == 0) return
        val pending = goAsync()
        thread {
            try {
                val owner = QaSessionOwner.get(context)
                val ui by lazy { QaPushModule.modules(BridgeReactContext(context.applicationContext))
                    .filterIsInstance<ConnectSecureSessionModule>().single() }
                fun uiClaim() = (bridged(ui::claim) as ReadableMap).getDouble("epoch")
                fun uiLogout() {
                    val epoch = uiClaim()
                    check(bridged { ui.clear(epoch, it) } == true)
                }
                when (intent.getStringExtra("step")) {
                    "seed" -> {
                        val epoch = uiClaim()
                        val record = Arguments.createMap().apply {
                            putInt("schemaVersion", 1)
                            putString("projectRef", ConnectSecureSessionStore.PROJECT_REF)
                            putString("userId", "10000000-0000-4000-8000-000000000002")
                            putString("refreshToken", "synthetic-cold-fixture")
                        }
                        check(bridged { ui.save(epoch, record, it) } == true)
                    }
                    "deliver" -> QaPushDelivery.receive(context, mapOf("event_id" to intent.getStringExtra("event")!!))
                    "logout" -> uiLogout()
                    "logout-during-rotation" -> {
                        val started = CountDownLatch(1)
                        val release = CountDownLatch(1)
                        var suppressed = false
                        val restoring = thread {
                            suppressed = owner.forDelivery { record ->
                                started.countDown()
                                check(release.await(3, TimeUnit.SECONDS))
                                val access = QaSessionOwner.Access.from(intent.getStringExtra("synthetic_access")!!, record.userId)!!
                                QaSessionOwner.Rotation(ConnectSecureSessionStore.Record.create(record.projectRef,
                                    record.userId, "synthetic-rotated"), access)
                            } == null
                        }
                        check(started.await(3, TimeUnit.SECONDS))
                        owner.bind(null)
                        val cleared = CountDownLatch(1)
                        val clearing = thread { uiLogout(); cleared.countDown() }
                        release.countDown()
                        restoring.join(3000)
                        clearing.join(3000)
                        check(!restoring.isAlive && !clearing.isAlive && cleared.count == 0L && suppressed && owner.claim().record == null)
                    }
                    else -> error("Unknown test step")
                }
                pending.resultCode = 41
            } catch (_: Exception) {
                pending.resultCode = 42
            } finally { pending.finish() }
        }
    }
}
