import { occurs } from "../clock.mjs";

// Clear, read-only questions about differences in the official personal timetable.
// Explicit messaging-app/notice requests and edit commands still go to the normal agent.
export function isSchoolChangeQuestion(question) {
  const q = String(question || "").trim();
  if (/(?:QQ|微信|班级群|群通知|群消息|群里|辅导员|通知原文|公告|教务通知)/i.test(q)) return false;
  if (/(?:帮我把|给我把|我要把|替我把|帮我(?:新增|添加|记录|取消|调整|修改|调一下|调到)|把.+(?:调到|换到|改到|移到))/.test(q)) return false;
  return /调(?:停|补)?课|停课|补课|换教室|改教室|更换教室|上课地点变更|(?:课表|课程|上课安排)(?:是否|有无|有(?:没有)?)?(?:变更|变动|变化|调整|更新)|(?:改|换)(?:了|过)(?:地点|老师|时间|教室)/.test(q);
}

export function answerSchoolChangeQuestion(question, { schoolChanges, currentWeek, shared = false } = {}) {
  if (!isSchoolChangeQuestion(question)) return null;
  if (shared) return "当前是共享课表模式，不能查询本人的校内教务旧课表。请切回教务直连并同步。";
  const scope = "这里只比较校内教务个人课表同步的变化，不代表学校没有另发调课通知。";
  if (!schoolChanges?.checkedAt) return "还没有可查询的教务课表变动记录。请连接校园网并同步课表。" + scope;
  if (!schoolChanges.compared) return "已取得教务课表，但还没有同一账号、同一学期的旧课表供对比。下一次成功同步后就能检查课表变化。" + scope;

  const q = String(question);
  const explicit = q.match(/第?\s*(\d{1,2})\s*周/);
  const base = Number(currentWeek);
  const delta = /下周/.test(q) ? 1 : /上周/.test(q) ? -1 : 0;
  const wantsWeek = Boolean(explicit || /本周|这周|下周|上周/.test(q));
  const week = explicit ? Number(explicit[1]) : wantsWeek && base > 0 ? base + delta : 0;
  if (wantsWeek && !(week > 0)) return "当前教学周未确定，无法按这周筛选。可以直接问最近有哪些调课，或指定第几周。";
  let entries = Array.isArray(schoolChanges.entries) ? schoolChanges.entries : [];
  if (week > 0) {
    entries = entries.filter(e => [e.beforeWeeks, e.afterWeeks].some(rule => occurs(rule, week) === true));
  }
  const named = entries.filter(e => e.name && q.includes(e.name));
  if (named.length) entries = named;
  const checkedAt = new Date(schoolChanges.checkedAt);
  const last = Number.isNaN(checkedAt.getTime()) ? "" : checkedAt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
  const when = last ? "最近一次成功同步：" + last + "。" : "";
  const suffix = "\n\n" + when + scope;
  if (!entries.length) return (week > 0 ? "现有记录里没有匹配第 " + week + " 周的变动。" : "本机还未记录到个人课表变动。") + suffix;
  const lines = entries.slice(0, 12).map(e => {
    const observed = new Date(e.recordedAt);
    const observedLabel = Number.isNaN(observed.getTime()) ? "" : observed.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" }) + " 检测到：";
    return "- " + observedLabel + e.line;
  });
  if (entries.length > 12) lines.push("- 另有 " + (entries.length - 12) + " 条较早记录。");
  return (week > 0 ? "第 " + week + " 周的已记录变动：" : "本机从历次教务课表同步中记录到的变动：") + "\n\n" + lines.join("\n") + suffix;
}
