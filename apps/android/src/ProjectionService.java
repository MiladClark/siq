package ir.involved.siqord;

import android.app.*;
import android.content.Intent;
import android.graphics.*;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.net.Uri;
import android.os.*;
import android.util.DisplayMetrics;
import android.webkit.WebResourceResponse;
import android.view.Display;
import java.io.*;
import java.lang.ref.WeakReference;
import java.nio.ByteBuffer;
import java.util.Collections;

public final class ProjectionService extends Service {
    private static WeakReference<MainActivity> owner = new WeakReference<>(null);
    private static volatile ProjectionService running;
    private static int request;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private HandlerThread worker;
    private volatile byte[] jpeg;
    private int id;
    private long last;
    private Bitmap buffer;
    private ByteBuffer packed;

    static void begin(MainActivity activity, int id, Intent consent) {
        owner = new WeakReference<>(activity);
        request = id;
        try {
            activity.startForegroundService(new Intent(activity, ProjectionService.class)
                .putExtra("consent", consent).putExtra("id", id));
        } catch (IllegalStateException | SecurityException failure) {
            end(activity);
        }
    }

    static void stopCapture(MainActivity activity, int id) {
        if (request == id) end(activity);
    }

    static void end(MainActivity activity) {
        if (owner.get() != activity) return;
        activity.emit("siq:screen-ended", Integer.toString(request));
        request = 0;
        owner.clear();
        running = null;
        activity.stopService(new Intent(activity, ProjectionService.class));
    }

    static WebResourceResponse frame(Uri uri) {
        ProjectionService current = running;
        byte[] bytes = current != null && Integer.toString(current.id).equals(uri.getQueryParameter("id"))
            ? current.jpeg : null;
        if (bytes == null) return new WebResourceResponse("text/plain", null, 404, "Ended", null, null);
        return new WebResourceResponse("image/jpeg", null, 200, "OK",
            Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(bytes));
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if ("stop".equals(intent.getAction())) {
            if (id == 0 || id == intent.getIntExtra("stopId", -1)) stopSelf();
            return START_NOT_STICKY;
        }
        id = intent.getIntExtra("id", 0);
        if (owner.get() == null || id != request) {
            stopSelf();
            return START_NOT_STICKY;
        }
        running = this;
        try {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("screen", "Screen sharing", NotificationManager.IMPORTANCE_LOW));
            PendingIntent stop = PendingIntent.getService(this, id,
                new Intent(this, ProjectionService.class).setAction("stop").putExtra("stopId", id),
                PendingIntent.FLAG_IMMUTABLE);
            startForeground(2, new Notification.Builder(this, "screen").setSmallIcon(R.drawable.badge)
                .setContentTitle("siqord is sharing your screen").setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Stop sharing", stop).build()).build());
            Intent consent = intent.getParcelableExtra("consent");
            projection = getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK, consent);
            projection.registerCallback(new MediaProjection.Callback() {
                @Override public void onStop() { stopSelf(); }
            }, new Handler(Looper.getMainLooper()));
            DisplayMetrics metrics = new DisplayMetrics();
            getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(metrics);
            float scale = Math.min(1f, 1280f / Math.max(metrics.widthPixels, metrics.heightPixels));
            int width = Math.max(2, Math.round(metrics.widthPixels * scale) & ~1);
            int height = Math.max(2, Math.round(metrics.heightPixels * scale) & ~1);
            worker = new HandlerThread("screen");
            worker.start();
            reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3);
            reader.setOnImageAvailableListener(this::capture, new Handler(worker.getLooper()));
            display = projection.createVirtualDisplay("siqord", width, height, metrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, null);
            if (display == null) stopSelf();
        } catch (RuntimeException unavailable) {
            android.util.Log.e("SiqCapture", "Projection unavailable", unavailable);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void capture(ImageReader source) {
        try (Image image = source.acquireLatestImage()) {
            if (image == null || running != this || SystemClock.elapsedRealtime() - last < 66) return;
            last = SystemClock.elapsedRealtime();
            Image.Plane plane = image.getPlanes()[0];
            if (buffer == null)
                buffer = Bitmap.createBitmap(image.getWidth(), image.getHeight(), Bitmap.Config.ARGB_8888);
            ByteBuffer pixels = plane.getBuffer();
            int rowBytes = image.getWidth() * plane.getPixelStride();
            // A padded plane can end immediately after the last visible pixel.
            // Reading a full stride for its final row can overrun the buffer.
            if (rowBytes != plane.getRowStride()) {
                if (packed == null) packed = ByteBuffer.allocateDirect(rowBytes * image.getHeight());
                packed.clear();
                for (int y = 0; y < image.getHeight(); y++) {
                    int offset = y * plane.getRowStride();
                    pixels.limit(offset + rowBytes);
                    pixels.position(offset);
                    packed.put(pixels);
                }
                packed.flip();
                pixels = packed;
            }
            buffer.copyPixelsFromBuffer(pixels);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            buffer.compress(Bitmap.CompressFormat.JPEG, 78, out);
            jpeg = out.toByteArray();
            new Handler(Looper.getMainLooper()).post(() -> {
                MainActivity activity = owner.get();
                if (running == this && activity != null) activity.emit("siq:screen-frame", Integer.toString(id));
            });
        } catch (RuntimeException closed) {
            android.util.Log.e("SiqCapture", "Frame unavailable", closed);
            stopSelf();
        }
    }

    @Override public void onDestroy() {
        MainActivity activity = owner.get();
        if (running == this && activity != null) end(activity);
        if (display != null) display.release();
        if (projection != null) projection.stop();
        if (worker != null) {
            ImageReader closing = reader;
            new Handler(worker.getLooper()).post(() -> {
                if (closing != null) closing.close();
                if (buffer != null) buffer.recycle();
            });
            worker.quitSafely();
        }
        jpeg = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
