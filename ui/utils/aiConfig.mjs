// AI Provider Presets (2026 Latest Official Endpoints & Models), Local Config Storage,
// and Direct OpenAI-Compatible Streaming Client for zero-proxy domestic low-latency replies.
import { GZ_DEFAULT_BELLS, lessonsForView, periods, weekday } from "../clock.mjs";
import { matchChaoxingCourse, readCxBindings } from "../components/ChaoxingPanel.jsx";
import { base64ToUint8, buildDocxBytes, editDocxInPlace, uint8ToBase64 } from "./docxBuilder.mjs";
import {
  getCachedCxDetail, getCachedCxFile, getCachedCxFolder, getCachedCxTask,
  setCachedCxDetail, setCachedCxFile, setCachedCxFolder, setCachedCxTask
} from "./cxCache.mjs";

export const AI_CONFIG_KEY = "gz_ai_config_v1";

export const AI_PROVIDER_PRESETS = [
  {
    id: "deepseek",
    name: "DeepSeek",
    tag: "国内直连",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-v4-pro"]
  },
  {
    id: "qwen",
    name: "通义千问",
    tag: "国内直连",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen3.8-flash",
    models: ["qwen3.8-flash", "qwen3.8-max", "qwen4-max", "qwen-plus"]
  },
  {
    id: "glm",
    name: "智谱 GLM",
    tag: "国内直连",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-5.4",
    models: ["glm-5.4", "glm-5.3", "glm-5"]
  },
  {
    id: "kimi",
    name: "Kimi",
    tag: "国内直连",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "kimi-k3.1-pro-highspeed",
    models: ["kimi-k3.1-pro-highspeed", "kimi-k3.1-pro", "kimi-k3"]
  },
  {
    id: "doubao",
    name: "豆包方舟",
    tag: "国内直连",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-seed-2-1-pro-260915",
    models: ["doubao-seed-2-1-pro-260915"]
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    tag: "国内直连",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V4-Flash",
    models: [
      "deepseek-ai/DeepSeek-V4-Flash",
      "moonshotai/Kimi-K3.1-Pro",
      "MiniMaxAI/MiniMax-M3.1-Flash"
    ]
  },
  {
    id: "openai",
    name: "OpenAI",
    tag: "国际",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-6.2-sol",
    models: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-5.4"]
  },
  {
    id: "gemini",
    name: "Gemini",
    tag: "国际",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3-flash",
    models: ["gemini-3-flash", "gemini-3-pro-preview", "gemini-2.5-flash"]
  },
  {
    id: "custom",
    name: "自定义",
    tag: "兼容协议",
    baseUrl: "",
    defaultModel: "",
    models: []
  }
];

export const DEFAULT_AI_CONFIG = {
  mode: "official", // "official" | "custom"
  presetId: "deepseek",
  baseUrl: "https://api.deepseek.com/v1",
  apiKey: "",
  model: "deepseek-flash"
};

