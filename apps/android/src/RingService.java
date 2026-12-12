package ir.involved.siqord;

import android.app.*;
import android.content.*;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.*;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import org.json.*;

public final class RingService extends Service {
    private static final int RING = 4;
    private static volatile boolean visible;
    private static RingService running;
    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private NotificationManager manager;
    private String announced;
    private String nonce;
    private long expires;
    private volatile String token;

    static boolean listening() { return running != null; }

    // MainActivity is exported. Only an immutable pending intent for this live
    // notification can queue an answer, and the UI rechecks the server first.
    static String consume(Intent intent) {
        RingService service = running;
        if (service == null || service.nonce == null || service.announced == null ||
            SystemClock.elapsedRealtime() > service.expires ||
            !service.nonce.equals(intent.getStringExtra("ringNonce"))) return null;
        service.nonce = null;
        return intent.getAction() + ":" + service.announced;
    }

    private Notification.Action action(String action, String label) {
        Intent click = new Intent(this, MainActivity.class).setAction(action).putExtra("ringNonce", nonce);
        PendingIntent pending = PendingIntent.getActivity(this, 0, click,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_CANCEL_CURRENT);
        return new Notification.Action.Builder(null, label, pending).build();
    }

    static void foreground(boolean foreground) {
        visible = foreground;
        if (foreground && running != null) running.manager.cancel(RING);
    }

    static void enable(MainActivity activity, SessionStore store) {
        if (store.load(Config.ORIGIN) == null) {
            Toast.makeText(activity, "Sign in with Remember me to receive calls when closed.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            activity.startService(new Intent(activity, RingService.class));
        } catch (IllegalStateException unavailable) {
            Toast.makeText(activity, "Reopen siqord to enable call alerts.", Toast.LENGTH_SHORT).show();
        }
    }

    static void disable(Context context) {
        context.stopService(new Intent(context, RingService.class));
    }

    @Override public void onCreate() {
        super.onCreate();
        manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("listen", "Call availability",
            NotificationManager.IMPORTANCE_LOW));
        NotificationChannel calls = new NotificationChannel("incoming", "Incoming calls",
            NotificationManager.IMPORTANCE_HIGH);
        calls.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
        manager.createNotificationChannel(calls);
    }

    private PendingIntent open() {
        return PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if ("stop".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (running == this) return START_NOT_STICKY;
        token = new SessionStore(this).load(Config.ORIGIN);
        if (token == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        PendingIntent stop = PendingIntent.getService(this, 0, new Intent(this, RingService.class)
            .setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        try {
            startForeground(3, new Notification.Builder(this, "listen")
                .setContentTitle("siqord · Available for calls").setContentIntent(open())
                .setSmallIcon(R.drawable.badge).setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Pause alerts", stop).build()).build());
        } catch (SecurityException | IllegalStateException denied) {
            stopSelf();
            return START_NOT_STICKY;
        }
        running = this;
        executor.scheduleWithFixedDelay(this::checkCalls, 0, 6, TimeUnit.SECONDS);
        return START_NOT_STICKY;
    }

    // This read-only endpoint doesn't update presence or mark conversations read.
    private void checkCalls() {
        if (visible || token == null) return;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(Config.ORIGIN + "/api/voice/occupancy").openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(6000);
            connection.setRequestProperty("Origin", "https://tauri.localhost");
            connection.setRequestProperty("X-Siq-Client", "desktop");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            int status = connection.getResponseCode();
            if (status == 401 || status == 403) { stopSelf(); return; }
            if (status != 200) return;
            try (BufferedReader input = new BufferedReader(new InputStreamReader(connection.getInputStream(), "UTF-8"))) {
                StringBuilder body = new StringBuilder();
                String line;
                while ((line = input.readLine()) != null) body.append(line);
                JSONArray calls = new JSONObject(body.toString()).getJSONArray("incomingCalls");
                JSONObject call = calls.optJSONObject(0);
                main.post(() -> showCall(call));
            }
        } catch (IOException | JSONException offline) {
            // Retry after the network returns. Old calls time out independently.
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void showCall(JSONObject call) {
        if (running != this || visible) return;
        if (call == null) {
            manager.cancel(RING);
            nonce = null;
            announced = null;
            return;
        }
        String key = call.optString("dmConversationId") + ":" + call.optLong("startedAtMs");
        if (key.equals(announced)) return;
        announced = key;
        nonce = java.util.UUID.randomUUID().toString();
        expires = SystemClock.elapsedRealtime() + 30000;
        JSONObject caller = call.optJSONObject("caller");
        if (caller == null) return;
        String name = caller.isNull("displayName") ? caller.optString("username", "Someone") : caller.optString("displayName");
        manager.notify(RING, new Notification.Builder(this, "incoming").setSmallIcon(R.drawable.badge)
            .setContentTitle(name + " is calling").setCategory(Notification.CATEGORY_CALL)
            .setContentText(call.optBoolean("withVideo") ? "Incoming video call" : "Incoming voice call")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setTimeoutAfter(30000)
            .addAction(action("decline", "Decline"))
            .addAction(action("answer", "Answer"))
            .setAutoCancel(true).setContentIntent(open()).build());
    }

    @Override public void onDestroy() {
        if (running == this) running = null;
        executor.shutdownNow();
        manager.cancel(RING);
        token = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
