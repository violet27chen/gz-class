package com.guangzhi.schedule;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import java.util.zip.InflaterInputStream;

import javax.crypto.Cipher;

final class SchoolClient {
    static final String BASE_URL = "http://172.20.1.12";
    static final String HOME_URL = BASE_URL + "/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N253508&layout=default";
    static final String QUERY_URL = BASE_URL + "/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N253508";
    static final String BELL_URL = BASE_URL + "/jwglxt/kbcx/xskbcx_cxRjc.html?gnmkdm=N253508";
    static final String LOGIN_PAGE_URL = BASE_URL + "/jwglxt/xtgl/login_slogin.html";
    static final String LOGOUT_ACCOUNT_URL = BASE_URL + "/jwglxt/xtgl/login_logoutAccount.html";
    static final String PUBLIC_KEY_URL = BASE_URL + "/jwglxt/xtgl/login_getPublicKey.html";
    static final String CAPTCHA_URL = BASE_URL + "/jwglxt/kaptcha";
    private static final String CHROME_UA = "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

    static final class SignInRequiredException extends Exception {
        final boolean credentialsRejected;
        SignInRequiredException(String message, boolean rejected) {
            super(message);
            this.credentialsRejected = rejected;
        }
    }

    static final class LoginResult {
        final String status; // "ok", "rejected", "needCaptcha"
        final String message;
        final String captchaImage;
        LoginResult(String status, String message, String captchaImage) {
            this.status = status;
            this.message = message == null ? "" : message;
            this.captchaImage = captchaImage == null ? "" : captchaImage;
        }
        static LoginResult ok() { return new LoginResult("ok", "", ""); }
        static LoginResult rejected(String msg) { return new LoginResult("rejected", msg, ""); }
        static LoginResult needCaptcha(String msg, String img) { return new LoginResult("needCaptcha", msg, img); }
    }

    private static final class CookieEntry {
        String name, value, domain, path;
        long expires;
        boolean httpOnly, secure;
    }

    private static final class PendingLogin {
        String csrf, language, ydType;
        boolean encrypt, needCaptcha;
    }