export function readSavedAiConfig() {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const o = JSON.parse(raw);
    if (!o || typeof o !== "object") return { ...DEFAULT_AI_CONFIG };
    return {
      mode: o.mode === "custom" ? "custom" : "official",
      presetId: AI_PROVIDER_PRESETS.some((p) => p.id === o.presetId) ? o.presetId : DEFAULT_AI_CONFIG.presetId,
      baseUrl: typeof o.baseUrl === "string" ? o.baseUrl.trim() : DEFAULT_AI_CONFIG.baseUrl,
      apiKey: typeof o.apiKey === "string" ? o.apiKey.trim() : "",
      model: typeof o.model === "string" ? o.model.trim() : DEFAULT_AI_CONFIG.model
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(cfg) {
  const next = {
    mode: cfg?.mode === "custom" ? "custom" : "official",
    presetId: AI_PROVIDER_PRESETS.some((p) => p.id === cfg?.presetId) ? cfg.presetId : DEFAULT_AI_CONFIG.presetId,
    baseUrl: String(cfg?.baseUrl || "").trim().replace(/\/+$/, ""),
    apiKey: String(cfg?.apiKey || "").trim(),
    model: String(cfg?.model || "").trim()
  };
  try {
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function normalizeChatEndpoint(baseUrl) {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

const DAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function formatFallbackNow() {
  try {
    const d = new Date();
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short"
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || "";
    const date = `${get("year")}-${get("month")}-${get("day")}`;
    const time = `${get("hour")}:${get("minute")}`;
    const wd = get("weekday").replace("星期", "周");
    return { date, time, dayLabel: wd || DAY_NAMES[(d.getDay() + 6) % 7] };
  } catch {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return {
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
      dayLabel: DAY_NAMES[(d.getDay() + 6) % 7]
    };
  }
}

function getTimePeriodLabel(timeStr) {
  const h = Number(String(timeStr || "").slice(0, 2));
  if (!Number.isFinite(h)) return "";
  if (h < 6) return "凌晨";
  if (h < 9) return "早上";
  if (h < 12) return "上午";
  if (h < 14) return "中午";
  if (h < 18) return "下午";
  if (h < 19) return "傍晚";
  return "晚上";
}

function resolveLessonTimes(l, bells) {
  let start = String(l?.Starts || "").trim();
  let end = String(l?.Ends || "").trim();
  if (!start || !end) {
    const ps = periods(l?.Period || "");
    if (ps.length) {
      const b1 = bells?.[ps[0]] || GZ_DEFAULT_BELLS[ps[0]];
      const b2 = bells?.[ps[ps.length - 1]] || GZ_DEFAULT_BELLS[ps[ps.length - 1]];
      if (!start && b1) start = String(b1.Start || b1.start || (Array.isArray(b1) ? b1[0] : "") || "").trim();
      if (!end && b2) end = String(b2.End || b2.end || (Array.isArray(b2) ? b2[1] : "") || "").trim();
    }
  }
  return { start, end };
}

function fmtLessonLine(l, statusTag = "", bells = null) {
  const { start, end } = resolveLessonTimes(l, bells);
  return `${statusTag ? statusTag + " " : ""}${l.Day || ""}${l.Period || ""} ${l.Name || ""}${l.Room ? "@" + l.Room : ""}${l.Floor ? "(" + l.Floor + ")" : ""}${l.Teacher ? " 教师:" + l.Teacher : ""}${start ? ` ${start}-${end || ""}` : ""}${l.IsExam ? " [考试]" : ""}${l.Note ? " 备注:" + l.Note : ""}`;
}

function periodOrder(p) {
  const m = String(p || "").match(/\d+/);
  return m ? Number(m[0]) : 99;
}

function timeStatusTag(l, timeStr, bells = null) {
  const { start, end } = resolveLessonTimes(l, bells);
  if (!timeStr || !start || !end) return "";
  if (timeStr >= end) return "[已结束]";
  if (timeStr >= start) return "[正在上课]";
  return "[未开始]";
}

export function buildLocalSystemPrompt(ctx) {
  const now = ctx?.now || {};
  const fbNow = formatFallbackNow();
  const dateStr = now.date || now.dateText || fbNow.date;
  const timeStr = now.time || now.timeText || fbNow.time;
  const dayIdx = Number.isInteger(now.day) && now.day >= 0 && now.day <= 6 ? now.day : -1;
  const dayLabel = dayIdx >= 0 ? DAY_NAMES[dayIdx] : (now.dayLabel || fbNow.dayLabel);
  const week = Number(now.week || ctx?.currentWeek || 0);
  const student = ctx?.student || {};
  const lessons = Array.isArray(ctx?.lessons) ? ctx.lessons : [];
  const friends = Array.isArray(ctx?.compareFriends) ? ctx.compareFriends : [];
  const bells = ctx?.bells && typeof ctx.bells === "object" ? ctx.bells : null;

  const periodLabel = getTimePeriodLabel(timeStr);

  const lines = [
    "你是「广职课表」的 AI 课表助手（广西职业技术大学），请用简洁、自然、准确的中文回答学生问题（禁止堆砌 Emoji 表情符号，保持克制清晰的结构化排版）。需要导航、添加日程/考试、保存课程备注、查南宁校园天气、查学习通课程/任务/章节进度/资料、打开多人空课雷达或读取好友共享链接时，请直接调用对应工具。当用户附带 Word(.docx) 或文本文档内容时，请结合文档正文准确总结、提炼要点或回答问题。",
    "【本校权威概况（用户默认即本校师生，问学校信息/简介/校训/地址/专业/学院时直接基于以下信息作答，无需反问校名）】\n- 学校全称：广西职业技术大学（简称广职大/广职，原广西职业技术学院），公办本科层次职业学校，学校标识码 4145011773，由广西壮族自治区人民政府领导管理。\n- 历史沿革：始建于 1965 年广西劳动大学，历经广西农学院热带作物分院、广西农垦职工大学、广西农工商职业大学；1998 年改制为广西职业技术学院；2026 年 5 月 28 日经教育部（教发函〔2026〕430号）批准正式升格设立广西职业技术大学。\n- 校训：以德立人、以技立业；办学特色：国家「双高计划」建设单位、国家优质高职院校、国家乡村振兴人才培养优质校，「以农为基、以工为主、农工融合」。\n- 地址与官网：广西南宁市江南区明阳大道 19 号（邮编 530226），占地约 2168.5 亩；官网 https://gxpu.edu.cn/ 。\n- 主要学院：农业工程学院、智能制造学院、大数据学院、商学院、物流学院、艺术设计学院、传媒学院、康养学院、马克思主义学院、通识教育学院等。\n- 首批职业本科专业（5个）：茶叶生产与应用技术、食品工程技术、现代物流管理、自动化技术与应用、数据安全技术与管理。\n- 校园主要建筑：1-4号教学楼（含2-1T/2T/3T阶梯教室）、实训楼、产教融合楼、图书馆、文体馆、田径场、食堂与宿舍区（支持校内步行导航）。",
    `当前真实北京时间：${dateStr} ${dayLabel} ${periodLabel} ${timeStr}${week > 0 ? `（当前为本学期第 ${week} 周）` : ""}。核心时间规则：涉及今天、明天或本周课表时，必须严格以下方程序计算好的时间状态为准；当用户问「今天还有什么课 / 接下来有什么课 / 下节课是什么 / 晚上有没有课」时，必须**只回答「今天剩余未结束的课」（状态为 [正在上课] 或 [未开始]）**，绝不能把已经上完（[已结束]）的早课、上午课或下午课当成剩余课程汇报！如果今天剩余未结束的课为 0 节，直接明确回答「当前已到 ${timeStr}，今天已经没有剩余课程了」。仅当用户明确询问「今天一共有哪些课 / 今天上过什么课」时，才列出全天课程并注明已结束。`
  ];
  const className = student.className || student.ClassName || "";
  if (student.Name || className || ctx?.term) {
    lines.push(`学生信息：${[student.Name, className, ctx?.term].filter(Boolean).join(" · ")}。`);
  }
  if (bells && Object.keys(bells).length) {
    const bellStr = Object.entries(bells)
      .slice(0, 12)
      .map(([k, v]) => {
        if (Array.isArray(v)) return `第${k}节:${v.join("-")}`;
        if (v && typeof v === "object") {
          const s = v.start || v.Start || v.from || "";
          const e = v.end || v.End || v.to || "";
          return s ? `第${k}节:${s}-${e}` : "";
        }
        return v ? `第${k}节:${v}` : "";
      })
      .filter(Boolean)
      .join("，");
    if (bellStr) lines.push(`学校作息时间（必须严格按此时间回答，禁止猜测）：${bellStr}。`);
  }
  if (lessons.length) {
    if (week > 0) {
      const cmpLessonTime = (a, b) => {
        const sa = resolveLessonTimes(a, bells).start || "99:99";
        const sb = resolveLessonTimes(b, bells).start || "99:99";
        return sa.localeCompare(sb) || (periodOrder(a.Period) - periodOrder(b.Period));
      };
      const thisWeek = lessonsForView(lessons, "current", week)
        .slice()
        .sort((a, b) => (weekday(a.Day) - weekday(b.Day)) || cmpLessonTime(a, b));
      const todayList = dayIdx >= 0 ? thisWeek.filter((l) => weekday(l.Day) === dayIdx) : [];
      const tmrIdx = dayIdx >= 0 ? (dayIdx + 1) % 7 : -1;
      const tmrWeek = dayIdx === 6 ? week + 1 : week;
      const tmrPool = tmrWeek === week ? thisWeek : lessonsForView(lessons, "current", tmrWeek);
      const tmrList = tmrIdx >= 0
        ? tmrPool.filter((l) => weekday(l.Day) === tmrIdx).sort(cmpLessonTime)
        : [];

      const remainingToday = todayList.filter((l) => timeStatusTag(l, timeStr, bells) !== "[已结束]");
      lines.push(
        `【今天剩余未结束的课（当前 ${periodLabel}${timeStr} 之后，共 ${remainingToday.length} 节，问「今天还有什么课」时只能参考这里）】\n` +
        (remainingToday.length ? remainingToday.map((l) => fmtLessonLine(l, timeStatusTag(l, timeStr, bells), bells)).join("\n") : `当前已到 ${periodLabel}${timeStr}，今天已无剩余课程。`)
      );
      lines.push(
        `【今天全天完整课表（${dayLabel}，第 ${week} 周，共 ${todayList.length} 节，含已结束课程，仅在问全天课表时参考）】\n` +
        (todayList.length ? todayList.map((l) => fmtLessonLine(l, timeStatusTag(l, timeStr, bells), bells)).join("\n") : "今天无课。")
      );
      if (tmrIdx >= 0) {
        lines.push(
          `【明天真实课表（${DAY_NAMES[tmrIdx]}，第 ${tmrWeek} 周，共 ${tmrList.length} 节）】\n` +
          (tmrList.length ? tmrList.map((l) => fmtLessonLine(l, "", bells)).join("\n") : "明天无课。")
        );
      }
      lines.push(
        `【本周全部真实课表（第 ${week} 周，共 ${thisWeek.length} 节）】\n` +
        (thisWeek.length ? thisWeek.map((l) => fmtLessonLine(l, "", bells)).join("\n") : "本周无课。")
      );
    }
    const compact = lessons.slice(0, 140).map((l) =>
      `${l.Day || ""}${l.Period || ""} ${l.Name || ""}${l.Room ? "@" + l.Room : ""}${l.Weeks ? " [" + l.Weeks + "]" : ""}${l.IsExam ? " [考试]" : ""}`
    );
    lines.push("【全学期原始课表参考（仅当用户明确询问其他周次或整学期课时时查阅）】\n" + compact.join("\n"));
  } else {
    lines.push("用户当前尚未导入课表。");
  }
  if (friends.length) {
    const fSummary = friends.slice(0, 6).map((f) => {
      const flRaw = Array.isArray(f.lessons) ? f.lessons : [];
      const fl = week > 0 ? lessonsForView(flRaw, "current", week) : flRaw.slice(0, 60);
      const tag = [f.nickname, f.name, f.rawName].filter(Boolean).join("/");
      return `好友「${tag || "同学"}」本周(第${week || "?"}周)真实课程(${fl.length}条): ` + (fl.length ? fl.map((l) => `${l.Day || ""}${l.Period || ""} ${l.Name || ""}`).join("; ") : "本周无课");
    });
    lines.push("已保存的好友/舍友本周课表：\n" + fSummary.join("\n"));
  }
  const cx = ctx?.chaoxing;
  if (cx?.loggedIn) {
    const cxCourses = Array.isArray(cx.courses) ? cx.courses : [];
    const listStr = cxCourses.slice(0, 40).map((c) => `${c.name}${c.teacher ? `(${c.teacher})` : ""}`).join("、");
    lines.push(`【学习通状态】已登录，已同步 ${cxCourses.length} 门学习通课程：${listStr || "暂无"}。注意：当用户询问“今天要做什么、任务呢、作业呢、待办”或寻找“今天/本周的素材包、研讨包、课件、资料或任务”时，绝不要说“课表里没有作业/待办”！必须按当前日期（${dateStr}）主动调用 get_chaoxing_course_detail 查询今日课表对应课程及活跃学习通课程的任务与资料；对照今日发布/进行中的任务时间锁定对应专题目录，再连续调用 list_chaoxing_folder 展开至最终文件，直接给出具体路径和文件列表，不要只停留在顶层目录。查任务题目与分组成员用 get_chaoxing_task_detail；读文件用 read_chaoxing_file；编辑或生成 Word 文档用 generate_or_edit_docx。`);
  } else {
    lines.push("【学习通状态】尚未登录学习通。若用户询问学习通作业、任务点进度或课程资料，请调用 open_chaoxing_login 工具引导登录。");
  }
  lines.push("【QQ / 微信班级群通知（Android 选配）】若用户询问 QQ 群消息、微信群消息、班级群通知、辅导员通知、调课/放假/活动通知等，主动调用 `get_qq_notices` 读取本机已归档的 QQ / TIM / 微信 / 企业微信通知并提炼要点；若尚未开启权限则温和引导用户在「设置 → 提醒与通知使用权」中开启。");
  return lines.join("\n\n");
}

const CLIENT_AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "open_campus_navigation",
      description: "在客户端生成校园地图步行导航入口，引导前往指定教室或教学楼（如 实训2-412、2-3T、产教融合楼）",
      parameters: {
        type: "object",
        properties: {
          room: { type: "string", description: "目标教室或教学楼名称" }
        },
        required: ["room"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_custom_lesson",
      description: "向用户课表添加一门自定义课程、讲座、社团活动或考试安排",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "课程、活动或考试名称" },
          date: { type: "string", description: "强烈推荐：一次性事项/通知/考试请传具体日期 YYYY-MM-DD，程序将据此精准计算星期与单周周次，绝不填错周" },
          day: { type: "string", description: "星期，如 周一、周二…周日（传了 date 可省略）" },
          period: { type: "string", description: "节次或时段：正课填 1-2节/3-4节/6-7节/8-9节/10-11节/12-13节；中午填 中午休息，放学后/傍晚填 下午休息；早操/课前填 早晨；晚课后填 夜间；未给具体时间的待办/DDL 填 全天" },
          starts: { type: "string", description: "可选，具体开始或截止时间（HH:mm，如 12:30 或 20:00）；未给具体钟点可留空" },
          ends: { type: "string", description: "可选，结束时间（HH:mm）；截止时间类事项或未提及可留空" },
          room: { type: "string", description: "教室或地点（通知未提请留空 ''）" },
          teacher: { type: "string", description: "教师或发起人（通知未提请留空 ''，绝不编造）" },
          weeks: { type: "string", description: "周次范围：一次性通知务必填单周（如 15周），传了 date 可省略由程序自动算准" },
          isExam: { type: "boolean", description: "是否为考试" },
          isDeadline: { type: "boolean", description: "是否为截止时间/交材料/提交类事项（DDL）" },
          note: { type: "string", description: "备注或原通知要点（可选）" }
        },
        required: ["name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "save_course_note",
      description: "为某门课程保存或更新备注（如带实验报告、闭卷考试、调课说明等）",
      parameters: {
        type: "object",
        properties: {
          courseName: { type: "string", description: "课程名称" },
          note: { type: "string", description: "备注内容" }
        },
        required: ["courseName", "note"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_campus_weather",
      description: "查询广西职业技术大学（南宁）实时天气与未来 3 天预报",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "open_compare_dialog",
      description: "为用户提供一键打开「双人课表对比」面板的快捷按钮（当尚未保存好友课表时使用）",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "fetch_shared_schedule",
      description: "根据用户提供的课表共享短链或 6 位短码拉取好友课表以对比空课",
      parameters: {
        type: "object",
        properties: {
          shareUrlOrCode: { type: "string", description: "共享链接或短码" }
        },
        required: ["shareUrlOrCode"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_chaoxing_courses",
      description: "获取用户已同步的学习通全部课程列表",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "get_chaoxing_course_detail",
      description: "查询学习通指定课程的实时任务/作业、章节任务点进度与课程资料列表",
      parameters: {
        type: "object",
        properties: {
          courseName: { type: "string", description: "课程名称（支持模糊匹配，如 大学英语、思政课、程序设计）" }
        },
        required: ["courseName"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_chaoxing_task_detail",
      description: "读取学习通指定课程中某个作业或课堂任务的具体题目内容、要求说明与附件列表",
      parameters: {
        type: "object",
        properties: {
          courseName: { type: "string", description: "课程名称" },
          taskTitle: { type: "string", description: "任务或作业标题关键字（可选，不填则默认取最近一条进行中的任务）" }
        },
        required: ["courseName"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_chaoxing_folder",
      description: "展开学习通课程资料中的指定子目录，查看其内部的最终文件与下级文件夹",
      parameters: {
        type: "object",
        properties: {
          courseName: { type: "string", description: "课程名称" },
          dataId: { type: "string", description: "目录的 dataId" },
          enc: { type: "string", description: "目录的 enc（可选）" },
          folderUrl: { type: "string", description: "目录链接（可选）" }
        },
        required: ["courseName", "dataId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_chaoxing_file",
      description: "下载并读取学习通课程资料或任务附件中的 .docx / .pptx / .pdf / 文本文件正文内容，支持自动在子目录中按文件名查找，或直接传入 url/objectId",
      parameters: {
        type: "object",
        properties: {
          courseName: { type: "string", description: "课程名称（与 fileName 配合在目录及子目录中查找资料）" },
          fileName: { type: "string", description: "资料或附件文件名关键字" },
          url: { type: "string", description: "文件下载链接（可选）" },
          objectId: { type: "string", description: "学习通文件 objectId（可选）" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "generate_or_edit_docx",
      description: "拉取学习通 .docx 原文件进行原地编辑（保留原格式），或根据用户意图重写/新建标准 Word (.docx) 文档并生成下载卡片发回给用户",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string", description: "输出的 .docx 文件名，如 调研报告_修改版.docx" },
          title: { type: "string", description: "文档主标题（重写或新建模式使用）" },
          content: { type: "string", description: "完整编辑后的正文内容（支持 # 标题、**加粗**、- 列表、Markdown 表格）" },
          sourceCourseName: { type: "string", description: "原学习通课程名（原地编辑已有 .docx 时传入）" },
          sourceFileName: { type: "string", description: "原学习通 .docx 文件名（原地编辑时传入）" },
          sourceUrl: { type: "string", description: "原 .docx 下载链接（可选）" },
          sourceObjectId: { type: "string", description: "原 .docx 的 objectId（可选）" },
          replacements: {
            type: "array",
            description: "原地替换列表（保留原 Word 全部排版样式与图片），每项含 find 与 replace",
            items: {
              type: "object",
              properties: {
                find: { type: "string", description: "原文中要替换的精确文本" },
                replace: { type: "string", description: "替换后的新文本" }
              },
              required: ["find", "replace"]
            }
          }
        },
        required: ["filename"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "open_chaoxing_login",
      description: "当用户尚未登录学习通但想查作业、章节进度或资料时，生成一键打开学习通登录弹窗的按钮",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "get_qq_notices",
      description: "读取 Android 本机通过「设备和应用通知」归档的 QQ / TIM / 微信 / 企业微信班级群通知，支持按关键词过滤，用于总结辅导员通知、作业提醒、调停课或活动安排",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "可选关键词过滤（如群名、辅导员、作业、调课、考试）" },
          limit: { type: "number", description: "最多返回条数，默认 20，最大 50" }
        }
      }
    }
  }
];

const WMO_TEXT = {
  0: "晴", 1: "大部晴朗", 2: "多云", 3: "阴", 45: "雾", 48: "雾凇",
  51: "小毛毛雨", 53: "毛毛雨", 55: "浓毛毛雨", 61: "小雨", 63: "中雨", 65: "大雨",
  80: "阵雨", 81: "中阵雨", 82: "大阵雨", 95: "雷阵雨", 96: "雷阵雨伴冰雹"
};

export const TOOL_LABEL = {
  open_campus_navigation: "校园导航",
  add_custom_lesson: "添加日程",
  save_course_note: "保存备注",
  get_campus_weather: "校园天气",
  open_compare_dialog: "双人对比",
  fetch_shared_schedule: "共享课表",
  get_chaoxing_courses: "学习通课程",
  get_chaoxing_course_detail: "学习通详情",
  list_chaoxing_folder: "展开资料目录",
  get_chaoxing_task_detail: "学习通任务内容",
  read_chaoxing_file: "读取学习通文件",
  generate_or_edit_docx: "生成 Word 文档",
  open_chaoxing_login: "登录学习通",
  get_qq_notices: "QQ/微信群通知"
};

export const CLIENT_TOOL_STATUS = {
  get_chaoxing_courses: "正在获取学习通课程列表…",
  get_chaoxing_course_detail: "正在查询学习通任务与资料…",
  list_chaoxing_folder: "正在展开学习通资料目录…",
  get_chaoxing_task_detail: "正在读取学习通任务详情…",
  read_chaoxing_file: "正在读取学习通文件内容…",
  generate_or_edit_docx: "正在生成/编辑 Word 文档…",
  open_chaoxing_login: "正在准备学习通登录入口…",
  get_qq_notices: "正在读取 QQ / 微信班级群通知…"
};

export async function executeClientTool(name, args, actions, toolsUsed, runtime = {}) {
  const label = TOOL_LABEL[name] || name;
  if (!toolsUsed.includes(label)) toolsUsed.push(label);

  if (name === "open_campus_navigation") {
    const room = String(args?.room || "").trim();
    if (!room) return { ok: false, error: "缺少目标教室或地点" };
    actions.push({ type: "navigate", room, label: `导航前往 ${room}` });
    return { ok: true, room, message: `已生成前往「${room}」的校园导航卡片。` };
  }

  if (name === "add_custom_lesson") {
    const ctx = runtime.contextPayload || {};
    const nowInfo = ctx.now || {};
    let dayStr = String(args?.day || "").trim();
    let weeksStr = String(args?.weeks || "").trim();
    const rawDate = String(args?.date || "").trim();
    const addMins = (hhmm, dm) => {
      const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return "";
      const tot = Math.min(23 * 60 + 59, Number(m[1]) * 60 + Number(m[2]) + dm);
      return String(Math.floor(tot / 60)).padStart(2, "0") + ":" + String(tot % 60).padStart(2, "0");
    };
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      const tMs = Date.parse(rawDate + "T00:00:00Z");
      if (Number.isFinite(tMs)) {
        const dIdx = (new Date(tMs).getUTCDay() + 6) % 7;
        dayStr = "星期" + "一二三四五六日"[dIdx];
        const mon = String(ctx.monday || "").trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(mon)) {
          const wCalc = Math.floor((tMs - Date.parse(mon + "T00:00:00Z")) / 86400000 / 7) + 1;
          if (wCalc >= 1 && wCalc <= 30) weeksStr = `${wCalc}周`;
        } else if (Number(nowInfo.week) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(nowInfo.date || ""))) {
          const curMonMs = Date.parse(nowInfo.date + "T00:00:00Z") - (Number(nowInfo.day) || 0) * 86400000;
          const wCalc = Number(nowInfo.week) + Math.floor((tMs - curMonMs) / 86400000 / 7);
          if (wCalc >= 1 && wCalc <= 30) weeksStr = `${wCalc}周`;
        }
      }
    }
    if (!dayStr) dayStr = "星期" + "一二三四五六日"[Number(nowInfo.day) || 0];
    if (/^\d+$/.test(weeksStr)) weeksStr = `${weeksStr}周`;
    if (!weeksStr) {
      const curW = Number(nowInfo.week) > 0 ? Number(nowInfo.week) : 1;
      const targetIdx = weekday(dayStr);
      const inferredW = (targetIdx >= 0 && Number.isInteger(nowInfo.day) && targetIdx < nowInfo.day && Number(nowInfo.week) > 0) ? (curW + 1) : curW;
      weeksStr = `${inferredW}周`;
    }
    let starts = String(args?.starts || "").trim();
    let ends = String(args?.ends || "").trim();
    let period = String(args?.period || "").trim();
    const isDeadline = Boolean(args?.isDeadline);
    if (!period && starts) {
      if (starts < "08:00") period = "早晨";
      else if (starts < "09:35") period = "1-2节";
      else if (starts < "11:10") period = "3-4节";
      else if (starts < "14:00") period = "中午休息";
      else if (starts < "15:35") period = "6-7节";
      else if (starts < "17:10") period = "8-9节";
      else if (starts < "19:00") period = "下午休息";
      else if (starts < "20:30") period = "10-11节";
      else if (starts < "22:00") period = "12-13节";
      else period = "夜间";
    }
    if (!period) period = "全天";
    if (/午休|中午/.test(period)) {
      period = "中午休息";
      if (!starts) starts = "12:00";
      if (!ends) ends = isDeadline ? starts : addMins(starts, 40);
    } else if (/下午休|晚餐|傍晚|放学/.test(period)) {
      period = "下午休息";
      if (!starts) starts = "17:30";
      if (!ends) ends = isDeadline ? starts : addMins(starts, 40);
    } else if (starts && !ends) {
      ends = isDeadline ? starts : addMins(starts, 40);
    }
    const item = {
      Name: String(args?.name || "").trim() || "自定义日程",
      Day: dayStr,
      Period: period,
      Starts: starts,
      Ends: ends,
      Room: String(args?.room || "").trim().replace(/^(未知|无|暂无|未提及)$/i, ""),
      Teacher: String(args?.teacher || "").trim().replace(/^(未知|无|暂无|未提及)$/i, ""),
      Weeks: weeksStr,
      IsExam: Boolean(args?.isExam),
      IsDeadline: isDeadline,
      Note: String(args?.note || "").trim()
    };
    actions.push({ type: "add_custom", item, label: `已添加 ${item.Name}` });
    return { ok: true, item };
  }

  if (name === "save_course_note") {
    const courseName = String(args?.courseName || "").trim();
    const note = String(args?.note || "").trim();
    if (!courseName) return { ok: false, error: "缺少课程名称" };
    actions.push({ type: "save_note", courseName, note, label: `已备注 ${courseName}` });
    return { ok: true, courseName, note };
  }

  if (name === "open_compare_dialog") {
    actions.push({ type: "open_compare", label: "打开双人课表对比" });
    return { ok: true };
  }

  if (name === "get_campus_weather") {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    try {
      const url = "https://api.open-meteo.com/v1/forecast?latitude=22.817&longitude=108.366&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=3";
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) return { ok: false, error: `天气服务异常 HTTP ${r.status}` };
      const d = await r.json();
      const cur = d?.current || {};
      const daily = d?.daily || {};
      const forecast = (daily.time || []).map((dt, i) => ({
        date: dt,
        weather: WMO_TEXT[daily.weather_code?.[i]] || "多云",
        min: daily.temperature_2m_min?.[i],
        max: daily.temperature_2m_max?.[i],
        rainProb: daily.precipitation_probability_max?.[i]
      }));
      return {
        ok: true,
        location: "广西职业技术大学（南宁）",
        current: {
          tempC: cur.temperature_2m,
          humidity: cur.relative_humidity_2m,
          windKmh: cur.wind_speed_10m,
          weather: WMO_TEXT[cur.weather_code] || "多云"
        },
        forecast
      };
    } catch {
      return { ok: false, error: "获取天气超时，请稍后再试" };
    } finally {
      clearTimeout(t);
    }
  }

  if (name === "fetch_shared_schedule") {
    const raw = String(args?.shareUrlOrCode || "").trim();
    const m = raw.match(/([A-Za-z0-9_-]{4,24})(?:[?#].*)?$/);
    const code = m ? m[1] : "";
    if (!code) return { ok: false, error: "未能识别有效共享短码" };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(`https://class.violet27chen.com/api/share/${encodeURIComponent(code)}`, { signal: ctrl.signal });
      if (!r.ok) return { ok: false, error: `共享课表读取失败（HTTP ${r.status}）` };
      const data = await r.json();
      const lessons = Array.isArray(data?.snapshot?.Lessons) ? data.snapshot.Lessons : (Array.isArray(data?.Lessons) ? data.Lessons : []);
      return {
        ok: true,
        code,
        count: lessons.length,
        lessons: lessons.slice(0, 80).map((l) => `${l.Day || ""}${l.Period || ""} ${l.Name || ""}[${l.Weeks || ""}]`)
      };
    } catch {
      return { ok: false, error: "读取共享课表超时" };
    } finally {
      clearTimeout(t);
    }
  }

  if (name === "get_chaoxing_courses") {
    const cx = runtime.cxState;
    if (!cx?.loggedIn) {
      actions.push({ type: "open_chaoxing", label: "登录学习通账号" });
      return { ok: false, error: "尚未登录学习通，请先登录学习通账号。" };
    }
    const courses = Array.isArray(cx.courses) ? cx.courses : [];
    return {
      ok: true,
      count: courses.length,
      courses: courses.slice(0, 60).map((c) => ({
        name: c.name,
        teacher: c.teacher || "",
        courseId: c.courseId,
        classId: c.classId
      }))
    };
  }

  if (name === "get_chaoxing_course_detail") {
    const cx = runtime.cxState;
    const api = runtime.api;
    if (!cx?.loggedIn) {
      actions.push({ type: "open_chaoxing", label: "登录学习通账号" });
      return { ok: false, error: "尚未登录学习通，请先登录学习通账号。" };
    }
    if (!api?.cxCourseDetail) {
      return { ok: false, error: "当前环境不支持查询学习通课程详情。" };
    }
    const kw = String(args?.courseName || "").trim();
    const courses = Array.isArray(cx.courses) ? cx.courses : [];
    if (!courses.length) {
      return { ok: false, error: "学习通课程列表为空，请先同步学习通课程。" };
    }
    const bindings = readCxBindings(cx.accountKey || "local");
    let matched = matchChaoxingCourse({ Name: kw }, courses, bindings);
    if (!matched && kw) {
      const low = kw.toLowerCase();
      matched = courses.find((c) => String(c.name || "").toLowerCase().includes(low)) || null;
    }
    if (!matched) {
      return {
        ok: false,
        error: `未在学习通课程中找到「${kw}」`,
        availableCourses: courses.slice(0, 20).map((c) => c.name)
      };
    }
    try {
      const acctKey = cx.accountKey || "local";
      let res = getCachedCxDetail(acctKey, matched.courseId, matched.classId);
      if (!res) {
        res = await api.cxCourseDetail({
          courseId: matched.courseId,
          classId: matched.classId,
          cpi: matched.cpi
        });
        if (res?.ok) setCachedCxDetail(acctKey, matched.courseId, matched.classId, res);
      }
      if (!res?.ok) return { ok: false, error: res?.error || "获取学习通数据失败" };
      return {
        ok: true,
        course: { name: matched.name, teacher: matched.teacher || "" },
        summary: res.summary || {},
        tasks: (res.tasks || []).slice(0, 25).map((t) => ({
          type: t.typeName,
          kind: t.kind,
          rawId: t.rawId || "",
          title: t.title,
          status: t.statusText,
          active: t.status === "active",
          time: t.timeText || "",
          url: t.url || ""
        })),
        chapters: (res.chapters || []).slice(0, 40).map((ch) => ({
          title: `${ch.label ? ch.label + " " : ""}${ch.name}`,
          finishedJobs: ch.finishedJobs,
          totalJobs: ch.totalJobs,
          completed: ch.completed
        })),
        materials: (res.materials || []).slice(0, 30).map((m) => ({
          name: m.name,
          ext: m.isFolder ? "目录" : (m.ext || ""),
          isFolder: Boolean(m.isFolder),
          dataId: m.dataId || "",
          enc: m.enc || "",
          objectId: m.objectId || "",
          size: m.sizeText || "",
          time: m.dateText || "",
          url: m.url || ""
        }))
      };
    } catch (e) {
      return { ok: false, error: e?.message || "查询学习通详情异常" };
    }
  }

  if (name === "get_chaoxing_task_detail") {
    const cx = runtime.cxState;
    const api = runtime.api;
    if (!cx?.loggedIn) {
      actions.push({ type: "open_chaoxing", label: "登录学习通账号" });
      return { ok: false, error: "尚未登录学习通，请先登录学习通账号。" };
    }
    if (!api?.cxCourseDetail || !api?.cxTaskDetail) {
      return { ok: false, error: "当前环境不支持读取学习通任务详情。" };
    }
    const kw = String(args?.courseName || "").trim();
    const taskKw = String(args?.taskTitle || "").trim().toLowerCase();
    const courses = Array.isArray(cx.courses) ? cx.courses : [];
    const bindings = readCxBindings(cx.accountKey || "local");
    let matched = matchChaoxingCourse({ Name: kw }, courses, bindings);
    if (!matched && kw) {
      matched = courses.find((c) => String(c.name || "").toLowerCase().includes(kw.toLowerCase())) || null;
    }
    if (!matched) return { ok: false, error: `未在学习通课程中找到「${kw}」` };
    try {
      const acctKey = cx.accountKey || "local";
      let det = getCachedCxDetail(acctKey, matched.courseId, matched.classId);
      if (!det) {
        det = await api.cxCourseDetail({ courseId: matched.courseId, classId: matched.classId, cpi: matched.cpi });
        if (det?.ok) setCachedCxDetail(acctKey, matched.courseId, matched.classId, det);
      }
      const tasks = Array.isArray(det?.tasks) ? det.tasks : [];
      if (!tasks.length) return { ok: false, error: `课程「${matched.name}」暂无任务或作业` };
      const target = (taskKw && tasks.find((t) => String(t.title || "").toLowerCase().includes(taskKw))) || tasks[0];
      let td = getCachedCxTask(acctKey, `${matched.courseId}:${target.id}`);
      if (!td) {
        const fetched = await api.cxTaskDetail({
          kind: target.kind,
          activeType: target.activeType || 0,
          rawId: target.rawId || "",
          url: target.url || "",
          courseId: matched.courseId,
          classId: matched.classId,
          cpi: matched.cpi,
          title: target.title
        });
        if (!fetched?.ok) return { ok: false, error: fetched?.error || "获取任务详情失败" };
        td = fetched;
        setCachedCxTask(acctKey, `${matched.courseId}:${target.id}`, td);
      }
      return {
        ok: true,
        course: matched.name,
        task: { title: target.title, type: target.typeName, status: target.statusText, time: target.timeText || "" },
        content: td.content || "",
        groups: Array.isArray(td.groups) ? td.groups.slice(0, 30) : [],
        attachments: (td.attachments || []).slice(0, 10)
      };
    } catch (e) {
      return { ok: false, error: e?.message || "读取任务内容异常" };
    }
  }

  const findCxCourse = (kw, cx) => {
    const courses = Array.isArray(cx?.courses) ? cx.courses : [];
    const bindings = readCxBindings(cx?.accountKey || "local");
    return matchChaoxingCourse({ Name: String(kw || "") }, courses, bindings)
      || courses.find((c) => String(c.name || "").toLowerCase().includes(String(kw || "").toLowerCase()))
      || null;
  };

  const findCxFileRecursive = async (api, matched, fileName, extFilter = null, acctKey = "local") => {
    if (!api?.cxCourseDetail || !matched) return null;
    const fkw = String(fileName || "").trim().toLowerCase();
    const isMatch = (m) => {
      if (!m || m.isFolder) return false;
      const n = String(m.name || "").toLowerCase();
      if (extFilter && !extFilter.test(n)) return false;
      return !fkw || n.includes(fkw);
    };
    let det = getCachedCxDetail(acctKey, matched.courseId, matched.classId);
    if (!det) {
      det = await api.cxCourseDetail({ courseId: matched.courseId, classId: matched.classId, cpi: matched.cpi });
      if (det?.ok) setCachedCxDetail(acctKey, matched.courseId, matched.classId, det);
    }
    const rootMats = Array.isArray(det?.materials) ? det.materials : [];
    const direct = rootMats.find(isMatch);
    if (direct) return direct;
    if (!api?.cxCourseMaterials) return null;

    // BFS up to 2 folder levels, capped at 10 folder fetches (cached!)
    const queue = rootMats.filter((m) => m.isFolder && (m.dataId || m.url)).map((f) => ({ f, depth: 1 }));
    let visited = 0;
    while (queue.length && visited < 10) {
      const { f, depth } = queue.shift();
      visited++;
      try {
        let items = f.dataId ? getCachedCxFolder(acctKey, matched.courseId, matched.classId, f.dataId) : null;
        if (!items) {
          const sub = await api.cxCourseMaterials({
            courseId: matched.courseId,
            classId: matched.classId,
            cpi: matched.cpi,
            dataId: f.dataId || "",
            enc: f.enc || "",
            folderUrl: f.url || ""
          });
          items = Array.isArray(sub?.materials) ? sub.materials : [];
          if (sub?.ok && f.dataId) setCachedCxFolder(acctKey, matched.courseId, matched.classId, f.dataId, items);
        }
        const hit = items.find(isMatch);
        if (hit) return hit;
        if (depth < 2) {
          for (const sf of items) {
            if (sf.isFolder && (sf.dataId || sf.url)) queue.push({ f: sf, depth: depth + 1 });
          }
        }
      } catch {}
    }
    return null;
  };

  if (name === "list_chaoxing_folder") {
    const cx = runtime.cxState;
    const api = runtime.api;
    if (!cx?.loggedIn) {
      actions.push({ type: "open_chaoxing", label: "登录学习通账号" });
      return { ok: false, error: "尚未登录学习通，请先登录学习通账号。" };
    }
    if (!api?.cxCourseMaterials) return { ok: false, error: "当前环境不支持展开学习通目录。" };
    const matched = findCxCourse(args?.courseName, cx);
    if (!matched) return { ok: false, error: `未在学习通课程中找到「${args?.courseName || ""}」` };
    try {
      const acctKey = cx.accountKey || "local";
      const did = String(args?.dataId || "");
      let items = did ? getCachedCxFolder(acctKey, matched.courseId, matched.classId, did) : null;
      if (!items) {
        const res = await api.cxCourseMaterials({
          courseId: matched.courseId,
          classId: matched.classId,
          cpi: matched.cpi,
          dataId: did,
          enc: String(args?.enc || ""),
          folderUrl: String(args?.folderUrl || "")
        });
        if (!res?.ok) return { ok: false, error: res?.error || "展开目录失败" };
        items = res.materials || [];
        if (did) setCachedCxFolder(acctKey, matched.courseId, matched.classId, did, items);
      }
      return {
        ok: true,
        course: matched.name,
        materials: items.slice(0, 40).map((m) => ({
          name: m.name,
          ext: m.isFolder ? "目录" : (m.ext || ""),
          isFolder: Boolean(m.isFolder),
          dataId: m.dataId || "",
          enc: m.enc || "",
          objectId: m.objectId || "",
          size: m.sizeText || "",
          url: m.url || ""
        }))
      };
    } catch (e) {
      return { ok: false, error: e?.message || "展开目录异常" };
    }
  }

  if (name === "read_chaoxing_file") {
    const cx = runtime.cxState;
    const api = runtime.api;
    if (!cx?.loggedIn) {
      actions.push({ type: "open_chaoxing", label: "登录学习通账号" });
      return { ok: false, error: "尚未登录学习通，请先登录学习通账号。" };
    }
    if (!api?.cxReadFile) return { ok: false, error: "当前环境不支持读取学习通文件。" };
    const acctKey = cx.accountKey || "local";
    let fileUrl = String(args?.url || "").trim();
    let objectId = String(args?.objectId || "").trim();
    let fileName = String(args?.fileName || "").trim();
    if (!fileUrl && !objectId && args?.courseName) {
      const matched = findCxCourse(args.courseName, cx);
      const hit = await findCxFileRecursive(api, matched, fileName, null, acctKey);
      if (hit) {
        fileUrl = hit.url || "";
        objectId = hit.objectId || "";
        fileName = hit.name || fileName;
      }
    }
    if (!fileUrl && !objectId) {
      return { ok: false, error: "未在课程目录及子目录中找到匹配的学习通文件，请先展开目录确认文件名。" };
    }
    try {
      const fKey = objectId || fileUrl || fileName;
      const cached = getCachedCxFile(acctKey, fKey);
      if (cached) return cached;
      const res = await api.cxReadFile({ url: fileUrl, objectId, name: fileName });
      if (res?.ok) setCachedCxFile(acctKey, fKey, res);
      return res?.ok ? res : { ok: false, error: res?.error || "读取学习通文件失败" };
    } catch (e) {
      return { ok: false, error: e?.message || "读取学习通文件异常" };
    }
  }

  if (name === "generate_or_edit_docx") {
    let filename = String(args?.filename || "文档.docx").trim();
    if (!/\.docx$/i.test(filename)) filename += ".docx";
    const replacements = Array.isArray(args?.replacements) ? args.replacements.filter((r) => r && r.find) : [];
    const content = String(args?.content || "").trim();
    const title = String(args?.title || "").trim();

    // Mode 1: Lossless in-place edit of an existing Chaoxing .docx file
    if (replacements.length > 0 && runtime.api?.cxDownloadFile) {
      let srcUrl = String(args?.sourceUrl || "").trim();
      let srcObjId = String(args?.sourceObjectId || "").trim();
      let srcName = String(args?.sourceFileName || "").trim();
      if (!srcUrl && !srcObjId && args?.sourceCourseName && runtime.cxState?.loggedIn) {
        const matched = findCxCourse(args.sourceCourseName, runtime.cxState);
        const hit = await findCxFileRecursive(runtime.api, matched, srcName, /\.docx$/i, runtime.cxState?.accountKey || "local");
        if (hit) {
          srcUrl = hit.url || "";
          srcObjId = hit.objectId || "";
          srcName = hit.name || srcName;
        }
      }
      if (srcUrl || srcObjId) {
        try {
          const dl = await runtime.api.cxDownloadFile({ url: srcUrl, objectId: srcObjId, name: srcName });
          if (dl?.ok && dl.base64) {
            const origBytes = base64ToUint8(dl.base64);
            const edited = await editDocxInPlace(origBytes.buffer, replacements);
            if (edited.appliedCount > 0 || !content) {
              const outB64 = uint8ToBase64(edited.bytes);
              actions.push({
                type: "download_docx",
                filename,
                base64: outB64,
                sizeBytes: edited.bytes.length,
                label: `下载 ${filename}`
              });
              return {
                ok: true,
                mode: "inplace",
                filename,
                appliedCount: edited.appliedCount,
                sizeBytes: edited.bytes.length,
                message: `已基于原文件保留格式完成 ${edited.appliedCount} 处修改，并生成「${filename}」下载卡片发回给用户。`
              };
            }
          }
        } catch {
          // Fall back to full rebuild if in-place edit fails and content is provided
        }
      }
    }

    // Mode 2: Build clean standard .docx from full edited/new content
    if (!content) {
      return { ok: false, error: "缺少文档正文 content（或未定位到可原地替换的 .docx 原文件）。" };
    }
    try {
      const docxBytes = buildDocxBytes({ title, content });
      const outB64 = uint8ToBase64(docxBytes);
      actions.push({
        type: "download_docx",
        filename,
        base64: outB64,
        sizeBytes: docxBytes.length,
        label: `下载 ${filename}`
      });
      return {
        ok: true,
        mode: "generated",
        filename,
        sizeBytes: docxBytes.length,
        message: `已生成 Word 文档「${filename}」并附带下载按钮发回给用户。`
      };
    } catch (e) {
      return { ok: false, error: e?.message || "生成 .docx 文档失败" };
    }
  }

  if (name === "open_chaoxing_login") {
    actions.push({ type: "open_chaoxing", label: "登录学习通账号" });
    return { ok: true, message: "已提供学习通登录入口按钮。" };
  }

  if (name === "get_qq_notices") {
    const api = runtime.api;
    if (!api?.qqGetMessages) {
      return { ok: false, error: "当前客户端暂不支持读取 QQ 通知（仅 Android 端支持通过「设备和应用通知」本地归档）。" };
    }
    const query = String(args?.query || "").trim();
    const limit = Math.max(1, Math.min(50, Number(args?.limit) || 20));
    try {
      const res = await api.qqGetMessages({ query, limit });
      if (!res?.ok) {
        return { ok: false, error: res?.error || "当前设备非 Android 端，无法读取系统 QQ 通知。" };
      }
      if (!res.permissionOk) {
        return {
          ok: false,
          needPermission: true,
          error: "尚未开启系统「设备和应用通知（通知使用权）」。请在应用内打开「提醒与通知使用权」弹窗，点击「通知使用权 → 去开启」并打开「QQ 群通知监听」开关。"
        };
      }
      if (!res.enabled) {
        return {
          ok: false,
          disabled: true,
          error: "已获得系统通知使用权，但应用内「QQ 群通知监听」开关尚未打开。请在「提醒与通知使用权」弹窗中开启。"
        };
      }
      let msgs = Array.isArray(res.messages) ? res.messages : [];
      let fallbackNote = "";
      if (!msgs.length && query && Number(res.total || 0) > 0) {
        const fb = await api.qqGetMessages({ query: "", limit: Math.min(limit, 15) });
        if (fb?.ok && Array.isArray(fb.messages) && fb.messages.length) {
          msgs = fb.messages;
          fallbackNote = `未精确命中关键词「${query}」，已自动返回最近 ${msgs.length} 条已归档通知供参考。`;
        }
      }
      if (!msgs.length) {
        return {
          ok: true,
          total: Number(res.total || 0),
          messages: [],
          message: query
            ? `本地已归档 ${res.total || 0} 条通知，但未匹配到包含「${query}」的消息。`
            : "监听已开启，但目前本地还没有归档到新的 QQ / 微信通知（开启后收到的新通知会自动归档）。"
        };
      }
      return {
        ok: true,
        total: Number(res.total || msgs.length),
        count: msgs.length,
        ...(fallbackNote ? { note: fallbackNote } : {}),
        messages: msgs.map((m) => ({
          time: m.time || "",
          app: m.app || "QQ",
          title: m.title || "",
          text: m.text || ""
        }))
      };
    } catch (e) {
      return { ok: false, error: e?.message || "读取 QQ 通知失败" };
    }
  }

  return { ok: false, error: `未知工具: ${name}` };
}

export async function testCustomAiConfig(cfg) {
  const endpoint = normalizeChatEndpoint(cfg?.baseUrl);
  if (!endpoint) throw new Error("请先填写 API 地址（Base URL）");
  if (!cfg?.apiKey) throw new Error("请先填写 API Key");
  if (!cfg?.model) throw new Error("请先填写模型名称");

  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 8,
        stream: false
      }),
      signal: ctrl.signal
    });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}${txt ? "：" + txt.slice(0, 120) : ""}`);
    }
    const data = await res.json().catch(() => null);
    if (!data?.choices?.length) {
      throw new Error("接口返回格式异常，未包含 choices");
    }
    return { ok: true, ms };
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("连接超时（15s），请检查网络或接口地址");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function streamDirectOpenAi({ cfg, messages, contextPayload, api, cxState, signal, onDelta, onStatus, onTool }) {
  const endpoint = normalizeChatEndpoint(cfg?.baseUrl);
  if (!endpoint || !cfg?.apiKey || !cfg?.model) {
    throw new Error("自定义 AI 配置不完整，请点击右上角设置检查 Base URL、API Key 与模型名称。");
  }

  const conv = [
    { role: "system", content: buildLocalSystemPrompt(contextPayload) },
    ...messages
  ];
  const actions = [];
  const toolsUsed = [];
  let allowTools = true;
  let totalText = "";

  const requestRound = async (withTools) => {
    const body = {
      model: cfg.model,
      messages: conv,
      temperature: 0.4,
      max_tokens: 3000,
      stream: true
    };
    if (withTools) {
      body.tools = CLIENT_AGENT_TOOLS;
      body.tool_choice = "auto";
    }
    return fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream, application/json",
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify(body),
      signal
    });
  };

  let needParagraphSep = false;
  const readChunkWithIdle = (reader, idleMs = 35000) => {
    let t;
    return Promise.race([
      reader.read().finally(() => clearTimeout(t)),
      new Promise((_, reject) => {
        t = setTimeout(() => reject(new Error("模型流式响应长时间无新数据（超时），请重试。")), idleMs);
      })
    ]);
  };
  const runToolWithTimeout = (promise, ms = 25000) => {
    let t;
    return Promise.race([
      Promise.resolve(promise).finally(() => clearTimeout(t)),
      new Promise((resolve) => {
        t = setTimeout(() => resolve({ ok: false, error: "工具执行超时，请稍后重试。" }), ms);
      })
    ]);
  };

  for (let round = 0; round < 6; round++) {
    onStatus?.(round === 0 ? `直连 ${cfg.model}…` : "正在整理工具查询结果…");
    let res = await requestRound(allowTools);

    // 若第三方小模型/中转不支持 function calling，自动降级为纯对话重试一次
    if (!res.ok && res.status === 400 && allowTools && round === 0) {
      const errTxt = await res.text().catch(() => "");
      if (/tool|function|unsupported|not support/i.test(errTxt)) {
        allowTools = false;
        res = await requestRound(false);
      } else {
        throw new Error(`模型接口异常（HTTP 400）${errTxt ? "：" + errTxt.slice(0, 140) : ""}`);
      }
    }

    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`模型接口异常（HTTP ${res.status}）${errTxt ? "：" + errTxt.slice(0, 140) : ""}`);
    }

    let roundContent = "";
    let roundReasoning = "";
    const toolMap = new Map();
    const ct = (res.headers.get("content-type") || "").toLowerCase();

    if (!ct.includes("text/event-stream") || !res.body) {
      const data = await res.json().catch(() => null);
      const msg = data?.choices?.[0]?.message;
      roundContent = String(msg?.content || "");
      roundReasoning = String(msg?.reasoning_content || msg?.reasoning || "");
      if (roundContent) {
        if (needParagraphSep && roundContent.trim()) {
          totalText += "\n\n";
          onDelta?.("\n\n");
          needParagraphSep = false;
        }
        totalText += roundContent;
        onDelta?.(roundContent);
      }
      if (Array.isArray(msg?.tool_calls)) {
        msg.tool_calls.forEach((tc, i) => toolMap.set(i, tc));
      }
    } else {
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buf = "";
      let streamDone = false;
      let lastThinkEmit = 0;
      let lastTcIdx = -1;

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const raw = trimmed.slice(5).trim();
        if (!raw) return;
        if (raw === "[DONE]") {
          streamDone = true;
          return;
        }
        let obj;
        try { obj = JSON.parse(raw); } catch { return; }
        const delta = obj?.choices?.[0]?.delta;
        if (!delta) return;
        const thinkChunk = typeof delta.reasoning_content === "string"
          ? delta.reasoning_content
          : (typeof delta.reasoning === "string" ? delta.reasoning : "");
        if (thinkChunk) {
          roundReasoning += thinkChunk;
          const now = Date.now();
          if (now - lastThinkEmit > 1200) {
            lastThinkEmit = now;
            onStatus?.("正在深度思考…");
          }
        }
        if (typeof delta.content === "string" && delta.content) {
          if (needParagraphSep && delta.content.trim()) {
            totalText += "\n\n";
            onDelta?.("\n\n");
            needParagraphSep = false;
          }
          roundContent += delta.content;
          totalText += delta.content;
          onDelta?.(delta.content);
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            let idx;
            if (Number.isInteger(tc.index)) {
              idx = tc.index;
            } else if (!tc.id && !tc.function?.name && lastTcIdx >= 0) {
              idx = lastTcIdx;
            } else {
              idx = toolMap.size;
            }
            lastTcIdx = idx;
            const cur = toolMap.get(idx) || { id: "", type: "function", function: { name: "", arguments: "" } };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.function.name += tc.function.name;
            if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
            toolMap.set(idx, cur);
          }
        }
      };

      try {
        while (!streamDone) {
          const { done, value } = await readChunkWithIdle(reader, 35000);
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf("\n")) !== -1) {
            handleLine(buf.slice(0, idx));
            buf = buf.slice(idx + 1);
            if (streamDone) break;
          }
        }
        if (!streamDone) {
          buf += decoder.decode();
          if (buf.trim()) handleLine(buf);
        }
      } finally {
        try { await reader.cancel(); } catch {}
      }
    }

    const toolCalls = Array.from(toolMap.values())
      .filter((tc) => tc?.function?.name)
      .slice(0, 6)
      .map((tc, idx) => ({
        id: tc.id || `call_${round}_${idx}`,
        type: "function",
        function: {
          name: tc.function.name,
          arguments: tc.function.arguments || "{}"
        }
      }));
    if (!toolCalls.length) {
      return { text: totalText, actions, toolsUsed };
    }

    if (roundContent.trim()) needParagraphSep = true;

    const aMsg = { role: "assistant", content: roundContent || "", tool_calls: toolCalls };
    if (roundReasoning) aMsg.reasoning_content = roundReasoning;
    conv.push(aMsg);

    const results = await Promise.all(
      toolCalls.map(async (tc) => {
        const fnName = tc.function.name;
        const label = TOOL_LABEL[fnName] || fnName;
        onStatus?.(`正在执行：${label}…`);
        onTool?.(label);
        let fnArgs = {};
        try { fnArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch {}
        const result = await runToolWithTimeout(
          executeClientTool(fnName, fnArgs, actions, toolsUsed, { api, cxState, contextPayload }),
          25000
        );
        return {
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(result)
        };
      })
    );
    conv.push(...results);
  }

  return { text: totalText, actions, toolsUsed };
}
