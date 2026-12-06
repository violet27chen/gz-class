// AI Provider Presets (2026 Latest Official Endpoints & Models), Local Config Storage,
// and Direct OpenAI-Compatible Streaming Client for zero-proxy domestic low-latency replies.
import { lessonsForView, weekday } from "../clock.mjs";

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

function fmtLessonLine(l, statusTag = "") {
  return `${statusTag ? statusTag + " " : ""}${l.Day || ""}${l.Period || ""} ${l.Name || ""}${l.Room ? "@" + l.Room : ""}${l.Floor ? "(" + l.Floor + ")" : ""}${l.Teacher ? " 教师:" + l.Teacher : ""}${l.Starts ? ` ${l.Starts}-${l.Ends || ""}` : ""}${l.IsExam ? " [考试]" : ""}${l.Note ? " 备注:" + l.Note : ""}`;
}

function periodOrder(p) {
  const m = String(p || "").match(/\d+/);
  return m ? Number(m[0]) : 99;
}

function timeStatusTag(l, timeStr) {
  if (!timeStr || !l.Starts || !l.Ends) return "";
  if (timeStr >= l.Ends) return "[已结束]";
  if (timeStr >= l.Starts) return "[正在上课]";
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

  const lines = [
    "你是「广职课表」的 AI 课表助手（广西职业技术大学），请用简洁、自然、准确的中文回答学生问题。需要导航、添加日程/考试、保存课程备注、查南宁校园天气、打开双人对比或读取好友共享链接时，请直接调用对应工具。",
    `当前真实北京时间：${dateStr} ${dayLabel} ${timeStr}${week > 0 ? `（当前为本学期第 ${week} 周）` : ""}。涉及今天、明天或本周课表时，必须严格以下方程序已精确过滤好的「今天 / 明天 / 本周真实课表」为准，绝不自行凭原始全学期列表重复拼接或臆测时间冲突。`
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
      const thisWeek = lessonsForView(lessons, "current", week)
        .slice()
        .sort((a, b) => (weekday(a.Day) - weekday(b.Day)) || (periodOrder(a.Period) - periodOrder(b.Period)));
      const todayList = dayIdx >= 0 ? thisWeek.filter((l) => weekday(l.Day) === dayIdx) : [];
      const tmrIdx = dayIdx >= 0 ? (dayIdx + 1) % 7 : -1;
      const tmrWeek = dayIdx === 6 ? week + 1 : week;
      const tmrPool = tmrWeek === week ? thisWeek : lessonsForView(lessons, "current", tmrWeek);
      const tmrList = tmrIdx >= 0
        ? tmrPool.filter((l) => weekday(l.Day) === tmrIdx).sort((a, b) => periodOrder(a.Period) - periodOrder(b.Period))
        : [];

      lines.push(
        `【今天真实课表（${dayLabel}，第 ${week} 周，共 ${todayList.length} 节，程序已精确过滤单双周与周次）】\n` +
        (todayList.length ? todayList.map((l) => fmtLessonLine(l, timeStatusTag(l, timeStr))).join("\n") : "今天无课。")
      );
      if (tmrIdx >= 0) {
        lines.push(
          `【明天真实课表（${DAY_NAMES[tmrIdx]}，第 ${tmrWeek} 周，共 ${tmrList.length} 节）】\n` +
          (tmrList.length ? tmrList.map((l) => fmtLessonLine(l)).join("\n") : "明天无课。")
        );
      }
      lines.push(
        `【本周全部真实课表（第 ${week} 周，共 ${thisWeek.length} 节）】\n` +
        (thisWeek.length ? thisWeek.map((l) => fmtLessonLine(l)).join("\n") : "本周无课。")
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
          name: { type: "string", description: "课程或考试名称" },
          day: { type: "string", description: "星期，如 周一、周二…周日" },
          period: { type: "string", description: "节次，如 1-2节、3-4节、6-7节、8-9节、10-11节" },
          room: { type: "string", description: "教室或地点" },
          teacher: { type: "string", description: "教师或备注人（可选）" },
          weeks: { type: "string", description: "周次范围，如 第15周 或 1-16周" },
          isExam: { type: "boolean", description: "是否为考试" },
          note: { type: "string", description: "备注（可选）" }
        },
        required: ["name", "day", "period"]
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
  }
];

