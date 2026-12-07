package com.guangzhi.schedule;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class ClassReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL_ALERT = "gz_class_reminder_v2";
    private static final String CHANNEL_ISLAND = "gz_class_island_v1";

    private static final String ACTION_PRE_CLASS = "com.guangzhi.schedule.ACTION_PRE_CLASS";
    private static final String ACTION_CLASS_START = "com.guangzhi.schedule.ACTION_CLASS_START";
    private static final String ACTION_CLASS_END = "com.guangzhi.schedule.ACTION_CLASS_END";
    private static final String ACTION_DISMISS_ISLAND = "com.guangzhi.schedule.ACTION_DISMISS_ISLAND";

    private static final int ALARM_PRE_BASE = 2701;   // 2701..2705 (pre-arm next 5 classes)
    private static final int ALARM_MAX_SLOTS = 5;
    private static final int ALARM_START_CODE = 2710;
    private static final int ALARM_END_CODE = 2711;
    private static final int NOTIF_ALERT_ID = 3001;
    private static final int NOTIF_ISLAND_ID = 3002;
    private static final int NOTIF_TEST_ID = 9001;

    private static final long LEAD_MS = 30L * 60L * 1000L;
    private static final String PREF_NAME = "gz_notify_prefs";

    private static final String[][] DEFAULT_BELLS = new String[][] {
            {"1", "08:00", "08:40"}, {"2", "08:45", "09:25"},
            {"3", "09:45", "10:25"}, {"4", "10:30", "11:10"},
            {"5", "11:20", "12:00"}, {"6", "14:00", "14:40"},
            {"7", "14:45", "15:25"}, {"8", "15:45", "16:25"},
            {"9", "16:30", "17:10"}, {"10", "19:00", "19:40"},
            {"11", "19:45", "20:25"}, {"12", "20:35", "21:15"},
            {"13", "21:20", "22:00"}
    };

    static final class Upcoming {
        long startMs, endMs;
        String key, name, room, period, start, end, dayLabel;
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel alertCh = new NotificationChannel(
                    CHANNEL_ALERT, "上课提醒（课前30分钟）", NotificationManager.IMPORTANCE_HIGH);
            alertCh.setDescription("在每节课开始前 30 分钟准时弹出提醒，支持后台唤醒。");
            alertCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(alertCh);

            NotificationChannel islandCh = new NotificationChannel(
                    CHANNEL_ISLAND, "上课通知岛（实时倒计时）", NotificationManager.IMPORTANCE_HIGH);
            islandCh.setDescription("课前 30 分钟至下课期间在通知岛/状态栏/锁屏显示实时倒计时，下课自动消失。");
            islandCh.setSound(null, null);
            islandCh.enableVibration(false);
            islandCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(islandCh);
        }
    }

    static boolean isIgnoringBatteryOptimizations(Context ctx) {
        if (Build.VERSION.SDK_INT < 23) return true;
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    static boolean canScheduleExactAlarms(Context ctx) {
        if (Build.VERSION.SDK_INT < 31) return true;
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            return am != null && am.canScheduleExactAlarms();
        } catch (Exception e) {
            return false;
        }
    }

    static boolean canPostPromotedNotifications(Context ctx) {
        if (Build.VERSION.SDK_INT < 36) return false;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            Method m = NotificationManager.class.getMethod("canPostPromotedNotifications");
            Object r = m.invoke(nm);
            return r instanceof Boolean && ((Boolean) r);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Android 16/17+ 已开启系统原生「实时更新」上岛权限时，直接由系统状态栏原生渲染灵动岛，
     * 不再叠一层会被系统状态栏遮挡的第三方悬浮窗。
     */
    static boolean shouldUseOverlayFallback(Context ctx) {
        if (canPostPromotedNotifications(ctx)) return false;
        return DynamicIslandService.canDraw(ctx);
    }

    private static PendingIntent openAppIntent(Context ctx, int reqCode) {
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(ctx, reqCode, open, flags);
    }

    private static PendingIntent dismissIslandIntent(Context ctx) {
        Intent i = new Intent(ctx, ClassReminderReceiver.class);
        i.setAction(ACTION_DISMISS_ISLAND);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(ctx, 2799, i, flags);
    }

    static void cancelIsland(Context ctx) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ISLAND_ID);
        } catch (Exception ignored) { }
        DynamicIslandService.stop(ctx);
    }

    static void showNotification(Context ctx, int id, String title, String body) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, CHANNEL_ALERT)
                : new Notification.Builder(ctx).setPriority(Notification.PRIORITY_HIGH);
        b.setSmallIcon(R.drawable.ic_launcher)
         .setContentTitle(title)
         .setContentText(body)
         .setStyle(new Notification.BigTextStyle().bigText(body))
         .setCategory(Notification.CATEGORY_ALARM)
         .setVisibility(Notification.VISIBILITY_PUBLIC)
         .setAutoCancel(true)
         .setContentIntent(openAppIntent(ctx, id));
        nm.notify(id, b.build());
    }

    // 通知岛 / Android 16 Live Updates 实时胶囊 + 锁屏实时倒计时（零自绘 RemoteViews，符合系统上岛规范）
    static void showLiveIsland(Context ctx, String name, String room, String period, String start, String end, long targetMs, boolean inClass) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        String cleanName = (name == null || name.isEmpty()) ? "课程" : name;
        String cleanRoom = (room == null || room.isEmpty()) ? "地点待定" : room;
        String timeRange = (start == null ? "" : start) + (end != null && !end.isEmpty() ? "–" + end : "");

        String title = inClass ? ("正在上课 · " + cleanName) : ("即将上课 · " + cleanName);
        String body = cleanRoom + (timeRange.isEmpty() ? "" : " · " + timeRange)
                + (period != null && !period.isEmpty() ? "（" + period + "）" : "");
        String chip = buildShortChip(cleanRoom, start, inClass);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, CHANNEL_ISLAND)
                : new Notification.Builder(ctx).setPriority(Notification.PRIORITY_HIGH);

        b.setSmallIcon(R.drawable.ic_launcher)
         .setContentTitle(title)
         .setContentText(body)
         .setStyle(new Notification.BigTextStyle().bigText(body))
         .setSubText(inClass ? "下课倒计时" : "上课倒计时")
         .setOngoing(true)
         .setOnlyAlertOnce(true)
         .setCategory(Notification.CATEGORY_EVENT)
         .setVisibility(Notification.VISIBILITY_PUBLIC)
         .setShowWhen(true)
         .setWhen(targetMs)
         .setUsesChronometer(true)
         .setContentIntent(openAppIntent(ctx, NOTIF_ISLAND_ID));

        if (Build.VERSION.SDK_INT >= 24) {
            b.setChronometerCountDown(true);
        }

        // 1-tap 关闭卡片按钮
        Notification.Action closeAct = new Notification.Action.Builder(
                0, "关闭", dismissIslandIntent(ctx)).build();
        b.addAction(closeAct);

        // Android 16+ 原生 Live Updates 上岛提升 API（通过反射安全调用，低版本自动降级为实时倒计时锁屏常驻卡）
        Bundle extras = new Bundle();
        extras.putBoolean("android.requestPromotedOngoing", true);
        b.addExtras(extras);
        if (Build.VERSION.SDK_INT >= 36) {
            try {
                Method req = Notification.Builder.class.getMethod("setRequestPromotedOngoing", boolean.class);
                req.invoke(b, true);
            } catch (Exception ignored) { }
            try {
                Method chipM = Notification.Builder.class.getMethod("setShortCriticalText", String.class);
                chipM.invoke(b, chip);
            } catch (Exception ignored) { }
        }

        nm.notify(NOTIF_ISLAND_ID, b.build());
    }

    private static String buildShortChip(String room, String start, boolean inClass) {
        if (inClass) return "上课中";
        if (room != null && !room.isEmpty() && !room.equals("地点待定")) {
            String compact = room.replaceAll("\\s+", "");
            if (compact.length() <= 7) return compact;
            return compact.substring(0, 7);
        }
        return (start != null && !start.isEmpty()) ? (start + "课") : "即将上课";
    }

    static void sendChangeAlert(Context ctx, String title, String body) {
        showNotification(ctx, 2046, title, body);
    }

    static void sendTest(Context ctx, JSONObject snapshot, boolean liveIslandEnabled) {
        long now = System.currentTimeMillis();
        List<Upcoming> list = findUpcomingList(snapshot, now, null, 1);
        Upcoming next = list.isEmpty() ? null : list.get(0);
        String title = next != null ? ("测试提醒 · 下节课（" + next.dayLabel + " " + next.start + "）") : "广职课表 · 通知测试";
        String body = next != null
                ? (next.name + "\n时间：" + next.start + (next.end.isEmpty() ? "" : "–" + next.end) + "\n地点：" + (next.room.isEmpty() ? "地点待定" : next.room))
                : "系统通知正常。正式提醒在课前 30 分钟由系统闹钟唤醒。";
        showNotification(ctx, NOTIF_TEST_ID, title, body);
        if (liveIslandEnabled) {
            String n = next != null ? next.name : "大学英语1（测试）";
            String r = next != null && !next.room.isEmpty() ? next.room : "实训2-412";
            String p = next != null ? next.period : "8-9节";
            String s = next != null ? next.start : "15:45";
            String e = next != null ? next.end : "17:10";
            long fakeStart = now + 15L * 60L * 1000L;
            long fakeEnd = fakeStart + 90L * 60L * 1000L;
            showLiveIsland(ctx, n, r, p, s, e, fakeStart, false);
            if (shouldUseOverlayFallback(ctx)) {
                DynamicIslandService.show(ctx, n, r, p, s, e, fakeStart, fakeEnd, true);
            } else if (canPostPromotedNotifications(ctx)) {
                DynamicIslandService.stop(ctx);
            }
        }
    }

    static void cancelScheduled(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        for (int i = 0; i < ALARM_MAX_SLOTS; i++) {
            cancelCode(ctx, am, ALARM_PRE_BASE + i, ACTION_PRE_CLASS);
        }
        cancelCode(ctx, am, ALARM_START_CODE, ACTION_CLASS_START);
        cancelCode(ctx, am, ALARM_END_CODE, ACTION_CLASS_END);
    }

    private static void cancelCode(Context ctx, AlarmManager am, int code, String action) {
        Intent i = new Intent(ctx, ClassReminderReceiver.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, code, i, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    static String describeNextAlarm(Context ctx, JSONObject snapshot, boolean enabled) {
        if (!enabled || snapshot == null) return "未开启";
        long now = System.currentTimeMillis();
        List<Upcoming> list = findUpcomingList(snapshot, now, null, 1);
        if (list.isEmpty()) return "未来两周暂无课程";
        Upcoming u = list.get(0);
        long trigger = u.startMs - LEAD_MS;
        SimpleDateFormat hm = new SimpleDateFormat("HH:mm", Locale.US);
        hm.setTimeZone(TimeZone.getTimeZone("GMT+8"));
        String triggerStr = hm.format(new java.util.Date(Math.max(now, trigger)));
        if (now >= trigger && now < u.startMs) {
            return "课前窗口中 · " + u.name + "（" + u.start + "）";
        }
        return u.dayLabel + " " + triggerStr + " 唤醒 · " + u.name;
    }

    static void scheduleNext(Context ctx, JSONObject snapshot, boolean enabled) {
        cancelScheduled(ctx);
        if (!enabled || snapshot == null) {
            cancelIsland(ctx);
            return;
        }
        SharedPreferences prefs = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        boolean liveIsland = prefs.getBoolean("live_island", true);
        String lastKey = prefs.getString("last_notified_key", "");
        long now = System.currentTimeMillis();

        // 1. 检查当前是否正在上课，若是且开启了灵动岛则维持上课倒计时并设下课自动关闭闹钟
        Upcoming currentLive = findLiveNow(snapshot, now);
        if (currentLive != null) {
            if (liveIsland) {
                showLiveIsland(ctx, currentLive.name, currentLive.room, currentLive.period,
                        currentLive.start, currentLive.end, currentLive.endMs, true);
                if (shouldUseOverlayFallback(ctx)) {
                    DynamicIslandService.show(ctx, currentLive.name, currentLive.room, currentLive.period,
                            currentLive.start, currentLive.end, currentLive.startMs, currentLive.endMs, false);
                } else if (canPostPromotedNotifications(ctx)) {
                    DynamicIslandService.stop(ctx);
                }
                armLifecycleAlarm(ctx, ACTION_CLASS_END, ALARM_END_CODE, currentLive.endMs, currentLive);
            }
        }

        // 2. 查未来 5 节待上课程，批量预设系统闹钟（彻底杜绝退出/杀后台漏提醒）
        List<Upcoming> list = findUpcomingList(snapshot, now, null, ALARM_MAX_SLOTS);
        if (list.isEmpty()) return;

        int slot = 0;
        for (Upcoming u : list) {
            long triggerAt = u.startMs - LEAD_MS;
            if (triggerAt <= now && now < u.startMs) {
                // 已处于课前 30 分钟窗口内
                if (!u.key.equals(lastKey)) {
                    prefs.edit().putString("last_notified_key", u.key).apply();
                    lastKey = u.key;
                    long minsLeft = Math.max(1L, (u.startMs - now + 59999L) / 60000L);
                    String body = u.name + "\n时间：" + u.start + (u.end.isEmpty() ? "" : "–" + u.end)
                            + (u.period.isEmpty() ? "" : "（" + u.period + "）")
                            + "\n地点：" + (u.room.isEmpty() ? "地点待定" : u.room);
                    showNotification(ctx, NOTIF_ALERT_ID, "即将上课 · 还有 " + minsLeft + " 分钟", body);
                }
                if (liveIsland && currentLive == null) {
                    showLiveIsland(ctx, u.name, u.room, u.period, u.start, u.end, u.startMs, false);
                    if (shouldUseOverlayFallback(ctx)) {
                        DynamicIslandService.show(ctx, u.name, u.room, u.period, u.start, u.end, u.startMs, u.endMs, false);
                    } else if (canPostPromotedNotifications(ctx)) {
                        DynamicIslandService.stop(ctx);
                    }
                    armLifecycleAlarm(ctx, ACTION_CLASS_START, ALARM_START_CODE, u.startMs, u);
                    armLifecycleAlarm(ctx, ACTION_CLASS_END, ALARM_END_CODE, u.endMs, u);
                }
                continue;
            }
            if (triggerAt > now && slot < ALARM_MAX_SLOTS) {
                // 最近一节课用系统级 AlarmClock 闹钟（抗杀后台/抗休眠最强），其余 4 节用精确闹钟兜底
                armPreClassAlarm(ctx, u, ALARM_PRE_BASE + slot, slot == 0);
                slot++;
            }
        }
    }

    private static void armPreClassAlarm(Context ctx, Upcoming u, int reqCode, boolean useAlarmClock) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long triggerAt = u.startMs - LEAD_MS;
        Intent i = buildClassIntent(ctx, ACTION_PRE_CLASS, u);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, reqCode, i, flags);
        scheduleAt(ctx, am, triggerAt, pi, useAlarmClock);
    }

    private static void armLifecycleAlarm(Context ctx, String action, int reqCode, long triggerAt, Upcoming u) {
        if (triggerAt <= System.currentTimeMillis()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = buildClassIntent(ctx, action, u);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, reqCode, i, flags);
        scheduleAt(ctx, am, triggerAt, pi, false);
    }

    private static Intent buildClassIntent(Context ctx, String action, Upcoming u) {
        Intent i = new Intent(ctx, ClassReminderReceiver.class);
        i.setAction(action);
        i.putExtra("key", u.key);
        i.putExtra("name", u.name);
        i.putExtra("room", u.room);
        i.putExtra("period", u.period);
        i.putExtra("start", u.start);
        i.putExtra("end", u.end);
        i.putExtra("startMs", u.startMs);
        i.putExtra("endMs", u.endMs);
        return i;
    }

    private static void scheduleAt(Context ctx, AlarmManager am, long triggerAt, PendingIntent pi, boolean useAlarmClock) {
        boolean exactAllowed = canScheduleExactAlarms(ctx);
        try {
            if (useAlarmClock && exactAllowed) {
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAt, openAppIntent(ctx, 2700));
                am.setAlarmClock(info, pi);
                return;
            }
            if (exactAllowed && Build.VERSION.SDK_INT >= 23) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                return;
            }
        } catch (SecurityException ignored) { }
        if (Build.VERSION.SDK_INT >= 23) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        }
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction() == null ? "" : intent.getAction();

        if (ACTION_DISMISS_ISLAND.equals(action)) {
            cancelIsland(ctx);
            return;
        }

        PowerManager.WakeLock wl = null;
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gzschedule:reminder");
                wl.acquire(15000L);
            }
        } catch (Exception ignored) { }

        try {
            ScheduleWidgetProvider.refreshAll(ctx);
            SharedPreferences prefs = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            boolean enabled = prefs.getBoolean("enabled", true);
            boolean liveIsland = prefs.getBoolean("live_island", true);

            if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                    || Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action)
                    || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                    || Intent.ACTION_TIME_CHANGED.equals(action)
                    || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                    || "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED".equals(action)) {
                JSONObject snap = loadCachedSnapshot(ctx);
                if (snap != null) scheduleNext(ctx, snap, enabled);
                return;
            }

            if (!enabled) {
                cancelIsland(ctx);
                return;
            }

            String key = intent.getStringExtra("key");
            String name = intent.getStringExtra("name");
            String room = intent.getStringExtra("room");
            String period = intent.getStringExtra("period");
            String start = intent.getStringExtra("start");
            String end = intent.getStringExtra("end");
            long startMs = intent.getLongExtra("startMs", 0L);
            long endMs = intent.getLongExtra("endMs", 0L);

            if (ACTION_CLASS_END.equals(action)) {
                cancelIsland(ctx);
                JSONObject snap = loadCachedSnapshot(ctx);
                if (snap != null) scheduleNext(ctx, snap, true);
                return;
            }

            if (ACTION_CLASS_START.equals(action)) {
                if (liveIsland && endMs > System.currentTimeMillis()) {
                    showLiveIsland(ctx, name, room, period, start, end, endMs, true);
                    if (shouldUseOverlayFallback(ctx)) {
                        DynamicIslandService.show(ctx, name, room, period, start, end, startMs, endMs, false);
                    } else if (canPostPromotedNotifications(ctx)) {
                        DynamicIslandService.stop(ctx);
                    }
                }
                return;
            }

            // Default: ACTION_PRE_CLASS（课前 30 分钟唤醒）
            if (key != null && !key.equals(prefs.getString("last_notified_key", ""))) {
                prefs.edit().putString("last_notified_key", key).apply();
                long minsLeft = startMs > System.currentTimeMillis()
                        ? Math.max(1L, (startMs - System.currentTimeMillis() + 59999L) / 60000L)
                        : 30L;
                String body = (name == null ? "课程" : name)
                        + "\n时间：" + (start == null ? "" : start) + (end != null && !end.isEmpty() ? "–" + end : "")
                        + (period != null && !period.isEmpty() ? "（" + period + "）" : "")
                        + "\n地点：" + (room == null || room.isEmpty() ? "地点待定" : room);
                showNotification(ctx, NOTIF_ALERT_ID, "即将上课 · 还有 " + minsLeft + " 分钟", body);
            }
            if (liveIsland && startMs > System.currentTimeMillis()) {
                showLiveIsland(ctx, name, room, period, start, end, startMs, false);
                long resolvedEnd = endMs > startMs ? endMs : (startMs + 90L * 60L * 1000L);
                if (shouldUseOverlayFallback(ctx)) {
                    DynamicIslandService.show(ctx, name, room, period, start, end, startMs, resolvedEnd, false);
                } else if (canPostPromotedNotifications(ctx)) {
                    DynamicIslandService.stop(ctx);
                }
                Upcoming u = new Upcoming();
                u.key = key == null ? "" : key;
                u.name = name == null ? "" : name;
                u.room = room == null ? "" : room;
                u.period = period == null ? "" : period;
                u.start = start == null ? "" : start;
                u.end = end == null ? "" : end;
                u.startMs = startMs;
                u.endMs = resolvedEnd;
                armLifecycleAlarm(ctx, ACTION_CLASS_START, ALARM_START_CODE, u.startMs, u);
                armLifecycleAlarm(ctx, ACTION_CLASS_END, ALARM_END_CODE, u.endMs, u);
            }

            JSONObject snap = loadCachedSnapshot(ctx);
            if (snap != null) scheduleNext(ctx, snap, true);
        } finally {
            try { if (wl != null && wl.isHeld()) wl.release(); } catch (Exception ignored) { }
        }
    }

    private static JSONObject loadCachedSnapshot(Context ctx) {
        try {
            File f = new File(ctx.getFilesDir(), "timetable.cache.json");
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
            return new JSONObject(new String(buf, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }

    static Map<Integer, String[]> buildBells(JSONObject snapshot) {
        Map<Integer, String[]> bells = new HashMap<>();
        JSONObject clock = snapshot.optJSONObject("Clock");
        JSONObject bObj = clock != null ? clock.optJSONObject("Bells") : null;
        if (bObj != null && bObj.length() > 0) {
            for (int p = 1; p <= 20; p++) {
                JSONObject row = bObj.optJSONObject(String.valueOf(p));
                if (row != null) bells.put(p, new String[] { row.optString("Start", ""), row.optString("End", "") });
            }
        } else {
            for (String[] def : DEFAULT_BELLS) bells.put(Integer.parseInt(def[0]), new String[] { def[1], def[2] });
        }
        return bells;
    }

    static String resolveMonday(JSONObject snapshot) {
        String term = snapshot.optString("Term", "").trim();
        JSONObject clock = snapshot.optJSONObject("Clock");
        String monday = (clock != null && !clock.isNull("Monday")) ? clock.optString("Monday", "") : "";
        if (monday.isEmpty() && term.matches("^2026\\s*[-–—]\\s*2027(?:\\s*学年)?\\s*·\\s*(?:1|第一学期|第1学期)$")) {
            monday = "2026-08-31";
        }
        return monday;
    }

    private static Upcoming findLiveNow(JSONObject snapshot, long nowMs) {
        if (snapshot == null) return null;
        JSONArray lessons = snapshot.optJSONArray("Lessons");
        if (lessons == null || lessons.length() == 0) return null;
        String monday = resolveMonday(snapshot);
        if (monday.isEmpty()) return null;

        TimeZone tz = TimeZone.getTimeZone("GMT+8");
        Calendar monCal = parseDate(monday, tz);
        if (monCal == null) return null;
        Map<Integer, String[]> bells = buildBells(snapshot);

        Calendar dayCal = Calendar.getInstance(tz);
        dayCal.setTimeInMillis(nowMs);
        dayCal.set(Calendar.HOUR_OF_DAY, 0);
        dayCal.set(Calendar.MINUTE, 0);
        dayCal.set(Calendar.SECOND, 0);
        dayCal.set(Calendar.MILLISECOND, 0);

        long diffDays = Math.round((dayCal.getTimeInMillis() - monCal.getTimeInMillis()) / 86400000.0);
        int week = (int) Math.floor(diffDays / 7.0) + 1;
        if (week < 1) return null;
        int dow = (dayCal.get(Calendar.DAY_OF_WEEK) + 5) % 7;
        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        df.setTimeZone(tz);
        String dateStr = df.format(dayCal.getTime());

        for (int i = 0; i < lessons.length(); i++) {
            JSONObject l = lessons.optJSONObject(i);
            if (l == null || parseWeekday(l.optString("Day", "")) != dow) continue;
            if (!occursInWeek(l.optString("Weeks", ""), week)) continue;
            Upcoming u = buildUpcoming(l, bells, dayCal, dateStr, "今天");
            if (u != null && nowMs >= u.startMs && nowMs < u.endMs) return u;
        }
        return null;
    }

    private static List<Upcoming> findUpcomingList(JSONObject snapshot, long nowMs, String skipKey, int limit) {
        List<Upcoming> out = new ArrayList<>();
        if (snapshot == null) return out;
        JSONArray lessons = snapshot.optJSONArray("Lessons");
        if (lessons == null || lessons.length() == 0) return out;
        String monday = resolveMonday(snapshot);
        if (monday.isEmpty()) return out;

        Map<Integer, String[]> bells = buildBells(snapshot);
        TimeZone tz = TimeZone.getTimeZone("GMT+8");
        Calendar monCal = parseDate(monday, tz);
        if (monCal == null) return out;

        Calendar base = Calendar.getInstance(tz);
        base.setTimeInMillis(nowMs);
        base.set(Calendar.HOUR_OF_DAY, 0);
        base.set(Calendar.MINUTE, 0);
        base.set(Calendar.SECOND, 0);
        base.set(Calendar.MILLISECOND, 0);

        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        df.setTimeZone(tz);
        String dayNames = "一二三四五六日";

        for (int offset = 0; offset <= 14 && out.size() < limit; offset++) {
            Calendar dayCal = (Calendar) base.clone();
            dayCal.add(Calendar.DAY_OF_YEAR, offset);
            long diffDays = Math.round((dayCal.getTimeInMillis() - monCal.getTimeInMillis()) / 86400000.0);
            int week = (int) Math.floor(diffDays / 7.0) + 1;
            if (week < 1) continue;
            int dow = (dayCal.get(Calendar.DAY_OF_WEEK) + 5) % 7;
            String dateStr = df.format(dayCal.getTime());
            String dayLabel = offset == 0 ? "今天" : (offset == 1 ? "明天" : "周" + dayNames.charAt(dow));

            List<Upcoming> hits = new ArrayList<>();
            for (int i = 0; i < lessons.length(); i++) {
                JSONObject l = lessons.optJSONObject(i);
                if (l == null || parseWeekday(l.optString("Day", "")) != dow) continue;
                if (!occursInWeek(l.optString("Weeks", ""), week)) continue;
                Upcoming u = buildUpcoming(l, bells, dayCal, dateStr, dayLabel);
                if (u == null || u.startMs <= nowMs) continue;
                if (skipKey != null && u.key.equals(skipKey)) continue;
                hits.add(u);
            }
            Collections.sort(hits, (a, b) -> Long.compare(a.startMs, b.startMs));
            for (Upcoming h : hits) {
                out.add(h);
                if (out.size() >= limit) break;
            }
        }
        return out;
    }

    private static Upcoming buildUpcoming(JSONObject l, Map<Integer, String[]> bells, Calendar dayCal, String dateStr, String dayLabel) {
        List<Integer> ps = parsePeriods(l.optString("Period", ""));
        String start = "", end = "";
        for (int p : ps) { if (bells.containsKey(p) && !bells.get(p)[0].isEmpty()) { start = bells.get(p)[0]; break; } }
        for (int j = ps.size() - 1; j >= 0; j--) { int p = ps.get(j); if (bells.containsKey(p) && !bells.get(p)[1].isEmpty()) { end = bells.get(p)[1]; break; } }
        if (start.isEmpty()) start = l.optString("Starts", "");
        if (end.isEmpty()) end = l.optString("Ends", "");
        if (!start.matches("\\d{2}:\\d{2}")) return null;

        Calendar startCal = (Calendar) dayCal.clone();
        startCal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(start.substring(0, 2)));
        startCal.set(Calendar.MINUTE, Integer.parseInt(start.substring(3, 5)));
        long startMs = startCal.getTimeInMillis();

        long endMs;
        if (end.matches("\\d{2}:\\d{2}")) {
            Calendar endCal = (Calendar) dayCal.clone();
            endCal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(end.substring(0, 2)));
            endCal.set(Calendar.MINUTE, Integer.parseInt(end.substring(3, 5)));
            endMs = endCal.getTimeInMillis();
            if (endMs <= startMs) endMs = startMs + 90L * 60L * 1000L;
        } else {
            endMs = startMs + 90L * 60L * 1000L;
        }

        String name = l.optString("Name", "");
        String room = l.optString("Room", "");
        Upcoming u = new Upcoming();
        u.startMs = startMs;
        u.endMs = endMs;
        u.key = dateStr + "|" + start + "|" + name + "|" + room;
        u.name = name;
        u.room = room;
        u.period = l.optString("Period", "");
        u.start = start;
        u.end = end;
        u.dayLabel = dayLabel;
        return u;
    }

    static Calendar parseDate(String yyyyMmDd, TimeZone tz) {
        try {
            String[] p = yyyyMmDd.split("-");
            Calendar c = Calendar.getInstance(tz);
            c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 0, 0, 0);
            c.set(Calendar.MILLISECOND, 0);
            return c;
        } catch (Exception e) { return null; }
    }

    static int parseWeekday(String day) {
        String d = day == null ? "" : day.trim().replaceFirst("^(星期|礼拜|周)", "").replace("天", "日");
        if (d.matches("[1-7]")) return Integer.parseInt(d) - 1;
        return d.length() == 1 ? "一二三四五六日".indexOf(d) : -1;
    }

    static boolean occursInWeek(String rule, int week) {
        if (rule == null || week < 1) return false;
        for (String part : rule.replaceAll("\\s", "").split("[,，、;；]")) {
            if ("每周".equals(part) || "全周".equals(part)) return true;
            Matcher m = Pattern.compile("^第?(\\d+)(?:[-~～—–至](\\d+))?周?(?:[（(]?([单双])周?[）)]?)?$").matcher(part);
            if (!m.matches()) continue;
            int a = Integer.parseInt(m.group(1));
            int b = m.group(2) != null ? Integer.parseInt(m.group(2)) : a;
            String parity = m.group(3);
            if (week >= a && week <= b && (parity == null || ("单".equals(parity) == (week % 2 == 1)))) return true;
        }
        return false;
    }

    static List<Integer> parsePeriods(String text) {
        List<Integer> res = new ArrayList<>();
        if (text == null) return res;
        String clean = text.replaceFirst("[（(]\\s*\\d{1,2}[:：].*$", "").replaceAll("[第节\\s]", "");
        for (String part : clean.split("[,，、]")) {
            Matcher m = Pattern.compile("^(\\d+)(?:[-~～—–至](\\d+))?$").matcher(part);
            if (!m.matches()) continue;
            int a = Integer.parseInt(m.group(1));
            int b = m.group(2) != null ? Integer.parseInt(m.group(2)) : a;
            if (a < 1 || b > 40) continue;
            for (int p = a; p <= b; p++) res.add(p);
        }
        return res;
    }
}
