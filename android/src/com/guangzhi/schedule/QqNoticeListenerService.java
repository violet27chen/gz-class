package com.guangzhi.schedule;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Pattern;

/**
 * Android 官方标准 NotificationListenerService（需用户在「设备和应用通知」中手动授权）：
 * - 仅监听 QQ / TIM 通知（绝不碰 QQ 账号密码，零封号风险）；
 * - 支持按用户配置的群名/关键词白名单过滤，并默认屏蔽验证码/支付/红包等敏感内容；
 * - 消息仅保存在应用私有目录本地 JSON 文件中（最多保留 120 条），供 AI 课表助手本地检索总结。
 */
public final class QqNoticeListenerService extends NotificationListenerService {
    private static final String PREF_NAME = "gz_qq_notice_prefs";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_KEYWORDS = "keywords";
    private static final String STORE_FILE = "gz_qq_notices_v1.json";
    private static final int MAX_MESSAGES = 120;

    private static final Set<String> WATCHED_PACKAGES = new HashSet<String>();
    static {
        WATCHED_PACKAGES.add("com.tencent.mobileqq");
        WATCHED_PACKAGES.add("com.tencent.tim");
        WATCHED_PACKAGES.add("com.tencent.qqlite");
        WATCHED_PACKAGES.add("com.tencent.mm");
        WATCHED_PACKAGES.add("com.tencent.wework");
    }

    private static final Pattern SENSITIVE_RE = Pattern.compile(
            "(验证码|校验码|动态码|安全码|支付密码|银行卡|转账|收款|扣款|余额|账单|密码重置|登录保护|红包|微信支付|付款成功|收款通知)",
            Pattern.CASE_INSENSITIVE
    );

