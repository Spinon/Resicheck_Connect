package com.resicheck.connect.qa.notification;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.resicheck.connect.notifications.ConnectNotificationPresenter;
import java.util.UUID;

public final class QaDelivery extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!"com.resicheck.connect.qa.MESSAGE".equals(intent.getAction())) return;
        UUID eventId = UUID.fromString("b5372d38-7e43-42b7-86ee-712260260401");
        setResultCode(ConnectNotificationPresenter.post(context, eventId) ? 1 : 0);
    }
}
