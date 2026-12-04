package com.guangzhi.schedule;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.zip.GZIPInputStream;
import java.util.zip.InflaterInputStream;

final class ShareClient {
    static final String SHARE_ORIGIN = "https://class.violet27chen.com";
    private static final String SHARE_HOST = "class.violet27chen.com";
    private static final String RELAY_BASE = "https://textdb.online";
    private static final String RELAY_UPDATE = RELAY_BASE + "/update";
    private static final String RELAY_PREFIX = "gzv27c-";
    private static final String CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
    private static final String UA = "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

    static final class PublishResult {
        final String key, url, updatedAt;
        PublishResult(String key, String url, String updatedAt) {
            this.key = key;
            this.url = url;
            this.updatedAt = updatedAt;
        }
    }

    static final class FetchResult {
        final String url, sharedBy, className, updatedAt;
        final JSONObject snapshot;
        FetchResult(String url, String sharedBy, String className, String updatedAt, JSONObject snapshot) {
            this.url = url;
            this.sharedBy = sharedBy;
            this.className = className;
            this.updatedAt = updatedAt;
            this.snapshot = snapshot;
        }
    }

    static String createShareKey() {
        byte[] bytes = new byte[6];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(6);
        for (int i = 0; i < 6; i++) {
            sb.append(CODE_ALPHABET.charAt((bytes[i] & 0xFF) % CODE_ALPHABET.length()));
        }
        return sb.toString();
    }

