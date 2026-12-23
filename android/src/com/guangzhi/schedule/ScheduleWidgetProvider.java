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
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

public final class ScheduleWidgetProvider extends AppWidgetProvider {

    private static final String[] DAY_NAMES = { "周一", "周二", "周三", "周四", "周五", "周六", "周日" };
    private static final String[][] DEFAULT_BELLS = {
            null,
            { "08:00", "08:40" }, { "08:45", "09:25" },
            { "09:45", "10:25" }, { "10:30", "11:10" }, { "11:20", "12:00" },
            { "14:00", "14:40" }, { "14:45", "15:25" },
            { "15:45", "16:25" }, { "16:30", "17:10" },
            { "19:00", "19:40" }, { "19:45", "20:25" },
            { "20:35", "21:15" }, { "21:20", "22:00" }
    };

    private static final class TodayItem {
        String start;
        String end;
        String name;
        String room;
    }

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
            ComponentName cn = new ComponentName(context, ScheduleWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) return;
            for (int id : ids) {
                updateOne(context, mgr, id);
            }
        } catch (Exception ignored) { }
        NextClassWidgetProvider.refreshAll(context);
    }

    private static void updateOne(Context ctx, AppWidgetManager mgr, int widgetId) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_schedule);

        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, 3001, launch, piFlags);
        views.setOnClickPendingIntent(R.id.widget_root, pi);

        JSONObject snap = readCachedSnapshot(ctx);
        if (snap == null || snap.optJSONArray("Lessons") == null || snap.optJSONArray("Lessons").length() == 0) {
            views.setTextViewText(R.id.widget_title, "广职课表");
            views.setTextViewText(R.id.widget_badge, "未同步");
            views.setTextViewText(R.id.widget_next, "点此打开软件登录或导入共享课表");
            views.setTextViewText(R.id.widget_lines, "同步后桌面将自动展示今日全部课程与下节课提醒");
            mgr.updateAppWidget(widgetId, views);
            return;
        }

        TimeZone tz = TimeZone.getTimeZone("GMT+8");
        long nowMs = System.currentTimeMillis();
        Date nowDate = new Date(nowMs);
        SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        isoFmt.setTimeZone(tz);
        SimpleDateFormat hmFmt = new SimpleDateFormat("HH:mm", Locale.US);
        hmFmt.setTimeZone(tz);
        String todayIso = isoFmt.format(nowDate);
        String nowHm = hmFmt.format(nowDate);

        java.util.Calendar cal = java.util.Calendar.getInstance(tz);
        cal.setTimeInMillis(nowMs);
        int dow = (cal.get(java.util.Calendar.DAY_OF_WEEK) + 5) % 7; // 0=Mon..6=Sun

        String monday = resolveMonday(snap);
        int week = computeWeek(monday, todayIso);
        String title = "广职课表 · " + DAY_NAMES[dow] + (week > 0 ? (" 第" + week + "周") : "");
        views.setTextViewText(R.id.widget_title, title);

        JSONObject bells = snap.optJSONObject("Clock") != null ? snap.optJSONObject("Clock").optJSONObject("Bells") : null;
        JSONArray lessons = snap.optJSONArray("Lessons");
        List<TodayItem> todayList = new ArrayList<>();
        for (int i = 0; i < lessons.length(); i++) {
            JSONObject l = lessons.optJSONObject(i);
            if (l == null) continue;
            if (parseDay(l.optString("Day")) != dow) continue;
            if (week > 0 && !occursInWeek(l.optString("Weeks"), week)) continue;
            String[] se = resolveTimes(l, bells);
            TodayItem it = new TodayItem();
            it.start = se[0];
            it.end = se[1];
            it.name = l.optString("Name", "课程");
            it.room = l.optString("Room", "");
            todayList.add(it);
        }
        Collections.sort(todayList, new Comparator<TodayItem>() {
            @Override
            public int compare(TodayItem a, TodayItem b) {
                return a.start.compareTo(b.start);
            }
        });

        TodayItem live = null;
        TodayItem next = null;
        for (TodayItem it : todayList) {
            if (!it.start.isEmpty() && !it.end.isEmpty() && nowHm.compareTo(it.start) >= 0 && nowHm.compareTo(it.end) < 0) {
                live = it;
            } else if (next == null && !it.start.isEmpty() && it.start.compareTo(nowHm) > 0) {
                next = it;
            }
        }

        if (live != null) {
            views.setTextViewText(R.id.widget_badge, "上课中");
            views.setTextViewText(R.id.widget_next, live.start + " " + live.name + (live.room.isEmpty() ? "" : (" · " + live.room)));
        } else if (next != null) {
            views.setTextViewText(R.id.widget_badge, "下节 " + next.start);
            views.setTextViewText(R.id.widget_next, next.name + (next.room.isEmpty() ? "" : (" · " + next.room)));
        } else if (!todayList.isEmpty()) {
            views.setTextViewText(R.id.widget_badge, "今日已结课");
            views.setTextViewText(R.id.widget_next, "今天共 " + todayList.size() + " 节课已全部结束");
        } else {
            views.setTextViewText(R.id.widget_badge, "今日无课");
            views.setTextViewText(R.id.widget_next, "今天没有安排课程，好好休息～");
        }

        StringBuilder lines = new StringBuilder();
        for (int i = 0; i < Math.min(5, todayList.size()); i++) {
            TodayItem it = todayList.get(i);
            if (i > 0) lines.append("\n");
            lines.append(it.start.isEmpty() ? "--:--" : it.start)
                 .append("  ")
                 .append(it.name);
            if (!it.room.isEmpty()) lines.append(" · ").append(it.room);
        }
        views.setTextViewText(R.id.widget_lines, lines.toString());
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

    private static String mondayOfMonthDay(int year, int month, int dayOfMonth) {
        java.util.Calendar cal = new java.util.Calendar.Builder()
                .setTimeZone(TimeZone.getTimeZone("UTC"))
                .setDate(year, month - 1, dayOfMonth)
                .build();
        int dow = cal.get(java.util.Calendar.DAY_OF_WEEK);
        int offset = (dow + 5) % 7;
        cal.add(java.util.Calendar.DATE, -offset);
        return String.format(Locale.US, "%04d-%02d-%02d", cal.get(java.util.Calendar.YEAR), cal.get(java.util.Calendar.MONTH) + 1, cal.get(java.util.Calendar.DAY_OF_MONTH));
    }

    private static String resolveMonday(JSONObject snap) {
        JSONObject clk = snap.optJSONObject("Clock");
        if (clk != null) {
            String m = clk.optString("Monday", "");
            if (m != null && m.matches("\\d{4}-\\d{2}-\\d{2}")) return m;
        }
        // Dynamic fallback: the current academic year's first week, never a fixed year.
        java.util.Calendar now = java.util.Calendar.getInstance(TimeZone.getTimeZone("GMT+8"), Locale.US);
        int year = now.get(java.util.Calendar.YEAR);
        int month = now.get(java.util.Calendar.MONTH) + 1;
        if (month <= 2) return mondayOfMonthDay(year - 1, 9, 1);
        if (month <= 8) return mondayOfMonthDay(year, 2, 23);
        return mondayOfMonthDay(year, 9, 1);
    }

    private static int computeWeek(String mondayIso, String todayIso) {
        try {
            SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
            long diff = (fmt.parse(todayIso).getTime() - fmt.parse(mondayIso).getTime()) / 86400000L;
            return (int) Math.floor(diff / 7.0) + 1;
        } catch (Exception e) {
            return -1;
        }
    }

    private static int parseDay(String day) {
        if (day == null) return -1;
        String d = day.trim().replaceFirst("^(星期|礼拜|周)", "").replace("天", "日");
        if (d.matches("[1-7]")) return Integer.parseInt(d) - 1;
        return "一二三四五六日".indexOf(d);
    }

    private static boolean occursInWeek(String rule, int week) {
        if (rule == null || rule.trim().isEmpty()) return true;
        String cleaned = rule.replaceAll("\\s+", "");
        for (String part : cleaned.split("[,，、;；]")) {
            if ("每周".equals(part) || "全周".equals(part)) return true;
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("^第?(\\d+)(?:[-~～—–至](\\d+))?周?(?:[（(]?([单双])周?[）)]?)?$").matcher(part);
            if (!m.matches()) continue;
            int a = Integer.parseInt(m.group(1));
            int b = m.group(2) != null ? Integer.parseInt(m.group(2)) : a;
            String p = m.group(3);
            if (week >= a && week <= b && (p == null || ("单".equals(p) == (week % 2 == 1)))) return true;
        }
        return false;
    }

    private static String[] resolveTimes(JSONObject l, JSONObject bells) {
        String period = l.optString("Period", "");
        String prefix = period.replaceFirst("[（(]\\s*\\d{1,2}[:：].*$", "").replaceAll("[第节\\s]", "");
        int first = -1, last = -1;
        for (String p : prefix.split("[,，、]")) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(\\d+)(?:[-~～—–至](\\d+))?$").matcher(p);
            if (!m.matches()) continue;
            int s = Integer.parseInt(m.group(1));
            int e = m.group(2) != null ? Integer.parseInt(m.group(2)) : s;
            if (first < 0 || s < first) first = s;
            if (e > last) last = e;
        }
        String start = l.optString("Starts", "");
        String end = l.optString("Ends", "");
        if (first > 0) {
            if (bells != null && bells.optJSONObject(String.valueOf(first)) != null) {
                String bs = bells.optJSONObject(String.valueOf(first)).optString("Start", "");
                if (!bs.isEmpty()) start = bs;
            } else if (first < DEFAULT_BELLS.length && DEFAULT_BELLS[first] != null) {
                start = DEFAULT_BELLS[first][0];
            }
        }
        if (last > 0) {
            if (bells != null && bells.optJSONObject(String.valueOf(last)) != null) {
                String be = bells.optJSONObject(String.valueOf(last)).optString("End", "");
                if (!be.isEmpty()) end = be;
            } else if (last < DEFAULT_BELLS.length && DEFAULT_BELLS[last] != null) {
                end = DEFAULT_BELLS[last][1];
            }
        }
        return new String[] { start == null ? "" : start, end == null ? "" : end };
    }
}
