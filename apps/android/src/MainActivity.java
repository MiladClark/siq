package ir.involved.siqord;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.*;
import java.util.*;

public final class MainActivity extends Activity {
    // Match the installed client's CORS origin. Never load remote documents in this WebView.
    private static final String LOCAL = "https://tauri.localhost";
    private static final int MEDIA = 1, FILE = 2, CAPTURE = 3, NOTICES = 4, SAVE = 5;
    private WebView web;
    private SessionStore store;
    private PermissionRequest permission;
    private ValueCallback<Uri[]> files;
    private String downloadPath, downloadToken;
    private int revision, captureRequest;
    private volatile String incomingAction;
    private volatile long incomingUntil;
    private boolean active, muted, deafened;
    boolean visible;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        store = new SessionStore(this);
        checkIncoming(getIntent());
        FrameLayout viewport = new FrameLayout(this);
        viewport.setBackgroundColor(0xff09090b);
        web = new WebView(this);
        web.setBackgroundColor(0xff09090b);
        viewport.addView(web, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "SiqAndroid");
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            // WebView padding doesn't move its CSS viewport or the touch targets
            // of fixed headers. Measure the entire WebView inside the safe area.
            viewport.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsetsIgnoringVisibility(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(viewport);
        viewport.requestApplyInsets();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        }
        web.loadUrl(LOCAL + "/");
    }

    private void back() {
        web.evaluateJavascript("(()=>{if(!document.querySelector('[role=dialog],dialog[open]'))return false;"
            + "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true})()",
            handled -> { if (!"true".equals(handled)) moveTaskToBack(true); });
    }

    @Override public void onBackPressed() { back(); }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        checkIncoming(intent);
        String url = intent.getDataString();
        if ("siqord.notice".equals(intent.getAction()) && intent.hasExtra("route"))
            emit("siq:notice-click", JSONObject.quote(intent.getStringExtra("route")));
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && url != null &&
            url.matches("siqord-login://sign-in/[a-f0-9-]{36}/[A-Za-z0-9_-]{43}")) {
            emit("siq:sign-in", JSONObject.quote(url));
        }
    }

    private void checkIncoming(Intent intent) {
        String action = RingService.consume(intent);
        if (action == null) return;
        incomingUntil = SystemClock.elapsedRealtime() + 15000;
        incomingAction = action;
    }

    void emit(String name, String json) {
        if (!isDestroyed()) web.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('" + name + "',{detail:" + json + "}))", null);
    }

    void callAction(String action, int id) {
        emit("siq:call-action", "{action:" + JSONObject.quote(action) + ",revision:" + id + "}");
    }

    @Override protected void onResume() {
        super.onResume();
        visible = true;
        RingService.foreground(true);
        refreshCall();
    }

    @Override protected void onPause() {
        visible = false;
        RingService.foreground(false);
        super.onPause();
    }

    private void refreshCall() {
        if (active) CallService.update(this, revision, muted, deafened);
    }

    @Override protected void onDestroy() {
        CallService.end(this);
        ProjectionService.end(this);
        if (files != null) files.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }

    private boolean open(Uri uri) {
        if (!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme())) return false;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            return true;
        } catch (ActivityNotFoundException missing) { return false; }
    }

    private class LocalClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request.isForMainFrame() && request.hasGesture()) open(request.getUrl());
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (LOCAL.equals(uri.getScheme() + "://" + uri.getEncodedAuthority()) &&
                path != null && !path.contains("..") && !path.contains("\\")) {
                if (path.equals("/screen.jpg")) return ProjectionService.frame(uri);
                String file = path.equals("/") ? "index.html" : path.substring(1);
                String extension = file.substring(file.lastIndexOf('.') + 1);
                String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
                if (extension.equals("js")) mime = "application/javascript";
                if (extension.equals("css")) mime = "text/css";
                if (extension.equals("wasm")) mime = "application/wasm";
                if (extension.equals("woff2")) mime = "font/woff2";
                Map<String,String> headers = new HashMap<>();
                headers.put("Content-Security-Policy", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; "
                    + "worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
                headers.put("Cache-Control", "no-store");
                try {
                    return new WebResourceResponse(mime, null, 200, "OK", headers, getAssets().open(file));
                } catch (IOException missing) { /* Never resolve the synthetic origin over DNS. */ }
            } else if (!request.isForMainFrame() && "https".equals(uri.getScheme())) {
                return null;
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Missing", null, null);
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            CallService.end(MainActivity.this);
            ProjectionService.end(MainActivity.this);
            recreate();
            return true;
        }
    }

    private boolean granted(String name) {
        return checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED;
    }

    private class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!LOCAL.equals(request.getOrigin().toString().replaceFirst("/$", "")) || permission != null) {
                request.deny();
                return;
            }
            permission = request;
            List<String> needed = new ArrayList<>();
            for (String resource : request.getResources()) {
                if (resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    if (!granted(Manifest.permission.RECORD_AUDIO)) needed.add(Manifest.permission.RECORD_AUDIO);
                    if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)
                        && !getPreferences(0).getBoolean("asked", false)) {
                        needed.add(Manifest.permission.POST_NOTIFICATIONS);
                        getPreferences(0).edit().putBoolean("asked", true).apply();
                    }
                }
                if (resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && !granted(Manifest.permission.CAMERA))
                    needed.add(Manifest.permission.CAMERA);
            }
            if (needed.isEmpty()) finishPermission();
            else requestPermissions(needed.toArray(new String[0]), MEDIA);
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (permission == request) permission = null;
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result, FileChooserParams params) {
            if (files != null) files.onReceiveValue(null);
            files = result;
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try { startActivityForResult(picker, FILE); }
            catch (ActivityNotFoundException missing) { files = null; result.onReceiveValue(null); }
            return true;
        }
    }

    private void finishPermission() {
        if (permission == null) return;
        List<String> allowed = new ArrayList<>();
        for (String resource : permission.getResources()) {
            if (resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && granted(Manifest.permission.RECORD_AUDIO)
                || resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && granted(Manifest.permission.CAMERA))
                allowed.add(resource);
        }
        if (allowed.isEmpty()) permission.deny();
        else permission.grant(allowed.toArray(new String[0]));
        permission = null;
        refreshCall();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        if (code == MEDIA) finishPermission();
        if (code == NOTICES) emit("siq:notice-permission", Boolean.toString(noticesAllowed()));
    }

    private boolean noticesAllowed() {
        return getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == SAVE && downloadPath != null) {
            String path = downloadPath, token = downloadToken;
            downloadPath = downloadToken = null;
            if (result == RESULT_OK && data != null && data.getData() != null
                && "content".equals(data.getData().getScheme())) {
                new Thread(() -> download(path, token, data.getData()), "attachment").start();
            }
        }
        if (code == FILE && files != null) {
            List<Uri> items = new ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    for (int i = 0; i < clip.getItemCount(); i++) items.add(clip.getItemAt(i).getUri());
                } else items.add(data.getData());
            }
            items.removeIf(uri -> uri == null || !"content".equals(uri.getScheme()));
            files.onReceiveValue(items.isEmpty() ? null : items.toArray(new Uri[0]));
            files = null;
        }
        if (code == CAPTURE && captureRequest != 0) {
            int id = captureRequest;
            captureRequest = 0;
            if (result == RESULT_OK && active && data != null) ProjectionService.begin(this, id, data);
            else emit("siq:screen-ended", Integer.toString(id));
        }
    }

    private void download(String path, String token, Uri destination) {
        java.net.HttpURLConnection request = null;
        try {
            request = (java.net.HttpURLConnection)new java.net.URL(Config.ORIGIN + path).openConnection();
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(10000);
            request.setReadTimeout(30000);
            request.setRequestProperty("Origin", LOCAL);
            request.setRequestProperty("X-Siq-Client", "desktop");
            request.setRequestProperty("Authorization", "Bearer " + token);
            if (request.getResponseCode() != 200) throw new IOException();
            try (InputStream data = request.getInputStream();
                 OutputStream file = getContentResolver().openOutputStream(destination)) {
                if (file == null) throw new IOException();
                byte[] buffer = new byte[32768];
                int count;
                while ((count = data.read(buffer)) != -1) file.write(buffer, 0, count);
            }
        } catch (IOException | SecurityException failed) {
            runOnUiThread(() -> android.widget.Toast.makeText(this, "Could not save attachment",
                android.widget.Toast.LENGTH_SHORT).show());
        } finally {
            if (request != null) request.disconnect();
        }
    }

    private final class Bridge {
        @JavascriptInterface public void saveFile(String path, String name, String token) {
            if (!path.startsWith("/api/download?") || token == null) return;
            runOnUiThread(() -> {
                if (downloadPath != null) return;
                downloadPath = path;
                downloadToken = token;
                Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, new File(name).getName());
                try { startActivityForResult(picker, SAVE); }
                catch (ActivityNotFoundException missing) { downloadPath = downloadToken = null; }
            });
        }
        @JavascriptInterface public String takeIncomingAction() {
            String action = incomingAction;
            incomingAction = null;
            return SystemClock.elapsedRealtime() < incomingUntil ? action : null;
        }
        @JavascriptInterface public boolean hasSession() {
            return getSharedPreferences("session", MODE_PRIVATE).contains("token");
        }
        @JavascriptInterface public void notify(String title, String body, String tag, String route) {
            runOnUiThread(() -> {
                if (visible || !noticesAllowed() || ("call".equals(route) && RingService.listening())) return;
                NotificationManager manager = getSystemService(NotificationManager.class);
                manager.createNotificationChannel(new NotificationChannel("messages", "Messages and activity",
                    NotificationManager.IMPORTANCE_DEFAULT));
                int id = tag.isEmpty() ? (int)SystemClock.elapsedRealtime() : tag.hashCode();
                Intent click = new Intent(MainActivity.this, MainActivity.class)
                    .setAction("siqord.notice").putExtra("route", route);
                PendingIntent pending = PendingIntent.getActivity(MainActivity.this, id, click,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                manager.notify("activity", id, new Notification.Builder(MainActivity.this, "messages")
                    .setSmallIcon(R.drawable.badge).setContentTitle(title).setContentText(body)
                    .setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setContentIntent(pending).setTimeoutAfter("call".equals(route) ? 30000 : 0).build());
            });
        }
        @JavascriptInterface public String loadSession(String origin) { return store.load(origin); }
        @JavascriptInterface public boolean saveSession(String origin, String token) {
            RingService.disable(MainActivity.this);
            return store.save(origin, token);
        }
        @JavascriptInterface public boolean openBrowser(String url) {
            return url.matches("https://[^/]+/desktop/sign-in/[a-f0-9-]{36}") && open(Uri.parse(url));
        }
        @JavascriptInterface public void syncCall(boolean connected, boolean mute, boolean deafen, int id) {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                active = connected;
                muted = mute;
                deafened = deafen;
                revision = id;
                if (active) refreshCall();
                else {
                    captureRequest = 0;
                    ProjectionService.end(MainActivity.this);
                    CallService.end(MainActivity.this);
                }
            });
        }
        @JavascriptInterface public void requestNotices() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS) && permission == null)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTICES);
                else emit("siq:notice-permission", Boolean.toString(noticesAllowed()));
            });
        }
        @JavascriptInterface public void monitorCalls(boolean enabled) {
            runOnUiThread(() -> {
                if (enabled && noticesAllowed()) RingService.enable(MainActivity.this, store);
                else RingService.disable(MainActivity.this);
            });
        }
        @JavascriptInterface public void startScreen(int id) {
            runOnUiThread(() -> {
                if (active && visible && captureRequest == 0) {
                    captureRequest = id;
                    startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(), CAPTURE);
                } else emit("siq:screen-ended", Integer.toString(id));
            });
        }
        @JavascriptInterface public void stopScreen(int id) {
            runOnUiThread(() -> {
                if (captureRequest == id) captureRequest = 0;
                ProjectionService.stopCapture(MainActivity.this, id);
            });
        }
    }
}
