package com.guangzhi.schedule;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * 2x2 透明毛玻璃「下节课大字倒计时」桌面小组件（严格读取 timetable.cache.json 真实字段）
 */
public final class NextClassWidgetProvider extends AppWidgetProvider {

    private static final String[] DAY_NAMES = { "周一", "周二", "周三", "周四", "周五", "周六", "周日" };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            updateOne(context, appWidgetManager, id);
        }
    }

    public static void refreshAll(Context context) {
        if (context == null) return;
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, NextClassWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) return;
            for (int id : ids) updateOne(context, mgr, id);
        } catch (Exception ignored) { }
    }

    private static void updateOne(Context ctx, AppWidgetManager mgr, int widgetId) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_next_class);
        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        views.setOnClickPendingIntent(R.id.ncw_root, PendingIntent.getActivity(ctx, 3012, launch, piFlags));

        JSONObject snap = readCachedSnapshot(ctx);
        if (snap == null || snap.optJSONArray("Lessons") == null || snap.optJSONArray("Lessons").length() == 0) {
            views.setTextViewText(R.id.ncw_tag, "广职课表");
            views.setTextViewText(R.id.ncw_countdown, "未同步");
            views.setTextViewText(R.id.ncw_course, "点此打开软件同步课表");
            views.setTextViewText(R.id.ncw_meta, "");
            mgr.updateAppWidget(widgetId, views);
            return;
        }

        TimeZone tz = TimeZone.getTimeZone("GMT+8");
        long nowMs = System.currentTimeMillis();
        String monday = ClassReminderReceiver.resolveMonday(snap);
        Calendar monCal = monday.isEmpty() ? null : ClassReminderReceiver.parseDate(monday, tz);
        Map<Integer, String[]> bells = ClassReminderReceiver.buildBells(snap);
        JSONArray lessons = snap.optJSONArray("Lessons");

        Calendar base = Calendar.getInstance(tz);
        base.setTimeInMillis(nowMs);
        base.set(Calendar.HOUR_OF_DAY, 0);
        base.set(Calendar.MINUTE, 0);
        base.set(Calendar.SECOND, 0);
        base.set(Calendar.MILLISECOND, 0);

        String foundTag = "今日无课";
        String foundCd = "安心休息";
        String foundName = "未来 7 天暂无课程";
        String foundMeta = "";

        if (monCal != null) {
            boolean hit = false;
            for (int off = 0; off <= 7 && !hit; off++) {
                Calendar dayCal = (Calendar) base.clone();
                dayCal.add(Calendar.DAY_OF_YEAR, off);
                long diffDays = Math.round((dayCal.getTimeInMillis() - monCal.getTimeInMillis()) / 86400000.0);
                int week = (int) Math.floor(diffDays / 7.0) + 1;
                if (week < 1) continue;
                int dow = (dayCal.get(Calendar.DAY_OF_WEEK) + 5) % 7;
                String dayLbl = off == 0 ? "今天" : (off == 1 ? "明天" : DAY_NAMES[dow]);

                List<long[]> candidates = new ArrayList<>();
                List<String[]> metaList = new ArrayList<>();
                for (int i = 0; i < lessons.length(); i++) {
                    JSONObject l = lessons.optJSONObject(i);
                    if (l == null || ClassReminderReceiver.parseWeekday(l.optString("Day", "")) != dow) continue;
                    if (!ClassReminderReceiver.occursInWeek(l.optString("Weeks", ""), week)) continue;
                    List<Integer> ps = ClassReminderReceiver.parsePeriods(l.optString("Period", ""));
                    String start = "", end = "";
                    for (int p : ps) { if (bells.containsKey(p) && !bells.get(p)[0].isEmpty()) { start = bells.get(p)[0]; break; } }
                    for (int j = ps.size() - 1; j >= 0; j--) { int p = ps.get(j); if (bells.containsKey(p) && !bells.get(p)[1].isEmpty()) { end = bells.get(p)[1]; break; } }
                    if (start.isEmpty()) start = l.optString("Starts", "");
                    if (end.isEmpty()) end = l.optString("Ends", "");
                    if (!start.matches("\\d{2}:\\d{2}")) continue;
                    Calendar sCal = (Calendar) dayCal.clone();
                    sCal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(start.substring(0, 2)));
                    sCal.set(Calendar.MINUTE, Integer.parseInt(start.substring(3, 5)));
                    long sMs = sCal.getTimeInMillis();
                    long eMs = sMs + 90L * 60L * 1000L;
                    if (end.matches("\\d{2}:\\d{2}")) {
                        Calendar eCal = (Calendar) dayCal.clone();
                        eCal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(end.substring(0, 2)));
                        eCal.set(Calendar.MINUTE, Integer.parseInt(end.substring(3, 5)));
                        if (eCal.getTimeInMillis() > sMs) eMs = eCal.getTimeInMillis();
                    }
                    if (eMs <= nowMs) continue;
                    candidates.add(new long[] { sMs, eMs, candidates.size() });
                    metaList.add(new String[] { l.optString("Name", "课程"), l.optString("Room", "地点待定"), start, end });
                }
                Collections.sort(candidates, (a, b) -> Long.compare(a[0], b[0]));
                if (!candidates.isEmpty()) {
                    long[] top = candidates.get(0);
                    String[] info = metaList.get((int) top[2]);
                    if (nowMs >= top[0] && nowMs < top[1]) {
                        long remMin = Math.max(1L, (top[1] - nowMs + 59999L) / 60000L);
                        foundTag = "正在上课";
                        foundCd = "剩 " + remMin + " 分钟下课";
                    } else if (off == 0) {
                        long waitMin = Math.max(1L, (top[0] - nowMs + 59999L) / 60000L);
                        foundTag = "下节课 · 今天";
                        foundCd = waitMin >= 60 ? ((waitMin / 60) + "小时" + (waitMin % 60) + "分后") : (waitMin + " 分钟后");
                    } else {
                        foundTag = "下节课 · " + dayLbl;
                        foundCd = dayLbl + " " + info[2];
                    }
                    foundName = info[0];
                    foundMeta = info[2] + (info[3].isEmpty() ? "" : "–" + info[3]) + " · " + info[1];
                    hit = true;
                }
            }
        }

        views.setTextViewText(R.id.ncw_tag, foundTag);
        views.setTextViewText(R.id.ncw_countdown, foundCd);
        views.setTextViewText(R.id.ncw_course, foundName);
        views.setTextViewText(R.id.ncw_meta, foundMeta);
        mgr.updateAppWidget(widgetId, views);
    }

    private static JSONObject readCachedSnapshot(Context ctx) {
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
}