    private static final class HttpReply {
        int status;
        Map<String, List<String>> headers;
        byte[] body;
        String text() { return new String(body, StandardCharsets.UTF_8); }
        String header(String key) {
            for (Map.Entry<String, List<String>> e : headers.entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase(key) && e.getValue() != null && !e.getValue().isEmpty()) {
                    return e.getValue().get(0);
                }
            }
            return null;
        }
        List<String> headerValues(String key) {
            List<String> out = new ArrayList<>();
            for (Map.Entry<String, List<String>> e : headers.entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase(key) && e.getValue() != null) {
                    out.addAll(e.getValue());
                }
            }
            return out;
        }
    }

    private final SecureStore store;
    private final Map<String, CookieEntry> cookies = new LinkedHashMap<>();
    private String savedUsername = "";
    private String savedPassword = "";
    private PendingLogin pending = null;
    private String clockKey = "";
    private JSONObject previousClock = null;
    private long nextClockLookup = 0L;

    SchoolClient(SecureStore store) {
        this.store = store;
        loadPersisted();
    }

    private void loadPersisted() {
        String sessRaw = store.readString("session.bin");
        if (sessRaw != null) {
            try {
                JSONArray arr = new JSONArray(sessRaw);
                long now = System.currentTimeMillis();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    CookieEntry c = new CookieEntry();
                    c.name = o.optString("name", "");
                    c.value = o.optString("value", "");
                    c.domain = o.optString("domain", "").toLowerCase(Locale.ROOT);
                    c.path = o.optString("path", "/");
                    c.expires = o.optLong("expires", 0L);
                    c.httpOnly = o.optBoolean("httpOnly", false);
                    c.secure = o.optBoolean("secure", false);
                    if (!c.name.isEmpty() && "172.20.1.12".equals(c.domain) && (c.expires == 0L || c.expires > now)) {
                        cookies.put(c.domain + "\0" + c.path + "\0" + c.name, c);
                    }
                }
            } catch (Exception ignored) { }
        }
        String credRaw = store.readString("credentials.bin");
        if (credRaw != null) {
            try {
                JSONObject o = new JSONObject(credRaw);
                String u = o.optString("username", "").trim();
                String p = o.optString("password", "");
                if (!u.isEmpty() && !p.isEmpty()) {
                    savedUsername = u;
                    savedPassword = p;
                }
            } catch (Exception ignored) { }
        }
    }

    synchronized boolean hasCredentials() {
        return !savedUsername.isEmpty() && !savedPassword.isEmpty();
    }

    synchronized String getSavedUsername() {
        return savedUsername;
    }

    synchronized void saveCredentials(String username, String password) throws Exception {
        String u = username == null ? "" : username.trim();
        String p = password == null ? "" : password;
        JSONObject o = new JSONObject();
        o.put("username", u);
        o.put("password", p);
        store.writeString("credentials.bin", o.toString());
        savedUsername = u;
        savedPassword = p;
    }

    synchronized void persistSession() {
        try {
            JSONArray arr = new JSONArray();
            long now = System.currentTimeMillis();
            for (CookieEntry c : cookies.values()) {
                if (c.expires != 0L && c.expires <= now) continue;
                JSONObject o = new JSONObject();
                o.put("name", c.name);
                o.put("value", c.value);
                o.put("domain", c.domain);
                o.put("path", c.path);
                o.put("expires", c.expires);
                o.put("httpOnly", c.httpOnly);
                o.put("secure", c.secure);
                arr.put(o);
            }
            store.writeString("session.bin", arr.toString());
        } catch (Exception ignored) { }
    }

    synchronized void clearPendingLogin() {
        pending = null;
    }

    synchronized void clearAuth() {
        savedUsername = "";
        savedPassword = "";
        pending = null;
        cookies.clear();
        store.remove("credentials.bin");
        store.remove("session.bin");
    }

    private synchronized void absorbCookies(List<String> setCookies, URL requestUrl) {
        if (setCookies == null) return;
        for (String raw : setCookies) {
            if (raw == null || raw.trim().isEmpty()) continue;
            String[] parts = raw.split(";");
            if (parts.length == 0) continue;
            int eq = parts[0].indexOf('=');
            if (eq <= 0) continue;
            String name = parts[0].substring(0, eq).trim();
            String value = parts[0].substring(eq + 1).trim();
            String domain = requestUrl.getHost().toLowerCase(Locale.ROOT);
            String path = "/";
            long expires = 0L;
            boolean remove = false;
            boolean httpOnly = false;
            boolean secure = false;
            for (int i = 1; i < parts.length; i++) {
                String attr = parts[i].trim();
                if (attr.isEmpty()) continue;
                int aeq = attr.indexOf('=');
                String k = (aeq < 0 ? attr : attr.substring(0, aeq)).trim().toLowerCase(Locale.ROOT);
                String v = aeq < 0 ? "" : attr.substring(aeq + 1).trim();
                if ("path".equals(k) && !v.isEmpty()) path = v;
                else if ("domain".equals(k) && !v.isEmpty()) domain = v.replaceFirst("^\\.", "").toLowerCase(Locale.ROOT);
                else if ("httponly".equals(k)) httpOnly = true;
                else if ("secure".equals(k)) secure = true;
                else if ("max-age".equals(k)) {
                    try {
                        long sec = Long.parseLong(v);
                        if (sec <= 0) remove = true;
                        else expires = System.currentTimeMillis() + sec * 1000L;
                    } catch (NumberFormatException ignored) { }
                }
            }
            String key = domain + "\0" + path + "\0" + name;
            if (remove || "deleteMe".equals(value)) {
                cookies.remove(key);
            } else {
                CookieEntry c = new CookieEntry();
                c.name = name;
                c.value = value;
                c.domain = domain;
                c.path = path;
                c.expires = expires;
                c.httpOnly = httpOnly;
                c.secure = secure;
                cookies.put(key, c);
            }
        }
    }

    private synchronized String cookieHeaderFor(URL url) {
        String host = url.getHost().toLowerCase(Locale.ROOT);
        String pathname = url.getPath();
        if (pathname == null || pathname.isEmpty()) pathname = "/";
        long now = System.currentTimeMillis();
        List<CookieEntry> matched = new ArrayList<>();
        Iterator<Map.Entry<String, CookieEntry>> it = cookies.entrySet().iterator();
        while (it.hasNext()) {
            CookieEntry c = it.next().getValue();
            if (c.expires != 0L && c.expires <= now) {
                it.remove();
                continue;
            }
            if (!host.equals(c.domain) && !host.endsWith("." + c.domain)) continue;
            String p = c.path.endsWith("/") ? c.path : c.path + "/";
            if (pathname.equals(c.path) || pathname.startsWith(p) || "/".equals(c.path)) {
                matched.add(c);
            }
        }
        Collections.sort(matched, (a, b) -> Integer.compare(b.path.length(), a.path.length()));
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < matched.size(); i++) {
            if (i > 0) sb.append("; ");
            sb.append(matched.get(i).name).append('=').append(matched.get(i).value);
        }
        return sb.toString();
    }

    private HttpReply send(String method, String urlStr, Map<String, String> headers, String body, int timeoutMs) throws IOException {
        URL url = new URL(urlStr);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setRequestMethod(method);
        conn.setConnectTimeout(timeoutMs);
        conn.setReadTimeout(timeoutMs);
        conn.setRequestProperty("User-Agent", CHROME_UA);
        conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8");
        conn.setRequestProperty("Accept-Encoding", "gzip, deflate");
        String cookie = cookieHeaderFor(url);
        if (!cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);
        if (headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                conn.setRequestProperty(e.getKey(), e.getValue());
            }
        }
        if (body != null) {
            byte[] data = body.getBytes(StandardCharsets.UTF_8);
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(data.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(data);
            }
        }
        int status = conn.getResponseCode();
        InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        byte[] raw = readAll(is, conn.getContentEncoding());
        Map<String, List<String>> hdrs = conn.getHeaderFields();
        HttpReply reply = new HttpReply();
        reply.status = status;
        reply.headers = hdrs == null ? Collections.emptyMap() : hdrs;
        reply.body = raw;
        absorbCookies(reply.headerValues("Set-Cookie"), url);
        conn.disconnect();
        return reply;
    }

    private static byte[] readAll(InputStream rawIn, String encoding) throws IOException {
        if (rawIn == null) return new byte[0];
        InputStream in = rawIn;
        if (encoding != null) {
            String enc = encoding.toLowerCase(Locale.ROOT);
            if (enc.contains("gzip")) in = new GZIPInputStream(rawIn);
            else if (enc.contains("deflate")) in = new InflaterInputStream(rawIn);
        }
        try (InputStream stream = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = stream.read(buf)) >= 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private static String encryptPassword(String password, String modulusB64, String exponentB64) throws Exception {
        byte[] modBytes = Base64.decode(modulusB64, Base64.DEFAULT);
        byte[] expBytes = Base64.decode(exponentB64, Base64.DEFAULT);
        RSAPublicKeySpec spec = new RSAPublicKeySpec(new BigInteger(1, modBytes), new BigInteger(1, expBytes));
        PublicKey pub = KeyFactory.getInstance("RSA").generatePublic(spec);
        Cipher cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding");
        cipher.init(Cipher.ENCRYPT_MODE, pub);
        byte[] enc = cipher.doFinal(password.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(enc, Base64.NO_WRAP);
    }

    private static String encodeForm(List<String[]> pairs) throws IOException {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < pairs.size(); i++) {
            if (i > 0) sb.append('&');
            sb.append(URLEncoder.encode(pairs.get(i)[0], "UTF-8"))
              .append('=')
              .append(URLEncoder.encode(pairs.get(i)[1] == null ? "" : pairs.get(i)[1], "UTF-8"));
        }
        return sb.toString();
    }

    static final class ProbeResult {
        final boolean ok;
        final long latencyMs;
        final String message;
        ProbeResult(boolean ok, long latencyMs, String message) {
            this.ok = ok;
            this.latencyMs = latencyMs;
            this.message = message;
        }
    }

    ProbeResult probeIntranet() {
        long start = System.currentTimeMillis();
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(LOGIN_PAGE_URL).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(3500);
            conn.setReadTimeout(3500);
            conn.setRequestProperty("User-Agent", CHROME_UA);
            int code = conn.getResponseCode();
            conn.disconnect();
            long ms = Math.max(1L, System.currentTimeMillis() - start);
            if (code >= 200 && code < 500) {
                return new ProbeResult(true, ms, "校园内网已连通（" + ms + "ms）");
            }
            return new ProbeResult(false, ms, "内网教务返回异常状态（HTTP " + code + "）");
        } catch (java.net.SocketTimeoutException e) {
            return new ProbeResult(false, System.currentTimeMillis() - start, "连接校园内网超时（请确认已连校园 Wi-Fi）");
        } catch (Exception e) {
            return new ProbeResult(false, System.currentTimeMillis() - start, "未连接到校园内网（无法访问 172.20.1.12）");
        }
    }

    String refreshCaptcha() throws IOException {
        Map<String, String> h = new HashMap<>();
        h.put("Referer", LOGIN_PAGE_URL);
        h.put("Accept", "image/webp,image/*,*/*;q=0.8");
        HttpReply r = send("GET", CAPTCHA_URL + "?time=" + System.currentTimeMillis(), h, null, 15000);
        if (r.status < 200 || r.status >= 300 || r.body.length == 0) return "";
        String ct = r.header("Content-Type");
        if (ct == null || ct.isEmpty()) ct = "image/jpeg";
        else ct = ct.split(";")[0].trim();
        return "data:" + ct + ";base64," + Base64.encodeToString(r.body, Base64.NO_WRAP);
    }

    LoginResult relogin() throws Exception {
        String u, p;
        synchronized (this) {
            if (!hasCredentials()) return LoginResult.rejected("尚未保存账号密码。");
            u = savedUsername;
            p = savedPassword;
            pending = null;
        }
        return login(u, p, "", false);
    }

    LoginResult login(String username, String password, String captcha, boolean fetchCaptchaImg) throws Exception {
        String user = username == null ? "" : username.trim();
        String pass = password == null ? "" : password;
        String code = captcha == null ? "" : captcha.trim();
        if (user.isEmpty()) return LoginResult.rejected("请输入学号或教工号。");
        if (pass.isEmpty()) return LoginResult.rejected("请输入教务系统密码。");

        PendingLogin state;
        boolean reuse;
        synchronized (this) {
            state = pending;
            reuse = state != null && state.needCaptcha && state.csrf != null && !state.csrf.isEmpty() && !code.isEmpty();
        }
        if (!reuse) {
            synchronized (this) {
                pending = null;
                cookies.clear();
            }
            String cur = LOGIN_PAGE_URL;
            HttpReply loginRes = null;
            for (int hop = 0; hop < 4; hop++) {
                Map<String, String> h = new HashMap<>();
                h.put("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
                loginRes = send("GET", cur, h, null, 18000);
                if (loginRes.status >= 300 && loginRes.status < 400 && loginRes.header("Location") != null) {
                    URL next = new URL(new URL(cur), loginRes.header("Location"));
                    if (!"172.20.1.12".equals(next.getHost())) {
                        return LoginResult.rejected("教务登录页跳转到外部地址（" + next.getHost() + "），请确认已连接校园网。");
                    }
                    cur = next.toString();
                    continue;
                }
                break;
            }
            if (loginRes == null || loginRes.status < 200 || loginRes.status >= 300) {
                return LoginResult.rejected("无法打开教务登录页（HTTP " + (loginRes == null ? 0 : loginRes.status) + "）。");
            }
            String html = loginRes.text();
            state = new PendingLogin();
            state.csrf = inputValue(html, "csrftoken");
            String lang = inputValue(html, "language");
            state.language = lang.isEmpty() ? "zh_CN" : lang;
            state.ydType = inputValue(html, "ydType");
            state.encrypt = !"0".equals(inputValue(html, "mmsfjm"));
            state.needCaptcha = hasCaptcha(html);
            if (state.needCaptcha && code.isEmpty()) {
                synchronized (this) { pending = state; }
                return LoginResult.needCaptcha("教务系统要求输入验证码。", fetchCaptchaImg ? refreshCaptcha() : "");
            }
        }

        String encodedPass = pass;
        if (state.encrypt) {
            Map<String, String> pkH = new HashMap<>();
            pkH.put("Referer", LOGIN_PAGE_URL);
            pkH.put("X-Requested-With", "XMLHttpRequest");
            pkH.put("Accept", "application/json, text/javascript, */*; q=0.01");
            HttpReply pkRes = send("GET", PUBLIC_KEY_URL + "?time=" + System.currentTimeMillis(), pkH, null, 18000);
            if (pkRes.status < 200 || pkRes.status >= 300) {
                throw new IOException("未能从教务系统获取加密公钥（HTTP " + pkRes.status + "）。");
            }
            JSONObject pk = new JSONObject(pkRes.text());
            String mod = pk.optString("modulus", "");
            String exp = pk.optString("exponent", "");
            if (mod.isEmpty() || exp.isEmpty()) throw new IOException("教务系统公钥数据异常。");
            encodedPass = encryptPassword(pass, mod, exp);
        }

        // Mirror login.js: call login_logoutAccount.html before submitting
        try {
            Map<String, String> loH = new HashMap<>();
            loH.put("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            loH.put("Origin", BASE_URL);
            loH.put("Referer", LOGIN_PAGE_URL);
            loH.put("X-Requested-With", "XMLHttpRequest");
            send("POST", LOGOUT_ACCOUNT_URL, loH, "csrfTokenLogout=", 6000);
        } catch (Exception ignored) { }

        List<String[]> form = new ArrayList<>();
        form.add(new String[] { "csrftoken", state.csrf });
        form.add(new String[] { "language", state.language });
        form.add(new String[] { "ydType", state.ydType });
        form.add(new String[] { "yhm", user });
        form.add(new String[] { "mm", encodedPass });
        form.add(new String[] { "mm", encodedPass });
        if (!code.isEmpty()) form.add(new String[] { "yzm", code });

        Map<String, String> postH = new HashMap<>();
        postH.put("Content-Type", "application/x-www-form-urlencoded");
        postH.put("Origin", BASE_URL);
        postH.put("Referer", LOGIN_PAGE_URL);
        postH.put("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
        String postUrl = LOGIN_PAGE_URL + "?time=" + System.currentTimeMillis();
        HttpReply reply = send("POST", postUrl, postH, encodeForm(form), 18000);

        List<String> hops = new ArrayList<>();
        String finalUrl = postUrl;
        for (int i = 0; i < 6 && reply.status >= 300 && reply.status < 400 && reply.header("Location") != null; i++) {
            URL next = new URL(new URL(finalUrl), reply.header("Location"));
            hops.add(next.toString());
            if (!"172.20.1.12".equals(next.getHost())) {
                clearPendingLogin();
                return LoginResult.rejected("教务系统跳转到外部认证地址：" + next.getHost());
            }
            finalUrl = next.toString();
            Map<String, String> gh = new HashMap<>();
            gh.put("Referer", LOGIN_PAGE_URL);
            gh.put("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
            reply = send("GET", finalUrl, gh, null, 18000);
        }

        if (reply.status < 200 || reply.status >= 300) {
            clearPendingLogin();
            return LoginResult.rejected("教务登录返回异常状态（HTTP " + reply.status + "）。");
        }

        String body = reply.text();
        String finalPath = new URL(finalUrl).getPath().toLowerCase(Locale.ROOT);
        String tips = extractTips(body);
        boolean landedOnLogin = finalPath.contains("login_slogin") || finalPath.contains("/cas/login");
        if (!landedOnLogin && !looksLikeLoginPage(body)) {
            if (finalPath.contains("pwdmgr") || finalPath.contains("mmxg") || finalPath.contains("updatepwd")) {
                clearPendingLogin();
                return LoginResult.rejected("教务系统提示需先修改密码，请在教务页面修改后再登录。");
            }
            clearPendingLogin();
            return LoginResult.ok();
        }

        if (hasCaptcha(body)) {
            PendingLogin nextP = new PendingLogin();
            nextP.csrf = inputValue(body, "csrftoken");
            String l = inputValue(body, "language");
            nextP.language = l.isEmpty() ? "zh_CN" : l;
            nextP.ydType = inputValue(body, "ydType");
            nextP.encrypt = !"0".equals(inputValue(body, "mmsfjm"));
            nextP.needCaptcha = true;
            synchronized (this) { pending = nextP; }
            return LoginResult.needCaptcha(tips.isEmpty() ? "请输入验证码后重试。" : tips, fetchCaptchaImg ? refreshCaptcha() : "");
        }

        clearPendingLogin();
        if (!tips.isEmpty()) return LoginResult.rejected(tips);

        if (!hops.isEmpty()) {
            try {
                timetablePage();
                return LoginResult.ok();
            } catch (Exception ignored) { }
        }
        return LoginResult.rejected("教务系统未接受本次登录，请确认使用的是教务系统账号密码。");
    }

    private String checkBody(HttpReply r) throws Exception {
        if (r.status == 401 || r.status == 403 || (r.status >= 300 && r.status < 400)) {
            throw new SignInRequiredException("", false);
        }
        if (r.status < 200 || r.status >= 300) throw new IOException("HTTP " + r.status);
        String text = r.text();
        if (looksLikeLoginPage(text)) throw new SignInRequiredException("", false);
        return text;
    }

    private String timetablePage() throws Exception {
        String uri = HOME_URL;
        for (int i = 0; i < 5; i++) {
            Map<String, String> h = new HashMap<>();
            h.put("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
            HttpReply r = send("GET", uri, h, null, 18000);
            if (r.status < 300 || r.status >= 400) return checkBody(r);
            String loc = r.header("Location");
            if (loc == null) throw new SignInRequiredException("", false);
            URL next = new URL(new URL(uri), loc);
            if (!"172.20.1.12".equals(next.getHost()) || !next.getPath().toLowerCase(Locale.ROOT).startsWith("/jwglxt/kbcx/")) {
                throw new SignInRequiredException("", false);
            }
            uri = next.toString();
        }
        throw new IOException("教务课表页连续跳转，稍后会自动重试。");
    }

    JSONObject fetchTimetable() throws Exception {
        return fetchTimetable("", "");
    }

    JSONObject fetchTimetable(String preferredXnm, String preferredXqm) throws Exception {
        String html = timetablePage();
        List<String[]> yearOpts = readOptions(html, "xnm");
        List<String[]> termOpts = readOptions(html, "xqm");
        String[] pageYear = selectedOption(html, "xnm");
        String[] pageTerm = selectedOption(html, "xqm");
        String[] year = pickOption(yearOpts, preferredXnm);
        if (year == null) year = pageYear;
        String[] term = pickOption(termOpts, preferredXqm);
        if (term == null) term = pageTerm;
        List<String[]> form = new ArrayList<>();
        form.add(new String[] { "xnm", year[0] });
        form.add(new String[] { "xqm", term[0] });
        form.add(new String[] { "kzlx", "ck" });
        for (String k : new String[] { "xsdm", "kclbdm", "kclxdm" }) {
            try { form.add(new String[] { k, selectedOption(html, k)[0] }); }
            catch (Exception ignored) { form.add(new String[] { k, "" }); }
        }
        Map<String, String> h = new HashMap<>();
        h.put("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
        h.put("Origin", BASE_URL);
        h.put("Referer", HOME_URL);
        h.put("X-Requested-With", "XMLHttpRequest");
        h.put("Accept", "application/json, text/javascript, */*; q=0.01");
        HttpReply r = send("POST", QUERY_URL, h, encodeForm(form), 18000);
        String body = checkBody(r);
        if (body.trim().startsWith("<")) throw new IOException("个人课表接口返回了网页，未取得课程数据。");

        JSONObject root = new JSONObject(body);
        if ("false".equalsIgnoreCase(root.optString("success", "")) || !root.has("kbList")) {
            throw new IOException("教务接口未返回有效课表数据。");
        }
        JSONArray kbList = root.getJSONArray("kbList");
        JSONArray lessons = new JSONArray();
        Map<String, Integer> campusCounts = new HashMap<>();
        for (int i = 0; i < kbList.length(); i++) {
            JSONObject row = kbList.optJSONObject(i);
            if (row == null) continue;
            String name = field(row, "kcmc");
            if (name.isEmpty()) continue;
            String day = field(row, "xqjmc", "xqj");
            if (day.matches("[1-7]")) day = "星期" + "一二三四五六日".charAt(Integer.parseInt(day) - 1);
            String campusId = field(row, "xqh_id");
            if (!campusId.isEmpty()) {
                Integer c = campusCounts.get(campusId);
                campusCounts.put(campusId, c == null ? 1 : c + 1);
            }
            JSONObject l = new JSONObject();
            l.put("Day", day);
            l.put("Period", field(row, "jc", "jcs"));
            l.put("Name", name);
            l.put("Room", field(row, "cdmc", "cdbh"));
            l.put("Building", field(row, "jxlmc", "lh", "lh_mc", "jxl"));
            l.put("Floor", field(row, "lc", "lch", "cdlc", "louceng"));
            l.put("RoomType", field(row, "cdlbmc", "cdlx"));
            l.put("Weeks", field(row, "zcd"));
            l.put("Teacher", field(row, "xm", "jsxm"));
            l.put("CampusId", campusId);
            l.put("Starts", normalizeTime(field(row, "kssj", "sksj")));
            l.put("Ends", normalizeTime(field(row, "jssj", "xksj")));
            lessons.put(l);
        }
        JSONArray sjkList = root.optJSONArray("sjkList");
        if (sjkList != null) {
            for (int i = 0; i < sjkList.length(); i++) {
                JSONObject row = sjkList.optJSONObject(i);
                if (row == null) continue;
                String name = field(row, "kcmc");
                if (name.isEmpty()) continue;
                JSONObject l = new JSONObject();
                l.put("Day", "实践");
                l.put("Period", field(row, "jc", "jcs"));
                l.put("Name", name);
                l.put("Room", field(row, "cdmc"));
                l.put("Weeks", field(row, "zcd", "qsjsz"));
                l.put("Teacher", field(row, "xm"));
                l.put("CampusId", "");
                l.put("Starts", JSONObject.NULL);
                l.put("Ends", JSONObject.NULL);
                lessons.put(l);
            }
        }

        JSONObject student = null;
        JSONObject xsxx = root.optJSONObject("xsxx");
        if (xsxx != null) {
            String xm = field(xsxx, "XM", "xm");
            String xh = field(xsxx, "XH", "xh");
            if (!xm.isEmpty() || !xh.isEmpty()) {
                student = new JSONObject();
                student.put("Name", xm);
                student.put("Id", xh);
                student.put("ClassName", field(xsxx, "BJMC", "bjmc"));
                student.put("Major", field(xsxx, "ZYMC", "zymc"));
                student.put("Grade", field(xsxx, "NJDM_ID", "njdm_id"));
            }
        }

        JSONObject clock = new JSONObject();
        clock.put("Monday", JSONObject.NULL);
        JSONObject bells = new JSONObject();
        clock.put("Bells", bells);

        extractMondayFromJson(root, clock);
        extractMondayFromHtml(html, clock);

        String campus = "";
        int bestCount = 0;
        for (Map.Entry<String, Integer> entry : campusCounts.entrySet()) {
            if (entry.getValue() > bestCount) {
                bestCount = entry.getValue();
                campus = entry.getKey();
            }
        }
        completeClock(clock, year[0], term[0], campus);

        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));

        JSONObject snap = new JSONObject();
        snap.put("Saved", iso.format(new Date()));
        snap.put("Term", year[1] + " · " + term[1]);
        snap.put("Student", student == null ? JSONObject.NULL : student);
        snap.put("Lessons", lessons);
        snap.put("Clock", clock);
        snap.put("TermKey", year[0] + "|" + term[0]);
        snap.put("TermXnm", year[0]);
        snap.put("TermXqm", term[0]);
        snap.put("TermYearLabel", year[1]);
        snap.put("TermLabel", term[1]);
        snap.put("DefaultTermKey", pageYear[0] + "|" + pageTerm[0]);
        JSONObject termOptions = new JSONObject();
        termOptions.put("years", optionArray(yearOpts));
        termOptions.put("terms", optionArray(termOpts));
        snap.put("TermOptions", termOptions);
        return snap;
    }

    private void completeClock(JSONObject clock, String year, String term, String campus) {
        String key = year + "/" + term + "/" + campus;
        if (key.equals(clockKey) && System.currentTimeMillis() < nextClockLookup && previousClock != null) {
            mergeClock(clock, previousClock);
            return;
        }
        if (clock.isNull("Monday")) {
            probePortalCalendar(clock);
        }
        try {
            List<String[]> f = new ArrayList<>();
            f.add(new String[] { "xnm", year });
            f.add(new String[] { "xqm", term });
            if (!campus.isEmpty()) f.add(new String[] { "xqh_id", campus });
            Map<String, String> h = new HashMap<>();
            h.put("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            h.put("Origin", BASE_URL);
            h.put("Referer", HOME_URL);
            h.put("X-Requested-With", "XMLHttpRequest");
            HttpReply r = send("POST", BELL_URL, h, encodeForm(f), 4000);
            if (r.status >= 200 && r.status < 300) {
                JSONArray rows = new JSONArray(r.text());
                JSONObject bells = clock.getJSONObject("Bells");
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject row = rows.optJSONObject(i);
                    if (row == null) continue;
                    String p = field(row, "jcmc", "jc", "jcm");
                    Object s = normalizeTime(field(row, "qssj", "kssj", "sksj"));
                    Object e = normalizeTime(field(row, "jssj", "xksj"));
                    if (p.matches("\\d{1,2}") && s instanceof String && e instanceof String) {
                        JSONObject b = new JSONObject();
                        b.put("Start", s);
                        b.put("End", e);
                        String group = field(row, "xsdj");
                        String part = field(row, "rsdmc");
                        if (!group.isEmpty()) b.put("Group", group);
                        if (!part.isEmpty()) b.put("Part", part);
                        bells.put(p, b);
                    }
                }
            }
        } catch (Exception ignored) { }
        if (key.equals(clockKey) && previousClock != null) mergeClock(clock, previousClock);
        clockKey = key;
        try { previousClock = new JSONObject(clock.toString()); } catch (Exception ignored) { }
        JSONObject bells = clock.optJSONObject("Bells");
        boolean ready = !clock.isNull("Monday") && bells != null && bells.length() > 0;
        nextClockLookup = System.currentTimeMillis() + (ready ? 60L : 5L) * 60000L;
    }

    private void probePortalCalendar(JSONObject clock) {
        String[] endpoints = new String[] {
            "/jwglxt/xtgl/index_cxYhxxIndex.html?xt=jw&localeKey=zh_CN",
            "/jwglxt/xtgl/index_initMenu.html",
            "/jwglxt/xtgl/index_cxXl.html"
        };
        for (String ep : endpoints) {
            if (!clock.isNull("Monday")) break;
            try {
                Map<String, String> h = new HashMap<>();
                h.put("Referer", HOME_URL);
                h.put("Accept", "text/html,application/json,*/*;q=0.8");
                HttpReply r = send("GET", BASE_URL + ep, h, null, 2500);
                if (r.status >= 200 && r.status < 300) {
                    String txt = r.text();
                    if (txt.trim().startsWith("{")) {
                        extractMondayFromJson(new JSONObject(txt), clock);
                    } else {
                        extractMondayFromHtml(txt, clock);
                    }
                }
            } catch (Exception ignored) { }
        }
    }

    private static void setMondayFromDate(JSONObject clock, String dateStr) {
        if (!clock.isNull("Monday") || dateStr == null || dateStr.isEmpty()) return;
        try {
            Matcher m = Pattern.compile("(\\d{4})[-/年](\\d{1,2})[-/月](\\d{1,2})").matcher(dateStr);
            if (!m.find()) return;
            int y = Integer.parseInt(m.group(1));
            int mo = Integer.parseInt(m.group(2));
            int d = Integer.parseInt(m.group(3));
            java.util.Calendar cal = java.util.Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            cal.clear();
            cal.set(y, mo - 1, d);
            int dow = cal.get(java.util.Calendar.DAY_OF_WEEK);
            int offset = (dow + 5) % 7; // Monday -> 0
            cal.add(java.util.Calendar.DAY_OF_MONTH, -offset);
            String iso = String.format(Locale.US, "%04d-%02d-%02d",
                cal.get(java.util.Calendar.YEAR),
                cal.get(java.util.Calendar.MONTH) + 1,
                cal.get(java.util.Calendar.DAY_OF_MONTH));
            clock.put("Monday", iso);
        } catch (Exception ignored) { }
    }

    private static void setMondayFromWeek(JSONObject clock, String weekStr) {
        if (!clock.isNull("Monday") || weekStr == null || weekStr.isEmpty()) return;
        try {
            Matcher m = Pattern.compile("(\\d{1,2})").matcher(weekStr);
            if (!m.find()) return;
            int w = Integer.parseInt(m.group(1));
            if (w < 1 || w > 40) return;
            java.util.Calendar cal = java.util.Calendar.getInstance(TimeZone.getTimeZone("GMT+8"));
            cal.add(java.util.Calendar.DAY_OF_MONTH, -7 * (w - 1));
            int dow = cal.get(java.util.Calendar.DAY_OF_WEEK);
            int offset = (dow + 5) % 7;
            cal.add(java.util.Calendar.DAY_OF_MONTH, -offset);
            String iso = String.format(Locale.US, "%04d-%02d-%02d",
                cal.get(java.util.Calendar.YEAR),
                cal.get(java.util.Calendar.MONTH) + 1,
                cal.get(java.util.Calendar.DAY_OF_MONTH));
            clock.put("Monday", iso);
        } catch (Exception ignored) { }
    }

    private static void extractMondayFromJson(JSONObject obj, JSONObject clock) {
        if (obj == null || !clock.isNull("Monday")) return;
        setMondayFromDate(clock, field(obj, "xqksrq", "kxrq", "xqkssj", "ksrq"));
        setMondayFromWeek(clock, field(obj, "dqzc", "currentWeek", "zc"));
    }

    private static void extractMondayFromHtml(String html, JSONObject clock) {
        if (html == null || html.isEmpty() || !clock.isNull("Monday")) return;
        String plain = html.replaceAll("(?is)<(script|style)\\b[^>]*>.*?</\\1>", " ")
            .replaceAll("<[^>]+>", " ").replace("&nbsp;", " ").replaceAll("\\s+", " ");
        Matcher first = Pattern.compile("(?:第一周周一|开学日期|学期开始日期|第一周|第\\s*1\\s*周)[^0-9]{0,20}(\\d{4}[-/年]\\d{1,2}[-/月]\\d{1,2})").matcher(plain);
        if (first.find()) setMondayFromDate(clock, first.group(1));
        Matcher wk = Pattern.compile("(?:当前(?:教学)?周(?:次)?|本(?:教学)?周|现在是|今天是|第\\s*\\d\\s*学期)\\s*[:：为,，\\s]*第?\\s*(\\d{1,2})\\s*(?:教学)?周").matcher(plain);
        if (wk.find()) setMondayFromWeek(clock, wk.group(1));
        Matcher varWk = Pattern.compile("(?:dqzc|currentWeek)\\s*[:=]\\s*['\"]?(\\d{1,2})").matcher(html);
        if (varWk.find()) setMondayFromWeek(clock, varWk.group(1));
    }

    static void mergeClock(JSONObject target, JSONObject old) {
        if (target == null || old == null) return;
        try {
            if (target.isNull("Monday") && !old.isNull("Monday")) {
                target.put("Monday", old.optString("Monday"));
            }
            JSONObject tb = target.optJSONObject("Bells");
            JSONObject ob = old.optJSONObject("Bells");
            if (tb != null && ob != null) {
                Iterator<String> keys = ob.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    JSONObject ov = ob.optJSONObject(k);
                    if (ov == null) continue;
                    if (!tb.has(k)) {
                        tb.put(k, new JSONObject(ov.toString()));
                    } else {
                        JSONObject tv = tb.optJSONObject(k);
                        if (tv != null) {
                            if (!tv.has("Group") && ov.has("Group")) tv.put("Group", ov.optString("Group"));
                            if (!tv.has("Part") && ov.has("Part")) tv.put("Part", ov.optString("Part"));
                        }
                    }
                }
            }
        } catch (Exception ignored) { }
    }

    private static String field(JSONObject obj, String... keys) {
        for (String k : keys) {
            if (obj.has(k) && !obj.isNull(k)) {
                String v = obj.optString(k, "").trim();
                if (!v.isEmpty()) return v;
            }
        }
        return "";
    }

    private static Object normalizeTime(String val) {
        if (val == null) return JSONObject.NULL;
        Matcher m = Pattern.compile("^([01]?\\d|2[0-3])[:：]([0-5]\\d)(?::\\d{2})?$").matcher(val.trim());
        if (!m.matches()) return JSONObject.NULL;
        String h = m.group(1);
        if (h.length() == 1) h = "0" + h;
        return h + ":" + m.group(2);
    }

    private static String htmlDecode(String s) {
        if (s == null) return "";
        return s.replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'");
    }

    private static String attr(String attrs, String name) {
        Matcher m = Pattern.compile("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", Pattern.CASE_INSENSITIVE).matcher(attrs);
        if (!m.find()) return "";
        String v = m.group(1) != null ? m.group(1) : (m.group(2) != null ? m.group(2) : m.group(3));
        return htmlDecode(v == null ? "" : v);
    }

    private static String inputValue(String html, String key) {
        Matcher m = Pattern.compile("<input\\b([^>]*)>", Pattern.CASE_INSENSITIVE).matcher(html);
        while (m.find()) {
            String a = m.group(1);
            if (key.equalsIgnoreCase(attr(a, "name")) || key.equalsIgnoreCase(attr(a, "id"))) {
                return attr(a, "value").trim();
            }
        }
        return "";
    }

    private static boolean hasCaptcha(String html) {
        if ("1".equals(inputValue(html, "dlsfbxyzm"))) return true;
        Matcher m = Pattern.compile("<input\\b([^>]*)>", Pattern.CASE_INSENSITIVE).matcher(html);
        while (m.find()) {
            String a = m.group(1);
            String n = attr(a, "name");
            String id = attr(a, "id");
            if (("yzm".equalsIgnoreCase(n) || "yzm".equalsIgnoreCase(id)) && !"hidden".equalsIgnoreCase(attr(a, "type"))) {
                return true;
            }
        }
        return false;
    }

    private static String extractTips(String html) {
        Matcher m = Pattern.compile("<p\\b[^>]*\\bid\\s*=\\s*['\"]?tips['\"]?[^>]*>([\\s\\S]*?)</p>", Pattern.CASE_INSENSITIVE).matcher(html);
        if (!m.find()) return "";
        return htmlDecode(m.group(1).replaceAll("<[^>]+>", " ")).replaceAll("\\s+", " ").trim();
    }

    private static boolean looksLikeLoginPage(String html) {
        return Pattern.compile("<input\\b[^>]*\\btype\\s*=\\s*['\"]?password\\b|\\blocation(?:\\.href)?\\s*=\\s*['\"][^'\"]*(?:login_slogin|/cas/login)|action\\s*=\\s*['\"][^'\"]*login_slogin", Pattern.CASE_INSENSITIVE).matcher(html).find();
    }

    private static List<String[]> readOptions(String page, String key) {
        List<String[]> out = new ArrayList<>();
        Matcher sel = Pattern.compile("<select\\b([^>]*)>([\\s\\S]*?)</select\\s*>", Pattern.CASE_INSENSITIVE).matcher(page);
        while (sel.find()) {
            String a = sel.group(1);
            if (!key.equals(attr(a, "id")) && !key.equals(attr(a, "name"))) continue;
            Matcher opt = Pattern.compile("<option\\b([^>]*)>([^<]*)", Pattern.CASE_INSENSITIVE).matcher(sel.group(2));
            List<String[]> found = new ArrayList<>();
            while (opt.find()) {
                String oa = opt.group(1);
                String ov = attr(oa, "value");
                if (("xnm".equals(key) || "xqm".equals(key)) && ov.isEmpty()) continue;
                boolean selected = Pattern.compile("(?:^|\\s)selected(?:\\s|=|$)", Pattern.CASE_INSENSITIVE).matcher(oa).find();
                found.add(new String[] { ov, htmlDecode(opt.group(2).trim()), selected ? "1" : "" });
            }
            if (!found.isEmpty()) return found;
        }
        Matcher inp = Pattern.compile("<input\\b([^>]*)>", Pattern.CASE_INSENSITIVE).matcher(page);
        while (inp.find()) {
            String a = inp.group(1);
            if (!key.equals(attr(a, "id")) && !key.equals(attr(a, "name"))) continue;
            String v = attr(a, "value");
            if (!v.isEmpty()) {
                out.add(new String[] { v, v, "1" });
                return out;
            }
        }
        return out;
    }

    private static String[] selectedOption(String page, String key) throws IOException {
        List<String[]> opts = readOptions(page, key);
        String[] first = null;
        for (String[] o : opts) {
            if (first == null) first = o;
            if ("1".equals(o[2])) return new String[] { o[0], o[1] };
        }
        if (first != null) return new String[] { first[0], first[1] };
        throw new IOException("未识别到教务页面的学年或学期。");
    }

    private static String[] pickOption(List<String[]> opts, String wanted) {
        String w = wanted == null ? "" : wanted.trim();
        if (w.isEmpty()) return null;
        for (String[] o : opts) if (o[0].equals(w)) return new String[] { o[0], o[1] };
        return null;
    }

    private static JSONArray optionArray(List<String[]> opts) {
        JSONArray arr = new JSONArray();
        for (String[] o : opts) {
            JSONObject item = new JSONObject();
            TermConfig.put(item, "value", o[0]);
            TermConfig.put(item, "label", o[1]);
            arr.put(item);
        }
        return arr;
    }
}
