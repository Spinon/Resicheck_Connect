package com.resicheck.connect.notifications

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class ConnectMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        if (!PushDelivery.enabled(this)) return
        val owner = PushSessionOwner.get(this)
        owner.active()?.let { PushDelivery.enroll(owner, it, token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        if (message.notification == null) PushDelivery.receive(this, message.data)
    }
}
