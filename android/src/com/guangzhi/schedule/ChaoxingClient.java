package com.guangzhi.schedule;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public final class ChaoxingClient {
    private static final String PREF_NAME = "gz_chaoxing_v1";
    private static final String KEY_SESSION = "session_json";
    private static final String AES_KEY = "u2oh6Vu^HWe4_AES";
    private static final String UA_MOBILE = "Dalvik/2.1.0 (Linux; U; Android 13; Pixel 7 Build/TQ3A.230805.001) com.chaoxing.mobile/ChaoXingStudy_3_6.1.1_android_phone_906_100";
    private static final String UA_WEB = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private final SharedPreferences prefs;
    private final String sessionKey;

    public ChaoxingClient(Context ctx) {
        this(ctx, "local");
    }

    public ChaoxingClient(Context ctx, String accountKey) {
        this.prefs = ctx.getApplicationContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String k = accountKey == null ? "" : accountKey.trim();
        this.sessionKey = KEY_SESSION + "_" + (k.isEmpty() ? "local" : k);
    }

    private static String encryptAes(String plain) throws Exception {
        byte[] keyBytes = AES_KEY.getBytes(StandardCharsets.UTF_8);
        SecretKeySpec keySpec = new SecretKeySpec(keyBytes, "AES");
        IvParameterSpec ivSpec = new IvParameterSpec(keyBytes);
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(Cipher.ENCRYPT_MODE, keySpec, ivSpec);
        byte[] enc = cipher.doFinal((plain == null ? "" : plain).getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(enc, Base64.NO_WRAP);
    }

    private static String encUrl(String v) {
        try { return URLEncoder.encode(v == null ? "" : v, "UTF-8"); } catch (Exception e) { return ""; }
    }

    private static String serializeCookies(Map<String, String> jar) {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : jar.entrySet()) {
            if (e.getKey() == null || e.getKey().isEmpty()) continue;
            if (sb.length() > 0) sb.append("; ");
            sb.append(e.getKey()).append("=").append(e.getValue() == null ? "" : e.getValue());
        }
        return sb.toString();
    }

    private static void parseSetCookies(HttpURLConnection conn, Map<String, String> jar) {
        Map<String, List<String>> hdrs = conn.getHeaderFields();
        if (hdrs == null) return;
        for (Map.Entry<String, List<String>> e : hdrs.entrySet()) {
            if (e.getKey() == null || !e.getKey().equalsIgnoreCase("Set-Cookie")) continue;
            List<String> vals = e.getValue();
            if (vals == null) continue;
            for (String item : vals) {
                if (item == null) continue;
                int semi = item.indexOf(';');
                String pair = semi >= 0 ? item.substring(0, semi) : item;
                int eq = pair.indexOf('=');
                if (eq > 0) {
                    String k = pair.substring(0, eq).trim();
                    String v = pair.substring(eq + 1).trim();
                    if (!k.isEmpty()) jar.put(k, v);
                }
            }
        }
    }

    private static String httpReq(String urlStr, String method, String ua, Map<String, String> jar, String formBody, Map<String, String> extraHeaders) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(15000);
        conn.setRequestMethod(method);
        conn.setRequestProperty("User-Agent", ua);
        String cookie = serializeCookies(jar);
        if (!cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);
        if (extraHeaders != null) {
            for (Map.Entry<String, String> h : extraHeaders.entrySet()) {
                conn.setRequestProperty(h.getKey(), h.getValue());
            }
        }
        if (formBody != null && "POST".equalsIgnoreCase(method)) {
            conn.setDoOutput(true);
            byte[] bytes = formBody.getBytes(StandardCharsets.UTF_8);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }
        }
        int code = conn.getResponseCode();
        parseSetCookies(conn, jar);
        InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        if (is != null) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            is.close();
        }
        conn.disconnect();
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private JSONObject readSession() {
        String raw = prefs.getString(sessionKey, "");
        if ((raw == null || raw.isEmpty()) && !KEY_SESSION.equals(sessionKey)) {
            raw = prefs.getString(KEY_SESSION, "");
        }
        if (raw == null || raw.isEmpty()) return null;
        try { return new JSONObject(raw); } catch (Exception e) { return null; }
    }

    private void writeSession(JSONObject obj) {
        if (obj == null) prefs.edit().remove(sessionKey).remove(KEY_SESSION).apply();
        else prefs.edit().putString(sessionKey, obj.toString()).apply();
    }

    private static Map<String, String> cookiesFromJson(JSONObject obj) {
        Map<String, String> jar = new HashMap<>();
        if (obj == null) return jar;
        JSONObject c = obj.optJSONObject("cookies");
        if (c == null) return jar;
        Iterator<String> it = c.keys();
        while (it.hasNext()) {
            String k = it.next();
            jar.put(k, c.optString(k, ""));
        }
        return jar;
    }

    private static JSONObject cookiesToJson(Map<String, String> jar) throws Exception {
        JSONObject o = new JSONObject();
        for (Map.Entry<String, String> e : jar.entrySet()) o.put(e.getKey(), e.getValue());
        return o;
    }

    public JSONObject publicState() {
        JSONObject res = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null || s.optJSONObject("cookies") == null) {
                res.put("loggedIn", false);
                res.put("phone", "");
                res.put("uid", "");
                res.put("courses", new JSONArray());
                res.put("updatedAt", 0);
            } else {
                res.put("loggedIn", true);
                res.put("phone", s.optString("phone", ""));
                res.put("uid", s.optString("uid", ""));
                JSONArray courses = s.optJSONArray("courses");
                res.put("courses", courses != null ? courses : new JSONArray());
                res.put("updatedAt", s.optLong("updatedAt", 0));
            }
        } catch (Exception ignored) {}
        return res;
    }

    public JSONObject login(String phone, String password) {
        JSONObject out = new JSONObject();
        try {
            String uname = phone == null ? "" : phone.trim();
            String pwd = password == null ? "" : password;
            if (uname.isEmpty() || pwd.isEmpty()) {
                out.put("ok", false);
                out.put("error", "请输入学习通手机号和密码");
                return out;
            }
            Map<String, String> jar = new HashMap<>();
            String form = "fid=-1"
                + "&uname=" + encUrl(encryptAes(uname))
                + "&password=" + encUrl(encryptAes(pwd))
                + "&refer=" + encUrl("https://i.chaoxing.com")
                + "&t=true&forbidotherlogin=0&validate=&doubleFactorLogin=0&independentId=0&independentNameId=0";
            Map<String, String> hdr = new HashMap<>();
            hdr.put("X-Requested-With", "XMLHttpRequest");
            hdr.put("Origin", "https://passport2.chaoxing.com");
            hdr.put("Referer", "https://passport2.chaoxing.com/login");

            String body = httpReq("https://passport2.chaoxing.com/fanyalogin", "POST", UA_WEB, jar, form, hdr);
            JSONObject data = new JSONObject(body);
            if (!data.optBoolean("status", false)) {
                out.put("ok", false);
                out.put("error", data.optString("msg2", data.optString("msg", "学习通登录失败，请检查账号或密码")));
                return out;
            }
            String uid = jar.containsKey("_uid") ? jar.get("_uid") : jar.get("UID");
            JSONArray courses;
            try { courses = fetchCoursesInternal(jar); } catch (Exception e) { courses = new JSONArray(); }

            JSONObject sess = new JSONObject();
            sess.put("phone", uname);
            sess.put("password", pwd);
            sess.put("uid", uid == null ? "" : uid);
            sess.put("cookies", cookiesToJson(jar));
            sess.put("courses", courses);
            sess.put("updatedAt", System.currentTimeMillis());
            writeSession(sess);

            out.put("ok", true);
            out.put("state", publicState());
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "学习通登录异常");
            } catch (Exception ignored) {}
        }
        return out;
    }

    public JSONObject logout() {
        writeSession(null);
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("state", publicState());
        } catch (Exception ignored) {}
        return out;
    }

    private JSONArray fetchCoursesInternal(Map<String, String> jar) throws Exception {
        String text = httpReq("https://mooc1-api.chaoxing.com/mycourse/backclazzdata?view=json&mcode=", "GET", UA_MOBILE, jar, null, null);
        JSONObject data = new JSONObject(text);
        if (data.optInt("result", 0) != 1) {
            throw new Exception(data.optString("msg", "学习通登录已失效，请重新登录"));
        }
        JSONArray list = data.optJSONArray("channelList");
        JSONArray out = new JSONArray();
        if (list == null) return out;
        for (int i = 0; i < list.length(); i++) {
            JSONObject ch = list.optJSONObject(i);
            if (ch == null) continue;
            JSONObject c = ch.optJSONObject("content");
            if (c == null) continue;
            JSONObject courseWrap = c.optJSONObject("course");
            JSONObject courseObj = null;
            if (courseWrap != null) {
                JSONArray arr = courseWrap.optJSONArray("data");
                if (arr != null && arr.length() > 0) courseObj = arr.optJSONObject(0);
                else courseObj = courseWrap;
            }
            String courseId = courseObj != null ? courseObj.optString("id", "") : c.optString("courseId", "");
            String classId = c.optString("id", c.optString("clazzId", ""));
            String cpi = ch.optString("cpi", c.optString("cpi", ""));
            String name = courseObj != null ? courseObj.optString("name", "") : c.optString("name", "");
            if (courseId.isEmpty() || classId.isEmpty() || name.isEmpty()) continue;
            JSONObject item = new JSONObject();
            item.put("courseId", courseId);
            item.put("classId", classId);
            item.put("cpi", cpi);
            item.put("name", name.trim());
            item.put("teacher", courseObj != null ? courseObj.optString("teacherfactor", "").trim() : "");
            item.put("imageUrl", courseObj != null ? courseObj.optString("imageurl", "").trim() : "");
            item.put("school", courseObj != null ? courseObj.optString("schools", "").trim() : "");
            out.put(item);
        }
        return out;
    }

    public JSONObject syncCourses() {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null) {
                out.put("ok", false);
                out.put("error", "请先登录学习通账号");
                return out;
            }
            Map<String, String> jar = cookiesFromJson(s);
            JSONArray courses;
            try {
                courses = fetchCoursesInternal(jar);
            } catch (Exception e) {
                String phone = s.optString("phone", "");
                String pwd = s.optString("password", "");
                if (!phone.isEmpty() && !pwd.isEmpty()) {
                    JSONObject re = login(phone, pwd);
                    if (re.optBoolean("ok", false)) return re;
                }
                throw e;
            }
            s.put("cookies", cookiesToJson(jar));
            s.put("courses", courses);
            s.put("updatedAt", System.currentTimeMillis());
            writeSession(s);
            out.put("ok", true);
            out.put("state", publicState());
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "同步学习通课程失败");
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static String typeNameFor(int code, String fb) {
        if (fb != null && !fb.isEmpty()) return fb;
        switch (code) {
            case 2: return "签到";
            case 3: case 14: return "问卷";
            case 4: return "抢答";
            case 5: return "讨论";
            case 11: return "选人";
            case 17: return "直播";
            case 23: return "评分";
            case 35: return "分组任务";
            case 42: return "测验";
            case 43: return "投票";
            case 45: return "通知";
            default: return "课堂活动";
        }
    }

    private static String fmtTs(long ts) {
        if (ts <= 0) return "";
        long ms = ts > 100000000000L ? ts : ts * 1000L;
        return new SimpleDateFormat("M/d HH:mm", Locale.CHINA).format(new Date(ms));
    }

    public JSONObject getCourseDetail(String courseId, String classId, String cpi) {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null) {
                out.put("ok", false);
                out.put("error", "请先登录学习通账号");
                return out;
            }
            Map<String, String> jar = cookiesFromJson(s);
            String fields = encUrl("id,bbsid,classscore,isstart,allowdownload,chatid,name,state,isfiled,visiblescore,begindate,course.fields(id,name,infocontent,imageurl,teacherfactor,jobcount,knowledge.fields(id,name,indexOrder,parentnodeid,status,layer,label))");
            String clazzUrl = "https://mooc1-api.chaoxing.com/gas/clazz?id=" + encUrl(classId) + "&personid=" + encUrl(cpi) + "&fields=" + fields + "&view=json";
            String activeUrl = "https://mobilelearn.chaoxing.com/v2/apis/active/student/activelist?fid=0&courseId=" + encUrl(courseId) + "&classId=" + encUrl(classId) + "&showNotStartedActive=0";
            String workUrl = "https://mooc1-api.chaoxing.com/work/stu-work?courseId=" + encUrl(courseId) + "&classId=" + encUrl(classId) + "&cpi=" + encUrl(cpi) + "&view=json";

            JSONObject clazzData = null;
            try { clazzData = new JSONObject(httpReq(clazzUrl, "GET", UA_MOBILE, jar, null, null)); } catch (Exception ignored) {}
            JSONObject activeData = null;
            try { activeData = new JSONObject(httpReq(activeUrl, "GET", UA_MOBILE, jar, null, null)); } catch (Exception ignored) {}
            JSONObject workData = null;
            try { workData = new JSONObject(httpReq(workUrl, "GET", UA_MOBILE, jar, null, null)); } catch (Exception ignored) {}
            JSONArray materialsArr = fetchMaterials(courseId, classId, cpi, "0", "", "", jar);

            // Collect knowledge nodes
            JSONArray rawNodes = new JSONArray();
            if (clazzData != null) {
                JSONArray dArr = clazzData.optJSONArray("data");
                JSONObject root = (dArr != null && dArr.length() > 0) ? dArr.optJSONObject(0) : clazzData;
                if (root != null) {
                    JSONObject cWrap = root.optJSONObject("course");
                    JSONObject cObj = null;
                    if (cWrap != null) {
                        JSONArray ca = cWrap.optJSONArray("data");
                        cObj = (ca != null && ca.length() > 0) ? ca.optJSONObject(0) : cWrap;
                    }
                    if (cObj != null && cObj.optJSONObject("knowledge") != null) {
                        JSONArray kn = cObj.optJSONObject("knowledge").optJSONArray("data");
                        if (kn != null) rawNodes = kn;
                    }
                }
            }

            StringBuilder nodeIds = new StringBuilder();
            for (int i = 0; i < rawNodes.length(); i++) {
                JSONObject n = rawNodes.optJSONObject(i);
                if (n == null) continue;
                String id = n.optString("id", "");
                if (!id.isEmpty()) {
                    if (nodeIds.length() > 0) nodeIds.append(",");
                    nodeIds.append(id);
                }
            }

            JSONObject jobsMap = new JSONObject();
            if (nodeIds.length() > 0) {
                try {
                    String uid = s.optString("uid", "");
                    String form = "view=json&nodes=" + encUrl(nodeIds.toString()) + "&clazzid=" + encUrl(classId) + "&courseid=" + encUrl(courseId) + "&cpi=" + encUrl(cpi) + "&userid=" + encUrl(uid);
                    JSONObject jRes = new JSONObject(httpReq("https://mooc1-api.chaoxing.com/job/myjobsnodesmap", "POST", UA_MOBILE, jar, form, null));
                    jobsMap = jRes.optJSONObject("data") != null ? jRes.optJSONObject("data") : jRes;
                } catch (Exception ignored) {}
            }

            // Build ordered chapters list
            List<JSONObject> parsedNodes = new ArrayList<>();
            Map<String, Boolean> idSet = new HashMap<>();
            for (int i = 0; i < rawNodes.length(); i++) {
                JSONObject n = rawNodes.optJSONObject(i);
                if (n == null) continue;
                String id = n.optString("id", "").trim();
                String name = n.optString("name", "").trim();
                if (id.isEmpty() || name.isEmpty()) continue;
                idSet.put(id, true);
                JSONObject ji = jobsMap.optJSONObject(id);
                int total = ji != null ? ji.optInt("totalcount", ji.optInt("jobcount", 0)) : 0;
                int unfin = ji != null ? ji.optInt("unfinishcount", ji.has("finishedcount") ? Math.max(0, total - ji.optInt("finishedcount", 0)) : 0) : 0;
                int fin = Math.max(0, total - unfin);
                JSONObject item = new JSONObject();
                item.put("id", id);
                item.put("parentId", n.optString("parentnodeid", "0"));
                item.put("name", name);
                item.put("label", n.optString("label", "").trim());
                item.put("layer", n.optInt("layer", 1));
                item.put("order", n.optInt("indexOrder", n.optInt("indexorder", i)));
                item.put("totalJobs", total);
                item.put("finishedJobs", fin);
                item.put("unfinishCount", unfin);
                item.put("completed", total > 0 && unfin == 0);
                parsedNodes.add(item);
            }

            Map<String, List<JSONObject>> byParent = new HashMap<>();
            for (JSONObject n : parsedNodes) {
                String pid = n.optString("parentId", "0");
                if ("0".equals(pid) || !idSet.containsKey(pid)) pid = "0";
                if (!byParent.containsKey(pid)) byParent.put(pid, new ArrayList<>());
                byParent.get(pid).add(n);
            }
            JSONArray orderedChapters = new JSONArray();
            visitTree("0", 0, byParent, orderedChapters);

            int totalJobs = 0, finishedJobs = 0, totalChapters = 0, completedChapters = 0;
            for (int i = 0; i < orderedChapters.length(); i++) {
                JSONObject c = orderedChapters.optJSONObject(i);
                if (c != null && c.optInt("totalJobs", 0) > 0) {
                    totalJobs += c.optInt("totalJobs", 0);
                    finishedJobs += c.optInt("finishedJobs", 0);
                    totalChapters++;
                    if (c.optBoolean("completed", false)) completedChapters++;
                }
            }

            // Build tasks list
            List<JSONObject> taskList = new ArrayList<>();
            if (activeData != null) {
                JSONObject ad = activeData.optJSONObject("data");
                JSONArray arr = ad != null ? ad.optJSONArray("activeList") : activeData.optJSONArray("activeList");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject a = arr.optJSONObject(i);
                        if (a == null) continue;
                        String title = a.optString("nameOne", a.optString("nameTwo", a.optString("name", ""))).trim();
                        if (title.isEmpty()) continue;
                        boolean active = a.optInt("status", 2) == 1;
                        int aType = a.optInt("activeType", 0);
                        String timeTxt = a.optString("nameFour", "").trim();
                        if (timeTxt.isEmpty()) timeTxt = fmtTs(a.optLong("endTime", a.optLong("startTime", 0)));
                        JSONObject t = new JSONObject();
                        t.put("id", "act-" + a.optString("id", String.valueOf(i)));
                        t.put("rawId", a.optString("id", "").trim());
                        t.put("kind", "activity");
                        t.put("activeType", aType);
                        t.put("typeName", typeNameFor(aType, a.optString("typeName", "")));
                        t.put("title", title);
                        t.put("status", active ? "active" : "done");
                        t.put("statusText", active ? "进行中" : "已结束");
                        t.put("timeText", timeTxt);
                        t.put("startTime", a.optLong("startTime", 0));
                        t.put("endTime", a.optLong("endTime", 0));
                        t.put("url", a.optString("url", "").trim());
                        taskList.add(t);
                    }
                }
            }
            if (workData != null) {
                JSONObject wd = workData.optJSONObject("data");
                JSONArray arr = wd != null ? wd.optJSONArray("list") : workData.optJSONArray("list");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject w = arr.optJSONObject(i);
                        if (w == null) continue;
                        String title = w.optString("title", w.optString("name", "")).trim();
                        if (title.isEmpty()) continue;
                        String st = w.optString("statusName", "").trim();
                        boolean pend = st.contains("未") || st.contains("待") || st.contains("进行") || w.optInt("status", 2) <= 1;
                        JSONObject t = new JSONObject();
                        t.put("id", "work-" + w.optString("id", String.valueOf(i)));
                        t.put("rawId", w.optString("workId", w.optString("id", "")).trim());
                        t.put("kind", "work");
                        t.put("typeName", "作业");
                        t.put("title", title);
                        t.put("status", pend ? "active" : "done");
                        t.put("statusText", st.isEmpty() ? (pend ? "待提交" : "已完成") : st);
                        t.put("timeText", w.optString("endTime", w.optString("deadline", "")).trim());
                        t.put("startTime", w.optLong("startTimeStamp", 0));
                        t.put("endTime", w.optLong("endTimeStamp", 0));
                        t.put("url", w.optString("url", "").trim());
                        taskList.add(t);
                    }
                }
            }

            Collections.sort(taskList, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject a, JSONObject b) {
                    boolean aa = "active".equals(a.optString("status"));
                    boolean ba = "active".equals(b.optString("status"));
                    if (aa != ba) return aa ? -1 : 1;
                    long ta = Math.max(a.optLong("startTime", 0), a.optLong("endTime", 0));
                    long tb = Math.max(b.optLong("startTime", 0), b.optLong("endTime", 0));
                    return Long.compare(tb, ta);
                }
            });
            JSONArray tasksArr = new JSONArray();
            int activeTaskCount = 0;
            for (int i = 0; i < Math.min(60, taskList.size()); i++) {
                JSONObject t = taskList.get(i);
                if ("active".equals(t.optString("status"))) activeTaskCount++;
                tasksArr.put(t);
            }

            JSONObject summary = new JSONObject();
            summary.put("totalChapters", totalChapters);
            summary.put("completedChapters", completedChapters);
            summary.put("totalJobs", totalJobs);
            summary.put("finishedJobs", finishedJobs);
            summary.put("percent", totalJobs > 0 ? Math.round((finishedJobs * 100.0f) / totalJobs) : 0);
            summary.put("activeTaskCount", activeTaskCount);
            summary.put("materialCount", materialsArr.length());

            out.put("ok", true);
            out.put("courseId", courseId);
            out.put("classId", classId);
            out.put("cpi", cpi);
            out.put("summary", summary);
            out.put("chapters", orderedChapters);
            out.put("tasks", tasksArr);
            out.put("materials", materialsArr);
            out.put("fetchedAt", System.currentTimeMillis());
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "获取课程进度与任务失败");
            } catch (Exception ignored) {}
        }
        return out;
    }

    public JSONObject getCourseMaterials(String courseId, String classId, String cpi, String dataId, String enc, String folderUrl) {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null) {
                out.put("ok", false);
                out.put("error", "请先登录学习通账号");
                return out;
            }
            Map<String, String> jar = cookiesFromJson(s);
            JSONArray mats = fetchMaterials(courseId, classId, cpi, dataId, enc, folderUrl, jar);
            out.put("ok", true);
            out.put("dataId", dataId == null || dataId.isEmpty() ? "0" : dataId);
            out.put("materials", mats);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "获取目录资料失败");
            } catch (Exception ignored) {}
        }
        return out;
    }

    private JSONArray fetchMaterials(String courseId, String classId, String cpi, String dataId, String enc, String folderUrl, Map<String, String> jar) {
        String did = (dataId == null || dataId.trim().isEmpty()) ? "0" : dataId.trim();
        String qDid = !"0".equals(did) ? ("&dataId=" + encUrl(did)) : "";
        String qEnc = (enc != null && !enc.trim().isEmpty()) ? ("&enc=" + encUrl(enc.trim())) : "";
        List<String> urls = new ArrayList<>();
        if (folderUrl != null && folderUrl.trim().startsWith("https://") && folderUrl.contains("chaoxing.com/")) {
            urls.add(folderUrl.trim());
        }
        urls.add("https://mooc2-ans.chaoxing.com/mooc2-ans/coursedata/stu-datalist?courseid=" + encUrl(courseId) + "&clazzid=" + encUrl(classId) + "&cpi=" + encUrl(cpi) + "&ut=s&type=1" + qDid + qEnc);
        urls.add("https://mooc1.chaoxing.com/coursedata?courseId=" + encUrl(courseId) + "&classId=" + encUrl(classId) + "&type=1&ut=s&cpi=" + encUrl(cpi) + qDid + qEnc);
        urls.add("https://mooc1-api.chaoxing.com/coursedata?courseId=" + encUrl(courseId) + "&classId=" + encUrl(classId) + "&cpi=" + encUrl(cpi) + "&ut=s&type=1&dataId=" + encUrl(did) + qEnc + "&view=json");
        for (int u = 0; u < urls.size(); u++) {
            try {
                String curUrl = urls.get(u);
                String ua = curUrl.contains("mooc1-api.") ? UA_MOBILE : UA_WEB;
                Map<String, String> hdr = new HashMap<>();
                if (curUrl.contains("mooc2-ans.")) hdr.put("Referer", "https://mooc2-ans.chaoxing.com/");
                else if (curUrl.contains("mooc1.chaoxing.com")) hdr.put("Referer", "https://mooc1.chaoxing.com/");
                String raw = httpReq(curUrl, "GET", ua, jar, null, hdr);
                if (raw == null) continue;
                String trimmed = raw.trim();
                if (trimmed.isEmpty()) continue;
                if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
                    JSONArray parsed = parseMaterialsJson(trimmed);
                    if (parsed.length() > 0) return parsed;
                }
                JSONArray htmlParsed = parseMaterialsHtml(trimmed, courseId, classId, cpi);
                if (htmlParsed.length() > 0) return htmlParsed;
            } catch (Exception ignored) {}
        }
        return new JSONArray();
    }

    private static JSONArray parseMaterialsJson(String raw) throws Exception {
        JSONArray out = new JSONArray();
        JSONObject matData = new JSONObject(raw);
        JSONArray mArr = null;
        JSONObject md = matData.optJSONObject("data");
        if (md != null) {
            mArr = md.optJSONArray("list");
            if (mArr == null) mArr = md.optJSONArray("dataList");
        }
        if (mArr == null) mArr = matData.optJSONArray("data");
        if (mArr == null) mArr = matData.optJSONArray("list");
        if (mArr == null) return out;
        for (int i = 0; i < Math.min(60, mArr.length()); i++) {
            JSONObject item = mArr.optJSONObject(i);
            if (item == null) continue;
            String mName = item.optString("dataName", item.optString("name", item.optString("title", ""))).trim();
            if (mName.isEmpty()) continue;
            boolean isFolder = item.optInt("type", 1) == 0 || item.optBoolean("isFolder", false);
            String ext = isFolder ? "FOLDER" : "FILE";
            int dot = mName.lastIndexOf('.');
            if (!isFolder && dot > 0 && dot < mName.length() - 1) {
                ext = mName.substring(dot + 1).toUpperCase(Locale.ROOT);
            }
            long sz = item.optLong("size", item.optLong("fileSize", 0));
            String szTxt = sz > 1048576L ? String.format(Locale.US, "%.1fMB", sz / 1048576.0)
                : (sz > 0 ? Math.max(1, sz / 1024) + "KB" : item.optString("sizeStr", ""));
            String objId = item.optString("objectId", item.optString("objectid", "")).trim();
            String mUrl = item.optString("downloadUrl", item.optString("url", "")).trim();
            if (mUrl.isEmpty() && !objId.isEmpty()) {
                mUrl = "https://mooc1-api.chaoxing.com/ananas/status/" + encUrl(objId);
            }
            JSONObject mObj = new JSONObject();
            mObj.put("id", "mat-" + item.optString("id", String.valueOf(i)));
            mObj.put("dataId", item.optString("dataId", item.optString("id", "")).trim());
            mObj.put("enc", item.optString("enc", "").trim());
            mObj.put("name", mName);
            mObj.put("ext", ext);
            mObj.put("isFolder", isFolder);
            mObj.put("sizeText", szTxt);
            mObj.put("dateText", item.optString("uploadTime", fmtTs(item.optLong("createTime", 0))));
            mObj.put("objectId", objId);
            mObj.put("url", mUrl);
            out.put(mObj);
        }
        return out;
    }

    private static String matchFirst(Pattern p, String s) {
        Matcher m = p.matcher(s);
        return m.find() ? m.group(1) : "";
    }

    private static JSONArray parseMaterialsHtml(String html, String courseId, String classId, String cpi) throws Exception {
        JSONArray out = new JSONArray();
        if (html == null || html.length() < 40) return out;
        Set<String> seen = new HashSet<>();
        Pattern rowP = Pattern.compile("<(li|tr)\\b([^>]*)>([\\s\\S]*?)</\\1>", Pattern.CASE_INSENSITIVE);
        Pattern hintP = Pattern.compile("(?:dataid|data-id|objectid|afolder|downloadData|downloadFile|dataName|file-name|data-name|source=)", Pattern.CASE_INSENSITIVE);
        Pattern dataIdP = Pattern.compile("\\b(?:dataid|data-id|data-dataid|fileid|resid)\\s*=\\s*[\"']?([a-zA-Z0-9_-]+)[\"']?", Pattern.CASE_INSENSITIVE);
        Pattern dataAttrP = Pattern.compile("\\bdata\\s*=\\s*[\"']?(\\d{4,})[\"']?", Pattern.CASE_INSENSITIVE);
        Pattern dlIdP = Pattern.compile("(?:downloadData\\?[^\"']*|[?&])dataId=([a-zA-Z0-9_-]+)", Pattern.CASE_INSENSITIVE);
        Pattern objIdP = Pattern.compile("\\b(?:objectid|data-objectid)\\s*=\\s*[\"']([a-zA-Z0-9_-]{8,})[\"']", Pattern.CASE_INSENSITIVE);
        Pattern encP = Pattern.compile("(?:\\b(?:data-enc|enc)\\s*=\\s*[\"']([a-zA-Z0-9_-]{6,})[\"']|[?&]enc=([a-zA-Z0-9_-]{6,}))", Pattern.CASE_INSENSITIVE);
        Pattern folderP = Pattern.compile("(?:type\\s*=\\s*[\"']?afolder[\"']?|data-type\\s*=\\s*[\"']?folder[\"']?|class\\s*=\\s*[\"'][^\"']*(?:afolder|icon-folder|folder_icon)[^\"']*[\"']|openFolder\\s*\\(|toOpen\\s*\\()", Pattern.CASE_INSENSITIVE);
        Pattern nameAttrP = Pattern.compile("\\b(?:data-name|dataname|filename)\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE);
        Pattern titleAttrP = Pattern.compile("<(?:a|span|p|div)[^>]*title\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE);
        Pattern aTextP = Pattern.compile("<a[^>]*>([\\s\\S]*?)</a>", Pattern.CASE_INSENSITIVE);
        Pattern sizeP = Pattern.compile("\\b(\\d+(?:\\.\\d+)?\\s*(?:KB|MB|GB|B))\\b", Pattern.CASE_INSENSITIVE);
        Pattern dateP = Pattern.compile("\\b(20\\d{2}[-/]\\d{1,2}[-/]\\d{1,2}(?:\\s+\\d{1,2}:\\d{2})?)\\b");

        Matcher rm = rowP.matcher(html);
        while (rm.find()) {
            String attrs = rm.group(2) != null ? rm.group(2) : "";
            String inner = rm.group(3) != null ? rm.group(3) : "";
            String full = attrs + " " + inner;
            if (!hintP.matcher(full).find()) continue;

            // Parse Mooc2 toOpen(dataName, type, dataId, objectId, url, ..., clazzId, enc, ...)
            List<String> toOpenArgs = new ArrayList<>();
            Matcher tom = Pattern.compile("\\btoOpen\\s*\\(([\\s\\S]*?)\\)", Pattern.CASE_INSENSITIVE).matcher(full);
            if (tom.find()) {
                Matcher am = Pattern.compile("'([^']*)'|\"([^\"]*)\"|([0-9]+)").matcher(tom.group(1));
                while (am.find()) {
                    String v = am.group(1) != null ? am.group(1) : (am.group(2) != null ? am.group(2) : am.group(3));
                    toOpenArgs.add(v != null ? v : "");
                }
            }
            String toOpenType = toOpenArgs.size() > 1 ? toOpenArgs.get(1).trim().toLowerCase(Locale.ROOT) : "";
            String toOpenDataId = toOpenArgs.size() > 2 ? toOpenArgs.get(2).trim() : "";
            String toOpenObjId = toOpenArgs.size() > 3 ? toOpenArgs.get(3).trim() : "";
            String toOpenEnc = toOpenArgs.size() > 9 ? toOpenArgs.get(9).trim() : "";

            String dataId = toOpenDataId;
            if (dataId.isEmpty()) dataId = matchFirst(dataIdP, attrs);
            if (dataId.isEmpty()) dataId = matchFirst(dataAttrP, attrs);
            if (dataId.isEmpty()) dataId = matchFirst(dataIdP, inner);
            if (dataId.isEmpty()) dataId = matchFirst(dataAttrP, inner);
            if (dataId.isEmpty()) dataId = matchFirst(dlIdP, inner);
            String objId = !toOpenObjId.isEmpty() ? toOpenObjId : matchFirst(objIdP, full);
            String encVal = toOpenEnc;
            if (encVal.isEmpty()) {
                Matcher em = encP.matcher(full);
                if (em.find()) encVal = em.group(1) != null ? em.group(1) : (em.group(2) != null ? em.group(2) : "");
            }
            boolean isFolder = "afolder".equals(toOpenType) || (toOpenType.isEmpty() && folderP.matcher(full).find());

            String name = matchFirst(nameAttrP, attrs);
            if (name.isEmpty()) name = matchFirst(titleAttrP, inner);
            if (name.isEmpty()) name = matchFirst(aTextP, inner);
            name = name.replaceAll("<[^>]+>", " ").replace("&amp;", "&").replace("&nbsp;", " ").replaceAll("\\s+", " ").trim();
            if (name.isEmpty() || name.length() > 180 || name.matches("^(全部资料|下载|删除|更多|操作|返回上一级|新建文件夹|上传资料|名称|大小|上传时间)$")) {
                continue;
            }
            String dKey = !dataId.isEmpty() ? ("id:" + dataId) : ("n:" + name);
            if (!seen.add(dKey)) continue;

            String ext = isFolder ? "FOLDER" : "FILE";
            int dot = name.lastIndexOf('.');
            if (!isFolder && dot > 0 && dot < name.length() - 1) {
                String sfx = name.substring(dot + 1);
                if (sfx.length() >= 2 && sfx.length() <= 6) ext = sfx.toUpperCase(Locale.ROOT);
            }
            String sizeText = matchFirst(sizeP, inner).replaceAll("\\s+", "");
            String dateText = matchFirst(dateP, inner).trim();
            String url = "";
            if (isFolder && !dataId.isEmpty() && !courseId.isEmpty()) {
                url = "https://mooc2-ans.chaoxing.com/mooc2-ans/coursedata/stu-datalist?courseid=" + encUrl(courseId) + "&clazzid=" + encUrl(classId) + "&cpi=" + encUrl(cpi) + "&ut=s&type=1&dataId=" + encUrl(dataId);
            } else if (!isFolder && !dataId.isEmpty() && !courseId.isEmpty()) {
                url = "https://mooc1.chaoxing.com/coursedata/downloadData?dataId=" + encUrl(dataId) + "&classId=" + encUrl(classId) + "&cpi=" + encUrl(cpi) + "&courseId=" + encUrl(courseId) + "&ut=s";
            } else if (!objId.isEmpty()) {
                url = "https://mooc1-api.chaoxing.com/ananas/status/" + encUrl(objId);
            }

            JSONObject mObj = new JSONObject();
            mObj.put("id", "mat-" + (!dataId.isEmpty() ? dataId : (!objId.isEmpty() ? objId : String.valueOf(out.length()))));
            mObj.put("dataId", dataId);
            mObj.put("enc", encVal);
            mObj.put("name", name);
            mObj.put("ext", ext);
            mObj.put("isFolder", isFolder);
            mObj.put("sizeText", sizeText);
            mObj.put("dateText", dateText);
            mObj.put("objectId", objId);
            mObj.put("url", url);
            out.put(mObj);
            if (out.length() >= 60) break;
        }
        return out;
    }

    private static byte[] httpReqBytes(String urlStr, String ua, Map<String, String> jar, Map<String, String> extraHeaders) throws Exception {
        String cur = urlStr;
        for (int hops = 0; hops < 5; hops++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(cur).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", ua);
            String cookie = serializeCookies(jar);
            if (!cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);
            if (extraHeaders != null) {
                for (Map.Entry<String, String> h : extraHeaders.entrySet()) {
                    conn.setRequestProperty(h.getKey(), h.getValue());
                }
            }
            int code = conn.getResponseCode();
            parseSetCookies(conn, jar);
            if (code >= 300 && code < 400) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) break;
                cur = loc.startsWith("http") ? loc : new URL(new URL(cur), loc).toString();
                continue;
            }
            InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            if (is != null) {
                byte[] buf = new byte[8192];
                int n;
                int total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > 15 * 1024 * 1024) {
                        is.close();
                        conn.disconnect();
                        throw new Exception("文件超过 15MB 限制");
                    }
                    bos.write(buf, 0, n);
                }
                is.close();
            }
            conn.disconnect();
            if (code < 200 || code >= 400) throw new Exception("下载文件失败 (HTTP " + code + ")");
            return bos.toByteArray();
        }
        throw new Exception("下载重定向次数过多");
    }

    private static String extractDocxBytes(byte[] bytes) throws Exception {
        String docXml = "";
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                if ("word/document.xml".equals(entry.getName())) {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = zis.read(buf)) > 0) bos.write(buf, 0, n);
                    docXml = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                    break;
                }
            }
        }
        if (docXml.isEmpty()) throw new Exception("未在 .docx 中找到正文 (word/document.xml)");
        StringBuilder sb = new StringBuilder();
        Pattern pPat = Pattern.compile("<w:p\\b[^>]*>([\\s\\S]*?)</w:p>");
        Pattern tPat = Pattern.compile("<w:t\\b[^>]*>([\\s\\S]*?)</w:t>");
        Matcher pm = pPat.matcher(docXml);
        while (pm.find()) {
            String inner = pm.group(1).replaceAll("<w:tab\\b[^>]*/>", "\t").replaceAll("<w:(?:br|cr)\\b[^>]*/>", "\n");
            Matcher tm = tPat.matcher(inner);
            StringBuilder line = new StringBuilder();
            while (tm.find()) {
                line.append(tm.group(1)
                    .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                    .replace("&quot;", "\"").replace("&apos;", "'"));
            }
            String s = line.toString().trim();
            if (!s.isEmpty()) {
                if (sb.length() > 0) sb.append("\n");
                sb.append(s);
            }
        }
        return sb.toString().trim();
    }

    private static JSONArray extractGroupsJson(JSONObject root) throws Exception {
        JSONArray groups = new JSONArray();
        if (root == null) return groups;
        JSONObject d = root.optJSONObject("data");
        if (d == null) d = root;
        JSONArray arr = d.optJSONArray("groupList");
        if (arr == null) arr = d.optJSONArray("groups");
        if (arr == null) arr = d.optJSONArray("teamList");
        if (arr == null) arr = d.optJSONArray("taskGroupList");
        if (arr == null) arr = d.optJSONArray("list");
        if (arr == null) arr = root.optJSONArray("data");
        if (arr == null) return groups;
        for (int i = 0; i < Math.min(40, arr.length()); i++) {
            JSONObject g = arr.optJSONObject(i);
            if (g == null) continue;
            String gName = g.optString("groupName", g.optString("name", g.optString("teamName", "第 " + (i + 1) + " 组"))).trim();
            String leader = g.optString("leaderName", g.optString("leader", "")).trim();
            JSONArray rawMem = g.optJSONArray("memberList");
            if (rawMem == null) rawMem = g.optJSONArray("members");
            if (rawMem == null) rawMem = g.optJSONArray("userList");
            if (rawMem == null) rawMem = g.optJSONArray("students");
            JSONArray members = new JSONArray();
            if (rawMem != null) {
                for (int j = 0; j < Math.min(40, rawMem.length()); j++) {
                    Object item = rawMem.opt(j);
                    if (item instanceof String) {
                        String mn = ((String) item).trim();
                        if (!mn.isEmpty()) members.put(mn);
                    } else if (item instanceof JSONObject) {
                        JSONObject mo = (JSONObject) item;
                        String mn = mo.optString("name", mo.optString("realName", mo.optString("uname", mo.optString("userName", "")))).trim();
                        if (mn.isEmpty()) continue;
                        if ((mo.optInt("isLeader", 0) == 1 || mo.optBoolean("isLeader", false) || mo.optInt("role", 0) == 1) && leader.isEmpty()) {
                            leader = mn;
                        }
                        members.put(mn);
                    }
                }
            }
            JSONObject gObj = new JSONObject();
            gObj.put("name", gName);
            gObj.put("leader", leader);
            gObj.put("members", members);
            gObj.put("status", g.optString("statusName", g.optString("submitStatusText", "")).trim());
            gObj.put("score", g.has("score") && !g.isNull("score") ? String.valueOf(g.opt("score")).trim() : "");
            groups.put(gObj);
        }
        return groups;
    }

    public JSONObject getTaskDetail(String kind, int activeType, String rawId, String url, String courseId, String classId, String cpi, String title) {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null) {
                out.put("ok", false);
                out.put("error", "请先登录学习通账号");
                return out;
            }
            Map<String, String> jar = cookiesFromJson(s);
            if ("activity".equals(kind) && rawId != null && !rawId.isEmpty()) {
                try {
                    String infoUrl = "https://mobilelearn.chaoxing.com/v2/apis/active/getPPTActiveInfo?activeId=" + encUrl(rawId);
                    JSONObject j = new JSONObject(httpReq(infoUrl, "GET", UA_MOBILE, jar, null, null));
                    JSONObject d = j.optJSONObject("data");
                    if (d == null) d = j;
                    StringBuilder content = new StringBuilder();
                    String resolvedUrl = url != null ? url : "";
                    String dName = d.optString("name", "").trim();
                    if (!dName.isEmpty()) content.append("标题：").append(dName).append("\n");
                    String rawBody = d.optString("content", "").trim();
                    boolean handledJson = false;
                    if (rawBody.startsWith("{")) {
                        try {
                            JSONObject cj = new JSONObject(rawBody);
                            handledJson = true;
                            String stuLink = cj.optString("stuUrl", cj.optString("studentUrl", cj.optString("mobileUrl", cj.optString("url", "")))).trim();
                            if (stuLink.startsWith("http")) resolvedUrl = stuLink;
                            String[] keys = new String[]{"desc", "description", "intro", "requirement", "prompt", "notice", "text", "content"};
                            int added = 0;
                            for (String k : keys) {
                                String v = cj.optString(k, "").trim();
                                if (!v.isEmpty() && !v.startsWith("http") && !v.startsWith("{")) {
                                    content.append(v.replaceAll("<[^>]+>", " ").replace("&nbsp;", " ").replaceAll("\\s+", " ").trim()).append("\n");
                                    added++;
                                }
                            }
                            if (added == 0) content.append("该任务为学习通在线互动/评测活动，点击下方按钮前往查看。\n");
                        } catch (Exception ignored) {}
                    }
                    if (!handledJson && !rawBody.isEmpty()) {
                        String dBody = rawBody.replaceAll("<[^>]+>", " ").replace("&nbsp;", " ").replaceAll("\\s+", " ").trim();
                        if (!dBody.isEmpty()) content.append(dBody).append("\n");
                    }
                    JSONArray qList = d.optJSONArray("questionList");
                    if (qList != null) {
                        for (int i = 0; i < Math.min(30, qList.length()); i++) {
                            JSONObject q = qList.optJSONObject(i);
                            if (q == null) continue;
                            String qt = q.optString("content", q.optString("title", "")).replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
                            if (!qt.isEmpty()) content.append(i + 1).append(". ").append(qt).append("\n");
                        }
                    }
                    JSONArray atts = new JSONArray();
                    JSONArray fArr = d.optJSONArray("fileObjects");
                    if (fArr == null) fArr = d.optJSONArray("attachList");
                    if (fArr != null) {
                        for (int i = 0; i < fArr.length(); i++) {
                            JSONObject f = fArr.optJSONObject(i);
                            if (f == null) continue;
                            String oid = f.optString("objectId", f.optString("objectid", "")).trim();
                            String fn = f.optString("name", f.optString("fileName", "")).trim();
                            if (fn.isEmpty()) continue;
                            JSONObject aObj = new JSONObject();
                            aObj.put("id", "att-" + (oid.isEmpty() ? String.valueOf(i) : oid));
                            aObj.put("objectId", oid);
                            aObj.put("name", fn);
                            int dot = fn.lastIndexOf('.');
                            aObj.put("ext", (dot > 0 && dot < fn.length() - 1) ? fn.substring(dot + 1).toUpperCase(Locale.ROOT) : "FILE");
                            String fu = f.optString("url", f.optString("downloadUrl", "")).trim();
                            if (fu.isEmpty() && !oid.isEmpty()) fu = "https://mooc1-api.chaoxing.com/ananas/status/" + encUrl(oid);
                            aObj.put("url", fu);
                            atts.put(aObj);
                        }
                    }
                    JSONArray groups = extractGroupsJson(d);
                    if (activeType == 35 || (title != null && title.contains("分组"))) {
                        String stStr = d.optString("starttimeStr", "").trim();
                        if (!stStr.isEmpty()) content.append("发布时间：").append(stStr).append("\n");
                        String endStr = d.optString("endTime", d.optString("endtimeStr", d.optString("restTime", ""))).trim();
                        if (!endStr.isEmpty()) content.append("截止/状态：").append(endStr).append("\n");
                        int gNum = d.optInt("groupNum", 0);
                        int maxM = d.optInt("maxStuNumOneGroup", 0);
                        if (gNum > 0 || maxM > 0) {
                            content.append("分组规则：");
                            if (gNum > 0) content.append("共 ").append(gNum).append(" 组");
                            if (gNum > 0 && maxM > 0) content.append(" · ");
                            if (maxM > 0) content.append("每组最多 ").append(maxM).append(" 人");
                            content.append("\n");
                        }
                        if (d.has("onlyLeaderSubmit")) {
                            content.append("提交要求：").append(d.optInt("onlyLeaderSubmit", 0) == 1 ? "仅组长提交" : "组内成员均可提交").append("\n");
                        }
                        int wt = d.optInt("weightTeacher", 0);
                        int ww = d.optInt("weightWithInGroup", 0);
                        int wb = d.optInt("weightBetween", 0);
                        int ws = d.optInt("weightSelf", 0);
                        if (wt > 0 || ww > 0 || wb > 0 || ws > 0) {
                            List<String> wList = new ArrayList<>();
                            if (wt > 0) wList.add("教师 " + wt + "%");
                            if (ww > 0) wList.add("组内互评 " + ww + "%");
                            if (wb > 0) wList.add("组间互评 " + wb + "%");
                            if (ws > 0) wList.add("自评 " + ws + "%");
                            StringBuilder wsb = new StringBuilder();
                            for (int wi = 0; wi < wList.size(); wi++) {
                                if (wi > 0) wsb.append(" · ");
                                wsb.append(wList.get(wi));
                            }
                            content.append("评分权重：").append(wsb.toString()).append("\n");
                        }
                        List<String> gUrls = new ArrayList<>();
                        String pid = d.optString("parentid", "").trim();
                        if (!pid.isEmpty() && !"0".equals(pid) && !pid.equals(rawId)) {
                            gUrls.add("https://mobilelearn.chaoxing.com/v2/apis/active/getPPTActiveInfo?activeId=" + encUrl(pid));
                        }
                        gUrls.add("https://mobilelearn.chaoxing.com/v2/apis/task/getSubmittedTaskGroup?activeId=" + encUrl(rawId) + "&courseId=" + encUrl(courseId) + "&clazzId=" + encUrl(classId));
                        gUrls.add("https://mobilelearn.chaoxing.com/v2/apis/group/getGroupList?courseId=" + encUrl(courseId) + "&classId=" + encUrl(classId) + "&activeId=" + encUrl(rawId));
                        for (String gu : gUrls) {
                            try {
                                JSONObject gj = new JSONObject(httpReq(gu, "GET", UA_MOBILE, jar, null, null));
                                JSONArray gl = extractGroupsJson(gj);
                                if (gl.length() > groups.length()) groups = gl;
                                JSONObject gd = gj.optJSONObject("data");
                                if (gd == null) gd = gj;
                                String gDesc = gd.optString("content", gd.optString("taskContent", gd.optString("desc", ""))).replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
                                if (!gDesc.isEmpty() && content.indexOf(gDesc.substring(0, Math.min(18, gDesc.length()))) < 0) {
                                    content.append(gDesc).append("\n");
                                }
                            } catch (Exception ignored) {}
                        }
                        if (resolvedUrl.isEmpty() && courseId != null && !courseId.isEmpty() && classId != null && !classId.isEmpty()) {
                            resolvedUrl = "https://mobilelearn.chaoxing.com/widget/pcpick/stu/index?courseId=" + encUrl(courseId) + "&jclassId=" + encUrl(classId);
                        }
                    }
                    if (content.length() > 0 || atts.length() > 0 || groups.length() > 0) {
                        out.put("ok", true);
                        out.put("title", !dName.isEmpty() ? dName : (title != null ? title : ""));
                        out.put("content", content.toString().trim());
                        out.put("attachments", atts);
                        out.put("groups", groups);
                        out.put("url", resolvedUrl);
                        return out;
                    }
                } catch (Exception ignored) {}
            }

            List<String> candidates = new ArrayList<>();
            if (url != null && url.startsWith("http")) candidates.add(url);
            if ("work".equals(kind) && rawId != null && !rawId.isEmpty() && courseId != null && !courseId.isEmpty()) {
                candidates.add("https://mooc1-api.chaoxing.com/work/phone/doHomeWork?courseId=" + encUrl(courseId) + "&classId=" + encUrl(classId) + "&workId=" + encUrl(rawId) + "&cpi=" + encUrl(cpi));
            }
            Map<String, String> hdr = new HashMap<>();
            hdr.put("Referer", "https://mooc1.chaoxing.com/");
            for (String u : candidates) {
                try {
                    String html = httpReq(u, "GET", UA_WEB, jar, null, hdr);
                    if (html == null || html.length() < 40) continue;
                    JSONArray atts = new JSONArray();
                    Set<String> seen = new HashSet<>();
                    Matcher om = Pattern.compile("<[^>]*\\b(?:objectid|data-objectid)\\s*=\\s*[\"']([a-zA-Z0-9_-]{8,})[\"'][^>]*>", Pattern.CASE_INSENSITIVE).matcher(html);
                    while (om.find()) {
                        String oid = om.group(1);
                        if (!seen.add(oid)) continue;
                        String fn = matchFirst(Pattern.compile("\\b(?:name|filename|data-name|title)\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE), om.group(0));
                        if (fn.isEmpty()) fn = "附件_" + oid.substring(0, Math.min(8, oid.length()));
                        JSONObject aObj = new JSONObject();
                        aObj.put("id", "att-" + oid);
                        aObj.put("objectId", oid);
                        aObj.put("name", fn);
                        int dot = fn.lastIndexOf('.');
                        aObj.put("ext", (dot > 0 && dot < fn.length() - 1) ? fn.substring(dot + 1).toUpperCase(Locale.ROOT) : "FILE");
                        aObj.put("url", "https://mooc1-api.chaoxing.com/ananas/status/" + encUrl(oid));
                        atts.put(aObj);
                    }
                    String txt = html
                        .replaceAll("(?is)<script\\b[^>]*>.*?</script>", "")
                        .replaceAll("(?is)<style\\b[^>]*>.*?</style>", "")
                        .replaceAll("(?i)<(?:br|/p|/div|/li|/tr|/h[1-6])\\b[^>]*>", "\n")
                        .replaceAll("<[^>]+>", " ")
                        .replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                        .replaceAll("[ \\t]+", " ").replaceAll("\\n{3,}", "\n\n").trim();
                    if (txt.length() > 8000) txt = txt.substring(0, 8000);
                    if (!txt.isEmpty() || atts.length() > 0) {
                        out.put("ok", true);
                        out.put("title", title != null ? title : "");
                        out.put("content", txt);
                        out.put("attachments", atts);
                        out.put("url", u);
                        return out;
                    }
                } catch (Exception ignored) {}
            }
            out.put("ok", true);
            out.put("title", title != null ? title : "");
            out.put("content", "该任务暂无可展示的文字正文（可能为纯签到或需在学习通 App 内作答）。");
            out.put("attachments", new JSONArray());
            out.put("url", url != null ? url : "");
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "获取任务详情失败");
            } catch (Exception ignored) {}
        }
        return out;
    }

    public JSONObject readFileText(String url, String objectId, String name) {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null) {
                out.put("ok", false);
                out.put("error", "请先登录学习通账号");
                return out;
            }
            Map<String, String> jar = cookiesFromJson(s);
            Map<String, String> hdr = new HashMap<>();
            hdr.put("Referer", "https://mooc1.chaoxing.com/");
            String targetUrl = url != null ? url.trim() : "";
            String fileName = name != null ? name.trim() : "";
            String oid = objectId != null ? objectId.trim() : "";
            if (!oid.isEmpty() && (targetUrl.isEmpty() || targetUrl.contains("/ananas/status/"))) {
                try {
                    JSONObject sj = new JSONObject(httpReq("https://mooc1-api.chaoxing.com/ananas/status/" + encUrl(oid), "GET", UA_WEB, jar, null, hdr));
                    String dl = sj.optString("download", sj.optString("http", "")).trim();
                    if (!dl.isEmpty()) targetUrl = dl;
                    if (fileName.isEmpty()) fileName = sj.optString("filename", "").trim();
                } catch (Exception ignored) {}
            }
            if (targetUrl.isEmpty() || !targetUrl.startsWith("http")) {
                out.put("ok", false);
                out.put("error", "缺少有效的文件下载地址");
                return out;
            }
            byte[] bytes = httpReqBytes(targetUrl, UA_WEB, jar, hdr);
            String lower = (fileName.isEmpty() ? targetUrl : fileName).toLowerCase(Locale.ROOT);
            boolean isZip = bytes.length >= 4 && bytes[0] == 0x50 && bytes[1] == 0x4b && bytes[2] == 0x03 && bytes[3] == 0x04;
            String rawText;
            String ext = "FILE";
            if (lower.endsWith(".pptx")) {
                rawText = extractPptxBytes(bytes);
                ext = "PPTX";
            } else if (lower.endsWith(".docx") || isZip) {
                try {
                    rawText = extractDocxBytes(bytes);
                    ext = "DOCX";
                } catch (Exception ex) {
                    rawText = extractPptxBytes(bytes);
                    ext = "PPTX";
                }
            } else if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv") || lower.endsWith(".json") || lower.endsWith(".xml")) {
                rawText = new String(bytes, StandardCharsets.UTF_8).replace("\r\n", "\n").trim();
                int dot = lower.lastIndexOf('.');
                if (dot >= 0) ext = lower.substring(dot + 1).toUpperCase(Locale.ROOT);
            } else {
                out.put("ok", false);
                out.put("error", "暂不支持直接读取该格式正文（支持 .docx / .txt / .md / .csv / .json），可点击外部打开");
                return out;
            }
            int maxChars = 14000;
            boolean truncated = rawText.length() > maxChars;
            String text = truncated ? (rawText.substring(0, maxChars) + "\n…（文档较长，已截取前 " + maxChars + " 字）") : rawText;
            out.put("ok", true);
            out.put("name", fileName.isEmpty() ? "学习通文件" : fileName);
            out.put("ext", ext);
            out.put("text", text);
            out.put("charCount", rawText.length());
            out.put("truncated", truncated);
            out.put("url", targetUrl);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "读取学习通文件失败");
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static String extractPptxBytes(byte[] bytes) throws Exception {
        Map<Integer, String> slides = new HashMap<>();
        Pattern slideP = Pattern.compile("^ppt/slides/slide(\\d+)\\.xml$", Pattern.CASE_INSENSITIVE);
        Pattern tPat = Pattern.compile("<a:t\\b[^>]*>([\\s\\S]*?)</a:t>");
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                Matcher sm = slideP.matcher(entry.getName());
                if (!sm.matches()) continue;
                int num = Integer.parseInt(sm.group(1));
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                while ((n = zis.read(buf)) > 0) bos.write(buf, 0, n);
                String xml = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                Matcher tm = tPat.matcher(xml);
                StringBuilder line = new StringBuilder();
                while (tm.find()) {
                    String s = tm.group(1).replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").trim();
                    if (!s.isEmpty()) {
                        if (line.length() > 0) line.append(" ");
                        line.append(s);
                    }
                }
                if (line.length() > 0) slides.put(num, "[第 " + num + " 页]\n" + line.toString());
            }
        }
        List<Integer> keys = new ArrayList<>(slides.keySet());
        Collections.sort(keys);
        StringBuilder out = new StringBuilder();
        for (int k : keys) {
            if (out.length() > 0) out.append("\n\n");
            out.append(slides.get(k));
        }
        return out.toString().trim();
    }

    public JSONObject downloadFileBase64(String url, String objectId, String name) {
        JSONObject out = new JSONObject();
        try {
            JSONObject s = readSession();
            if (s == null) {
                out.put("ok", false);
                out.put("error", "请先登录学习通账号");
                return out;
            }
            Map<String, String> jar = cookiesFromJson(s);
            Map<String, String> hdr = new HashMap<>();
            hdr.put("Referer", "https://mooc1.chaoxing.com/");
            String targetUrl = url != null ? url.trim() : "";
            String fileName = name != null ? name.trim() : "";
            String oid = objectId != null ? objectId.trim() : "";
            if (!oid.isEmpty() && (targetUrl.isEmpty() || targetUrl.contains("/ananas/status/"))) {
                try {
                    JSONObject sj = new JSONObject(httpReq("https://mooc1-api.chaoxing.com/ananas/status/" + encUrl(oid), "GET", UA_WEB, jar, null, hdr));
                    String dl = sj.optString("download", sj.optString("http", "")).trim();
                    if (!dl.isEmpty()) targetUrl = dl;
                    if (fileName.isEmpty()) fileName = sj.optString("filename", "").trim();
                } catch (Exception ignored) {}
            }
            if (targetUrl.isEmpty() || !targetUrl.startsWith("http")) {
                out.put("ok", false);
                out.put("error", "缺少有效的文件下载地址");
                return out;
            }
            byte[] bytes = httpReqBytes(targetUrl, UA_WEB, jar, hdr);
            out.put("ok", true);
            out.put("name", fileName.isEmpty() ? "学习通文件.docx" : fileName);
            out.put("ext", "DOCX");
            out.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
            out.put("sizeBytes", bytes.length);
            out.put("url", targetUrl);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "拉取学习通文件失败");
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static void visitTree(String pid, int depth, Map<String, List<JSONObject>> byParent, JSONArray out) throws Exception {
        List<JSONObject> list = byParent.get(pid);
        if (list == null) return;
        Collections.sort(list, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Integer.compare(a.optInt("order", 0), b.optInt("order", 0));
            }
        });
        for (JSONObject item : list) {
            item.put("depth", depth);
            out.put(item);
            visitTree(item.optString("id", ""), depth + 1, byParent, out);
        }
    }
}
