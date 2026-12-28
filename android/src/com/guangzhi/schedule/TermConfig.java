package com.guangzhi.schedule;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.GregorianCalendar;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

// Semester preference model (mirrors electron/termConfig.cjs).
// plain JSON only: which semester to show, configured date ranges, portal options.
final class TermConfig {
    private static final long DAY_MS = 86400000L;
    private static final int DEFAULT_WEEKS = 20;

    private TermConfig() {}

    static void put(JSONObject o, String key, Object value) {
        if (o == null) return;
        try { o.put(key, value == null ? JSONObject.NULL : value); } catch (Exception ignored) { }
    }

    static String str(JSONObject o, String key) {
        if (o == null || !o.has(key) || o.isNull(key)) return "";
        Object v = o.opt(key);
        return v == null ? "" : String.valueOf(v).trim();
    }

    static String beijingDate() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("GMT+8"));
        return f.format(new Date());
    }

    private static String pad2(int n) {
        return n < 10 ? "0" + n : String.valueOf(n);
    }

    private static Calendar parseYmd(int y, int mo, int d) {
        GregorianCalendar cal = new GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.US);
        cal.setLenient(false);
        cal.clear();
        cal.set(Calendar.YEAR, y);
        cal.set(Calendar.MONTH, mo - 1);
        cal.set(Calendar.DAY_OF_MONTH, d);
        try {
            Date dt = cal.getTime();
            if (cal.get(Calendar.YEAR) != y || cal.get(Calendar.MONTH) != mo - 1 || cal.get(Calendar.DAY_OF_MONTH) != d) return null;
            return cal;
        } catch (Exception e) {
            return null;
        }
    }

    static String normalizeDate(String value) {
        if (value == null) return "";
        String s = value.trim();
        if (s.isEmpty()) return "";
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(\\d{4})[-/.年](\\d{1,2})[-/.月](\\d{1,2})日?$").matcher(s);
        if (!m.matches()) m = java.util.regex.Pattern.compile("^(\\d{4})(\\d{2})(\\d{2})$").matcher(s);
        if (!m.matches()) return "";
        int y = Integer.parseInt(m.group(1));
        int mo = Integer.parseInt(m.group(2));
        int d = Integer.parseInt(m.group(3));
        if (parseYmd(y, mo, d) == null) return "";
        return y + "-" + pad2(mo) + "-" + pad2(d);
    }

    private static long dayMs(String dateStr) {
        Calendar cal = parseYmd(Integer.parseInt(dateStr.substring(0, 4)), Integer.parseInt(dateStr.substring(5, 7)), Integer.parseInt(dateStr.substring(8, 10)));
        return cal == null ? Long.MIN_VALUE : cal.getTimeInMillis();
    }

    static String addDays(String dateStr, int offset) {
        String d = normalizeDate(dateStr);
        if (d.isEmpty()) return "";
        Calendar cal = parseYmd(Integer.parseInt(d.substring(0, 4)), Integer.parseInt(d.substring(5, 7)), Integer.parseInt(d.substring(8, 10)));
        if (cal == null) return "";
        cal.add(Calendar.DATE, offset);
        return String.format(Locale.US, "%04d-%02d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH));
    }

    static String mondayOf(String dateStr) {
        String d = normalizeDate(dateStr);
        if (d.isEmpty()) return "";
        Calendar cal = parseYmd(Integer.parseInt(d.substring(0, 4)), Integer.parseInt(d.substring(5, 7)), Integer.parseInt(d.substring(8, 10)));
        if (cal == null) return "";
        int dow = cal.get(Calendar.DAY_OF_WEEK); // Sunday=1 ... Saturday=7
        int offset = (dow + 5) % 7; // Monday=0 ... Sunday=6
        return addDays(d, -offset);
    }

    static String defaultEndDate(String startDate) {
        String monday = mondayOf(startDate);
        return monday.isEmpty() ? "" : addDays(monday, DEFAULT_WEEKS * 7 - 1);
    }

    static String termKey(String xnm, String xqm) {
        return (xnm == null ? "" : xnm.trim()) + "|" + (xqm == null ? "" : xqm.trim());
    }

    private static String[] splitKey(String key) {
        String raw = key == null ? "" : key;
        int idx = raw.indexOf('|');
        if (idx < 0) return new String[] { "", "" };
        return new String[] { raw.substring(0, idx).trim(), raw.substring(idx + 1).trim() };
    }

    private static String defaultTermName(String xnm, String yearLabel, String xqm, String termLabel) {
        String year = yearLabel.isEmpty() ? xnm : yearLabel;
        String tp = termLabel.isEmpty() ? xqm : termLabel;
        if (!year.isEmpty() && !tp.isEmpty()) return year + " · " + tp;
        return year.isEmpty() ? tp : year;
    }

    static JSONObject cleanTerm(JSONObject raw) {
        if (raw == null) return null;
        String xnm = str(raw, "xnm");
        String xqm = str(raw, "xqm");
        if (xnm.isEmpty() || xqm.isEmpty()) return null;
        String startDate = mondayOf(str(raw, "startDate"));
        String endDate = normalizeDate(str(raw, "endDate"));
        if (!startDate.isEmpty() && endDate.isEmpty()) endDate = defaultEndDate(startDate);
        if (!startDate.isEmpty() && !endDate.isEmpty() && endDate.compareTo(startDate) < 0) endDate = defaultEndDate(startDate);
        String yearLabel = str(raw, "yearLabel");
        String termLabel = str(raw, "termLabel");
        String name = str(raw, "name");
        if (name.isEmpty()) name = defaultTermName(xnm, yearLabel, xqm, termLabel);
        JSONObject t = new JSONObject();
        put(t, "key", termKey(xnm, xqm));
        put(t, "xnm", xnm);
        put(t, "xqm", xqm);
        put(t, "yearLabel", yearLabel);
        put(t, "termLabel", termLabel);
        put(t, "name", name);
        put(t, "startDate", startDate);
        put(t, "endDate", endDate);
        return t;
    }

    static JSONArray cleanOptionList(JSONArray input) {
        JSONArray out = new JSONArray();
        if (input == null) return out;
        LinkedHashMap<String, String> map = new LinkedHashMap<>();
        for (int i = 0; i < input.length(); i++) {
            Object item = input.opt(i);
            String value = "";
            String label = "";
            if (item instanceof JSONObject) {
                JSONObject o = (JSONObject) item;
                value = str(o, "value");
                if (value.isEmpty()) value = str(o, "key");
                label = str(o, "label");
            } else if (item != null && !(item instanceof JSONObject) && item != JSONObject.NULL) {
                value = String.valueOf(item).trim();
            }
            if (value.isEmpty()) continue;
            if (label.isEmpty()) label = value;
            map.put(value, label);
        }
        for (Map.Entry<String, String> e : map.entrySet()) {
            JSONObject o = new JSONObject();
            put(o, "value", e.getKey());
            put(o, "label", e.getValue());
            out.put(o);
        }
        return out;
    }

    static JSONObject emptyConfig() {
        return cleanTermConfig(new JSONObject());
    }

    // Reject implausible dates seeded from the portal's default semester calendar
    // into a different semester (e.g. an autumn Monday recorded as spring's start).
    private static boolean plausibleTermDates(JSONObject term, JSONArray termOptions) {
        String startDate = str(term, "startDate");
        if (startDate.isEmpty() || termOptions == null) return true;
        String xqm = str(term, "xqm");
        int order = 0;
        for (int i = 0; i < termOptions.length(); i++) {
            JSONObject o = termOptions.optJSONObject(i);
            if (o != null && xqm.equals(str(o, "value"))) { order = semesterOrder(o); break; }
        }
        if (order <= 0 || order > 2) return true;
        int month = Integer.parseInt(startDate.substring(5, 7));
        if (order == 2 && month >= 8) return false;
        if (order == 1 && month >= 3 && month <= 7) return false;
        return true;
    }

    static JSONObject cleanTermConfig(JSONObject raw) {
        JSONObject src = raw == null ? new JSONObject() : raw;
        JSONArray years = cleanOptionList(src.optJSONArray("years"));
        JSONArray termOptions = cleanOptionList(src.optJSONArray("termOptions"));
        JSONArray list = new JSONArray();
        List<String> seen = new ArrayList<>();
        JSONArray srcList = src.optJSONArray("list");
        if (srcList != null) {
            for (int i = 0; i < srcList.length(); i++) {
                JSONObject term = cleanTerm(srcList.optJSONObject(i));
                if (term == null) continue;
                String key = str(term, "key");
                if (seen.contains(key)) continue;
                seen.add(key);
                if (!plausibleTermDates(term, termOptions)) {
                    put(term, "startDate", "");
                    put(term, "endDate", "");
                }
                list.put(term);
            }
        }
        String mode = "manual".equals(str(src, "mode")) ? "manual" : "auto";
        String[] mk = splitKey(str(src, "manualKey"));
        String manualKey = (!mk[0].isEmpty() && !mk[1].isEmpty()) ? termKey(mk[0], mk[1]) : "";
        JSONObject cfg = new JSONObject();
        put(cfg, "mode", mode);
        put(cfg, "manualKey", manualKey);
        put(cfg, "list", list);
        put(cfg, "years", years);
        put(cfg, "termOptions", termOptions);
        put(cfg, "learnedAt", str(src, "learnedAt"));
        return cfg;
    }

    static JSONObject mergeOptions(JSONObject config, JSONObject options) {
        JSONObject cfg = cleanTermConfig(config);
        if (options == null) return cfg;
        JSONArray years = cfg.optJSONArray("years");
        JSONArray terms = cfg.optJSONArray("termOptions");
        JSONArray newYears = options.optJSONArray("years");
        JSONArray newTerms = options.optJSONArray("terms");
        if (newTerms == null) newTerms = options.optJSONArray("termOptions");
        if (newYears != null && newYears.length() > 0) {
            JSONArray combined = new JSONArray();
            if (years != null) for (int i = 0; i < years.length(); i++) combined.put(years.opt(i));
            for (int i = 0; i < newYears.length(); i++) combined.put(newYears.opt(i));
            put(cfg, "years", cleanOptionList(combined));
        }
        if (newTerms != null && newTerms.length() > 0) {
            JSONArray combined = new JSONArray();
            if (terms != null) for (int i = 0; i < terms.length(); i++) combined.put(terms.opt(i));
            for (int i = 0; i < newTerms.length(); i++) combined.put(newTerms.opt(i));
            put(cfg, "termOptions", cleanOptionList(combined));
        }
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        put(cfg, "learnedAt", f.format(new Date()));
        return cfg;
    }

    static JSONObject findTerm(JSONObject config, String key) {
        if (config == null || key == null || key.isEmpty()) return null;
        JSONArray list = config.optJSONArray("list");
        if (list == null) return null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject t = list.optJSONObject(i);
            if (t != null && key.equals(str(t, "key"))) return t;
        }
        return null;
    }

    static JSONObject findTerm(JSONArray list, String key) {
        if (list == null || key == null || key.isEmpty()) return null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject t = list.optJSONObject(i);
            if (t != null && key.equals(str(t, "key"))) return t;
        }
        return null;
    }

    private static int cnSemesterNum(String ch) {
        if ("一".equals(ch)) return 1;
        if ("二".equals(ch)) return 2;
        if ("三".equals(ch)) return 3;
        if ("四".equals(ch)) return 4;
        if ("五".equals(ch)) return 5;
        return 0;
    }

    private static int parseSemesterText(String text) {
        if (text == null) return 0;
        String s = text.trim();
        if (s.isEmpty()) return 0;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("第?\\s*([一二三四五1-5])\\s*学期").matcher(s);
        if (m.find()) {
            String g = m.group(1);
            int cn = cnSemesterNum(g);
            if (cn > 0) return cn;
            try { return Integer.parseInt(g); } catch (Exception ignored) { return 0; }
        }
        if (s.matches("[1-5]")) {
            try { return Integer.parseInt(s); } catch (Exception ignored) { return 0; }
        }
        return cnSemesterNum(s);
    }

    static int semesterOrder(JSONObject option) {
        if (option == null) return 0;
        int byLabel = parseSemesterText(str(option, "label"));
        if (byLabel > 0) return byLabel;
        return parseSemesterText(str(option, "value"));
    }

    static JSONObject guessTermForDate(JSONObject config, String today) {
        JSONObject cfg = cleanTermConfig(config);
        String day = normalizeDate(today);
        if (day.isEmpty()) day = beijingDate();
        int year = Integer.parseInt(day.substring(0, 4));
        int month = Integer.parseInt(day.substring(5, 7));
        String xnm = String.valueOf(month >= 8 ? year : year - 1);
        String xqm = (month >= 8 || month <= 2) ? "1" : "2";
        String yearValue = xnm;
        String yearLabel = xnm;
        JSONArray years = cfg.optJSONArray("years");
        if (years != null && years.length() > 0) {
            JSONObject exact = null;
            JSONObject nearest = null;
            int nearestDiff = Integer.MAX_VALUE;
            for (int i = 0; i < years.length(); i++) {
                JSONObject o = years.optJSONObject(i);
                if (o == null) continue;
                String v = str(o, "value");
                if (v.equals(xnm)) { exact = o; break; }
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\d{4}").matcher(v);
                if (m.find()) {
                    int diff = Math.abs(Integer.parseInt(m.group()) - Integer.parseInt(xnm));
                    if (diff < nearestDiff) { nearestDiff = diff; nearest = o; }
                }
            }
            JSONObject chosen = exact != null ? exact : nearest;
            if (chosen != null) {
                yearValue = str(chosen, "value");
                yearLabel = str(chosen, "label");
            }
        }
        int wantSem = "1".equals(xqm) ? 1 : 2;
        String termValue = xqm;
        String termLabel = "1".equals(xqm) ? "第一学期" : "第二学期";
        JSONArray terms = cfg.optJSONArray("termOptions");
        if (terms != null && terms.length() > 0) {
            JSONObject chosen = null;
            for (int i = 0; i < terms.length(); i++) {
                JSONObject o = terms.optJSONObject(i);
                if (o != null && semesterOrder(o) == wantSem) { chosen = o; break; }
            }
            if (chosen == null) {
                for (int i = 0; i < terms.length(); i++) {
                    JSONObject o = terms.optJSONObject(i);
                    if (o != null && str(o, "value").equals(xqm)) { chosen = o; break; }
                }
            }
            if (chosen != null) {
                termValue = str(chosen, "value");
                termLabel = str(chosen, "label");
            }
        }
        String key = termKey(yearValue, termValue);
        JSONObject existing = findTerm(cfg, key);
        if (existing != null) return existing;
        JSONObject raw = new JSONObject();
        put(raw, "xnm", yearValue);
        put(raw, "xqm", termValue);
        put(raw, "yearLabel", yearLabel);
        put(raw, "termLabel", termLabel);
        return cleanTerm(raw);
    }

    static JSONObject resolveTerm(JSONObject config, String today) {
        return resolveTerm(config, today, "", null);
    }

    static JSONObject resolveTerm(JSONObject config, String today, String portalDefaultKey, JSONArray publishedKeys) {
        JSONObject cfg = cleanTermConfig(config);
        String day = normalizeDate(today);
        if (day.isEmpty()) day = beijingDate();
        if ("manual".equals(str(cfg, "mode"))) {
            String manualKey = str(cfg, "manualKey");
            if (manualKey.isEmpty()) return null;
            JSONObject hit = findTerm(cfg, manualKey);
            if (hit == null) {
                String[] parts = splitKey(manualKey);
                if (!parts[0].isEmpty() && !parts[1].isEmpty()) {
                    JSONObject raw = new JSONObject();
                    put(raw, "xnm", parts[0]);
                    put(raw, "xqm", parts[1]);
                    hit = cleanTerm(raw);
                }
            }
            if (hit == null) return null;
            return packResolved(hit, "manual");
        }
        JSONArray list = cfg.optJSONArray("list");
        List<JSONObject> dated = new ArrayList<>();
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject t = list.optJSONObject(i);
                if (t != null && !str(t, "startDate").isEmpty()) dated.add(t);
            }
        }
        for (int i = 1; i < dated.size(); i++) {
            JSONObject cur = dated.get(i);
            int j = i - 1;
            while (j >= 0 && str(dated.get(j), "startDate").compareTo(str(cur, "startDate")) > 0) {
                dated.set(j + 1, dated.get(j));
                j--;
            }
            dated.set(j + 1, cur);
        }
        // Known/learned term dates win; a term holds through vacations until the next term starts.
        for (int i = dated.size() - 1; i >= 0; i--) {
            JSONObject t = dated.get(i);
            String start = str(t, "startDate");
            String end = str(t, "endDate");
            if (end.isEmpty()) end = defaultEndDate(start);
            String limit = end;
            if (i + 1 < dated.size()) {
                String nextStart = str(dated.get(i + 1), "startDate");
                if (nextStart.compareTo(start) > 0) {
                    String beforeNext = addDays(nextStart, -1);
                    if (beforeNext.compareTo(limit) > 0) limit = beforeNext;
                }
            }
            if (day.compareTo(start) >= 0 && day.compareTo(limit) <= 0) return packResolved(t, "auto");
        }
        JSONObject guessed = guessTermForDate(cfg, day);
        JSONObject recent = null;
        for (JSONObject t : dated) {
            if (day.compareTo(str(t, "startDate")) >= 0) recent = t;
        }
        String portalKey = portalDefaultKey == null ? "" : portalDefaultKey.trim();
        JSONObject portalTerm = rawTermForKey(cfg, portalKey);
        if (guessed != null) {
            String guessedKey = str(guessed, "key");
            JSONObject guessedDated = findTerm(cfg, guessedKey);
            if (guessedDated != null && str(guessedDated, "startDate").compareTo(day) > 0) {
                if (recent != null && !str(recent, "key").equals(guessedKey)) return packResolved(recent, "hold");
                return packResolved(guessed, "time");
            }
            if (hasKey(publishedKeys, guessedKey)) return packResolved(guessed, "time");
            if (!portalKey.isEmpty() && portalKey.equals(guessedKey)) return packResolved(guessed, "time");
            if (portalTerm != null && hasKey(publishedKeys, portalKey)) {
                if (recent != null && str(portalTerm, "key").equals(str(recent, "key"))) return packResolved(recent, "hold");
                return packResolved(portalTerm, "portal");
            }
            if (recent != null && !str(recent, "key").equals(guessedKey)) return packResolved(recent, "hold");
            // Never let the portal's default override today's inferred semester
            // when the timetable for that default semester has not been published.
            return packResolved(guessed, "time");
        }
        if (dated.isEmpty()) return null;
        if (recent != null) return packResolved(recent, "nearest");
        return packResolved(dated.get(0), "nearest");
    }

    private static boolean hasKey(JSONArray keys, String key) {
        if (keys == null || key == null || key.isEmpty()) return false;
        for (int i = 0; i < keys.length(); i++) {
            if (key.equals(String.valueOf(keys.opt(i)))) return true;
        }
        return false;
    }

    private static JSONObject rawTermForKey(JSONObject cfg, String key) {
        if (key == null || key.isEmpty()) return null;
        JSONObject existing = findTerm(cfg, key);
        if (existing != null) return existing;
        String[] parts = splitKey(key);
        if (parts[0].isEmpty() || parts[1].isEmpty()) return null;
        JSONObject raw = new JSONObject();
        put(raw, "xnm", parts[0]);
        put(raw, "xqm", parts[1]);
        return cleanTerm(raw);
    }

    private static JSONObject packResolved(JSONObject term, String source) {
        JSONObject r = new JSONObject();
        put(r, "term", term);
        put(r, "source", source);
        return r;
    }

    static JSONObject applyTermToSnapshot(JSONObject snapshot, JSONObject term) {
        if (snapshot == null) return snapshot;
        JSONObject clock = snapshot.optJSONObject("Clock");
        if (clock == null) {
            clock = new JSONObject();
            put(clock, "Monday", JSONObject.NULL);
            put(clock, "Bells", new JSONObject());
            put(snapshot, "Clock", clock);
        }
        if (!snapshot.has("OfficialMonday")) {
            Object monday = clock.opt("Monday");
            put(snapshot, "OfficialMonday", (monday == null || monday == JSONObject.NULL) ? JSONObject.NULL : String.valueOf(monday));
        }
        String official = snapshot.isNull("OfficialMonday") ? "" : str(snapshot, "OfficialMonday");
        String configured = term != null ? mondayOf(str(term, "startDate")) : "";
        put(clock, "Monday", !configured.isEmpty() ? configured : (official.isEmpty() ? JSONObject.NULL : official));
        return snapshot;
    }

    static JSONObject seedTermFromSnapshot(JSONObject config, JSONObject snapshot) {
        JSONObject cfg = cleanTermConfig(config);
        if (snapshot == null) return cfg;
        String key = str(snapshot, "TermKey");
        if (key.isEmpty()) return cfg;
        String[] split = splitKey(key);
        String xnm = str(snapshot, "TermXnm");
        String xqm = str(snapshot, "TermXqm");
        if (xnm.isEmpty()) xnm = split[0];
        if (xqm.isEmpty()) xqm = split[1];
        if (xnm.isEmpty() || xqm.isEmpty()) return cfg;
        String fullKey = termKey(xnm, xqm);
        String officialMonday = "";
        JSONObject clock = snapshot.optJSONObject("Clock");
        if (clock != null) officialMonday = mondayOf(str(clock, "Monday"));
        if (officialMonday.isEmpty()) {
            String savedMonday = str(snapshot, "OfficialMonday");
            if (!savedMonday.isEmpty()) officialMonday = mondayOf(savedMonday);
        }
        JSONObject existing = findTerm(cfg, fullKey);
        if (existing == null) {
            JSONObject raw = new JSONObject();
            put(raw, "xnm", xnm);
            put(raw, "xqm", xqm);
            put(raw, "yearLabel", str(snapshot, "TermYearLabel"));
            put(raw, "termLabel", str(snapshot, "TermLabel"));
            put(raw, "name", str(snapshot, "Term"));
            put(raw, "startDate", officialMonday);
            put(raw, "endDate", officialMonday.isEmpty() ? "" : defaultEndDate(officialMonday));
            JSONObject term = cleanTerm(raw);
            if (term != null) {
                JSONArray list = cfg.optJSONArray("list");
                if (list == null) {
                    list = new JSONArray();
                    put(cfg, "list", list);
                }
                list.put(term);
            }
        } else if (str(existing, "startDate").isEmpty() && !officialMonday.isEmpty()) {
            put(existing, "startDate", officialMonday);
            put(existing, "endDate", defaultEndDate(officialMonday));
        }
        return cfg;
    }

    static JSONObject publicTermState(JSONObject config, JSONObject saved) {
        return publicTermState(config, saved, "", null);
    }

    static JSONObject publicTermState(JSONObject config, JSONObject saved, String portalDefaultKey, JSONArray publishedKeys) {
        JSONObject cfg = cleanTermConfig(config);
        JSONObject res = resolveTerm(cfg, beijingDate(), portalDefaultKey, publishedKeys);
        JSONObject term = res == null ? null : res.optJSONObject("term");
        String key = term == null ? "" : str(term, "key");
        JSONObject active = key.isEmpty() ? null : findTerm(cfg, key);
        if (active == null) active = term;
        JSONObject out = new JSONObject();
        put(out, "mode", str(cfg, "mode"));
        put(out, "manualKey", str(cfg, "manualKey"));
        put(out, "list", cfg.optJSONArray("list"));
        put(out, "years", cfg.optJSONArray("years"));
        put(out, "termOptions", cfg.optJSONArray("termOptions"));
        put(out, "activeKey", key);
        put(out, "activeName", active == null ? "" : str(active, "name"));
        put(out, "activeSource", res == null ? "" : str(res, "source"));
        put(out, "activeStartDate", active == null ? "" : str(active, "startDate"));
        put(out, "activeEndDate", active == null ? "" : str(active, "endDate"));
        put(out, "currentKey", saved == null ? "" : str(saved, "TermKey"));
        put(out, "currentName", saved == null ? "" : str(saved, "Term"));
        put(out, "today", beijingDate());
        return out;
    }
}
