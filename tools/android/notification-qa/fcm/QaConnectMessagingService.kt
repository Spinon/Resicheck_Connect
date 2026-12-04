package com.resicheck.connect.notifications

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class QaConnectMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        val owner = QaSessionOwner.get(this)
        owner.active()?.let { QaPushDelivery.enroll(owner, it, token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        if (message.notification == null) QaPushDelivery.receive(this, message.data)
    }
}