    static String createShareToken() {
        byte[] bytes = new byte[18];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(36);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b & 0xFF));
        return sb.toString();
    }

    static String shortUrlFor(String code) {
        return SHARE_ORIGIN + "/" + code;
    }

    private static String extractShortCode(String urlStr) {
        try {
            URL u = new URL(urlStr);
            if (SHARE_HOST.equalsIgnoreCase(u.getHost())) {
                String p = u.getPath();
                if (p != null && p.matches("^/[a-zA-Z0-9_-]{4,32}/?$")) {
                    return p.replaceAll("^/+|/+$", "");
                }
            }
        } catch (Exception ignored) { }
        return null;
    }

    static String normalizeUrl(String raw) throws IOException {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) throw new IOException("请输入共享短链接（如 class.violet27chen.com/xxxxxx）。");
        if (s.matches("[a-zA-Z0-9_-]{4,32}")) return shortUrlFor(s);
        if (!s.matches("(?i)^https?://.*") && s.toLowerCase(Locale.ROOT).startsWith(SHARE_HOST + "/")) {
            s = "https://" + s;
        }
        try {
            URL u = new URL(s);
            String p = u.getProtocol().toLowerCase(Locale.ROOT);
            if (!"http".equals(p) && !"https".equals(p)) throw new IOException("共享链接必须以 https:// 或 http:// 开头。");
            return u.toString();
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("共享链接格式无效，请输入如 https://class.violet27chen.com/xxxxxx 的链接。");
        }
    }

    // Sanitized payload: NEVER includes username, password, student ID (XH), or cookies.
    static JSONObject buildPayload(JSONObject snapshot, boolean hideName) throws Exception {
        if (snapshot == null || !snapshot.has("Lessons")) {
            throw new IOException("当前还没有可共享的课表数据，请先同步一次课表。");
        }
        JSONObject student = snapshot.optJSONObject("Student");
        String className = student != null ? (student.optString("ClassName", "").trim()) : "";
        if (className.isEmpty() && student != null) className = student.optString("Major", "").trim();
        String name = student != null ? student.optString("Name", "").trim() : "";
        String sharedBy = hideName
                ? (className.isEmpty() ? "同班同学" : className + "同学")
                : (!name.isEmpty() ? name : (!className.isEmpty() ? className : "同班同学"));

        JSONArray src = snapshot.getJSONArray("Lessons");
        JSONArray lessons = new JSONArray();
        for (int i = 0; i < src.length(); i++) {
            JSONObject l = src.optJSONObject(i);
            if (l == null) continue;
            JSONObject out = new JSONObject();
            out.put("Day", l.optString("Day", ""));
            out.put("Period", l.optString("Period", ""));
            out.put("Name", l.optString("Name", ""));
            out.put("Room", l.optString("Room", ""));
            out.put("Building", l.optString("Building", ""));
            out.put("Floor", l.optString("Floor", ""));
            out.put("RoomType", l.optString("RoomType", ""));
            out.put("Weeks", l.optString("Weeks", ""));
            out.put("Teacher", l.optString("Teacher", ""));
            out.put("CampusId", l.optString("CampusId", ""));
            out.put("Starts", l.isNull("Starts") ? JSONObject.NULL : l.optString("Starts"));
            out.put("Ends", l.isNull("Ends") ? JSONObject.NULL : l.optString("Ends"));
            lessons.put(out);
        }

        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        String updatedAt = iso.format(new Date());

        JSONObject payload = new JSONObject();
        payload.put("version", 1);
        payload.put("app", "guangzhi-schedule");
        payload.put("updatedAt", updatedAt);
        payload.put("term", snapshot.optString("Term", ""));
        payload.put("className", className);
        payload.put("sharedBy", sharedBy);
        payload.put("lessons", lessons);
        payload.put("clock", snapshot.optJSONObject("Clock") != null ? snapshot.optJSONObject("Clock") : new JSONObject());
        return payload;
    }

    static PublishResult publish(String code, JSONObject payload, String editToken) throws Exception {
        String jsonText = payload.toString();
        String updatedAt = payload.optString("updatedAt", "");

        // 1. Primary: user's Cloudflare KV Worker at https://class.violet27chen.com/api/share/<code>
        try {
            HttpURLConnection primary = (HttpURLConnection) new URL(SHARE_ORIGIN + "/api/share/" + URLEncoder.encode(code, "UTF-8")).openConnection();
            primary.setRequestMethod("PUT");
            primary.setConnectTimeout(5000);
            primary.setReadTimeout(5000);
            primary.setRequestProperty("User-Agent", UA);
            primary.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            if (editToken != null && !editToken.isEmpty()) primary.setRequestProperty("X-Share-Token", editToken);
            byte[] pBytes = jsonText.getBytes(StandardCharsets.UTF_8);
            primary.setDoOutput(true);
            primary.setFixedLengthStreamingMode(pBytes.length);
            try (OutputStream os = primary.getOutputStream()) { os.write(pBytes); }
            int pStatus = primary.getResponseCode();
            String pResp = readText(pStatus >= 400 ? primary.getErrorStream() : primary.getInputStream(), primary.getContentEncoding());
            primary.disconnect();
            if (pStatus >= 200 && pStatus < 300) {
                return new PublishResult(code, shortUrlFor(code), updatedAt);
            }
            if (pStatus == 400 || pStatus == 403 || pStatus == 413) {
                String msg = "发布共享课表被拒绝（HTTP " + pStatus + "）";
                try {
                    String err = new JSONObject(pResp).optString("error", "");
                    if (!err.isEmpty()) msg = err;
                } catch (Exception ignored) { }
                throw new IOException(msg);
            }
        } catch (IOException e) {
            if (e.getMessage() != null && (e.getMessage().contains("无权") || e.getMessage().contains("拒绝") || e.getMessage().contains("敏感"))) throw e;
        } catch (Exception ignored) { }

        // 2. Fallback relay keeping the exact same https://class.violet27chen.com/<code> short URL
        String relayKey = RELAY_PREFIX + code;
        String body = "value=" + URLEncoder.encode(jsonText, "UTF-8");
        String url = RELAY_UPDATE + "?key=" + URLEncoder.encode(relayKey, "UTF-8");
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(12000);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        conn.setDoOutput(true);
        conn.setFixedLengthStreamingMode(bytes.length);
        try (OutputStream os = conn.getOutputStream()) { os.write(bytes); }
        int status = conn.getResponseCode();
        String resp = readText(status >= 400 ? conn.getErrorStream() : conn.getInputStream(), conn.getContentEncoding());
        conn.disconnect();
        if (status < 200 || status >= 300) throw new IOException("发布共享课表失败（HTTP " + status + "）。");
        JSONObject j = new JSONObject(resp);
        if (j.optInt("status", 0) != 1) {
            String err = j.optString("error", "");
            throw new IOException(err.isEmpty() ? "发布共享课表未成功，请稍后重试。" : "发布失败：" + err);
        }
        return new PublishResult(code, shortUrlFor(code), updatedAt);
    }

    static void delete(String code, String editToken) {
        if (code == null || code.isEmpty()) return;
        try {
            HttpURLConnection p = (HttpURLConnection) new URL(SHARE_ORIGIN + "/api/share/" + URLEncoder.encode(code, "UTF-8")).openConnection();
            p.setRequestMethod("DELETE");
            p.setConnectTimeout(4000);
            p.setReadTimeout(4000);
            if (editToken != null && !editToken.isEmpty()) p.setRequestProperty("X-Share-Token", editToken);
            p.getResponseCode();
            p.disconnect();
        } catch (Exception ignored) { }
        try {
            String url = RELAY_UPDATE + "?key=" + URLEncoder.encode(RELAY_PREFIX + code, "UTF-8");
            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            byte[] bytes = "value=".getBytes(StandardCharsets.UTF_8);
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream os = conn.getOutputStream()) { os.write(bytes); }
            conn.getResponseCode();
            conn.disconnect();
        } catch (Exception ignored) { }
    }

    private static String[] httpGetFollow(String target, int timeout) throws IOException {
        String cur = target;
        int status = 0;
        String text = "";
        for (int hop = 0; hop < 4; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(cur).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(timeout);
            conn.setReadTimeout(timeout);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "application/json, text/plain, */*");
            conn.setRequestProperty("Cache-Control", "no-cache");
            status = conn.getResponseCode();
            String loc = conn.getHeaderField("Location");
            if (status >= 300 && status < 400 && loc != null) {
                cur = new URL(new URL(cur), loc).toString();
                conn.disconnect();
                continue;
            }
            text = readText(status >= 400 ? conn.getErrorStream() : conn.getInputStream(), conn.getContentEncoding());
            conn.disconnect();
            break;
        }
        return new String[] { String.valueOf(status), text };
    }

    private static FetchResult parseSharedJson(String text, String url) throws Exception {
        String trimmed = text == null ? "" : text.trim();
        if (trimmed.isEmpty()) throw new IOException("该共享链接内容为空，可能共享者已停止共享。");
        JSONObject data;
        try { data = new JSONObject(trimmed); } catch (Exception e) {
            throw new IOException("共享链接返回的不是有效课表数据，请确认链接是否正确。");
        }
        JSONArray rawLessons = data.optJSONArray("lessons");
        if (rawLessons == null) rawLessons = data.optJSONArray("Lessons");
        if (rawLessons == null) throw new IOException("共享数据缺少课程列表，请确认这是由广职课表生成的短链接。");

        JSONArray lessons = new JSONArray();
        for (int i = 0; i < rawLessons.length(); i++) {
            JSONObject l = rawLessons.optJSONObject(i);
            if (l == null || l.optString("Name", "").isEmpty()) continue;
            lessons.put(l);
        }

        String sharedBy = data.optString("sharedBy", "").trim();
        String className = data.optString("className", "").trim();
        if (sharedBy.isEmpty()) sharedBy = className.isEmpty() ? "共享课表" : className;
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        String updatedAt = data.optString("updatedAt", iso.format(new Date()));

        JSONObject student = new JSONObject();
        student.put("Name", sharedBy);
        student.put("Id", "");
        student.put("ClassName", className);
        student.put("Major", "");
        student.put("Grade", "");
        student.put("IsShared", true);

        JSONObject clock = data.optJSONObject("clock");
        if (clock == null) {
            clock = new JSONObject();
            clock.put("Monday", JSONObject.NULL);
            clock.put("Bells", new JSONObject());
        }

        JSONObject snap = new JSONObject();
        snap.put("Saved", updatedAt);
        snap.put("Term", data.optString("term", data.optString("Term", "共享学期")));
        snap.put("Student", student);
        snap.put("Lessons", lessons);
        snap.put("Clock", clock);
        return new FetchResult(url, sharedBy, className, updatedAt, snap);
    }

    static FetchResult fetch(String rawUrl) throws Exception {
        String url = normalizeUrl(rawUrl);
        String code = extractShortCode(url);
        if (code != null) {
            try {
                String[] p = httpGetFollow(url, 5000);
                int ps = Integer.parseInt(p[0]);
                if (ps >= 200 && ps < 300 && p[1].trim().startsWith("{")) {
                    return parseSharedJson(p[1], url);
                }
                if (ps == 404) {
                    try {
                        JSONObject j = new JSONObject(p[1]);
                        if (!j.optBoolean("ok", true) && !j.optString("error", "").isEmpty()) {
                            throw new IOException(j.optString("error"));
                        }
                    } catch (IOException e) {
                        throw e;
                    } catch (Exception ignored) { }
                }
            } catch (IOException e) {
                if (e.getMessage() != null && (e.getMessage().contains("不存在") || e.getMessage().contains("停止共享"))) throw e;
            } catch (Exception ignored) { }

            String relayUrl = RELAY_BASE + "/" + URLEncoder.encode(RELAY_PREFIX + code, "UTF-8");
            String[] r = httpGetFollow(relayUrl, 12000);
            int rs = Integer.parseInt(r[0]);
            if (rs < 200 || rs >= 300) throw new IOException("拉取共享课表失败（HTTP " + rs + "），请检查短链接是否正确。");
            return parseSharedJson(r[1], url);
        }

        String[] r = httpGetFollow(url, 12000);
        int rs = Integer.parseInt(r[0]);
        if (rs < 200 || rs >= 300) throw new IOException("拉取共享课表失败（HTTP " + rs + "），请检查链接。");
        return parseSharedJson(r[1], url);
    }

    private static String readText(InputStream rawIn, String enc) throws IOException {
        if (rawIn == null) return "";
        InputStream in = rawIn;
        if (enc != null) {
            String low = enc.toLowerCase(Locale.ROOT);
            if (low.contains("gzip")) in = new GZIPInputStream(rawIn);
            else if (low.contains("deflate")) in = new InflaterInputStream(rawIn);
        }
        try (InputStream s = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = s.read(buf)) >= 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
