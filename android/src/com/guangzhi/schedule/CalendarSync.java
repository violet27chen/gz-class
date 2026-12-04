package com.guangzhi.schedule;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.CalendarContract;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/**
 * 将广职课表安全写入手机原生系统日历（CalendarContract），
 * 让 iQOO/vivo 原子岛、OPPO/一加 流体云、小米超级岛、华为实况窗直接通过系统日程自动上岛并准时提醒。
 * 仅管理带专属标记 [广职课表自动同步] 的日程，绝不修改或删除用户自己的其他日历事件。
 */
public final class CalendarSync {
    private static final String MARKER = "[广职课表自动同步]";
    private static final int HORIZON_DAYS = 28; // 同步未来 4 周课程，轻量且覆盖全月

    static final class SyncResult {
        final boolean ok;
        final int count;
        final String message;

        SyncResult(boolean ok, int count, String message) {
            this.ok = ok;
            this.count = count;
            this.message = message;
        }
    }

    static boolean hasPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < 23) return true;
        return ctx.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED
                && ctx.checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    private static long findTargetCalendarId(ContentResolver cr) {
        String[] proj = new String[] {
                CalendarContract.Calendars._ID,
                CalendarContract.Calendars.ACCOUNT_NAME,
                CalendarContract.Calendars.ACCOUNT_TYPE,
                CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
                CalendarContract.Calendars.IS_PRIMARY,
                CalendarContract.Calendars.VISIBLE
        };
        long bestId = -1L;
        int bestScore = -1;
        Cursor c = null;
        try {
            c = cr.query(CalendarContract.Calendars.CONTENT_URI, proj, null, null, null);
            if (c == null) return -1L;
            while (c.moveToNext()) {
                long id = c.getLong(0);
                String accName = c.getString(1);
                String accType = c.getString(2);
                int access = c.getInt(3);
                int primary = c.getInt(4);
                int visible = c.getInt(5);
                if (access < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) continue;
                int score = 10;
                if (visible == 1) score += 20;
                if (primary == 1) score += 40;
                String low = ((accName == null ? "" : accName) + " " + (accType == null ? "" : accType)).toLowerCase();
                if (low.contains("local") || low.contains("phone") || low.contains("vivo") || low.contains("oppo")
                        || low.contains("coloros") || low.contains("xiaomi") || low.contains("huawei") || low.contains("myphone")) {
                    score += 30;
                }
                if (low.contains("holiday") || low.contains("birthday") || low.contains("contact")) {
                    score -= 50;
                }
                if (score > bestScore) {
                    bestScore = score;
                    bestId = id;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) try { c.close(); } catch (Exception ignored) { }
        }
        return bestId;
    }

    static SyncResult clearSynced(Context ctx) {
        if (!hasPermission(ctx)) {
            return new SyncResult(false, 0, "未授予系统日历权限");
        }
        try {
            ContentResolver cr = ctx.getContentResolver();
            int removed = cr.delete(
                    CalendarContract.Events.CONTENT_URI,
                    CalendarContract.Events.DESCRIPTION + " LIKE ?",
                    new String[] { "%" + MARKER + "%" }
            );
            return new SyncResult(true, removed, removed > 0 ? ("已从系统日历清除 " + removed + " 条课表日程") : "系统日历中暂无广职课表日程");
        } catch (Exception e) {
            return new SyncResult(false, 0, "清除系统日历失败：" + e.getMessage());
        }
    }

    static SyncResult syncTimetable(Context ctx, JSONObject snapshot) {
        if (!hasPermission(ctx)) {
            return new SyncResult(false, 0, "请先授予「日历」读写权限");
        }
        if (snapshot == null) {
            return new SyncResult(false, 0, "暂无课表数据，请先同步课表");
        }
        JSONArray lessons = snapshot.optJSONArray("Lessons");
        if (lessons == null || lessons.length() == 0) {
            return new SyncResult(false, 0, "当前课表为空");
        }
        String monday = ClassReminderReceiver.resolveMonday(snapshot);
        if (monday == null || monday.isEmpty()) {
            return new SyncResult(false, 0, "缺少开学周一校历日期，暂无法写入日历");
        }

        ContentResolver cr = ctx.getContentResolver();
        long calId = findTargetCalendarId(cr);
        if (calId < 0) {
            return new SyncResult(false, 0, "未找到可写入的手机系统日历账户，请先打开一次系统「日历」App");
        }

        try {
            // 1. 先清除旧的 [广职课表自动同步] 日程，保证幂等无重复
            cr.delete(
                    CalendarContract.Events.CONTENT_URI,
                    CalendarContract.Events.DESCRIPTION + " LIKE ?",
                    new String[] { "%" + MARKER + "%" }
            );

            TimeZone tz = TimeZone.getTimeZone("Asia/Shanghai");
            Calendar monCal = ClassReminderReceiver.parseDate(monday, tz);
            if (monCal == null) return new SyncResult(false, 0, "校历日期格式无效");
            Map<Integer, String[]> bells = ClassReminderReceiver.buildBells(snapshot);

            long nowMs = System.currentTimeMillis();
            Calendar base = Calendar.getInstance(tz);
            base.setTimeInMillis(nowMs);
            base.set(Calendar.HOUR_OF_DAY, 0);
            base.set(Calendar.MINUTE, 0);
            base.set(Calendar.SECOND, 0);
            base.set(Calendar.MILLISECOND, 0);

            int inserted = 0;
            for (int offset = 0; offset < HORIZON_DAYS; offset++) {
                Calendar dayCal = (Calendar) base.clone();
                dayCal.add(Calendar.DAY_OF_YEAR, offset);
                long diffDays = Math.round((dayCal.getTimeInMillis() - monCal.getTimeInMillis()) / 86400000.0);
                int week = (int) Math.floor(diffDays / 7.0) + 1;
                if (week < 1) continue;
                int dow = (dayCal.get(Calendar.DAY_OF_WEEK) + 5) % 7;

                for (int i = 0; i < lessons.length(); i++) {
                    JSONObject l = lessons.optJSONObject(i);
                    if (l == null) continue;
                    if (ClassReminderReceiver.parseWeekday(l.optString("Day", "")) != dow) continue;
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
                    long startMs = sCal.getTimeInMillis();

                    long endMs;
                    if (end.matches("\\d{2}:\\d{2}")) {
                        Calendar eCal = (Calendar) dayCal.clone();
                        eCal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(end.substring(0, 2)));
                        eCal.set(Calendar.MINUTE, Integer.parseInt(end.substring(3, 5)));
                        endMs = eCal.getTimeInMillis();
                        if (endMs <= startMs) endMs = startMs + 90L * 60L * 1000L;
                    } else {
                        endMs = startMs + 90L * 60L * 1000L;
                    }
                    if (endMs <= nowMs) continue;

                    String name = l.optString("Name", "课程").trim();
                    String room = l.optString("Room", "").trim();
                    String teacher = l.optString("Teacher", "").trim();
                    String period = l.optString("Period", "").trim();

                    StringBuilder desc = new StringBuilder();
                    if (!period.isEmpty()) desc.append("节次：").append(period).append("（").append(start).append("–").append(end).append("）");
                    if (!teacher.isEmpty()) {
                        if (desc.length() > 0) desc.append(" · ");
                        desc.append("教师：").append(teacher);
                    }
                    if (desc.length() > 0) desc.append("\n");
                    desc.append(MARKER);

                    ContentValues ev = new ContentValues();
                    ev.put(CalendarContract.Events.CALENDAR_ID, calId);
                    ev.put(CalendarContract.Events.TITLE, name);
                    if (!room.isEmpty()) ev.put(CalendarContract.Events.EVENT_LOCATION, room);
                    ev.put(CalendarContract.Events.DESCRIPTION, desc.toString());
                    ev.put(CalendarContract.Events.DTSTART, startMs);
                    ev.put(CalendarContract.Events.DTEND, endMs);
                    ev.put(CalendarContract.Events.EVENT_TIMEZONE, "Asia/Shanghai");
                    ev.put(CalendarContract.Events.HAS_ALARM, 1);

                    Uri uri = cr.insert(CalendarContract.Events.CONTENT_URI, ev);
                    if (uri != null) {
                        long eventId = ContentUris.parseId(uri);
                        ContentValues rem = new ContentValues();
                        rem.put(CalendarContract.Reminders.EVENT_ID, eventId);
                        rem.put(CalendarContract.Reminders.MINUTES, 30);
                        rem.put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT);
                        cr.insert(CalendarContract.Reminders.CONTENT_URI, rem);
                        inserted++;
                    }
                }
            }
            return new SyncResult(true, inserted, "已同步未来 4 周共 " + inserted + " 节课程到系统日历（课前30分钟自动上岛提醒）");
        } catch (Exception e) {
            return new SyncResult(false, 0, "写入系统日历失败：" + e.getMessage());
        }
    }
}