    private static final Object LOCK = new Object();

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || !WATCHED_PACKAGES.contains(pkg)) return;

        SharedPreferences sp = getSharedPreferences(PREF_NAME, MODE_PRIVATE);
        if (!sp.getBoolean(KEY_ENABLED, false)) return;

        Notification notif = sbn.getNotification();
        if (notif == null) return;
        // 忽略群组汇总占位通知与无正文常驻状态通知
        if ((notif.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        if ((notif.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;

        Bundle extras = notif.extras;
        if (extras == null) return;

        String title = safeStr(extras.getCharSequence(Notification.EXTRA_TITLE));
        String bigText = safeStr(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        String text = safeStr(extras.getCharSequence(Notification.EXTRA_TEXT));
        String subText = safeStr(extras.getCharSequence(Notification.EXTRA_SUB_TEXT));
        String body = !bigText.isEmpty() ? bigText : text;
        body = body.replaceFirst("^\\[\\d+条\\]\\s*", "").trim();

        if (title.isEmpty() && body.isEmpty()) return;
        if (("QQ".equals(title) || "微信".equals(title) || "WeChat".equalsIgnoreCase(title) || "企业微信".equals(title))
                && (body.contains("正在运行") || body.contains("条新消息") || body.contains("语音通话") || body.contains("视频通话"))) {
            return;
        }

        String combined = title + " " + subText + " " + body;
        if (SENSITIVE_RE.matcher(combined).find()) return;

        // 关键词白名单过滤（用户填写了关注群名/关键词时，仅保存匹配项）
        String kwRaw = sp.getString(KEY_KEYWORDS, "");
        List<String> kws = parseKeywords(kwRaw);
        if (!kws.isEmpty()) {
            String low = combined.toLowerCase(Locale.ROOT);
            boolean hit = false;
            for (String kw : kws) {
                if (low.contains(kw.toLowerCase(Locale.ROOT))) {
                    hit = true;
                    break;
                }
            }
            if (!hit) return;
        }

        long ts = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
        appendMessage(this, title, body, subText, pkg, ts);
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        if (Build.VERSION.SDK_INT >= 24) {
            try {
                requestRebind(new ComponentName(this, QqNoticeListenerService.class));
            } catch (Exception ignored) { }
        }
    }

    public static void ensureBound(Context ctx) {
        if (ctx == null || Build.VERSION.SDK_INT < 24) return;
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREF_NAME, MODE_PRIVATE);
            if (!sp.getBoolean(KEY_ENABLED, false) || !isListenerEnabled(ctx)) return;
            requestRebind(new ComponentName(ctx, QqNoticeListenerService.class));
        } catch (Exception ignored) { }
    }

    private static String safeStr(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }

    private static List<String> parseKeywords(String raw) {
        List<String> out = new ArrayList<String>();
        if (raw == null || raw.trim().isEmpty()) return out;
        String[] parts = raw.split("[,，、;；\\r\\n]+");
        for (String p : parts) {
            String t = p.trim();
            if (!t.isEmpty()) out.add(t);
        }
        return out;
    }

    private static String formatBeijingTime(long ts) {
        SimpleDateFormat sdf = new SimpleDateFormat("MM-dd HH:mm", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return sdf.format(new Date(ts));
    }

    public static boolean isListenerEnabled(Context ctx) {
        try {
            String flat = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
            if (flat == null || flat.isEmpty()) return false;
            ComponentName cn = new ComponentName(ctx, QqNoticeListenerService.class);
            String full = cn.flattenToString();
            String shortName = cn.flattenToShortString();
            for (String item : flat.split(":")) {
                if (full.equals(item) || shortName.equals(item) || item.contains(QqNoticeListenerService.class.getName())) {
                    return true;
                }
            }
        } catch (Exception ignored) { }
        return false;
    }

    private static JSONArray loadAllLocked(Context ctx) {
        File f = new File(ctx.getFilesDir(), STORE_FILE);
        if (!f.exists()) return new JSONArray();
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[(int) Math.min(f.length(), 512 * 1024)];
            int n = in.read(buf);
            if (n <= 0) return new JSONArray();
            return new JSONArray(new String(buf, 0, n, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static void saveAllLocked(Context ctx, JSONArray arr) {
        File f = new File(ctx.getFilesDir(), STORE_FILE);
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(arr.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) { }
    }

    private static void appendMessage(Context ctx, String title, String body, String subText, String pkg, long ts) {
        synchronized (LOCK) {
            JSONArray cur = loadAllLocked(ctx);
            // 5 分钟内最近 10 条同正文去重（防止群内重复转发或系统重推刷屏）
            int checkN = Math.min(cur.length(), 10);
            for (int i = 0; i < checkN; i++) {
                JSONObject top = cur.optJSONObject(i);
                if (top != null
                        && body.equals(top.optString("text", ""))
                        && Math.abs(ts - top.optLong("ts", 0L)) < 300000L) {
                    return;
                }
            }
            JSONObject item = new JSONObject();
            try {
                item.put("id", ts + "_" + (title.hashCode() & 0xffff));
                item.put("title", title.length() > 80 ? title.substring(0, 80) : title);
                item.put("text", body.length() > 500 ? body.substring(0, 500) : body);
                if (!subText.isEmpty()) item.put("sub", subText.length() > 60 ? subText.substring(0, 60) : subText);
                String appName = "QQ";
                if ("com.tencent.tim".equals(pkg)) appName = "TIM";
                else if ("com.tencent.mm".equals(pkg)) appName = "微信";
                else if ("com.tencent.wework".equals(pkg)) appName = "企业微信";
                item.put("app", appName);
                item.put("ts", ts);
                item.put("time", formatBeijingTime(ts));
            } catch (Exception ignored) { }

            JSONArray next = new JSONArray();
            next.put(item);
            int cap = Math.min(cur.length(), MAX_MESSAGES - 1);
            for (int i = 0; i < cap; i++) {
                next.put(cur.opt(i));
            }
            saveAllLocked(ctx, next);
        }
    }

    public static JSONObject getState(Context ctx) {
        JSONObject res = new JSONObject();
        SharedPreferences sp = ctx.getSharedPreferences(PREF_NAME, MODE_PRIVATE);
        int count;
        JSONArray recent = new JSONArray();
        synchronized (LOCK) {
            JSONArray all = loadAllLocked(ctx);
            count = all.length();
            int n = Math.min(count, 15);
            for (int i = 0; i < n; i++) recent.put(all.opt(i));
        }
        try {
            res.put("ok", true);
            res.put("supported", true);
            res.put("permissionOk", isListenerEnabled(ctx));
            res.put("enabled", sp.getBoolean(KEY_ENABLED, false));
            res.put("keywords", sp.getString(KEY_KEYWORDS, ""));
            res.put("count", count);
            res.put("recent", recent);
        } catch (Exception ignored) { }
        return res;
    }

    public static JSONObject updateConfig(Context ctx, boolean enabled, String keywords) {
        SharedPreferences sp = ctx.getSharedPreferences(PREF_NAME, MODE_PRIVATE);
        sp.edit()
          .putBoolean(KEY_ENABLED, enabled)
          .putString(KEY_KEYWORDS, keywords == null ? "" : keywords.trim())
          .apply();
        return getState(ctx);
    }

    public static JSONObject getMessages(Context ctx, String query, int limit) {
        JSONObject res = new JSONObject();
        SharedPreferences sp = ctx.getSharedPreferences(PREF_NAME, MODE_PRIVATE);
        boolean permOk = isListenerEnabled(ctx);
        boolean enabled = sp.getBoolean(KEY_ENABLED, false);
        int maxN = Math.max(1, Math.min(50, limit > 0 ? limit : 25));
        String q = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        JSONArray out = new JSONArray();
        int total;
        synchronized (LOCK) {
            JSONArray all = loadAllLocked(ctx);
            total = all.length();
            for (int i = 0; i < total && out.length() < maxN; i++) {
                JSONObject o = all.optJSONObject(i);
                if (o == null) continue;
                if (!q.isEmpty()) {
                    String hay = (o.optString("app", "") + " " + o.optString("title", "") + " " + o.optString("text", "") + " " + o.optString("sub", "")).toLowerCase(Locale.ROOT);
                    if (!hay.contains(q)) continue;
                }
                out.put(o);
            }
        }
        try {
            res.put("ok", true);
            res.put("permissionOk", permOk);
            res.put("enabled", enabled);
            res.put("total", total);
            res.put("messages", out);
        } catch (Exception ignored) { }
        return res;
    }

    public static JSONObject clearMessages(Context ctx) {
        synchronized (LOCK) {
            File f = new File(ctx.getFilesDir(), STORE_FILE);
            if (f.exists()) f.delete();
        }
        return getState(ctx);
    }
}
