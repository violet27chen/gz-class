package com.guangzhi.schedule;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 前台常驻守护服务（低打扰静默状态栏常驻）：
 * 1. 让进程在按返回键或划掉后台后仍受系统前景优先级保护，避免国产 ROM 立刻杀后台导致小组件停更、通知监听断连；
 * 2. 实时在状态栏展示「正在上课 / 下节课倒计时 / 今日无课」，类似超级课程表/WakeUp 常驻栏；
 * 3. 每小时在后台静默检查个人课表调课（仅当本机已验证个人教务账号时执行），并触发分钟/跨课节小组件刷新。
 */
public final class ScheduleKeepAliveService extends Service {
    private static final String CHANNEL_STATUS = "gz_keep_alive_status_v1";
    private static final int NOTIF_ID = 3010;
    private static final String PREF_NAME = "gz_notify_prefs";
    private static final String KEY_KEEP_ALIVE = "keep_alive";
    static final String ACTION_REFRESH = "com.guangzhi.schedule.ACTION_KEEP_ALIVE_REFRESH";
    private static final long BG_SYNC_INTERVAL_MS = 60L * 60L * 1000L;

    private static volatile boolean running = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService bgIo = Executors.newSingleThreadExecutor();
    private BroadcastReceiver tickReceiver = null;
    private volatile long lastBgSyncMs = 0L;
    private volatile boolean bgSyncRunning = false;

    private final Runnable syncTicker = new Runnable() {
        @Override
        public void run() {
            if (!running || !isEnabled(ScheduleKeepAliveService.this)) return;
            maybeRunBackgroundSyncAsync();
            mainHandler.postDelayed(this, BG_SYNC_INTERVAL_MS);
        }
    };