const WMO_TEXT = {
  0: "晴", 1: "大部晴朗", 2: "多云", 3: "阴", 45: "雾", 48: "雾凇",
  51: "小毛毛雨", 53: "毛毛雨", 55: "浓毛毛雨", 61: "小雨", 63: "中雨", 65: "大雨",
  80: "阵雨", 81: "中阵雨", 82: "大阵雨", 95: "雷阵雨", 96: "雷阵雨伴冰雹"
};

const TOOL_LABEL = {
  open_campus_navigation: "校园导航",
  add_custom_lesson: "添加日程",
  save_course_note: "保存备注",
  get_campus_weather: "校园天气",
  open_compare_dialog: "双人对比",
  fetch_shared_schedule: "共享课表"
};

async function runClientTool(name, args, actions, toolsUsed) {
  const label = TOOL_LABEL[name] || name;
  if (!toolsUsed.includes(label)) toolsUsed.push(label);

  if (name === "open_campus_navigation") {
    const room = String(args?.room || "").trim();
    if (!room) return { ok: false, error: "缺少目标教室或地点" };
    actions.push({ type: "navigate", room, label: `导航前往 ${room}` });
    return { ok: true, room, message: `已生成前往「${room}」的校园导航卡片。` };
  }

  if (name === "add_custom_lesson") {
    const item = {
      Name: String(args?.name || "").trim() || "自定义日程",
      Day: String(args?.day || "周一").trim(),
      Period: String(args?.period || "1-2节").trim(),
      Room: String(args?.room || "").trim(),
      Teacher: String(args?.teacher || "").trim(),
      Weeks: String(args?.weeks || "").trim(),
      IsExam: Boolean(args?.isExam),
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

export async function streamDirectOpenAi({ cfg, messages, contextPayload, signal, onDelta, onStatus, onTool }) {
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
      max_tokens: 1500,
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

  for (let round = 0; round < 4; round++) {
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
    const toolMap = new Map();
    const ct = (res.headers.get("content-type") || "").toLowerCase();

    if (!ct.includes("text/event-stream") || !res.body) {
      const data = await res.json().catch(() => null);
      const msg = data?.choices?.[0]?.message;
      roundContent = String(msg?.content || "");
      if (roundContent) {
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

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const raw = trimmed.slice(5).trim();
        if (!raw || raw === "[DONE]") return;
        let obj;
        try { obj = JSON.parse(raw); } catch { return; }
        const delta = obj?.choices?.[0]?.delta;
        if (!delta) return;
        if (typeof delta.content === "string" && delta.content) {
          roundContent += delta.content;
          totalText += delta.content;
          onDelta?.(delta.content);
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number.isInteger(tc.index) ? tc.index : toolMap.size;
            const cur = toolMap.get(idx) || { id: "", type: "function", function: { name: "", arguments: "" } };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.function.name += tc.function.name;
            if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
            toolMap.set(idx, cur);
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n")) !== -1) {
          handleLine(buf.slice(0, idx));
          buf = buf.slice(idx + 1);
        }
      }
      if (buf.trim()) handleLine(buf);
    }

    const toolCalls = Array.from(toolMap.values()).filter((tc) => tc?.function?.name);
    if (!toolCalls.length) {
      return { text: totalText, actions, toolsUsed };
    }

    conv.push({ role: "assistant", content: roundContent || "", tool_calls: toolCalls });

    const results = await Promise.all(
      toolCalls.slice(0, 6).map(async (tc, idx) => {
        const fnName = tc.function.name;
        const label = TOOL_LABEL[fnName] || fnName;
        onStatus?.(`正在执行：${label}…`);
        onTool?.(label);
        let fnArgs = {};
        try { fnArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch {}
        const result = await runClientTool(fnName, fnArgs, actions, toolsUsed);
        return {
          role: "tool",
          tool_call_id: tc.id || `call_${round}_${idx}`,
          content: JSON.stringify(result)
        };
      })
    );
    conv.push(...results);
  }

  return { text: totalText, actions, toolsUsed };
}
