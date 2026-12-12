package ir.involved.siqord;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.*;
import java.lang.ref.WeakReference;

public final class CallService extends Service {
    private static final String CHANNEL = "voice";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    // All fields are accessed on the main thread. No call is restored after process death.
    private static WeakReference<MainActivity> owner = new WeakReference<>(null);
    private static CallService running;
    private static int revision;
    private static boolean muted, deafened;
    private PowerManager.WakeLock wakeLock;
    private boolean mic;

    static void update(MainActivity activity, int next, boolean mute, boolean deafen) {
        owner = new WeakReference<>(activity);
        revision = next;
        muted = mute;
        deafened = deafen;
        if (running != null) running.refresh(activity.visible);
        else if (activity.visible) {
            try {
                activity.startService(new Intent(activity, CallService.class));
            } catch (IllegalStateException background) {
                // Android moved the app to the background. Retry on resume.
            }
        }
    }

    static void end(MainActivity activity) {
        if (owner.get() != activity) return;
        owner.clear();
        activity.stopService(new Intent(activity, CallService.class));
        running = null;
    }

    @Override public void onCreate() {
        super.onCreate();
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Voice calls",
            NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        wakeLock = getSystemService(PowerManager.class).newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK, "siqord:voice");
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        MainActivity activity = owner.get();
        if (activity == null || activity.isDestroyed()) {
            stopSelf();
        } else if (intent != null && intent.getAction() != null) {
            if (intent.getIntExtra("revision", -1) == revision) {
                activity.callAction(intent.getAction(), revision);
            }
        } else {
            running = this;
            refresh(activity.visible);
        }
        return START_NOT_STICKY;
    }

    private Notification.Action action(String name, String label) {
        Intent intent = new Intent(this, CallService.class).setAction(name)
            .setData(Uri.parse("siqord-call:" + revision)).putExtra("revision", revision);
        return new Notification.Action.Builder(null, label,
            PendingIntent.getService(this, 0, intent, FLAGS)).build();
    }

    private void refresh(boolean visible) {
        Intent open = new Intent(this, MainActivity.class);
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.badge).setOngoing(true).setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_CALL).setContentTitle("siqord")
            .setContentText(deafened ? "Deafened" : muted ? "Mic muted" : "Voice connected")
            .setContentIntent(PendingIntent.getActivity(this, 0, open, FLAGS))
            .addAction(action("toggle-mute", muted ? "Unmute" : "Mute"))
            .addAction(action("toggle-deafen", deafened ? "Undeafen" : "Deafen"))
            .addAction(action("disconnect", "Leave"));
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        Notification notice = builder.build();
        boolean useMic = (visible || mic) &&
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if (useMic) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                startForeground(1, notice, type);
            } else startForeground(1, notice);
            mic = useMic;
            if (!wakeLock.isHeld()) wakeLock.acquire();
        } catch (SecurityException | IllegalStateException denied) {
            // A while-in-use grant can expire between a visibility change and promotion.
            stopSelf();
            running = null;
        }
    }

    @Override public void onDestroy() {
        if (running == this) running = null;
        if (wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
