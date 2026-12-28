package com.guangzhi.schedule;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final long POLL_MS = 3600000L;

    private WebView webView;
    private SecureStore store;
    private SchoolClient client;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private volatile JSONObject saved = null;
    private volatile JSONObject termConfig = TermConfig.emptyConfig();
    private JSONObject termCache = new JSONObject();
    private volatile String autoTermCheckedDay = "";
    private volatile boolean busy = false;
    private volatile boolean autoSyncPaused = false;
    private volatile boolean needsLogin = false;
    private volatile boolean authBusy = false;
    private volatile boolean credentialsRejected = false;
    static final String SCHOOL_AUTH_MARKER = "school-auth.bin";
    private final Object schoolAuthLock = new Object();
    private volatile int schoolAuthGeneration = 0;
    private volatile boolean schoolAuthenticated = false;
    private volatile boolean schoolLogoutPending = false;
    private volatile int loginNonce = 0;
    private volatile String status = "正在读取本地缓存并检测网络…";
    private volatile String authError = "";
    private volatile String captchaImage = "";
    private volatile boolean pageReady = false;

    private volatile String intranetState = "checking";
    private volatile long intranetLatency = 0L;
    private volatile String intranetMsg = "正在检测校园内网连通性…";

    private volatile String credState = "none";
    private volatile String credMsg = "尚未登录教务账号";

    private volatile JSONObject toast = null;
    private volatile int toastSeq = 0;
    private volatile boolean notifyEnabled = true;
    private volatile boolean keepAliveEnabled = true;
    private volatile boolean dailyBriefingEnabled = false;
    private volatile boolean calendarSyncEnabled = false;
    private volatile String pendingShareJson = null;
    private volatile int calendarSyncedCount = 0;
    private volatile String calendarSyncNote = "";
    private volatile int lastCalendarHash = 0;
    private GeolocationPermissions.Callback pendingGeoCallback = null;
    private String pendingGeoOrigin = null;
    private ValueCallback<Uri[]> pendingFileChooser = null;
    private static final int REQ_FILE_CHOOSER = 1009;

    // Share state
    private volatile String shareMode = "account"; // "account" | "shared"
    private volatile boolean publishEnabled = false;
    private volatile String publishKey = "";
    private volatile String publishToken = "";
    private volatile String publishUrl = "";
    private volatile String publishUpdatedAt = "";
    private volatile String publishError = "";
    private volatile String publishHash = "";
    private volatile boolean hideName = true;
    private volatile JSONObject shareAppearance = null;
    private volatile String subscribeUrl = "";
    private volatile String subscribeUpdatedAt = "";
    private volatile String sharedBy = "";
    private volatile String shareClassName = "";
    private volatile boolean shareBusy = false;
    private volatile String shareError = "";
    private volatile long lastSharedAutoSyncMs = 0L;

    // Update state (12h auto-check cooldown, never auto-spams dialogs)
    private static final long UPDATE_COOLDOWN_MS = 12L * 60L * 60L * 1000L;
    private static final String UPDATE_API_URL = "https://class.violet27chen.com/api/update";
    private volatile long lastUpdateAutoCheckAt = 0L;
    private volatile String ignoredUpdateVersion = "";
    private volatile JSONObject cachedUpdateRemote = null;
    private volatile boolean updateChecking = false;
    private volatile boolean manualUpdatePending = false;
    private volatile int updateDialogNonce = 0;
    private volatile String updateResultStatus = "";
    private volatile String updateResultMessage = "";
    private volatile String updateInstallState = "idle";
    private volatile int updateInstallProgress = 0;
    private volatile long updateDownloadedBytes = 0L;
    private volatile long updateTotalBytes = 0L;
    private volatile String updateInstallMessage = "";
    private volatile boolean updateDownloading = false;
    private volatile boolean pendingInstallAfterPermission = false;

    // Native Navigation TTS (AMap-grade navigation audio channel + music ducking)
    private TextToSpeech navTts;
    private volatile boolean navTtsReady = false;
    private volatile boolean navTtsInitStarted = false;
    private volatile String pendingNavSpeech = null;
    private AudioFocusRequest navAudioFocusReq = null;
    private final AudioManager.OnAudioFocusChangeListener navFocusListener = focusChange -> { };

    private final Runnable pollTask = new Runnable() {
        @Override
        public void run() {
            checkAutoTermBoundary();
            if ("shared".equals(shareMode) || (!needsLogin && !authBusy)) syncAsync(true);
            mainHandler.postDelayed(this, POLL_MS);
        }
    };

    private void emitToast(String kind, String msg) {
        try {
            toastSeq++;
            JSONObject t = new JSONObject();
            t.put("id", toastSeq);
            t.put("kind", kind);
            t.put("message", msg == null ? "" : msg);
            toast = t;
        } catch (Exception ignored) { }
    }

    private void writePlainCache(String name, String content) {
        try {
            File f = new File(getFilesDir(), name);
            File tmp = new File(getFilesDir(), name + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
            }
            if (f.exists()) f.delete();
            tmp.renameTo(f);
        } catch (Exception ignored) { }
    }

    private String readPlainCache(String name) {
        try {
            File f = new File(getFilesDir(), name);
            if (!f.exists()) return null;
            byte[] buf = new byte[(int) f.length()];
            try (FileInputStream fis = new FileInputStream(f)) {
                int off = 0;
                while (off < buf.length) {
                    int r = fis.read(buf, off, buf.length - off);
                    if (r < 0) break;
                    off += r;
                }
            }
            return new String(buf, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    private void removePlainCache(String name) {
        try {
            File f = new File(getFilesDir(), name);
            if (f.exists()) f.delete();
        } catch (Exception ignored) { }
    }

    private void persistTimetable(JSONObject snap) {
        String json = snap.toString();
        try { store.writeString("timetable.bin", json); } catch (Exception ignored) { }
        // Widgets only need the schedule, not private AI change history.
        if (snap.has("SchoolChanges")) {
            try {
                JSONObject widgetSnapshot = new JSONObject(json);
                widgetSnapshot.remove("SchoolChanges");
                writePlainCache("timetable.cache.json", widgetSnapshot.toString());
            } catch (JSONException ignored) {}
        } else writePlainCache("timetable.cache.json", json);
        ScheduleWidgetProvider.refreshAll(this);
        syncKeepAliveService();
        if (calendarSyncEnabled && CalendarSync.hasPermission(this)) {
            int h = snap.optJSONArray("Lessons") != null ? snap.optJSONArray("Lessons").toString().hashCode() : 0;
            if (h != lastCalendarHash) {
                lastCalendarHash = h;
                CalendarSync.SyncResult r = CalendarSync.syncTimetable(this, snap);
                if (r.ok) {
                    calendarSyncedCount = r.count;
                    calendarSyncNote = r.message;
                    getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putInt("calendar_synced_count", r.count).apply();
                }
            }
        }
    }

    private JSONObject loadTimetable() {
        String raw = store.readString("timetable.bin");
        if (raw == null) raw = readPlainCache("timetable.cache.json");
        if (raw == null) return null;
        try { return new JSONObject(raw); } catch (Exception e) { return null; }
    }

    private void loadTermConfig() {
        String raw = readPlainCache("term.config.json");
        if (raw == null) return;
        try { termConfig = TermConfig.cleanTermConfig(new JSONObject(raw)); } catch (Exception ignored) { }
    }

    private void persistTermConfig() {
        try { writePlainCache("term.config.json", termConfig.toString()); } catch (Exception ignored) { }
    }

    private void loadTermCache() {
        String raw = readPlainCache("timetable.terms.json");
        if (raw == null) return;
        try {
            JSONObject loaded = new JSONObject(raw);
            JSONObject out = new JSONObject();
            java.util.Iterator<String> keys = loaded.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                JSONObject snap = loaded.optJSONObject(k);
                if (snap != null && snap.optJSONArray("Lessons") != null) out.put(k, snap);
            }
            termCache = out;
        } catch (Exception ignored) { }
    }

    private void persistTermCache() {
        try { writePlainCache("timetable.terms.json", termCache.toString()); } catch (Exception ignored) { }
    }

    private JSONArray publishedTermKeys() {
        JSONArray keys = new JSONArray();
        try {
            java.util.Iterator<String> it = termCache.keys();
            while (it.hasNext()) {
                String k = it.next();
                JSONObject snap = termCache.optJSONObject(k);
                JSONArray lessons = snap == null ? null : snap.optJSONArray("Lessons");
                if (lessons != null && lessons.length() > 0) keys.put(k);
            }
        } catch (Exception ignored) { }
        if (saved != null) {
            String sk = TermConfig.str(saved, "TermKey");
            JSONArray lessons = saved.optJSONArray("Lessons");
            if (!sk.isEmpty() && lessons != null && lessons.length() > 0) {
                boolean exists = false;
                for (int i = 0; i < keys.length(); i++) {
                    if (sk.equals(String.valueOf(keys.opt(i)))) { exists = true; break; }
                }
                if (!exists) keys.put(sk);
            }
        }
        return keys;
    }

    private JSONObject resolveForSync(JSONObject fetched) {
        JSONArray published = publishedTermKeys();
        String portal = saved == null ? "" : TermConfig.str(saved, "DefaultTermKey");
        if (fetched != null) {
            String nk = TermConfig.str(fetched, "TermKey");
            JSONArray lessons = fetched.optJSONArray("Lessons");
            if (!nk.isEmpty() && lessons != null && lessons.length() > 0) {
                boolean exists = false;
                for (int i = 0; i < published.length(); i++) {
                    if (nk.equals(String.valueOf(published.opt(i)))) { exists = true; break; }
                }
                if (!exists) published.put(nk);
            }
            String nd = TermConfig.str(fetched, "DefaultTermKey");
            if (!nd.isEmpty()) portal = nd;
        }
        return TermConfig.resolveTerm(termConfig, TermConfig.beijingDate(), portal, published);
    }

    private JSONObject resolveActiveTerm(String day) {
        String portalKey = saved == null ? "" : TermConfig.str(saved, "DefaultTermKey");
        return TermConfig.resolveTerm(termConfig, day, portalKey, publishedTermKeys());
    }

    private void clearTermCache() {
        termCache = new JSONObject();
        removePlainCache("timetable.terms.json");
    }

    private boolean activateResolvedTerm(boolean allowSync) {
        JSONObject res = resolveActiveTerm(TermConfig.beijingDate());
        JSONObject term = res == null ? null : res.optJSONObject("term");
        String desiredKey = term == null ? "" : TermConfig.str(term, "key");
        if (desiredKey.isEmpty()) {
            desiredKey = saved == null ? "" : TermConfig.str(saved, "DefaultTermKey");
            if (!desiredKey.isEmpty()) {
                JSONObject existing = TermConfig.findTerm(termConfig, desiredKey);
                if (existing != null) term = existing;
                else {
                    String[] parts = desiredKey.split("\\|", 2);
                    JSONObject raw = new JSONObject();
                    TermConfig.put(raw, "xnm", parts.length > 0 ? parts[0] : "");
                    TermConfig.put(raw, "xqm", parts.length > 1 ? parts[1] : "");
                    TermConfig.put(raw, "name", saved.optString("Term", ""));
                    term = TermConfig.cleanTerm(raw);
                }
            }
        }
        if (term == null || desiredKey.isEmpty()) return false;
        String currentKey = saved == null ? "" : TermConfig.str(saved, "TermKey");
        if (desiredKey.equals(currentKey)) {
            if (saved != null) {
                TermConfig.applyTermToSnapshot(saved, term);
                try { termCache.put(desiredKey, new JSONObject(saved.toString())); } catch (Exception ignored) { }
                persistTimetable(saved);
                persistTermCache();
            }
            return false;
        }
        JSONObject cached = termCache.optJSONObject(desiredKey);
        if (cached != null) {
            try {
                saved = new JSONObject(cached.toString());
                TermConfig.applyTermToSnapshot(saved, term);
                termCache.put(desiredKey, new JSONObject(saved.toString()));
                persistTimetable(saved);
                persistTermCache();
                String label = saved.optString("Term", TermConfig.str(term, "name"));
                status = "已切换到 " + label + "，正在校验最新课表…";
                ClassReminderReceiver.scheduleNext(this, saved, notifyEnabled);
                publish();
            } catch (Exception ignored) { }
        } else {
            saved = null;
            store.remove("timetable.bin");
            removePlainCache("timetable.cache.json");
            ScheduleWidgetProvider.refreshAll(this);
            ClassReminderReceiver.scheduleNext(this, null, false);
            status = "正在切换到 " + TermConfig.str(term, "name") + " 并拉取课表…";
            publish();
        }
        if (allowSync && client.hasCredentials() && !busy && !authBusy && !"shared".equals(shareMode)) {
            syncAsync();
        }
        return true;
    }

    private void updateTermConfigAsync(String rawJson) {
        io.execute(() -> {
            try {
                JSONObject payload = new JSONObject(rawJson == null ? "{}" : rawJson);
                JSONObject merged = new JSONObject();
                merged.put("mode", payload.has("mode") ? payload.optString("mode", "auto") : TermConfig.str(termConfig, "mode"));
                merged.put("manualKey", payload.has("manualKey") ? payload.optString("manualKey", "") : TermConfig.str(termConfig, "manualKey"));
                merged.put("list", payload.has("list") ? payload.optJSONArray("list") : termConfig.optJSONArray("list"));
                merged.put("years", termConfig.optJSONArray("years"));
                merged.put("termOptions", termConfig.optJSONArray("termOptions"));
                merged.put("learnedAt", TermConfig.str(termConfig, "learnedAt"));
                termConfig = TermConfig.cleanTermConfig(merged);
                persistTermConfig();
                boolean switched = activateResolvedTerm(true);
                if (!switched) publish();
            } catch (Exception e) {
                emitToast("error", "保存学期设置失败：" + (e.getMessage() == null ? "未知错误" : e.getMessage()));
                publish();
            }
        });
    }

    private void checkAutoTermBoundary() {
        String day = TermConfig.beijingDate();
        if (day.equals(autoTermCheckedDay)) return;
        autoTermCheckedDay = day;
        if ("shared".equals(shareMode)) return;
        io.execute(() -> {
            if (!"auto".equals(TermConfig.str(termConfig, "mode"))) return;
            JSONObject res = resolveActiveTerm(day);
            JSONObject term = res == null ? null : res.optJSONObject("term");
            if (term == null) return;
            String key = TermConfig.str(term, "key");
            String cur = saved == null ? "" : TermConfig.str(saved, "TermKey");
            if (key.isEmpty() || key.equals(cur)) return;
            if (activateResolvedTerm(false) && client.hasCredentials() && !busy && !authBusy && !needsLogin) syncAsync(true);
        });
    }

    private void persistShareConfig() {
        try {
            JSONObject o = new JSONObject();
            o.put("mode", shareMode);
            o.put("publishEnabled", publishEnabled);
            o.put("publishKey", publishKey);
            o.put("publishToken", publishToken);
            o.put("publishUrl", publishUrl);
            o.put("publishUpdatedAt", publishUpdatedAt);
            o.put("publishError", publishError);
            o.put("publishHash", publishHash);
            o.put("hideName", hideName);
            if (shareAppearance != null) o.put("appearance", shareAppearance);
            o.put("subscribeUrl", subscribeUrl);
            o.put("subscribeUpdatedAt", subscribeUpdatedAt);
            o.put("sharedBy", sharedBy);
            o.put("className", shareClassName);
            writePlainCache("share.config.json", o.toString());
        } catch (Exception ignored) { }
    }

    private void loadShareConfig() {
        String raw = readPlainCache("share.config.json");
        if (raw == null) return;
        try {
            JSONObject o = new JSONObject(raw);
            shareMode = o.optString("mode", "account");
            publishEnabled = o.optBoolean("publishEnabled", false);
            publishKey = o.optString("publishKey", "");
            publishToken = o.optString("publishToken", "");
            publishUrl = o.optString("publishUrl", "");
            publishUpdatedAt = o.optString("publishUpdatedAt", "");
            publishError = o.optString("publishError", "");
            publishHash = o.optString("publishHash", "");
            hideName = o.optBoolean("hideName", true);
            shareAppearance = o.optJSONObject("appearance");
            subscribeUrl = o.optString("subscribeUrl", "");
            subscribeUpdatedAt = o.optString("subscribeUpdatedAt", "");
            sharedBy = o.optString("sharedBy", "");
            shareClassName = o.optString("className", "");
        } catch (Exception ignored) { }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new SecureStore(this);
        client = new SchoolClient(store);
        SharedPreferences np = getSharedPreferences("gz_notify_prefs", MODE_PRIVATE);
        notifyEnabled = np.getBoolean("enabled", true);
        keepAliveEnabled = np.getBoolean("keep_alive", true);
        dailyBriefingEnabled = np.getBoolean("daily_briefing", false);
        calendarSyncEnabled = np.getBoolean("calendar_sync", false);
        calendarSyncedCount = np.getInt("calendar_synced_count", 0);
        ClassReminderReceiver.ensureChannel(this);
        loadShareConfig();
        loadUpdateConfig();
        loadTermConfig();
        loadTermCache();
        saved = loadTimetable();
        JSONObject startupRes = resolveActiveTerm(TermConfig.beijingDate());
        JSONObject startupTerm = startupRes == null ? null : startupRes.optJSONObject("term");
        if (startupTerm != null) {
            String startupKey = TermConfig.str(startupTerm, "key");
            JSONObject cached = termCache.optJSONObject(startupKey);
            if (cached != null) {
                try { saved = new JSONObject(cached.toString()); } catch (Exception ignored) { }
            } else if (saved != null && !TermConfig.str(saved, "TermKey").isEmpty() && !startupKey.equals(TermConfig.str(saved, "TermKey"))) {
                saved = null;
            }
            if (saved != null) TermConfig.applyTermToSnapshot(saved, startupTerm);
        }
        if (saved != null) ClassReminderReceiver.scheduleNext(this, saved, notifyEnabled);
        String verifiedAccount = store.readString(SCHOOL_AUTH_MARKER);
        schoolAuthenticated = !"shared".equals(shareMode) && client.hasCredentials()
                && client.getSavedUsername().equals(verifiedAccount);
        if (schoolAuthenticated) {
            credState = "verified";
            credMsg = "已验证账号 " + client.getSavedUsername();
        } else if (client.hasCredentials()) {
            credState = "checking";
            credMsg = "正在验证已保存的教务账号";
        }
        if (saved != null) {
            status = "shared".equals(shareMode)
                    ? "已加载本地缓存（公网共享模式），正在检查更新…"
                    : "已加载本地缓存课表，正在连接教务系统…";
        }
        syncKeepAliveService();

        webView = new WebView(this);
        webView.setFitsSystemWindows(true);
        webView.setBackgroundColor(0xFFF4F6FB);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setTextZoom(100);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(false);
        ws.setLayoutAlgorithm(WebSettings.LayoutAlgorithm.NORMAL);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        ws.setGeolocationEnabled(true);

        webView.addJavascriptInterface(new Bridge(), "__gzAndroid");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, 1002);
                } else {
                    callback.invoke(origin, true, false);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (pendingFileChooser != null) {
                    try { pendingFileChooser.onReceiveValue(null); } catch (Exception ignored) {}
                    pendingFileChooser = null;
                }
                pendingFileChooser = filePathCallback;
                try {
                    boolean allowVideo = false;
                    boolean allowDoc = false;
                    if (fileChooserParams != null) {
                        String[] accepts = fileChooserParams.getAcceptTypes();
                        if (accepts != null) {
                            for (String a : accepts) {
                                if (a == null) continue;
                                String low = a.toLowerCase(Locale.ROOT);
                                if (low.contains("video") || low.contains(".mp4") || low.contains(".webm") || low.contains(".mov")) {
                                    allowVideo = true;
                                }
                                if (low.contains(".docx") || low.contains("wordprocessingml") || low.contains(".txt") || low.contains(".md") || low.contains("text/")) {
                                    allowDoc = true;
                                }
                            }
                        }
                    }
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    if (allowDoc) {
                        intent.setType("*/*");
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                                "text/plain",
                                "text/markdown",
                                "text/csv",
                                "application/json",
                                "*/*"
                        });
                    } else if (allowVideo) {
                        intent.setType("*/*");
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                    } else {
                        intent.setType("image/*");
                    }
                    String chooserTitle = allowDoc ? "选择文档" : (allowVideo ? "选择图片或视频" : "选择图片");
                    startActivityForResult(Intent.createChooser(intent, chooserTitle), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    pendingFileChooser = null;
                    return false;
                }
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame();
            }
        });
        setContentView(webView);
        webView.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if ((r - l) != (or - ol) || (b - t) != (ob - ot)) {
                notifyWebViewportChanged();
            }
        });
        webView.loadUrl("file:///android_asset/ui.html");
        handleIncomingShareIntent(getIntent());
        mainHandler.postDelayed(() -> checkUpdateAsync(false), 6000L);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingShareIntent(intent);
    }

    private void handleIncomingShareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String type = intent.getType() == null ? "" : intent.getType().toLowerCase(Locale.ROOT);
        if (type.startsWith("text/")) {
            String txt = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (txt != null && !txt.trim().isEmpty()) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("kind", "text");
                    o.put("text", txt.trim());
                    deliverSharedPayload(o.toString());
                } catch (Exception ignored) { }
            }
        } else if (type.startsWith("image/")) {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) {
                io.execute(() -> {
                    try (java.io.InputStream is = getContentResolver().openInputStream(uri)) {
                        if (is == null) return;
                        android.graphics.Bitmap src = android.graphics.BitmapFactory.decodeStream(is);
                        if (src == null) return;
                        int maxSide = 1080;
                        int w = src.getWidth(), h = src.getHeight();
                        android.graphics.Bitmap bmp = src;
                        if (Math.max(w, h) > maxSide) {
                            float sc = (float) maxSide / Math.max(w, h);
                            bmp = android.graphics.Bitmap.createScaledBitmap(src, Math.max(1, Math.round(w * sc)), Math.max(1, Math.round(h * sc)), true);
                            src.recycle();
                        }
                        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 82, bos);
                        bmp.recycle();
                        String b64 = android.util.Base64.encodeToString(bos.toByteArray(), android.util.Base64.NO_WRAP);
                        JSONObject o = new JSONObject();
                        o.put("kind", "image");
                        o.put("dataUrl", "data:image/jpeg;base64," + b64);
                        deliverSharedPayload(o.toString());
                    } catch (Exception ignored) { }
                });
            }
        }
    }

    private void deliverSharedPayload(String jsonStr) {
        if (jsonStr == null || jsonStr.isEmpty()) return;
        if (!pageReady || webView == null) {
            pendingShareJson = jsonStr;
            return;
        }
        mainHandler.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript("window.__gzOnSharedToAi && window.__gzOnSharedToAi(" + jsonStr + ");", null);
            }
        });
    }

    private final Runnable viewportSyncTask = () -> {
        if (webView == null) return;
        try {
            webView.requestLayout();
            webView.evaluateJavascript("if(window.__gzOnViewportChange){window.__gzOnViewportChange();}else{window.dispatchEvent(new Event('resize'));}", null);
        } catch (Exception ignored) { }
    };

    private void notifyWebViewportChanged() {
        mainHandler.removeCallbacks(viewportSyncTask);
        mainHandler.postDelayed(viewportSyncTask, 60L);
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView != null) {
            try { webView.getSettings().setTextZoom(100); } catch (Exception ignored) { }
        }
        notifyWebViewportChanged();
    }

    @Override
    public void onMultiWindowModeChanged(boolean isInMultiWindowMode, android.content.res.Configuration newConfig) {
        super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig);
        notifyWebViewportChanged();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> cb = pendingFileChooser;
            pendingFileChooser = null;
            if (cb != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    results = new Uri[] { data.getData() };
                }
                cb.onReceiveValue(results);
            }
        }
    }

    private String getAppVersionName() {
        try {
            String v = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            return v == null ? "0.0.2" : v.trim().replaceFirst("^[vV]", "");
        } catch (Exception e) {
            return "0.0.2";
        }
    }

    private static int[] parseSemver(String raw) {
        if (raw == null) return null;
        String clean = raw.trim().replaceFirst("^[vV]", "").split("-")[0];
        String[] parts = clean.split("\\.");
        if (parts.length == 0 || !parts[0].matches("\\d+")) return null;
        int[] out = new int[] { 0, 0, 0 };
        for (int i = 0; i < 3 && i < parts.length; i++) {
            if (!parts[i].matches("\\d+")) return null;
            out[i] = Integer.parseInt(parts[i]);
        }
        return out;
    }

    private static int compareSemver(String a, String b) {
        int[] pa = parseSemver(a);
        int[] pb = parseSemver(b);
        if (pa == null || pb == null) return 0;
        for (int i = 0; i < 3; i++) {
            if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
        }
        return 0;
    }

    private void loadUpdateConfig() {
        SharedPreferences up = getSharedPreferences("gz_update_prefs", MODE_PRIVATE);
        lastUpdateAutoCheckAt = up.getLong("last_auto_check_at", 0L);
        ignoredUpdateVersion = up.getString("ignored_version", "");
        String raw = up.getString("cached_remote", "");
        if (raw != null && !raw.isEmpty()) {
            try { cachedUpdateRemote = new JSONObject(raw); } catch (Exception ignored) { }
        }
    }

    private void persistUpdateConfig() {
        SharedPreferences.Editor ed = getSharedPreferences("gz_update_prefs", MODE_PRIVATE).edit();
        ed.putLong("last_auto_check_at", lastUpdateAutoCheckAt);
        ed.putString("ignored_version", ignoredUpdateVersion == null ? "" : ignoredUpdateVersion);
        ed.putString("cached_remote", cachedUpdateRemote == null ? "" : cachedUpdateRemote.toString());
        ed.apply();
    }

    private boolean canInstallUnknownApps() {
        if (Build.VERSION.SDK_INT < 26) return true;
        try {
            return getPackageManager().canRequestPackageInstalls();
        } catch (Exception e) {
            return false;
        }
    }

    private void openUnknownAppSourcesSetting() {
        mainHandler.post(() -> {
            try {
                Intent i;
                if (Build.VERSION.SDK_INT >= 26) {
                    i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                } else {
                    i = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                }
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                try {
                    Intent fb = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                    fb.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fb);
                } catch (Exception ignored) { }
            }
        });
    }

    private void launchApkInstaller(File apkFile) {
        mainHandler.post(() -> {
            try {
                Uri contentUri = UpdateFileProvider.getUpdateApkUri();
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(contentUri, UpdateFileProvider.APK_MIME);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(intent);
                updateInstallState = "installing";
                updateInstallProgress = 100;
                updateInstallMessage = "已打开系统安装程序，请按提示确认安装新版本。";
                emitToast("ok", "已打开安装程序，请确认覆盖安装新版本。");
                publish();
            } catch (Exception e) {
                updateInstallState = "error";
                updateInstallMessage = "无法拉起系统安装器：" + (e.getMessage() == null ? "请改用浏览器下载安装" : e.getMessage());
                emitToast("error", updateInstallMessage);
                publish();
            }
        });
    }

    private void downloadApkFromUrl(String urlStr, File destFile, long fallbackTotal) throws IOException {
        String curUrl = urlStr;
        java.net.HttpURLConnection conn = null;
        for (int hop = 0; hop < 6; hop++) {
            java.net.URL url = new java.net.URL(curUrl);
            conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "guangzhi-schedule-android-updater/1.0");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                conn = null;
                if (loc == null || loc.isEmpty()) throw new IOException("下载重定向地址为空");
                curUrl = new java.net.URL(url, loc).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new IOException("下载失败（HTTP " + code + "）");
            }
            break;
        }
        if (conn == null) throw new IOException("下载重定向次数过多");
        File tmpFile = new File(destFile.getParentFile(), destFile.getName() + ".part");
        try {
            long cl = conn.getContentLengthLong();
            long total = cl > 0L ? cl : fallbackTotal;
            updateTotalBytes = total;
            byte[] buf = new byte[16384];
            long downloaded = 0L;
            long lastEmit = 0L;
            boolean headerChecked = false;
            try (java.io.InputStream is = conn.getInputStream();
                 FileOutputStream fos = new FileOutputStream(tmpFile)) {
                int n;
                while ((n = is.read(buf)) >= 0) {
                    if (n == 0) continue;
                    if (!headerChecked && downloaded == 0L) {
                        if (n < 2 || buf[0] != 0x50 || buf[1] != 0x4B) {
                            throw new IOException("下载内容不是有效的 APK 安装包，请重试");
                        }
                        headerChecked = true;
                    }
                    fos.write(buf, 0, n);
                    downloaded += n;
                    long nowMs = System.currentTimeMillis();
                    if (nowMs - lastEmit >= 180L) {
                        lastEmit = nowMs;
                        updateDownloadedBytes = downloaded;
                        int pct = total > 0L ? (int) Math.min(99L, (downloaded * 100L) / total) : -1;
                        updateInstallProgress = pct;
                        updateInstallMessage = pct >= 0 ? ("正在下载安装包（" + pct + "%）…") : "正在下载安装包…";
                        publish();
                    }
                }
            }
            if (downloaded < 50L * 1024L) {
                throw new IOException("安装包文件不完整，请重试");
            }
            if (destFile.exists()) destFile.delete();
            if (!tmpFile.renameTo(destFile)) {
                throw new IOException("保存安装包失败");
            }
            updateDownloadedBytes = downloaded;
            updateTotalBytes = total > 0L ? total : downloaded;
            updateInstallProgress = 100;
        } catch (IOException e) {
            if (tmpFile.exists()) tmpFile.delete();
            throw e;
        } finally {
            conn.disconnect();
        }
    }

    private void installUpdateAsync() {
        if (updateDownloading) return;
        JSONObject rem = cachedUpdateRemote;
        JSONObject androidAsset = rem != null ? rem.optJSONObject("android") : null;
        String primaryUrl = androidAsset != null ? androidAsset.optString("url", "") : "";
        String directUrl = androidAsset != null ? androidAsset.optString("directUrl", "") : "";
        long expectedSize = androidAsset != null ? androidAsset.optLong("size", 0L) : 0L;
        if (primaryUrl.isEmpty()) primaryUrl = directUrl;
        if (primaryUrl.isEmpty() || (!primaryUrl.startsWith("https://class.violet27chen.com/") && !primaryUrl.startsWith("https://cnb.cool/comfyui27/gz-class/") && !primaryUrl.startsWith("https://github.com/violet27chen/gz-class/"))) {
            updateInstallState = "error";
            updateInstallMessage = "未找到可用的 Android APK 更新包。";
            publish();
            return;
        }

        if (!canInstallUnknownApps()) {
            pendingInstallAfterPermission = true;
            updateInstallState = "need_permission";
            updateInstallProgress = 0;
            updateInstallMessage = "请先开启「允许安装未知应用」权限，授权后返回本软件将自动下载并打开安装程序。";
            emitToast("warn", "请在系统设置中允许「广职课表」安装未知软件，开启后返回即可自动安装。");
            publish();
            openUnknownAppSourcesSetting();
            return;
        }

        pendingInstallAfterPermission = false;
        updateDownloading = true;
        updateInstallState = "downloading";
        updateInstallProgress = expectedSize > 0L ? 0 : -1;
        updateDownloadedBytes = 0L;
        updateTotalBytes = expectedSize;
        updateInstallMessage = "正在连接高速更新源下载 APK…";
        publish();

        final String url1 = primaryUrl;
        final String url2 = directUrl;
        io.execute(() -> {
            File apkFile = UpdateFileProvider.getUpdateApkFile(MainActivity.this);
            try {
                try {
                    downloadApkFromUrl(url1, apkFile, expectedSize);
                } catch (IOException primaryErr) {
                    if (!url2.isEmpty() && !url2.equals(url1) && url2.startsWith("https://github.com/violet27chen/gz-class/")) {
                        updateInstallMessage = "主加速通道波动，正在切换 GitHub 备用源…";
                        publish();
                        downloadApkFromUrl(url2, apkFile, expectedSize);
                    } else {
                        throw primaryErr;
                    }
                }
                updateDownloading = false;
                launchApkInstaller(apkFile);
            } catch (Exception e) {
                updateDownloading = false;
                updateInstallState = "error";
                updateInstallProgress = 0;
                updateInstallMessage = e.getMessage() == null ? "下载安装包失败，请重试或改用浏览器下载。" : e.getMessage();
                emitToast("error", updateInstallMessage);
                publish();
            }
        });
    }

    private JSONObject buildUpdateObj() {
        JSONObject u = new JSONObject();
        try {
            String cur = getAppVersionName();
            JSONObject rem = cachedUpdateRemote;
            String latest = rem != null ? rem.optString("version", "").trim().replaceFirst("^[vV]", "") : "";
            boolean hasNew = !latest.isEmpty() && compareSemver(latest, cur) > 0;
            boolean ignored = hasNew && !ignoredUpdateVersion.isEmpty() && compareSemver(latest, ignoredUpdateVersion) == 0;
            JSONObject androidAsset = rem != null ? rem.optJSONObject("android") : null;
            String dlUrl = "";
            long assetSize = 0L;
            if (androidAsset != null) {
                dlUrl = androidAsset.optString("url", "");
                if (dlUrl.isEmpty()) dlUrl = androidAsset.optString("directUrl", "");
                assetSize = androidAsset.optLong("size", 0L);
            }
            if (dlUrl.isEmpty() && rem != null) dlUrl = rem.optString("htmlUrl", "");
            u.put("currentVersion", cur);
            u.put("latestVersion", latest);
            u.put("hasUpdate", hasNew);
            u.put("showBadge", hasNew && !ignored);
            u.put("ignored", ignored);
            u.put("checking", updateChecking);
            u.put("dialogNonce", updateDialogNonce);
            if (!updateResultStatus.isEmpty()) {
                JSONObject lr = new JSONObject();
                lr.put("status", updateResultStatus);
                lr.put("message", updateResultMessage == null ? "" : updateResultMessage);
                lr.put("nonce", updateDialogNonce);
                u.put("lastResult", lr);
            }
            u.put("notes", rem != null ? rem.optString("notes", "") : "");
            u.put("publishedAt", rem != null ? rem.optString("publishedAt", "") : "");
            u.put("htmlUrl", rem != null ? rem.optString("htmlUrl", "") : "");
            u.put("downloadUrl", dlUrl);
            u.put("assetSize", assetSize);
            u.put("platform", "android");
            u.put("canInstallUnknownApps", canInstallUnknownApps());
            u.put("installState", updateInstallState == null ? "idle" : updateInstallState);
            u.put("installProgress", updateInstallProgress);
            u.put("downloadedBytes", updateDownloadedBytes);
            u.put("totalBytes", updateTotalBytes);
            u.put("installMessage", updateInstallMessage == null ? "" : updateInstallMessage);
        } catch (Exception ignored) { }
        return u;
    }

    private String httpGetTextQuiet(String urlStr, int timeoutMs) {
        java.net.HttpURLConnection conn = null;
        try {
            String curUrl = urlStr;
            for (int hop = 0; hop < 5; hop++) {
                java.net.URL u = new java.net.URL(curUrl);
                conn = (java.net.HttpURLConnection) u.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs);
                conn.setRequestProperty("User-Agent", "guangzhi-schedule-android-updater/1.0");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null || loc.isEmpty()) return "";
                    curUrl = new java.net.URL(u, loc).toString();
                    continue;
                }
                if (code < 200 || code >= 300) return "";
                java.io.InputStream is = conn.getInputStream();
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                while ((n = is.read(buf)) >= 0) bos.write(buf, 0, n);
                return new String(bos.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return "";
    }

    private String extractChangelogSection(String md, String tag) {
        if (md == null || md.isEmpty() || tag == null || tag.isEmpty()) return "";
        String ver = tag.trim().replaceFirst("^[vV]", "");
        if (ver.isEmpty()) return "";
        java.util.regex.Pattern headRe = java.util.regex.Pattern.compile(
            "(?i)^##\\s+v?" + java.util.regex.Pattern.quote(ver) + "(?:\\b|\\s|$).*"
        );
        String[] lines = md.replace("\r\n", "\n").split("\n", -1);
        boolean collecting = false;
        StringBuilder sb = new StringBuilder();
        for (String line : lines) {
            if (!collecting) {
                if (headRe.matcher(line).matches()) collecting = true;
            } else {
                if (line.startsWith("## ")) break;
                if (sb.length() > 0) sb.append('\n');
                sb.append(line);
            }
        }
        String body = sb.toString().trim();
        return body.length() > 4000 ? body.substring(0, 4000) : body;
    }

    private JSONObject fetchUpdateFromWorker() throws Exception {
        java.net.HttpURLConnection conn = null;
        try {
            java.net.URL url = new java.net.URL(UPDATE_API_URL);
            conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "guangzhi-schedule-android-updater/1.0");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("HTTP " + code);
            java.io.InputStream is = conn.getInputStream();
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) >= 0) bos.write(buf, 0, n);
            JSONObject data = new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8));
            if (!data.optBoolean("ok", false)) throw new IOException(data.optString("error", "查询更新失败"));
            return data;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private JSONObject fetchUpdateFromCnbDirect() throws Exception {
        java.net.HttpURLConnection conn = null;
        String tag = "";
        try {
            java.net.URL url = new java.net.URL("https://cnb.cool/comfyui27/gz-class/-/releases/latest");
            conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("User-Agent", "guangzhi-schedule-android-updater/1.0");
            conn.getResponseCode();
            String loc = conn.getHeaderField("Location");
            if (loc != null) {
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("/releases/tag/([^/?#]+)").matcher(loc);
                if (m.find()) tag = java.net.URLDecoder.decode(m.group(1), "UTF-8");
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
        if (tag.isEmpty()) throw new IOException("CNB 国内源暂未返回版本信息");
        String version = tag.replaceFirst("^[vV]", "");
        String encTag = java.net.URLEncoder.encode(tag, "UTF-8");
        String sums = httpGetTextQuiet("https://cnb.cool/comfyui27/gz-class/-/releases/download/" + encTag + "/SHA256SUMS.txt", 4500);
        String apkName = "guangzhi-schedule-" + tag + "-android.apk";
        for (String rawLine : sums.split("\\r?\\n")) {
            String line = rawLine.trim();
            int sp = line.indexOf(' ');
            if (sp > 0) {
                String fname = line.substring(sp).trim().replaceFirst("^\\*", "");
                if (fname.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                    apkName = fname;
                    break;
                }
            }
        }
        String changelog = httpGetTextQuiet("https://cnb.cool/comfyui27/gz-class/-/git/raw/" + encTag + "/CHANGELOG.md", 4500);
        String notes = extractChangelogSection(changelog, tag);
        String encApk = java.net.URLEncoder.encode(apkName, "UTF-8").replace("+", "%20");
        JSONObject androidObj = new JSONObject();
        androidObj.put("name", apkName);
        androidObj.put("size", 0);
        androidObj.put("url", "https://cnb.cool/comfyui27/gz-class/-/releases/download/" + encTag + "/" + encApk);
        androidObj.put("directUrl", "https://github.com/violet27chen/gz-class/releases/download/" + encTag + "/" + encApk);
        JSONObject data = new JSONObject();
        data.put("ok", true);
        data.put("source", "cnb");
        data.put("version", version);
        data.put("tag", tag);
        data.put("name", "广职课表 " + tag);
        data.put("publishedAt", "");
        data.put("notes", notes);
        data.put("htmlUrl", "https://cnb.cool/comfyui27/gz-class/-/releases/tag/" + encTag);
        data.put("android", androidObj);
        return data;
    }

    private void checkUpdateAsync(boolean manual) {
        if (manual) {
            manualUpdatePending = true;
            updateResultStatus = "";
            updateResultMessage = "";
        }
        if (updateChecking) {
            if (manual) publish();
            return;
        }
        long now = System.currentTimeMillis();
        if (!manual && lastUpdateAutoCheckAt > 0L && (now - lastUpdateAutoCheckAt) < UPDATE_COOLDOWN_MS) return;
        updateChecking = true;
        if (!manual) {
            lastUpdateAutoCheckAt = now;
            persistUpdateConfig();
        }
        if (manual) publish();
        io.execute(() -> {
            java.util.concurrent.ExecutorService racePool = java.util.concurrent.Executors.newFixedThreadPool(2);
            try {
                // 双源并行竞速：国内 CNB 腾讯云 CDN 与 Cloudflare Worker 同时查询，谁先成功立即返回
                java.util.concurrent.ExecutorCompletionService<JSONObject> ecs = new java.util.concurrent.ExecutorCompletionService<>(racePool);
                ecs.submit(this::fetchUpdateFromCnbDirect);
                ecs.submit(this::fetchUpdateFromWorker);
                JSONObject data = null;
                Exception lastErr = null;
                for (int i = 0; i < 2; i++) {
                    try {
                        java.util.concurrent.Future<JSONObject> f = ecs.poll(12, java.util.concurrent.TimeUnit.SECONDS);
                        if (f == null) {
                            lastErr = new IOException("检查更新超时，请检查网络连接");
                            break;
                        }
                        JSONObject res = f.get();
                        if (res != null && res.optBoolean("ok", false)) {
                            data = res;
                            break;
                        }
                    } catch (Exception ex) {
                        lastErr = ex;
                    }
                }
                if (data == null) {
                    throw lastErr != null ? lastErr : new IOException("无法连接更新服务，请检查网络后重试");
                }
                cachedUpdateRemote = data;
                lastUpdateAutoCheckAt = System.currentTimeMillis();
                persistUpdateConfig();
                boolean isManual = manual || manualUpdatePending;
                manualUpdatePending = false;
                if (isManual) {
                    JSONObject st = buildUpdateObj();
                    updateDialogNonce++;
                    updateResultStatus = st.optBoolean("hasUpdate", false) ? "available" : "up_to_date";
                    updateResultMessage = "";
                }
            } catch (Exception e) {
                boolean isManual = manual || manualUpdatePending;
                manualUpdatePending = false;
                if (isManual) {
                    updateDialogNonce++;
                    updateResultStatus = "error";
                    updateResultMessage = "检查更新超时或网络不可达，请稍后重试";
                }
            } finally {
                racePool.shutdownNow();
                updateChecking = false;
                manualUpdatePending = false;
                publish();
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 1001) {
            publish();
        } else if (requestCode == 1002 && pendingGeoCallback != null) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        } else if (requestCode == 1003) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                calendarSyncEnabled = true;
                getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putBoolean("calendar_sync", true).apply();
                syncCalendarAsync(true);
            } else {
                calendarSyncEnabled = false;
                getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putBoolean("calendar_sync", false).apply();
                emitToast("warn", "未授予日历权限，无法同步到系统日历上原子岛/流体云。");
                publish();
            }
        }
    }

    private void syncCalendarAsync(boolean showToast) {
        io.execute(() -> {
            if (!calendarSyncEnabled || !CalendarSync.hasPermission(this) || saved == null) return;
            CalendarSync.SyncResult r = CalendarSync.syncTimetable(this, saved);
            if (r.ok) {
                calendarSyncedCount = r.count;
                calendarSyncNote = r.message;
                getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putInt("calendar_synced_count", r.count).apply();
                if (showToast) emitToast("ok", r.message);
            } else if (showToast) {
                calendarSyncNote = r.message;
                emitToast("error", r.message);
            }
            publish();
        });
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33 && notifyEnabled) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1001);
            }
        }
    }

    private void syncKeepAliveService() {
        boolean active = keepAliveEnabled && schoolAuthenticated && !schoolLogoutPending && saved != null;
        ScheduleKeepAliveService.syncState(this, active);
        QqNoticeListenerService.ensureBound(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        mainHandler.removeCallbacks(pollTask);
        mainHandler.postDelayed(pollTask, POLL_MS);
        if (saved != null) ClassReminderReceiver.scheduleNext(this, saved, notifyEnabled);
        syncKeepAliveService();
        if (pageReady) {
            publish();
            checkAutoTermBoundary();
            if ("shared".equals(shareMode) || (!needsLogin && !authBusy)) syncAsync();
        }
        if (pendingInstallAfterPermission && canInstallUnknownApps()) {
            pendingInstallAfterPermission = false;
            mainHandler.postDelayed(this::installUpdateAsync, 300L);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        mainHandler.removeCallbacks(pollTask);
    }

    @Override
    public void onBackPressed() {
        webView.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){d.querySelector('.icon-close')?.click();return '1';}return '0';})()", val -> {
            if (!"\"1\"".equals(val)) {
                if (keepAliveEnabled && schoolAuthenticated) {
                    moveTaskToBack(true);
                } else {
                    super.onBackPressed();
                }
            }
        });
    }

    private void requestNavAudioFocus() {
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                navAudioFocusReq = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(navFocusListener)
                        .build();
                am.requestAudioFocus(navAudioFocusReq);
            } else {
                am.requestAudioFocus(navFocusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            }
        } catch (Exception ignored) { }
    }

    private void abandonNavAudioFocus() {
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && navAudioFocusReq != null) {
                am.abandonAudioFocusRequest(navAudioFocusReq);
                navAudioFocusReq = null;
            } else {
                am.abandonAudioFocus(navFocusListener);
            }
        } catch (Exception ignored) { }
    }

    private void ensureNavTts() {
        if (navTtsInitStarted) return;
        navTtsInitStarted = true;
        try {
            navTts = new TextToSpeech(getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS && navTts != null) {
                    try {
                        int res = navTts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                            navTts.setLanguage(Locale.CHINESE);
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            navTts.setAudioAttributes(new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                    .build());
                            try {
                                Voice best = null;
                                int bestScore = -1;
                                java.util.Set<Voice> voices = navTts.getVoices();
                                if (voices != null) {
                                    for (Voice v : voices) {
                                        if (v == null || v.getLocale() == null) continue;
                                        String lang = v.getLocale().getLanguage();
                                        if (!"zh".equalsIgnoreCase(lang) && !"zho".equalsIgnoreCase(lang)) continue;
                                        int score = v.getQuality();
                                        if ("CN".equalsIgnoreCase(v.getLocale().getCountry())) score += 200;
                                        if (!v.isNetworkConnectionRequired()) score += 120;
                                        String vn = v.getName() == null ? "" : v.getName().toLowerCase(Locale.ROOT);
                                        if (vn.contains("neural") || vn.contains("wavenet") || vn.contains("xiaoxiao") || vn.contains("female") || vn.contains("yaf") || vn.contains("cmn-cn")) {
                                            score += 80;
                                        }
                                        if (score > bestScore) {
                                            bestScore = score;
                                            best = v;
                                        }
                                    }
                                }
                                if (best != null) navTts.setVoice(best);
                            } catch (Exception ignored) { }
                        }
                        navTts.setSpeechRate(1.06f);
                        navTts.setPitch(1.02f);
                        navTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override public void onStart(String utteranceId) { }
                            @Override public void onDone(String utteranceId) { abandonNavAudioFocus(); }
                            @Override public void onError(String utteranceId) { abandonNavAudioFocus(); }
                        });
                        navTtsReady = true;
                        String queued = pendingNavSpeech;
                        pendingNavSpeech = null;
                        if (queued != null && !queued.isEmpty()) {
                            speakNavNow(queued, true);
                        }
                    } catch (Exception ignored) { }
                }
            });
        } catch (Exception ignored) { }
    }

    private void speakNavNow(String text, boolean flush) {
        if (text == null || text.trim().isEmpty()) return;
        String clean = text.trim();
        if (!navTtsReady || navTts == null) {
            pendingNavSpeech = clean;
            ensureNavTts();
            return;
        }
        try {
            requestNavAudioFocus();
            int mode = flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
            String uid = "gz_nav_" + System.currentTimeMillis();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Bundle params = new Bundle();
                params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
                navTts.speak(clean, mode, params, uid);
            } else {
                navTts.speak(clean, mode, null);
            }
        } catch (Exception ignored) { }
    }

    private void stopNavTts() {
        pendingNavSpeech = null;
        try {
            if (navTts != null) navTts.stop();
        } catch (Exception ignored) { }
        abandonNavAudioFocus();
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacks(pollTask);
        stopNavTts();
        try {
            if (navTts != null) {
                navTts.shutdown();
                navTts = null;
            }
        } catch (Exception ignored) { }
        io.shutdownNow();
        if (webView != null) webView.destroy();
        super.onDestroy();
    }

    private String formatIso(String iso) {
        if (iso == null || iso.isEmpty()) return "";
        try {
            String normalized = iso.replaceAll("\\.\\d+Z$", "Z");
            SimpleDateFormat inFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            inFmt.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date d = inFmt.parse(normalized);
            if (d == null) return "";
            SimpleDateFormat outFmt = new SimpleDateFormat("MM-dd HH:mm", Locale.US);
            outFmt.setTimeZone(TimeZone.getTimeZone("GMT+8"));
            return outFmt.format(d);
        } catch (Exception e) {
            return "";
        }
    }

    private void publish() {
        if (!pageReady) return;
        final int authGeneration = schoolAuthGeneration;
        try {
            boolean isShared = "shared".equals(shareMode) && !subscribeUrl.isEmpty();

            JSONObject auth = new JSONObject();
            auth.put("busy", authBusy);
            auth.put("error", authError);
            auth.put("captcha", captchaImage);
            auth.put("nonce", loginNonce);

            JSONObject net = new JSONObject();
            if (isShared) {
                net.put("state", "shared");
                net.put("latencyMs", 0);
                net.put("message", "公网共享模式 · 无需连接校园内网");
            } else {
                net.put("state", intranetState);
                net.put("latencyMs", intranetLatency);
                net.put("message", intranetMsg);
            }

            JSONObject cred = new JSONObject();
            if (isShared) {
                cred.put("state", "shared");
                cred.put("message", "已免登录订阅：" + (!sharedBy.isEmpty() ? sharedBy : (!shareClassName.isEmpty() ? shareClassName : "共享课表")));
            } else {
                cred.put("state", credState);
                cred.put("message", credMsg);
            }

            JSONObject share = new JSONObject();
            share.put("mode", isShared ? "shared" : "account");
            share.put("publishEnabled", publishEnabled && !publishUrl.isEmpty());
            share.put("publishUrl", publishUrl);
            share.put("publishUpdatedAt", formatIso(publishUpdatedAt));
            share.put("publishError", publishError);
            share.put("hideName", hideName);
            if (shareAppearance != null) share.put("appearance", shareAppearance);
            share.put("subscribeUrl", subscribeUrl);
            share.put("subscribeUpdatedAt", formatIso(subscribeUpdatedAt));
            share.put("sharedBy", sharedBy);
            share.put("className", shareClassName);
            share.put("busy", shareBusy);
            share.put("error", shareError);

            JSONObject state = new JSONObject();
            boolean authenticated = schoolAuthenticated && !schoolLogoutPending && !isShared;
            JSONObject snap = authenticated ? saved : null;
            state.put("snapshot", snap == null ? JSONObject.NULL : snap);
            state.put("loading", busy);
            state.put("login", !isShared && needsLogin);
            state.put("status", status);
            state.put("updated", snap != null ? formatIso(snap.optString("Saved", "")) : "");
            state.put("account", client.getSavedUsername());
            Object student = (snap != null && !snap.isNull("Student")) ? snap.optJSONObject("Student") : JSONObject.NULL;
            state.put("student", student == null ? JSONObject.NULL : student);
            state.put("termConfig", TermConfig.publicTermState(termConfig, snap,
                    snap == null ? "" : TermConfig.str(snap, "DefaultTermKey"), publishedTermKeys()));
            state.put("hasCredentials", client.hasCredentials());
            state.put("schoolAuthenticated", authenticated);
            state.put("supportsSchoolChanges", true);
            state.put("intranet", net);
            state.put("credState", cred);
            state.put("share", share);
            state.put("toast", toast == null ? JSONObject.NULL : toast);
            JSONObject notifyObj = new JSONObject();
            notifyObj.put("enabled", notifyEnabled);
            notifyObj.put("keepAlive", keepAliveEnabled);
            notifyObj.put("dailyBriefing", dailyBriefingEnabled);
            notifyObj.put("calendarSync", calendarSyncEnabled);
            notifyObj.put("calendarPermOk", CalendarSync.hasPermission(this));
            notifyObj.put("calendarSyncedCount", calendarSyncedCount);
            notifyObj.put("calendarNote", calendarSyncNote);
            notifyObj.put("closeToTray", false);
            notifyObj.put("platform", "android");
            notifyObj.put("notifPermOk", hasNotificationPermission());
            notifyObj.put("notifListenerOk", QqNoticeListenerService.isListenerEnabled(this));
            notifyObj.put("qqNotice", QqNoticeListenerService.getState(this));
            notifyObj.put("batteryOk", ClassReminderReceiver.isIgnoringBatteryOptimizations(this));
            notifyObj.put("exactAlarmOk", ClassReminderReceiver.canScheduleExactAlarms(this));
            notifyObj.put("nextAlarm", ClassReminderReceiver.describeNextAlarm(this, snap, notifyEnabled));
            state.put("notify", notifyObj);
            state.put("update", buildUpdateObj());
            state.put("chaoxing", new ChaoxingClient(this, currentCxAccountKey()).publicState());
            state.put("auth", auth);

            final String payload = state.toString();
            mainHandler.post(() -> {
                if (webView != null && authGeneration == schoolAuthGeneration) {
                    webView.evaluateJavascript("window.__gzPushState && window.__gzPushState(" + payload + ");", null);
                }
            });
        } catch (Exception ignored) { }
    }

    private void checkIntranetAsync() {
        if ("shared".equals(shareMode)) {
            publish();
            return;
        }
        io.execute(() -> {
            intranetState = "checking";
            intranetMsg = "正在检测校园内网连通性…";
            publish();
            SchoolClient.ProbeResult r = client.probeIntranet();
            intranetState = r.ok ? "ok" : "offline";
            intranetLatency = r.latencyMs;
            intranetMsg = r.message;
            publish();
        });
    }

    private void clearSchoolVerification() {
        synchronized (schoolAuthLock) {
            schoolAuthenticated = false;
            store.remove(SCHOOL_AUTH_MARKER);
        }
    }

    private boolean confirmSchoolVerification(int generation) {
        synchronized (schoolAuthLock) {
            if (generation != schoolAuthGeneration || schoolLogoutPending || "shared".equals(shareMode) || !client.hasCredentials()) return false;
            schoolAuthenticated = true;
            String account = client.getSavedUsername();
            if (!account.equals(store.readString(SCHOOL_AUTH_MARKER))) {
                try { store.writeString(SCHOOL_AUTH_MARKER, account); } catch (Exception ignored) {}
            }
            return true;
        }
    }

    private JSONObject fetchWithAutoRelogin(String preferredXnm, String preferredXqm) throws Exception {
        try {
            JSONObject data = client.fetchTimetable(preferredXnm, preferredXqm);
            intranetState = "ok";
            intranetMsg = "校园内网已连通";
            credState = "verified";
            credMsg = "账号密码验证通过";
            return data;
        } catch (SchoolClient.SignInRequiredException e) {
            if (!client.hasCredentials() || credentialsRejected) throw e;
        }
        SchoolClient.LoginResult res = client.relogin();
        intranetState = "ok";
        intranetMsg = "校园内网已连通";
        if ("ok".equals(res.status)) {
            credState = "verified";
            credMsg = "账号密码验证通过";
            client.persistSession();
            return client.fetchTimetable(preferredXnm, preferredXqm);
        }
        credentialsRejected = true;
        if ("needCaptcha".equals(res.status)) {
            credState = "captcha";
            credMsg = res.message.isEmpty() ? "教务系统要求输入验证码" : res.message;
        } else {
            credState = "invalid";
            credMsg = res.message.isEmpty() ? "账号或密码不正确，请重新登录" : res.message;
        }
        String reason = !res.message.isEmpty()
                ? res.message + " 请在软件内重新登录。"
                : "已保存的教务账号验证未通过，请重新登录。";
        throw new SchoolClient.SignInRequiredException(reason, true);
    }

    private static String sharePayloadDigest(JSONObject payload) {
        if (payload == null) return "";
        try {
            JSONObject c = new JSONObject();
            c.put("term", payload.optString("term", ""));
            c.put("className", payload.optString("className", ""));
            c.put("sharedBy", payload.optString("sharedBy", ""));
            c.put("lessons", payload.optJSONArray("lessons") != null ? payload.optJSONArray("lessons") : new org.json.JSONArray());
            c.put("clock", payload.optJSONObject("clock") != null ? payload.optJSONObject("clock") : new JSONObject());
            c.put("appearance", payload.optJSONObject("appearance") != null ? payload.optJSONObject("appearance") : JSONObject.NULL);
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] dig = md.digest(c.toString().getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(24);
            for (int i = 0; i < 12 && i < dig.length; i++) {
                sb.append(String.format(Locale.US, "%02x", dig[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private void pushShareUpdateIfNeeded(JSONObject snap) {
        if (!"account".equals(shareMode) || !publishEnabled || publishKey.isEmpty()) return;
        try {
            JSONObject payload = ShareClient.buildPayload(snap, hideName);
            if (shareAppearance != null) payload.put("appearance", shareAppearance);
            String digest = sharePayloadDigest(payload);
            // 课表内容实质未变化时不重复推送，避免消耗 Cloudflare KV 每日写入配额
            if (!digest.isEmpty() && digest.equals(publishHash) && !publishUrl.isEmpty()) return;
            ShareClient.PublishResult r = ShareClient.publish(publishKey, payload, publishToken);
            publishUrl = r.url;
            publishUpdatedAt = r.updatedAt;
            publishHash = digest;
            publishError = "";
            persistShareConfig();
        } catch (Exception e) {
            publishError = "公网共享推送失败：" + (e.getMessage() == null ? "公网不可达" : e.getMessage());
            persistShareConfig();
        }
    }

    private void notifyIfTimetableChanged(JSONObject prevSnap, JSONObject nextSnap) {
        notifyTimetableChanges(SchoolChanges.differences(prevSnap, nextSnap));
    }

    private void notifyTimetableChanges(java.util.ArrayList<SchoolChanges.Entry> lines) {
        if (lines.isEmpty()) return;

        String title = "广职课表 · 检测到 " + lines.size() + " 处课表变动";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < Math.min(3, lines.size()); i++) {
            if (i > 0) sb.append("\n");
            sb.append(lines.get(i).line);
        }
        if (lines.size() > 3) sb.append("\n…等共 ").append(lines.size()).append(" 项变动");
        emitToast("warn", title + "：" + lines.get(0).line + (lines.size() > 1 ? (" 等 " + lines.size() + " 处") : ""));
        if (notifyEnabled) {
            ClassReminderReceiver.sendChangeAlert(MainActivity.this, title, sb.toString());
        }
    }

    private void syncAsync() { syncAsync(false); }

    private void syncAsync(boolean isAuto) {
        if (busy || authBusy) return;
        if (isAuto && autoSyncPaused) return;
        if (!isAuto) autoSyncPaused = false;
        final int generation = schoolAuthGeneration;
        io.execute(() -> {
            if (busy || authBusy || schoolLogoutPending || generation != schoolAuthGeneration) return;
            if (isAuto && autoSyncPaused) return;
            if ("shared".equals(shareMode) && !subscribeUrl.isEmpty()) {
                if (isAuto && System.currentTimeMillis() - lastSharedAutoSyncMs < 60L * 60L * 1000L) return;
                busy = true;
                status = "正在从公网共享链接拉取最新课表…";
                publish();
                try {
                    ShareClient.FetchResult res = ShareClient.fetch(subscribeUrl);
                    if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                    lastSharedAutoSyncMs = System.currentTimeMillis();
                    JSONObject prevSnap = saved;
                    persistTimetable(res.snapshot);
                    saved = res.snapshot;
                    notifyIfTimetableChanged(prevSnap, saved);
                    ClassReminderReceiver.scheduleNext(MainActivity.this, saved, notifyEnabled);
                    subscribeUpdatedAt = res.updatedAt;
                    sharedBy = res.sharedBy;
                    shareClassName = res.className;
                    shareError = "";
                    persistShareConfig();
                    status = "已从公网共享课表同步 · 每 1 小时自动检查更新";
                } catch (Exception e) {
                    String msg = e.getMessage() == null ? "公网共享链接拉取失败" : e.getMessage();
                    shareError = msg;
                    status = saved != null ? ("共享课表拉取失败（" + msg + "），当前显示本地离线缓存。") : ("共享课表拉取失败：" + msg);
                } finally {
                    busy = false;
                    publish();
                }
                return;
            }

            if (credentialsRejected && !schoolAuthenticated) {
                needsLogin = true;
                publish();
                return;
            }
            busy = true;
            status = "正在连接校园内网获取课表…";
            publish();
            try {
                JSONObject resolution = resolveActiveTerm(TermConfig.beijingDate());
                JSONObject targetTerm = resolution == null ? null : resolution.optJSONObject("term");
                String prefXnm = targetTerm == null ? "" : TermConfig.str(targetTerm, "xnm");
                String prefXqm = targetTerm == null ? "" : TermConfig.str(targetTerm, "xqm");
                String requestedKey = !prefXnm.isEmpty() && !prefXqm.isEmpty() ? prefXnm + "|" + prefXqm : "";
                JSONObject next = fetchWithAutoRelogin(prefXnm, prefXqm);
                if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                if (next.has("TermOptions")) {
                    JSONObject learned = TermConfig.mergeOptions(termConfig, next.optJSONObject("TermOptions"));
                    if (!learned.toString().equals(termConfig.toString())) {
                        termConfig = learned;
                        persistTermConfig();
                    }
                    JSONObject retry = resolveForSync(next);
                    JSONObject retryTerm = retry == null ? null : retry.optJSONObject("term");
                    String retryKey = "";
                    if (retryTerm != null) {
                        String rxnm = TermConfig.str(retryTerm, "xnm");
                        String rxqm = TermConfig.str(retryTerm, "xqm");
                        if (!rxnm.isEmpty() && !rxqm.isEmpty()) retryKey = rxnm + "|" + rxqm;
                    }
                    if (!retryKey.isEmpty() && !retryKey.equals(requestedKey) && !retryKey.equals(TermConfig.str(next, "TermKey"))) {
                        prefXnm = TermConfig.str(retryTerm, "xnm");
                        prefXqm = TermConfig.str(retryTerm, "xqm");
                        requestedKey = retryKey;
                        next = fetchWithAutoRelogin(prefXnm, prefXqm);
                        if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                        if (next.has("TermOptions")) {
                            JSONObject learnedAgain = TermConfig.mergeOptions(termConfig, next.optJSONObject("TermOptions"));
                            if (!learnedAgain.toString().equals(termConfig.toString())) {
                                termConfig = learnedAgain;
                                persistTermConfig();
                            }
                        }
                    }
                }
                JSONObject prev = saved;
                String nextTermKey = TermConfig.str(next, "TermKey");
                // Only learn dates from the term we actually requested; seeding the
                // portal's fallback default would bind its calendar to the wrong term.
                if (!nextTermKey.isEmpty() && nextTermKey.equals(requestedKey)) {
                    JSONObject seeded = TermConfig.seedTermFromSnapshot(termConfig, next);
                    if (!seeded.toString().equals(termConfig.toString())) {
                        termConfig = seeded;
                        persistTermConfig();
                    }
                }
                if (prev != null && next.optString("Term").equals(prev.optString("Term"))) {
                    SchoolClient.mergeClock(next.optJSONObject("Clock"), prev.optJSONObject("Clock"));
                }
                JSONObject matchedTerm = TermConfig.findTerm(termConfig, nextTermKey);
                if (matchedTerm != null) TermConfig.applyTermToSnapshot(next, matchedTerm);
                boolean termChanged = prev == null || !nextTermKey.equals(TermConfig.str(prev, "TermKey"));
                if (!requestedKey.isEmpty() && !nextTermKey.isEmpty() && !nextTermKey.equals(requestedKey) && termChanged) {
                    JSONObject wantedEntry = TermConfig.findTerm(termConfig, requestedKey);
                    String wantedName = wantedEntry == null ? requestedKey : TermConfig.str(wantedEntry, "name");
                    if (wantedName.isEmpty()) wantedName = requestedKey;
                    emitToast("warn", "教务系统未提供 " + wantedName + "，已加载默认学期课表。");
                } else if (matchedTerm != null && nextTermKey.equals(requestedKey)
                        && next.optJSONArray("Lessons") != null && next.optJSONArray("Lessons").length() == 0 && termChanged) {
                    emitToast("info", TermConfig.str(matchedTerm, "name") + " 暂未发布课表，教务返回了空课表。");
                }
                java.util.ArrayList<SchoolChanges.Entry> changes = SchoolChanges.differences(prev, next);
                JSONObject recorded = SchoolChanges.record(prev, next, changes);
                synchronized (schoolAuthLock) {
                    if (!confirmSchoolVerification(generation)) return;
                    next.put("SchoolChanges", recorded);
                    persistTimetable(next);
                    saved = next;
                    needsLogin = false;
                    if (!nextTermKey.isEmpty()) {
                        try { termCache.put(nextTermKey, new JSONObject(next.toString())); } catch (Exception ignored) { }
                        persistTermCache();
                    }
                }
                if (recorded.optBoolean("compared")) notifyTimetableChanges(changes);
                ClassReminderReceiver.scheduleNext(MainActivity.this, saved, notifyEnabled);
                status = "已同步 · 每 1 小时自动检查调课";
                client.persistSession();
                pushShareUpdateIfNeeded(next);
            } catch (SchoolClient.SignInRequiredException e) {
                if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                clearSchoolVerification();
                needsLogin = true;
                intranetState = "ok";
                intranetMsg = "校园内网已连通";
                if (!e.credentialsRejected) {
                    if (client.hasCredentials()) {
                        credState = "invalid";
                        credMsg = "登录状态已失效，请重新登录";
                    } else {
                        credState = "none";
                        credMsg = "尚未登录教务账号";
                    }
                }
                String msg = e.getMessage();
                status = (msg != null && !msg.isEmpty()) ? msg : "校园内网已连通，请登录教务账号或导入同学的共享课表链接。";
            } catch (SocketTimeoutException e) {
                intranetState = "offline";
                intranetMsg = "连接校园内网超时（172.20.1.12 无响应）";
                status = saved != null ? "未连接校园内网 · 当前显示本地离线缓存课表，连网后自动同步。" : "未连接校园内网 · 请连校园 Wi-Fi，或通过「共享」免登录导入课表。";
            } catch (IOException e) {
                intranetState = "offline";
                intranetMsg = "未连接到校园内网（无法访问 172.20.1.12）";
                status = saved != null ? "未连接校园内网 · 当前显示本地离线缓存课表，连网后自动同步。" : "未连接校园内网 · 请连校园 Wi-Fi，或通过「共享」免登录导入课表。";
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "同步发生未知异常" : e.getMessage();
                status = saved != null ? ("同步失败（" + msg + "），仍显示本地缓存课表。") : ("同步失败：" + msg);
                emitToast("error", msg);
            } finally {
                busy = false;
                publish();
            }
        });
    }

    private void loginAsync(String rawJson) {
        if (authBusy || schoolLogoutPending) return;
        final int generation;
        synchronized (schoolAuthLock) {
            if (authBusy || schoolLogoutPending) return;
            generation = ++schoolAuthGeneration;
            authBusy = true;
            clearSchoolVerification();
        }
        io.execute(() -> {
            if (generation != schoolAuthGeneration || schoolLogoutPending) return;
            String username = "", password = "", captcha = "";
            try {
                JSONObject obj = new JSONObject(rawJson);
                username = obj.optString("username", "").trim();
                password = obj.optString("password", "");
                captcha = obj.optString("captcha", "").trim();
            } catch (Exception ignored) { }

            authError = "";
            publish();
            try {
                SchoolClient.LoginResult res = client.login(username, password, captcha, true);
                intranetState = "ok";
                intranetMsg = "校园内网已连通";
                if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                if ("ok".equals(res.status)) {
                    if ("shared".equals(shareMode) || !username.equals(client.getSavedUsername())) {
                        saved = null;
                        clearTermCache();
                        store.remove("timetable.bin");
                        removePlainCache("timetable.cache.json");
                        ClassReminderReceiver.scheduleNext(MainActivity.this, null, false);
                        ScheduleWidgetProvider.refreshAll(MainActivity.this);
                    }
                    client.saveCredentials(username, password);
                    client.persistSession();
                    shareMode = "account";
                    if (!confirmSchoolVerification(generation)) return;
                    persistShareConfig();
                    credentialsRejected = false;
                    needsLogin = false;
                    credState = "verified";
                    credMsg = "账号密码验证通过";
                    authError = "";
                    captchaImage = "";
                    authBusy = false;
                    loginNonce++;
                    emitToast("ok", "教务账号验证成功，正在同步最新课表。");
                    publish();
                    syncAsync();
                    return;
                }
                credentialsRejected = true;
                needsLogin = true;
                authError = res.message.isEmpty() ? "账号或密码不正确，请检查后重试。" : res.message;
                captchaImage = "needCaptcha".equals(res.status) ? res.captchaImage : "";
                credState = "needCaptcha".equals(res.status) ? "captcha" : "invalid";
                credMsg = authError;
            } catch (SocketTimeoutException e) {
                intranetState = "offline";
                intranetMsg = "连接校园内网超时（请确认已连校园 Wi-Fi）";
                authError = "连接校园内网超时，请确认已连校园 Wi-Fi 后重试。";
            } catch (IOException e) {
                intranetState = "offline";
                intranetMsg = "未连接到校园内网（无法访问 172.20.1.12）";
                authError = "无法连接校园内网（172.20.1.12），请确认已连校园网。";
            } catch (Exception e) {
                authError = e.getMessage() == null ? "登录时出现异常，请稍后重试。" : e.getMessage();
            } finally {
                if (generation == schoolAuthGeneration && authBusy) {
                    authBusy = false;
                    publish();
                }
            }
        });
    }

    private final class Bridge {
        @JavascriptInterface
        public void ready() {
            pageReady = true;
            publish();
            if (pendingShareJson != null) {
                String p = pendingShareJson;
                pendingShareJson = null;
                deliverSharedPayload(p);
            }
            if (!"shared".equals(shareMode)) checkIntranetAsync();
            syncAsync();
        }

        @JavascriptInterface
        public void sync() { syncAsync(); }

        @JavascriptInterface
        public void online() {
            if ("shared".equals(shareMode) || (!needsLogin && !authBusy)) syncAsync(true);
            else checkIntranetAsync();
        }

        @JavascriptInterface
        public void checkIntranet() { checkIntranetAsync(); }

        @JavascriptInterface
        public void login(String json) { loginAsync(json); }

        @JavascriptInterface
        public void refreshCaptcha() {
            if (authBusy) return;
            io.execute(() -> {
                try {
                    String img = client.refreshCaptcha();
                    if (img != null && !img.isEmpty()) {
                        captchaImage = img;
                    } else {
                        authError = "验证码刷新失败，请重试。";
                    }
                } catch (Exception e) {
                    authError = "无法获取验证码图片，请确认校园内网连接。";
                }
                publish();
            });
        }

        @JavascriptInterface
        public void cancelLogin() {
            synchronized (schoolAuthLock) {
                if (authBusy && !schoolLogoutPending) {
                    schoolAuthGeneration++;
                    authBusy = false;
                    needsLogin = true;
                    credentialsRejected = true;
                    clearSchoolVerification();
                }
            }
            io.execute(() -> client.clearPendingLogin());
            authError = "";
            captchaImage = "";
            publish();
        }

        @JavascriptInterface
        public void updateTermConfig(String json) { updateTermConfigAsync(json); }

        @JavascriptInterface
        public void clearTimetable() {
            if (busy || authBusy) return;
            io.execute(() -> {
                clearTermCache();
                store.remove("timetable.bin");
                removePlainCache("timetable.cache.json");
                ScheduleWidgetProvider.refreshAll(MainActivity.this);
                saved = null;
                autoSyncPaused = true;
                ClassReminderReceiver.scheduleNext(MainActivity.this, null, false);
                if ("shared".equals(shareMode)) {
                    shareMode = "account";
                    subscribeUrl = "";
                    subscribeUpdatedAt = "";
                    sharedBy = "";
                    shareClassName = "";
                    shareError = "";
                    persistShareConfig();
                    if (!client.hasCredentials()) {
                        needsLogin = true;
                        credState = "none";
                        credMsg = "尚未登录教务账号";
                    }
                }
                status = client.hasCredentials()
                        ? "本地课表已清空，点击右上角「同步」可随时重新拉取。"
                        : "本地课表已清空，请登录教务账号或导入共享链接。";
                emitToast("info", "已清空本地课表数据。");
                publish();
            });
        }

        @JavascriptInterface
        public void logout() {
            synchronized (schoolAuthLock) {
                if (schoolLogoutPending) return;
                schoolLogoutPending = true;
                schoolAuthGeneration++;
                authBusy = false;
                clearSchoolVerification();
            }
            publish();
            io.execute(() -> {
                client.clearAuth();
                if (publishEnabled && !publishKey.isEmpty()) ShareClient.delete(publishKey, publishToken);
                clearTermCache();
                store.remove("timetable.bin");
                removePlainCache("timetable.cache.json");
                ScheduleWidgetProvider.refreshAll(MainActivity.this);
                ClassReminderReceiver.scheduleNext(MainActivity.this, null, false);
                ScheduleKeepAliveService.stop(MainActivity.this);
                shareMode = "account";
                publishEnabled = false;
                publishKey = "";
                publishToken = "";
                publishUrl = "";
                publishUpdatedAt = "";
                publishHash = "";
                publishError = "";
                subscribeUrl = "";
                subscribeUpdatedAt = "";
                sharedBy = "";
                shareClassName = "";
                shareError = "";
                persistShareConfig();
                saved = null;
                autoSyncPaused = false;
                needsLogin = true;
                credentialsRejected = false;
                credState = "none";
                credMsg = "尚未登录教务账号";
                authError = "";
                captchaImage = "";
                loginNonce++;
                status = "已退出登录，本机保存的账号密码与课表缓存已清除。";
                emitToast("info", "已退出登录并清除本地账号与课表缓存。");
                schoolLogoutPending = false;
                publish();
            });
        }

        @JavascriptInterface
        public void startShare(String json) {
            if (shareBusy) return;
            io.execute(() -> {
                if (saved == null) {
                    shareError = "当前还没有课表数据可共享，请先登录教务同步一次课表。";
                    publish();
                    return;
                }
                shareBusy = true;
                shareError = "";
                publish();
                try {
                    boolean nextHide = hideName;
                    JSONObject nextAppearance = shareAppearance;
                    try {
                        JSONObject o = new JSONObject(json);
                        if (o.has("hideName")) nextHide = o.optBoolean("hideName", true);
                        if (o.optJSONObject("appearance") != null) nextAppearance = o.optJSONObject("appearance");
                    } catch (Exception ignored) { }
                    String key = publishKey.isEmpty() ? ShareClient.createShareKey() : publishKey;
                    String token = publishToken.isEmpty() ? ShareClient.createShareToken() : publishToken;
                    JSONObject payload = ShareClient.buildPayload(saved, nextHide);
                    if (nextAppearance != null) payload.put("appearance", nextAppearance);
                    String digest = sharePayloadDigest(payload);
                    ShareClient.PublishResult r = ShareClient.publish(key, payload, token);
                    publishEnabled = true;
                    publishKey = r.key;
                    publishToken = token;
                    publishUrl = r.url;
                    publishUpdatedAt = r.updatedAt;
                    publishHash = digest;
                    publishError = "";
                    hideName = nextHide;
                    shareAppearance = nextAppearance;
                    persistShareConfig();
                    emitToast("ok", "公网共享课表已开启！复制链接发给同学即可免登录同步。");
                } catch (Exception e) {
                    shareError = e.getMessage() == null ? "开启公网共享失败，请检查公网连接。" : e.getMessage();
                    emitToast("error", shareError);
                } finally {
                    shareBusy = false;
                    publish();
                }
            });
        }

        @JavascriptInterface
        public void stopShare() {
            if (shareBusy) return;
            io.execute(() -> {
                shareBusy = true;
                shareError = "";
                publish();
                try {
                    ShareClient.delete(publishKey, publishToken);
                    publishEnabled = false;
                    publishKey = "";
                    publishToken = "";
                    publishUrl = "";
                    publishUpdatedAt = "";
                    publishHash = "";
                    publishError = "";
                    persistShareConfig();
                    emitToast("info", "已停止共享并清除公网共享数据。");
                } finally {
                    shareBusy = false;
                    publish();
                }
            });
        }

        @JavascriptInterface
        public void subscribeShare(String json) {
            if (shareBusy || schoolLogoutPending) return;
            final int generation = schoolAuthGeneration;
            io.execute(() -> {
                if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                String rawUrl = "";
                try { rawUrl = new JSONObject(json).optString("url", "").trim(); } catch (Exception ignored) { }
                shareBusy = true;
                shareError = "";
                publish();
                try {
                    ShareClient.FetchResult res = ShareClient.fetch(rawUrl);
                    if (generation != schoolAuthGeneration || schoolLogoutPending) return;
                    clearSchoolVerification();
                    persistTimetable(res.snapshot);
                    saved = res.snapshot;
                    ClassReminderReceiver.scheduleNext(MainActivity.this, saved, notifyEnabled);
                    shareMode = "shared";
                    subscribeUrl = res.url;
                    subscribeUpdatedAt = res.updatedAt;
                    sharedBy = res.sharedBy;
                    shareClassName = res.className;
                    persistShareConfig();
                    autoSyncPaused = false;
                    needsLogin = false;
                    status = "已订阅公网共享课表 · 每 1 小时自动检查更新（无需校园网）";
                    emitToast("ok", "已成功订阅「" + res.sharedBy + "」的课表，后续将通过公网自动同步！");
                } catch (Exception e) {
                    shareError = e.getMessage() == null ? "导入共享链接失败，请检查链接和公网连接。" : e.getMessage();
                    emitToast("error", shareError);
                } finally {
                    shareBusy = false;
                    publish();
                }
            });
        }

        @JavascriptInterface
        public void unsubscribeShare() {
            if (shareBusy || schoolLogoutPending) return;
            final int generation = schoolAuthGeneration;
            io.execute(() -> {
                if (generation != schoolAuthGeneration || schoolLogoutPending || !"shared".equals(shareMode)) return;
                clearSchoolVerification();
                shareMode = "account";
                subscribeUrl = "";
                subscribeUpdatedAt = "";
                sharedBy = "";
                shareClassName = "";
                shareError = "";
                persistShareConfig();
                saved = null;
                store.remove("timetable.bin");
                removePlainCache("timetable.cache.json");
                ScheduleWidgetProvider.refreshAll(MainActivity.this);
                if (!client.hasCredentials()) {
                    needsLogin = true;
                    credState = "none";
                    credMsg = "尚未登录教务账号";
                    status = "已退出共享订阅，可登录自己的教务账号或导入其他共享链接。";
                } else {
                    status = "已切回个人教务账号模式。";
                }
                emitToast("info", "已退出共享课表订阅。");
                publish();
                if (client.hasCredentials()) syncAsync();
            });
        }

        @JavascriptInterface
        public void updateNotify(String json) {
            try {
                JSONObject o = new JSONObject(json);
                if (o.has("enabled")) notifyEnabled = o.optBoolean("enabled", true);
                if (o.has("keepAlive")) keepAliveEnabled = o.optBoolean("keepAlive", true);
                if (o.has("dailyBriefing")) dailyBriefingEnabled = o.optBoolean("dailyBriefing", false);
                if (o.has("calendarSync")) {
                    boolean wantCal = o.optBoolean("calendarSync", false);
                    if (wantCal && !CalendarSync.hasPermission(MainActivity.this)) {
                        if (Build.VERSION.SDK_INT >= 23) {
                            mainHandler.post(() -> requestPermissions(new String[] {
                                    Manifest.permission.READ_CALENDAR,
                                    Manifest.permission.WRITE_CALENDAR
                            }, 1003));
                        }
                    } else {
                        calendarSyncEnabled = wantCal;
                        getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putBoolean("calendar_sync", calendarSyncEnabled).apply();
                        if (calendarSyncEnabled) {
                            syncCalendarAsync(true);
                        } else {
                            io.execute(() -> {
                                CalendarSync.SyncResult r = CalendarSync.clearSynced(MainActivity.this);
                                calendarSyncedCount = 0;
                                calendarSyncNote = r.message;
                                getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putInt("calendar_synced_count", 0).apply();
                                emitToast("info", r.message);
                                publish();
                            });
                        }
                    }
                }
                getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit()
                        .putBoolean("enabled", notifyEnabled)
                        .putBoolean("keep_alive", keepAliveEnabled)
                        .putBoolean("daily_briefing", dailyBriefingEnabled)
                        .apply();
                if (notifyEnabled || keepAliveEnabled) mainHandler.post(() -> requestNotificationPermissionIfNeeded());
                ClassReminderReceiver.scheduleNext(MainActivity.this, saved, notifyEnabled);
                ClassReminderReceiver.scheduleDailyBriefing(MainActivity.this, notifyEnabled && dailyBriefingEnabled);
                syncKeepAliveService();
                publish();
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void syncCalendarNow() {
            if (!CalendarSync.hasPermission(MainActivity.this)) {
                if (Build.VERSION.SDK_INT >= 23) {
                    mainHandler.post(() -> requestPermissions(new String[] {
                            Manifest.permission.READ_CALENDAR,
                            Manifest.permission.WRITE_CALENDAR
                    }, 1003));
                }
                return;
            }
            calendarSyncEnabled = true;
            getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit().putBoolean("calendar_sync", true).apply();
            syncCalendarAsync(true);
        }

        @JavascriptInterface
        public void clearCalendarNow() {
            calendarSyncEnabled = false;
            getSharedPreferences("gz_notify_prefs", MODE_PRIVATE).edit()
                    .putBoolean("calendar_sync", false)
                    .putInt("calendar_synced_count", 0)
                    .apply();
            io.execute(() -> {
                CalendarSync.SyncResult r = CalendarSync.clearSynced(MainActivity.this);
                calendarSyncedCount = 0;
                calendarSyncNote = r.message;
                emitToast(r.ok ? "info" : "error", r.message);
                publish();
            });
        }

        @JavascriptInterface
        public void testNotify() {
            mainHandler.post(() -> {
                requestNotificationPermissionIfNeeded();
                ClassReminderReceiver.sendTest(MainActivity.this, saved);
                emitToast("ok", "已发送系统测试通知，请查看手机通知栏。");
                publish();
            });
        }

        @JavascriptInterface
        public String qqGetState() {
            return QqNoticeListenerService.getState(MainActivity.this).toString();
        }

        @JavascriptInterface
        public String qqUpdateConfig(String json) {
            try {
                JSONObject cur = QqNoticeListenerService.getState(MainActivity.this);
                JSONObject o = (json != null && !json.trim().isEmpty()) ? new JSONObject(json) : new JSONObject();
                boolean en = o.has("enabled") ? o.optBoolean("enabled", false) : cur.optBoolean("enabled", false);
                String kw = o.has("keywords") ? o.optString("keywords", "") : cur.optString("keywords", "");
                JSONObject next = QqNoticeListenerService.updateConfig(MainActivity.this, en, kw);
                publish();
                return next.toString();
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"保存 QQ 通知配置失败\"}";
            }
        }

        @JavascriptInterface
        public String qqGetMessages(String json) {
            try {
                JSONObject o = (json != null && !json.trim().isEmpty()) ? new JSONObject(json) : new JSONObject();
                String query = o.optString("query", "");
                int limit = o.optInt("limit", 25);
                return QqNoticeListenerService.getMessages(MainActivity.this, query, limit).toString();
            } catch (Exception e) {
                return "{\"ok\":false,\"messages\":[],\"error\":\"读取 QQ 通知失败\"}";
            }
        }

        @JavascriptInterface
        public String qqClearMessages() {
            JSONObject next = QqNoticeListenerService.clearMessages(MainActivity.this);
            emitToast("info", "已清空本地归档的 QQ 群通知。");
            publish();
            return next.toString();
        }

        @JavascriptInterface
        public void openSystemSetting(String kind) {
            mainHandler.post(() -> {
                String k = kind == null ? "" : kind.trim();
                try {
                    if ("notifPerm".equals(k)) {
                        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1001);
                            return;
                        }
                        k = "notification";
                    }
                    Intent i;
                    if ("notifListener".equals(k)) {
                        i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                    } else if ("battery".equals(k) && Build.VERSION.SDK_INT >= 23) {
                        i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        i.setData(Uri.parse("package:" + getPackageName()));
                    } else if ("alarm".equals(k) && Build.VERSION.SDK_INT >= 31) {
                        i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                        i.setData(Uri.parse("package:" + getPackageName()));
                    } else if ("autostart".equals(k)) {
                        openOemAutostartSetting();
                        return;
                    } else if ("installApk".equals(k)) {
                        openUnknownAppSourcesSetting();
                        return;
                    } else if ("notification".equals(k) && Build.VERSION.SDK_INT >= 26) {
                        i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    } else {
                        i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        i.setData(Uri.parse("package:" + getPackageName()));
                    }
                    startActivity(i);
                } catch (Exception e) {
                    try {
                        Intent fb = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        fb.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(fb);
                    } catch (Exception ignored) { }
                }
            });
        }

        private void openOemAutostartSetting() {
            String[][] targets = new String[][] {
                    {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
                    {"com.miui.securitycenter", "com.miui.powercenter.PowerSettings"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                    {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
                    {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
                    {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
                    {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
                    {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
                    {"com.meizu.safe", "com.meizu.safe.security.SHOW_APPSEC"}
            };
            PackageManager pm = getPackageManager();
            for (String[] pair : targets) {
                try {
                    Intent candidate = new Intent();
                    candidate.setComponent(new ComponentName(pair[0], pair[1]));
                    candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (pm.resolveActivity(candidate, 0) != null) {
                        startActivity(candidate);
                        return;
                    }
                } catch (Exception ignored) { }
            }
            Intent fb = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            fb.setData(Uri.parse("package:" + getPackageName()));
            startActivity(fb);
        }

        @JavascriptInterface
        public void saveIcsFile(String filename, String content) {
            io.execute(() -> {
                String name = (filename == null || filename.trim().isEmpty()) ? "广职课表.ics" : filename.trim();
                if (!name.endsWith(".ics")) name = name + ".ics";
                byte[] data = (content == null ? "" : content).getBytes(StandardCharsets.UTF_8);
                try {
                    if (Build.VERSION.SDK_INT >= 29) {
                        android.content.ContentValues cv = new android.content.ContentValues();
                        cv.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name);
                        cv.put(android.provider.MediaStore.Downloads.MIME_TYPE, "text/calendar");
                        cv.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                        Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new IOException("无法创建下载文件");
                        try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                            if (os == null) throw new IOException("无法写入文件");
                            os.write(data);
                        }
                    } else {
                        File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                        if (dir == null) dir = getFilesDir();
                        if (!dir.exists()) dir.mkdirs();
                        File out = new File(dir, name);
                        try (FileOutputStream fos = new FileOutputStream(out)) {
                            fos.write(data);
                        }
                    }
                    emitToast("ok", "已导出日历文件至系统「下载」目录：" + name);
                } catch (Exception e) {
                    emitToast("error", "导出 .ics 失败：" + (e.getMessage() == null ? "存储不可用" : e.getMessage()));
                }
                publish();
            });
        }

        @JavascriptInterface
        public void savePngFile(String filename, String dataUrl) {
            io.execute(() -> {
                String name = (filename == null || filename.trim().isEmpty()) ? "广职课表.png" : filename.trim();
                if (!name.toLowerCase(Locale.ROOT).endsWith(".png")) name = name + ".png";
                try {
                    String raw = dataUrl == null ? "" : dataUrl.trim();
                    int comma = raw.indexOf(',');
                    String b64 = comma >= 0 ? raw.substring(comma + 1) : raw;
                    byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    if (bytes == null || bytes.length < 100) throw new IOException("图片数据无效");
                    if (Build.VERSION.SDK_INT >= 29) {
                        android.content.ContentValues cv = new android.content.ContentValues();
                        cv.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, name);
                        cv.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/png");
                        cv.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH, android.os.Environment.DIRECTORY_PICTURES + "/广职课表");
                        Uri uri = getContentResolver().insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new IOException("无法创建相册图片");
                        try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                            if (os == null) throw new IOException("无法写入图片");
                            os.write(bytes);
                        }
                    } else {
                        File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES);
                        if (dir == null) dir = getFilesDir();
                        if (!dir.exists()) dir.mkdirs();
                        File out = new File(dir, name);
                        try (FileOutputStream fos = new FileOutputStream(out)) {
                            fos.write(bytes);
                        }
                    }
                    emitToast("ok", "已保存高清课表图片至相册（Pictures/广职课表）：" + name);
                } catch (Exception e) {
                    emitToast("error", "保存图片失败：" + (e.getMessage() == null ? "存储不可用" : e.getMessage()));
                }
                publish();
            });
        }

        @JavascriptInterface
        public void checkUpdate() {
            checkUpdateAsync(true);
        }

        @JavascriptInterface
        public void installUpdate() {
            installUpdateAsync();
        }

        @JavascriptInterface
        public void ignoreUpdate(String version) {
            String v = version == null ? "" : version.trim().replaceFirst("^[vV]", "");
            if (!v.isEmpty()) {
                ignoredUpdateVersion = v;
                persistUpdateConfig();
                emitToast("info", "已忽略 v" + v + " 版本提醒，下次发布更高版本时再通知你。");
                publish();
            }
        }

        @JavascriptInterface
        public void openCampusHelp() {
            mainHandler.post(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("http://172.20.1.12/jwglxt/"))); }
                catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public void openUpdateUrl(String url) {
            String u = url == null ? "" : url.trim();
            boolean allowed = u.startsWith("https://class.violet27chen.com/")
                    || u.startsWith("https://cnb.cool/comfyui27/gz-class/")
                    || u.startsWith("https://github.com/violet27chen/gz-class/");
            if (!allowed && (u.startsWith("https://") || u.startsWith("http://"))) {
                try {
                    String host = Uri.parse(u).getHost();
                    if (host != null) {
                        String h = host.toLowerCase(Locale.ROOT);
                        allowed = h.equals("chaoxing.com") || h.endsWith(".chaoxing.com")
                                || h.equals("cldisk.com") || h.endsWith(".cldisk.com");
                    }
                } catch (Exception ignored) { }
            }
            if (!allowed) return;
            mainHandler.post(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Exception e) {
                    emitToast("error", "无法打开下载链接，请手动前往 GitHub Releases 下载。");
                    publish();
                }
            });
        }

        @JavascriptInterface
        public void copyText(String text) {
            final String val = text == null ? "" : text;
            mainHandler.post(() -> {
                try {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) {
                        cm.setPrimaryClip(android.content.ClipData.newPlainText("广职课表", val));
                    }
                } catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public void speakNav(String text, boolean flush) {
            final String val = text == null ? "" : text.trim();
            if (val.isEmpty()) return;
            mainHandler.post(() -> speakNavNow(val, flush));
        }

        @JavascriptInterface
        public void stopNavVoice() {
            mainHandler.post(() -> stopNavTts());
        }

        @JavascriptInterface
        public void setKeepScreenOn(boolean on) {
            mainHandler.post(() -> {
                try {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } catch (Exception ignored) { }
            });
        }

        @JavascriptInterface
        public void cxCall(String reqId, String action, String payloadJson) {
            final String rid = reqId == null ? "" : reqId;
            final String act = action == null ? "" : action;
            final String raw = payloadJson == null ? "{}" : payloadJson;
            new Thread(() -> {
                JSONObject res = new JSONObject();
                try {
                    ChaoxingClient cx = new ChaoxingClient(MainActivity.this, currentCxAccountKey());
                    JSONObject p = new JSONObject(raw.isEmpty() ? "{}" : raw);
                    if ("state".equals(act)) {
                        res.put("ok", true);
                        res.put("state", cx.publicState());
                    } else if ("login".equals(act)) {
                        res = cx.login(p.optString("phone", ""), p.optString("password", ""));
                        if (res.optBoolean("ok", false)) publish();
                    } else if ("logout".equals(act)) {
                        res = cx.logout();
                        publish();
                    } else if ("courses".equals(act)) {
                        res = cx.syncCourses();
                        if (res.optBoolean("ok", false)) publish();
                    } else if ("detail".equals(act)) {
                        res = cx.getCourseDetail(p.optString("courseId", ""), p.optString("classId", ""), p.optString("cpi", ""));
                    } else if ("materials".equals(act)) {
                        res = cx.getCourseMaterials(p.optString("courseId", ""), p.optString("classId", ""), p.optString("cpi", ""), p.optString("dataId", "0"), p.optString("enc", ""), p.optString("folderUrl", ""));
                    } else if ("taskDetail".equals(act)) {
                        res = cx.getTaskDetail(p.optString("kind", ""), p.optInt("activeType", 0), p.optString("rawId", ""), p.optString("url", ""), p.optString("courseId", ""), p.optString("classId", ""), p.optString("cpi", ""), p.optString("title", ""));
                    } else if ("readFile".equals(act)) {
                        res = cx.readFileText(p.optString("url", ""), p.optString("objectId", ""), p.optString("name", ""));
                    } else if ("downloadFile".equals(act)) {
                        res = cx.downloadFileBase64(p.optString("url", ""), p.optString("objectId", ""), p.optString("name", ""));
                    } else {
                        res.put("ok", false);
                        res.put("error", "未知学习通操作");
                    }
                } catch (Exception e) {
                    try {
                        res.put("ok", false);
                        res.put("error", e.getMessage() != null ? e.getMessage() : "学习通请求失败");
                    } catch (Exception ignored) { }
                }
                final String js = "window.__gzPushCxResult&&window.__gzPushCxResult("
                    + JSONObject.quote(rid) + "," + res.toString() + ");";
                mainHandler.post(() -> {
                    try {
                        if (webView != null) webView.evaluateJavascript(js, null);
                    } catch (Exception ignored) { }
                });
            }, "gz-cx-worker").start();
        }

        @JavascriptInterface
        public void clearToast() {
            toast = null;
            publish();
        }

        @JavascriptInterface
        public void setAppIcon(String presetId, String customDataUrl) {
            final String id = presetId == null ? "default" : presetId.trim().toLowerCase(Locale.ROOT);
            mainHandler.post(() -> {
                String targetAlias;
                if ("obsidian".equals(id)) targetAlias = ".IconObsidian";
                else if ("sakura".equals(id)) targetAlias = ".IconSakura";
                else if ("matcha".equals(id)) targetAlias = ".IconMatcha";
                else if ("sunset".equals(id)) targetAlias = ".IconSunset";
                else if ("cyber".equals(id)) targetAlias = ".IconCyber";
                else targetAlias = ".IconDefault";

                String[] allAliases = new String[] {
                    ".IconDefault", ".IconObsidian", ".IconSakura", ".IconMatcha", ".IconSunset", ".IconCyber"
                };
                try {
                    PackageManager pm = getPackageManager();
                    String pkg = getPackageName();
                    android.content.ComponentName targetComp = new android.content.ComponentName(pkg, pkg + targetAlias);
                    pm.setComponentEnabledSetting(
                        targetComp,
                        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                        PackageManager.DONT_KILL_APP
                    );
                    for (String a : allAliases) {
                        if (a.equals(targetAlias)) continue;
                        android.content.ComponentName other = new android.content.ComponentName(pkg, pkg + a);
                        pm.setComponentEnabledSetting(
                            other,
                            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                            PackageManager.DONT_KILL_APP
                        );
                    }
                    getSharedPreferences("gz_icon_prefs", MODE_PRIVATE).edit().putString("preset", id).apply();
                    emitToast("ok", "桌面图标已切换，系统桌面将在几秒内刷新。");
                } catch (Exception e) {
                    emitToast("error", "切换桌面图标失败：" + (e.getMessage() == null ? "系统不支持" : e.getMessage()));
                }
                publish();
            });
        }

        @JavascriptInterface
        public void pinCustomShortcut(String label, String dataUrl) {
            final String title = (label == null || label.trim().isEmpty()) ? "广职课表" : label.trim();
            final String raw = dataUrl == null ? "" : dataUrl.trim();
            mainHandler.post(() -> {
                if (Build.VERSION.SDK_INT < 26) {
                    emitToast("warn", "当前 Android 版本过低，暂不支持自定义图片桌面快捷方式。");
                    publish();
                    return;
                }
                try {
                    int comma = raw.indexOf(',');
                    String b64 = comma >= 0 ? raw.substring(comma + 1) : raw;
                    byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                    android.graphics.Bitmap src = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    if (src == null) throw new IOException("无法解码自定义图标图片");
                    int sz = 192;
                    android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(src, sz, sz, true);
                    android.graphics.Bitmap out = android.graphics.Bitmap.createBitmap(sz, sz, android.graphics.Bitmap.Config.ARGB_8888);
                    android.graphics.Canvas c = new android.graphics.Canvas(out);
                    android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
                    android.graphics.RectF rect = new android.graphics.RectF(0, 0, sz, sz);
                    android.graphics.Path clip = new android.graphics.Path();
                    clip.addRoundRect(rect, sz * 0.22f, sz * 0.22f, android.graphics.Path.Direction.CW);
                    c.clipPath(clip);
                    c.drawBitmap(scaled, 0, 0, paint);
                    if (scaled != src) scaled.recycle();
                    src.recycle();

                    android.content.pm.ShortcutManager sm = getSystemService(android.content.pm.ShortcutManager.class);
                    if (sm == null || !sm.isRequestPinShortcutSupported()) {
                        out.recycle();
                        emitToast("warn", "当前手机桌面不支持应用内创建快捷方式，请检查系统「桌面快捷方式」权限。");
                        publish();
                        return;
                    }
                    Intent launch = new Intent(MainActivity.this, MainActivity.class);
                    launch.setAction(Intent.ACTION_MAIN);
                    android.content.pm.ShortcutInfo info = new android.content.pm.ShortcutInfo.Builder(
                            MainActivity.this, "gz_custom_icon_" + (System.currentTimeMillis() % 100000L))
                        .setShortLabel(title)
                        .setLongLabel(title)
                        .setIcon(android.graphics.drawable.Icon.createWithBitmap(out))
                        .setIntent(launch)
                        .build();
                    boolean ok = sm.requestPinShortcut(info, null);
                    emitToast(ok ? "ok" : "warn", ok
                        ? "已发起添加到桌面，请在系统弹窗中确认（如未弹出请检查「桌面快捷方式」权限）。"
                        : "系统桌面暂未响应添加请求，请检查「桌面快捷方式」权限。");
                } catch (Exception e) {
                    emitToast("error", "创建自定义桌面图标失败：" + (e.getMessage() == null ? "图片无效" : e.getMessage()));
                }
                publish();
            });
        }
    }

    private String currentCxAccountKey() {
        String u = client != null ? client.getSavedUsername() : "";
        if (u != null && !u.trim().isEmpty()) return u.trim();
        try {
            if (saved != null && !saved.isNull("Student")) {
                String sid = saved.optJSONObject("Student").optString("Id", "");
                if (!sid.trim().isEmpty()) return sid.trim();
            }
        } catch (Exception ignored) { }
        return "local";
    }
}
