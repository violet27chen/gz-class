package com.guangzhi.schedule;

import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Keeps the same private change-record format as the desktop and NAS clients. */
final class SchoolChanges {
    private SchoolChanges() {}
    static final class Entry {
        final String name, line, beforeWeeks, afterWeeks;
        Entry(String line, JSONObject before, JSONObject after) {
            this.line = line;
            this.name = field(after == null ? before : after, "Name");
            this.beforeWeeks = field(before, "Weeks");
            this.afterWeeks = field(after, "Weeks");
        }
        JSONObject toJson(String checkedAt) throws JSONException {
            String weeks = beforeWeeks.isEmpty() ? afterWeeks : beforeWeeks;
            if (!beforeWeeks.isEmpty() && !afterWeeks.isEmpty() && !beforeWeeks.equals(afterWeeks)) {
                weeks = "周次：" + beforeWeeks + " → " + afterWeeks;
            }
            return new JSONObject().put("name", name).put("beforeWeeks", beforeWeeks).put("afterWeeks", afterWeeks)
                    .put("line", line + (weeks.isEmpty() ? "" : "（" + weeks + "）")).put("recordedAt", checkedAt);
        }
    }
    private static String field(JSONObject obj, String key) {
        return obj == null || obj.isNull(key) ? "" : normTxt(obj.optString(key));
    }
    private static String teacher(JSONObject obj) {
        String value = field(obj, "Teacher");
        return value.isEmpty() ? "待定" : value;
    }
    private static boolean personalWithLessons(JSONObject snapshot) {
        JSONObject student = snapshot == null ? null : snapshot.optJSONObject("Student");
        JSONArray lessons = snapshot == null ? null : snapshot.optJSONArray("Lessons");
        return !field(student, "Id").isEmpty() && !student.optBoolean("IsShared")
                && !field(snapshot, "Term").isEmpty() && lessons != null && lessons.length() > 0;
    }
    static JSONObject record(JSONObject previous, JSONObject next, ArrayList<Entry> diff) throws JSONException {
        boolean comparable = personalWithLessons(previous) && personalWithLessons(next)
                && field(previous.optJSONObject("Student"), "Id").equals(field(next.optJSONObject("Student"), "Id"))
                && field(previous, "Term").equals(field(next, "Term"));
        String checkedAt = field(next, "Saved");
        JSONArray entries = new JSONArray();
        if (comparable) {
            for (Entry entry : diff) {
                if (entries.length() >= 40) break;
                entries.put(entry.toJson(checkedAt));
            }
            JSONObject old = previous.optJSONObject("SchoolChanges");
            JSONArray older = old == null ? null : old.optJSONArray("entries");
            for (int i = 0; older != null && i < older.length() && entries.length() < 40; i++) {
                JSONObject entry = older.optJSONObject(i);
                if (entry != null) entries.put(entry);
            }
        }
        return new JSONObject().put("checkedAt", checkedAt).put("compared", comparable).put("entries", entries);
    }
    private static String normTxt(String s) {
        return s == null ? "" : s.trim().replaceAll("\\s+", " ");
    }

    private static String lessonExactSig(JSONObject l) {
        return normTxt(l.optString("Name")) + "|" + normTxt(l.optString("Day")) + "|"
                + normTxt(l.optString("Period")) + "|" + normTxt(l.optString("Weeks")) + "|"
                + normTxt(l.optString("Room")) + "|" + normTxt(l.optString("Teacher"));
    }

    private static String lessonSlotSig(JSONObject l) {
        return normTxt(l.optString("Name")) + "|" + normTxt(l.optString("Day")) + "|"
                + normTxt(l.optString("Period")) + "|" + normTxt(l.optString("Weeks"));
    }

