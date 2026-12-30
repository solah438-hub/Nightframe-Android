package mv.solah.nightframe;

import android.app.*;
import android.content.*;
import android.os.*;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class UpdateService extends Service {
    static final String OPEN_UPDATES = "mv.solah.nightframe.OPEN_UPDATES";
    private static final String CHANNEL = "nightframe_updates";
    private static final int NOTIFICATION = 121;
    private static volatile String transfer;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private NotificationManager notifications;
    private boolean started;

    static String state(AppUpdates updates) {
        if (transfer != null) return transfer;
        try {
            JSONObject ready = updates.readyInfo();
            return ready == null ? "null" : ready.toString();
        } catch (Exception error) { return "null"; }
    }

    static boolean busy() {
        return transfer!=null && transfer.contains("\"state\":\"busy\"");
    }

    static void start(Activity activity, AppUpdates updates) throws Exception {
        if (busy()) return;
        JSONObject info = updates.downloadInfo().put("state", "busy").put("bytes", 0);
        transfer = info.toString();
        try {
            activity.startForegroundService(new Intent(activity, UpdateService.class));
        } catch (RuntimeException failure) {
            transfer = null;
            throw failure;
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL, "Nightframe updates",
            NotificationManager.IMPORTANCE_LOW));
    }

    private Notification notification(String text, int percentage, boolean ongoing) {
        Intent open = new Intent(this, MainActivity.class).setAction(OPEN_UPDATES)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
            .setContentTitle("Nightframe update").setContentText(text).setContentIntent(tap)
            .setOnlyAlertOnce(true).setOngoing(ongoing).setAutoCancel(!ongoing)
            .setSmallIcon(ongoing ? android.R.drawable.stat_sys_download : android.R.drawable.stat_sys_download_done);
        if (ongoing) builder.setProgress(100, percentage, false);
        return builder.build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (started) return START_NOT_STICKY;
        started = true;
        startForeground(NOTIFICATION, notification("Preparing download", 0, true));
        worker.execute(this::download);
        return START_NOT_STICKY;
    }

    private void download() {
        String message;
        try {
            AppUpdates updates = AppUpdates.get(this);
            JSONObject info = updates.downloadInfo().put("state", "busy");
            updates.download((bytes, total) -> {
                try {
                    transfer = info.put("bytes", bytes).toString();
                    int percent = (int) (bytes * 100 / total);
                    notifications.notify(NOTIFICATION, notification("Downloading · " + percent + "%", percent, true));
                } catch (Exception ignored) { }
            });
            transfer = null;
            message = "Ready to install. Tap to open Nightframe.";
        } catch (Exception error) {
            String reason = error instanceof java.io.IOException && error.getMessage() != null
                ? error.getMessage() : "Update download failed. Try again.";
            try { transfer = new JSONObject().put("state", "error").put("error", reason).toString(); }
            catch (Exception ignored) { transfer = null; }
            message = "Download failed. Tap to retry.";
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        notifications.notify(NOTIFICATION, notification(message, 0, false));
        stopSelf();
    }

    @Override public void onDestroy() {
        worker.shutdownNow();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
