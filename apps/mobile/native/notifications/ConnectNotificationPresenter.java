package com.resicheck.connect.notifications;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import java.util.UUID;

/** Android presentation of a level-one event already authorized for this installation.
 * No token, event body, sender, company or conversation is accepted by this API. */
public final class ConnectNotificationPresenter {
    public static final String CHANNEL = "connect-messages-private-v1";
    private ConnectNotificationPresenter() {}

    public static boolean post(Context context, UUID eventId) {
        if (eventId == null || Build.VERSION.SDK_INT < 24) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Mensagens", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(channel);
            NotificationChannel current = manager.getNotificationChannel(CHANNEL);
            if (current == null || current.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return false;
        PendingIntent open = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = (Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context))
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("ResiCheck Connect")
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .setContentIntent(open);
        manager.notify(eventId.toString(), 1, builder.build());
        return true;
    }
}