    static ArrayList<Entry> differences(JSONObject prevSnap, JSONObject nextSnap) {
        ArrayList<Entry> lines = new ArrayList<>();
        if (prevSnap == null || nextSnap == null) return lines;
        String pt = normTxt(prevSnap.optString("Term"));
        String nt = normTxt(nextSnap.optString("Term"));
        if (!pt.isEmpty() && !nt.isEmpty() && !pt.equals(nt)) return lines;
        org.json.JSONArray prevArr = prevSnap.optJSONArray("Lessons");
        org.json.JSONArray nextArr = nextSnap.optJSONArray("Lessons");
        if (prevArr == null || nextArr == null || prevArr.length() == 0 || nextArr.length() == 0) return lines;

        java.util.HashMap<String, Integer> prevCounts = new java.util.HashMap<>();
        java.util.HashMap<String, Integer> nextCounts = new java.util.HashMap<>();
        for (int i = 0; i < prevArr.length(); i++) {
            JSONObject l = prevArr.optJSONObject(i);
            if (l == null) continue;
            String sig = lessonExactSig(l);
            prevCounts.put(sig, prevCounts.containsKey(sig) ? prevCounts.get(sig) + 1 : 1);
        }
        for (int i = 0; i < nextArr.length(); i++) {
            JSONObject l = nextArr.optJSONObject(i);
            if (l == null) continue;
            String sig = lessonExactSig(l);
            nextCounts.put(sig, nextCounts.containsKey(sig) ? nextCounts.get(sig) + 1 : 1);
        }

        java.util.ArrayList<JSONObject> added = new java.util.ArrayList<>();
        java.util.ArrayList<JSONObject> removed = new java.util.ArrayList<>();
        for (int i = 0; i < nextArr.length(); i++) {
            JSONObject l = nextArr.optJSONObject(i);
            if (l == null) continue;
            String sig = lessonExactSig(l);
            int c = prevCounts.containsKey(sig) ? prevCounts.get(sig) : 0;
            if (c > 0) prevCounts.put(sig, c - 1);
            else added.add(l);
        }
        for (int i = 0; i < prevArr.length(); i++) {
            JSONObject l = prevArr.optJSONObject(i);
            if (l == null) continue;
            String sig = lessonExactSig(l);
            int c = nextCounts.containsKey(sig) ? nextCounts.get(sig) : 0;
            if (c > 0) nextCounts.put(sig, c - 1);
            else removed.add(l);
        }
        if (added.isEmpty() && removed.isEmpty()) return lines;

        boolean[] usedA = new boolean[added.size()];
        boolean[] usedR = new boolean[removed.size()];

        for (int ai = 0; ai < added.size(); ai++) {
            JSONObject a = added.get(ai);
            String slotA = lessonSlotSig(a);
            for (int ri = 0; ri < removed.size(); ri++) {
                if (usedR[ri]) continue;
                JSONObject r = removed.get(ri);
                if (slotA.equals(lessonSlotSig(r))) {
                    usedA[ai] = true;
                    usedR[ri] = true;
                    String oldR = normTxt(r.optString("Room")); if (oldR.isEmpty()) oldR = "待定";
                    String newR = normTxt(a.optString("Room")); if (newR.isEmpty()) newR = "待定";
                    String when = (normTxt(a.optString("Day")) + " " + normTxt(a.optString("Period"))).trim();
                    if (!oldR.equals(newR)) {
                        lines.add(new Entry("换教室：《" + normTxt(a.optString("Name")) + "》（" + when + "）" + oldR + " → " + newR, r, a));
                    } else {
                        lines.add(new Entry("信息更新：《" + normTxt(a.optString("Name")) + "》（" + when + "）任课教师 " + teacher(r) + " → " + teacher(a), r, a));
                    }
                    break;
                }
            }
        }
        for (int ai = 0; ai < added.size(); ai++) {
            if (usedA[ai]) continue;
            JSONObject a = added.get(ai);
            String nameA = normTxt(a.optString("Name"));
            for (int ri = 0; ri < removed.size(); ri++) {
                if (usedR[ri]) continue;
                JSONObject r = removed.get(ri);
                if (nameA.equals(normTxt(r.optString("Name")))) {
                    usedA[ai] = true;
                    usedR[ri] = true;
                    String oldD = (normTxt(r.optString("Day")) + " " + normTxt(r.optString("Period")) + " " + normTxt(r.optString("Room"))).trim();
                    String newD = (normTxt(a.optString("Day")) + " " + normTxt(a.optString("Period")) + " " + normTxt(a.optString("Room"))).trim();
                    lines.add(new Entry("调课：《" + nameA + "》" + oldD + " → " + newD, r, a));
                    break;
                }
            }
        }
        for (int ai = 0; ai < added.size(); ai++) {
            if (usedA[ai]) continue;
            JSONObject a = added.get(ai);
            lines.add(new Entry("新增课程：《" + normTxt(a.optString("Name")) + "》（" + normTxt(a.optString("Day")) + " " + normTxt(a.optString("Period")) + "）", null, a));
        }
        for (int ri = 0; ri < removed.size(); ri++) {
            if (usedR[ri]) continue;
            JSONObject r = removed.get(ri);
            lines.add(new Entry("取消/调整：《" + normTxt(r.optString("Name")) + "》（原 " + normTxt(r.optString("Day")) + " " + normTxt(r.optString("Period")) + "）", r, null));
        }
        return lines;
    }
}