    static boolean isEnabled(Context ctx) {
        if (ctx == null) return false;
        SharedPreferences prefs = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_KEEP_ALIVE, true);
    }

    static void syncState(Context ctx, boolean shouldRun) {
        if (ctx == null) return;
        if (shouldRun) startCompat(ctx, null);
        else stop(ctx);
    }

    static void startFromBackground(Context ctx) {
        if (ctx == null || !isEnabled(ctx)) return;
        startCompat(ctx, ACTION_REFRESH);
    }

    static void refreshIfRunning(Context ctx) {
        if (ctx == null || !running) return;
        startCompat(ctx, ACTION_REFRESH);
    }

    static void stop(Context ctx) {
        if (ctx == null) return;
        try {
            ctx.stopService(new Intent(ctx, ScheduleKeepAliveService.class));
        } catch (Throwable ignored) { }
    }

    private static void startCompat(Context ctx, String action) {
        try {
            Intent i = new Intent(ctx, ScheduleKeepAliveService.class);
            if (action != null) i.setAction(action);
            if (Build.VERSION.SDK_INT >= 26) {
                ctx.startForegroundService(i);
            } else {
                ctx.startService(i);
            }
        } catch (Throwable ignored) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        ensureChannel();
        startForegroundCompat(buildStatusNotification());
        registerTickReceiver();
        mainHandler.removeCallbacks(syncTicker);
        mainHandler.postDelayed(syncTicker, BG_SYNC_INTERVAL_MS);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!isEnabled(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startForegroundCompat(buildStatusNotification());
        ScheduleWidgetProvider.refreshAll(this);
        QqNoticeListenerService.ensureBound(this);
        maybeRunBackgroundSyncAsync();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        if (!isEnabled(this)) return;
        JSONObject snap = ClassReminderReceiver.loadCachedSnapshot(this);
        SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        boolean notifyEnabled = prefs.getBoolean("enabled", true);
        if (snap != null) {
            ClassReminderReceiver.scheduleNext(this, snap, notifyEnabled);
        }
        ScheduleWidgetProvider.refreshAll(this);
        ClassReminderReceiver.scheduleKeepAliveRestart(this);
    }

    @Override
    public void onDestroy() {
        running = false;
        mainHandler.removeCallbacks(syncTicker);
        if (tickReceiver != null) {
            try { unregisterReceiver(tickReceiver); } catch (Exception ignored) { }
            tickReceiver = null;
        }
        bgIo.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void registerTickReceiver() {
        if (tickReceiver != null) return;
        tickReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!running || !isEnabled(ScheduleKeepAliveService.this)) return;
                refreshStatusNotification();
                ScheduleWidgetProvider.refreshAll(ScheduleKeepAliveService.this);
                QqNoticeListenerService.ensureBound(ScheduleKeepAliveService.this);
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_TIME_TICK);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(Intent.ACTION_DATE_CHANGED);
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(tickReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(tickReceiver, filter);
            }
        } catch (Throwable ignored) { }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_STATUS, "后台常驻课表状态栏", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("在通知栏静默显示下节课，确保退出后桌面小组件、课前提醒与班群监听持续可用。");
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ch.enableVibration(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
    }

    private void startForegroundCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIF_ID, notification);
            }
        } catch (Throwable ignored) { }
    }

    private void refreshStatusNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildStatusNotification());
        } catch (Throwable ignored) { }
    }

    private Notification buildStatusNotification() {
        JSONObject snap = ClassReminderReceiver.loadCachedSnapshot(this);
        long now = System.currentTimeMillis();

        String title = "广职课表 · 后台守护运行中";
        String text = "点击打开课表";

        if (snap != null) {
            ClassReminderReceiver.Upcoming live = ClassReminderReceiver.findLiveNow(snap, now);
            List<ClassReminderReceiver.Upcoming> list = ClassReminderReceiver.findUpcomingList(snap, now, null, 2);
            ClassReminderReceiver.Upcoming next = list.isEmpty() ? null : list.get(0);

            if (live != null) {
                long remMin = Math.max(1L, (live.endMs - now + 59999L) / 60000L);
                title = "正在上课 · " + live.name;
                text = "剩 " + remMin + " 分钟下课 · " + live.start + (live.end.isEmpty() ? "" : "–" + live.end)
                        + (live.room.isEmpty() ? "" : " · " + live.room);
            } else if (next != null && "今天".equals(next.dayLabel)) {
                long waitMin = Math.max(1L, (next.startMs - now + 59999L) / 60000L);
                String waitText = waitMin >= 60L
                        ? ((waitMin / 60L) + " 小时 " + (waitMin % 60L) + " 分钟后上课")
                        : (waitMin + " 分钟后上课");
                title = "下节课 · " + next.name + "（" + next.start + "）";
                text = waitText + (next.room.isEmpty() ? "" : " · " + next.room);
            } else if (next != null) {
                title = "今日已结课 · 下节 " + next.dayLabel + " " + next.start;
                text = next.name + (next.room.isEmpty() ? "" : " · " + next.room);
            } else {
                title = "今日无课 · 广职课表守护中";
                text = "课前提醒、桌面小组件与班群监听运行正常";
            }
        }

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, NOTIF_ID, open, flags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_STATUS)
                : new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        b.setSmallIcon(R.drawable.ic_launcher)
         .setContentTitle(title)
         .setContentText(text)
         .setOngoing(true)
         .setOnlyAlertOnce(true)
         .setShowWhen(false)
         .setCategory(Notification.CATEGORY_SERVICE)
         .setVisibility(Notification.VISIBILITY_PUBLIC)
         .setContentIntent(pi);
        return b.build();
    }

    private void maybeRunBackgroundSyncAsync() {
        long now = System.currentTimeMillis();
        if (bgSyncRunning || (now - lastBgSyncMs) < BG_SYNC_INTERVAL_MS) return;
        bgSyncRunning = true;
        bgIo.execute(() -> {
            try {
                lastBgSyncMs = System.currentTimeMillis();
                SecureStore store = new SecureStore(this);
                String shareRaw = readPlainFile("share.config.json");
                if (shareRaw != null) {
                    try {
                        JSONObject so = new JSONObject(shareRaw);
                        if ("shared".equals(so.optString("mode", "account"))) return;
                    } catch (Exception ignored) { }
                }

                SchoolClient client = new SchoolClient(store);
                String verifiedAccount = store.readString(MainActivity.SCHOOL_AUTH_MARKER);
                if (!client.hasCredentials() || !client.getSavedUsername().equals(verifiedAccount)) {
                    return;
                }

                JSONObject prev = loadPrivateTimetable(store);
                JSONObject next;
                try {
                    next = client.fetchTimetable();
                } catch (SchoolClient.SignInRequiredException e) {
                    if (e.credentialsRejected) return;
                    SchoolClient.LoginResult lr = client.relogin();
                    if (!"ok".equals(lr.status)) return;
                    client.persistSession();
                    next = client.fetchTimetable();
                }

                if (prev != null && next.optString("Term").equals(prev.optString("Term"))) {
                    SchoolClient.mergeClock(next.optJSONObject("Clock"), prev.optJSONObject("Clock"));
                }
                ArrayList<SchoolChanges.Entry> changes = SchoolChanges.differences(prev, next);
                JSONObject recorded = SchoolChanges.record(prev, next, changes);
                next.put("SchoolChanges", recorded);

                String fullJson = next.toString();
                try { store.writeString("timetable.bin", fullJson); } catch (Exception ignored) { }
                if (next.has("SchoolChanges")) {
                    JSONObject widgetSnap = new JSONObject(fullJson);
                    widgetSnap.remove("SchoolChanges");
                    writePlainFile("timetable.cache.json", widgetSnap.toString());
                } else {
                    writePlainFile("timetable.cache.json", fullJson);
                }
                client.persistSession();

                SharedPreferences prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
                boolean notifyEnabled = prefs.getBoolean("enabled", true);
                ClassReminderReceiver.scheduleNext(this, next, notifyEnabled);
                ScheduleWidgetProvider.refreshAll(this);
                refreshStatusNotification();

                if (notifyEnabled && recorded.optBoolean("compared") && !changes.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    int limit = Math.min(3, changes.size());
                    for (int i = 0; i < limit; i++) {
                        if (i > 0) sb.append('\n');
                        sb.append(changes.get(i).line);
                    }
                    if (changes.size() > limit) {
                        sb.append("\n等共 ").append(changes.size()).append(" 处变动");
                    }
                    ClassReminderReceiver.sendChangeAlert(this, "教务课表有 " + changes.size() + " 处变动", sb.toString());
                }
            } catch (Exception ignored) {
            } finally {
                bgSyncRunning = false;
            }
        });
    }

    private JSONObject loadPrivateTimetable(SecureStore store) {
        try {
            String s = store.readString("timetable.bin");
            if (s != null && !s.isEmpty()) return new JSONObject(s);
        } catch (Exception ignored) { }
        return ClassReminderReceiver.loadCachedSnapshot(this);
    }

    private String readPlainFile(String name) {
        try {
            File f = new File(getFilesDir(), name);
            if (!f.exists()) return null;
            byte[] buf = new byte[(int) f.length()];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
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

    private void writePlainFile(String name, String content) {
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
}
