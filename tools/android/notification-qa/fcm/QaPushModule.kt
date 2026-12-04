package com.resicheck.connect.notifications

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class QaPushModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "ConnectQaPush"
    @ReactMethod fun bind(accessToken: String?) = QaPushSession.bind(accessToken)
    override fun invalidate() {
        QaPushSession.bind(null)
        super.invalidate()
    }
}
