package io.github.anoushahwasif.twopots;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Telephony;
import android.telephony.SmsMessage;

public class SmsReceiver extends BroadcastReceiver {
    static final int NOTICE = 1;
    private static final String CHANNEL = "bank";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        Inbox inbox = new Inbox(context);
        if (!inbox.isOn()) return;

        // A long SMS arrives in parts.
        StringBuilder text = new StringBuilder();
        String sender = "";
        for (SmsMessage part : Telephony.Sms.Intents.getMessagesFromIntent(intent)) {
            if (part == null) continue;
            if (part.getDisplayOriginatingAddress() != null) sender = part.getDisplayOriginatingAddress();
            if (part.getDisplayMessageBody() != null) text.append(part.getDisplayMessageBody());
        }
        if (!BankFilter.accepts(sender, text.toString(), inbox.senders())) return;

        inbox.add(text.toString(), System.currentTimeMillis());
        notify(context);
    }

    private static void notify(Context context) {
        if (Build.VERSION.SDK_INT >= 33
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return; // The message still waits, and is handed over the next time the app is opened.
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
                new NotificationChannel(CHANNEL, context.getString(R.string.bank_messages), NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(
                context, 0, new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        // No amount here: a notification can be read on a locked phone.
        manager.notify(NOTICE, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.notice)
                .setColor(context.getColor(R.color.band))
                .setContentTitle(context.getString(R.string.notice_title))
                .setContentText(context.getString(R.string.notice_text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
    }
}
