// 纯 Canvas 2D 高清课表长图 / 手机锁屏壁纸生成器（同步当前 22 套主题配色、意境装饰、液态玻璃与图片/视频壁纸）
import { THEME_PALETTES, days } from "./platform.mjs";
import { isIdbMediaRef, loadMediaEntry } from "./mediaStore.mjs";

// 与 ui/styles/schedule.css .p-0 ~ .p-13 严格一一对应的亮/暗色课程色板
const CARD_TONES_LIGHT = [
  { bar: "#007AFF", bg: "rgba(0, 122, 255, 0.11)", ink: "#004999" },
  { bar: "#FF2D55", bg: "rgba(255, 45, 85, 0.10)", ink: "#9E1432" },
  { bar: "#FF9500", bg: "rgba(255, 149, 0, 0.12)", ink: "#9A5500" },
  { bar: "#AF52DE", bg: "rgba(175, 82, 222, 0.11)", ink: "#6A2491" },
  { bar: "#30B0C7", bg: "rgba(48, 176, 199, 0.12)", ink: "#116475" },
  { bar: "#5856D6", bg: "rgba(88, 86, 214, 0.11)", ink: "#343299" },
  { bar: "#34C759", bg: "rgba(52, 199, 89, 0.12)", ink: "#166B2C" },
  { bar: "#FF3B30", bg: "rgba(255, 59, 48, 0.10)", ink: "#9E1E17" },
  { bar: "#32ADE6", bg: "rgba(50, 173, 230, 0.12)", ink: "#0F5E87" },
  { bar: "#A2845E", bg: "rgba(162, 132, 94, 0.13)", ink: "#5E482C" },
  { bar: "#00C7BE", bg: "rgba(0, 199, 190, 0.12)", ink: "#006E69" },
  { bar: "#D97706", bg: "rgba(217, 119, 6, 0.11)", ink: "#854602" },
  { bar: "#E11D48", bg: "rgba(225, 29, 72, 0.10)", ink: "#8C0F2C" },
  { bar: "#636366", bg: "rgba(99, 99, 102, 0.11)", ink: "#3A3A3C" }
];

const CARD_TONES_DARK = [
  { bar: "#0A84FF", bg: "rgba(10, 132, 255, 0.22)", ink: "#8EC5FF" },
  { bar: "#FF375F", bg: "rgba(255, 55, 95, 0.22)", ink: "#FF9EB2" },
  { bar: "#FF9F0A", bg: "rgba(255, 159, 10, 0.22)", ink: "#FFD082" },
  { bar: "#BF5AF2", bg: "rgba(191, 90, 242, 0.22)", ink: "#E0B2FF" },
  { bar: "#40CBE0", bg: "rgba(64, 203, 224, 0.22)", ink: "#9DE8F5" },
  { bar: "#5E5CE6", bg: "rgba(94, 92, 230, 0.24)", ink: "#B3B2FF" },
  { bar: "#30D158", bg: "rgba(48, 209, 88, 0.20)", ink: "#8CEFA3" },
  { bar: "#FF453A", bg: "rgba(255, 69, 58, 0.22)", ink: "#FFA59E" },
  { bar: "#64D2FF", bg: "rgba(100, 210, 255, 0.20)", ink: "#ACE6FF" },
  { bar: "#AC8E68", bg: "rgba(172, 142, 104, 0.24)", ink: "#E0CBB0" },
  { bar: "#63E6E2", bg: "rgba(99, 230, 226, 0.20)", ink: "#AEF5F2" },
  { bar: "#F59E0B", bg: "rgba(245, 158, 11, 0.22)", ink: "#FCD38D" },
  { bar: "#FB7185", bg: "rgba(251, 113, 133, 0.22)", ink: "#FECDD3" },
  { bar: "#8E8E93", bg: "rgba(142, 142, 147, 0.22)", ink: "#D1D1D6" }
];

function drawRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function wrapLines(ctx, text, maxW, maxLines) {
  const s = String(text || "").trim();
  if (!s) return [];
  const lines = [];
  let cur = "";
  for (const ch of s) {
    const test = cur + ch;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) break;
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxW - 8 && last.length > 2) {
      lines[maxLines - 1] = last.slice(0, -1) + "…";
    }
  }
  return lines;
}

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadMediaDrawable(src) {
  if (!src) return null;
  if (!isIdbMediaRef(src)) return loadImg(src);
  const entry = await loadMediaEntry(src);
  if (!entry?.url) return null;
  if (!entry.isVideo) return loadImg(entry.url);
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 2500);
    v.onloadeddata = () => {
      clearTimeout(timer);
      finish({ width: v.videoWidth || 1280, height: v.videoHeight || 720, _el: v });
    };
    v.onerror = () => { clearTimeout(timer); finish(null); };
    v.src = entry.url;
    v.load();
  });
}

function drawCoverMedia(ctx, media, x, y, w, h) {
  if (!media || !media.width || !media.height) return;
  const el = media._el || media;
  const ir = media.width / media.height;
  const br = w / h;
  let sx = 0, sy = 0, sw = media.width, sh = media.height;
  if (ir > br) {
    sw = media.height * br;
    sx = (media.width - sw) / 2;
  } else {
    sh = media.width / br;
    sy = (media.height - sh) / 2;
  }
  ctx.drawImage(el, sx, sy, sw, sh, x, y, w, h);
}

function drawThemeAtmosphere(ctx, W, H, paletteId, swatch1, swatch2, isDark, isLiquidGlass) {
  // 1. 主题主辅双色柔光氛围（无论是否开启液态玻璃，让每套主题都有辨识度）
  const glowAlpha = isLiquidGlass ? (isDark ? 0.34 : 0.24) : (isDark ? 0.24 : 0.14);
  const g1 = ctx.createRadialGradient(W * 0.14, H * 0.12, 20, W * 0.14, H * 0.12, Math.max(W, H) * 0.56);
  g1.addColorStop(0, swatch1);
  g1.addColorStop(1, "transparent");
  ctx.save();
  ctx.globalAlpha = glowAlpha;
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W * 0.88, H * 0.84, 20, W * 0.88, H * 0.84, Math.max(W, H) * 0.54);
  g2.addColorStop(0, swatch2 || swatch1);
  g2.addColorStop(1, "transparent");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // 2. 特色主题意境装饰元素
  ctx.globalAlpha = isDark ? 0.24 : 0.18;
  if (paletteId === "starry" || paletteId === "aurora") {
    // 弯月 + 星芒
    ctx.fillStyle = swatch2 || "#FACC15";
    ctx.beginPath();
    ctx.arc(W - 118, 96, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(W - 102, 86, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = swatch2 || "#FACC15";
    const stars = [[0.18, 0.08, 4], [0.36, 0.05, 3], [0.68, 0.09, 5], [0.82, 0.16, 3], [0.12, 0.94, 4], [0.91, 0.92, 5]];
    for (const [rx, ry, r] of stars) {
      ctx.beginPath();
      ctx.arc(W * rx, H * ry, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (paletteId === "cyber" || paletteId === "matrix" || paletteId === "pixel") {
    // 机能网格装饰线
    ctx.strokeStyle = swatch1;
    ctx.lineWidth = 1;
    ctx.globalAlpha = isDark ? 0.14 : 0.09;
    const step = 48;
    for (let x = 0; x < W; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  } else if (paletteId === "sakura" || paletteId === "strawberry" || paletteId === "maple" || paletteId === "peach") {
    // 飘落花瓣 / 枫叶剪影
    ctx.fillStyle = swatch1;
    const petals = [[0.76, 0.07, 16, 0.4], [0.85, 0.13, 12, -0.5], [0.14, 0.93, 14, 0.8], [0.92, 0.88, 18, -0.3]];
    for (const [rx, ry, s, rot] of petals) {
      ctx.save();
      ctx.translate(W * rx, H * ry);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, s, s * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (paletteId === "ocean" || paletteId === "sky" || paletteId === "snow") {
    // 柔光气泡 / 雪花圆点
    ctx.strokeStyle = swatch2 || swatch1;
    ctx.lineWidth = 2;
    const bubbles = [[0.84, 0.09, 26], [0.90, 0.15, 14], [0.09, 0.91, 22], [0.15, 0.86, 11]];
    for (const [rx, ry, r] of bubbles) {
      ctx.beginPath(); ctx.arc(W * rx, H * ry, r, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.restore();
}

export async function renderTimetablePoster({
  mode = "sheet", // "sheet" (横向高清周表) | "lockscreen" (9:19.5 手机锁屏壁纸)
  title = "广职课表",
  subtitle = "",
  visibleDayIndices = [0, 1, 2, 3, 4, 5, 6],
  dates = [],
  rows = [],
  columns = [],
  breaks = [],
  nowDate = "",
  colorFor,
  displayNameFor,
  cardBgFor,
  roomInfoFor,
  wallpaper = null,
  layout = null,
  cardStyle = "stripe"
}) {
  const isLock = mode === "lockscreen";
  const isA4 = mode === "a4";
  const W = isLock ? 1080 : isA4 ? 1754 : 1600;
  const H = isLock ? 2160 : isA4 ? 1240 : 1040;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const cs = getComputedStyle(document.documentElement);
  const ds = document.documentElement.dataset;
  const isDark = isA4 ? false : ds.theme === "dark";
  const bg = isA4 ? "#FFFFFF" : (cs.getPropertyValue("--canvas") || "#FFFFFF").trim();
  const sidebar = isA4 ? "#F6F8FA" : (cs.getPropertyValue("--sidebar") || "#F5F5F7").trim();
  const accent = (cs.getPropertyValue("--accent") || "#007AFF").trim();
  const label = isA4 ? "#111827" : (cs.getPropertyValue("--label") || "#1D1D1F").trim();
  const label2 = isA4 ? "#4B5563" : (cs.getPropertyValue("--label-2") || "#6E6E73").trim();
  const hairline = isA4 ? "rgba(17,24,39,0.18)" : (cs.getPropertyValue("--hairline") || "rgba(60,60,67,0.14)").trim();
  const paletteId = ds.palette || "apple";
  const effectiveCardStyle = layout?.cardStyle || cardStyle || ds.cardStyle || "stripe";
  const isLiquidGlass = Boolean(layout?.liquidGlass ?? (ds.liquidGlass === "1"));
  const textAlignMode = (layout?.textAlign || ds.textAlign) === "center" ? "center" : "left";
  const gridLineStyle = layout?.gridLines || ds.gridLines || "solid";
  const radiusMode = layout?.radius || ds.radius || "normal";
  const fontScaleKey = layout?.fontScale || ds.fontScale || "md";
  const fontScale = fontScaleKey === "sm" ? 0.9 : fontScaleKey === "lg" ? 1.12 : 1;
  const showTeacher = Boolean(layout?.showTeacher ?? (ds.showTeacher === "1"));
  const showTime = layout?.showTime !== undefined ? layout.showTime !== false : ds.showTime !== "0";
  const hideBreaks = Boolean(layout?.hideBreaks);
  const cardR = radiusMode === "sharp" ? 4 : radiusMode === "pill" ? (isLock ? 20 : 16) : (isLock ? 14 : 11);
  const palObj = THEME_PALETTES.find((p) => p.id === paletteId) || THEME_PALETTES[THEME_PALETTES.length - 1];
  const toneSet = isDark ? CARD_TONES_DARK : CARD_TONES_LIGHT;

  // 1. 背景底色 + 主题氛围光影/装饰 + 自定义图片/视频壁纸（A4 打印模式保持纯白省墨）
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  if (!isA4) {
    drawThemeAtmosphere(ctx, W, H, paletteId, palObj?.swatch || accent, palObj?.swatch2 || accent, isDark, isLiquidGlass);
  }

  if (!isA4 && wallpaper?.image) {
    const wpMedia = await loadMediaDrawable(wallpaper.image);
    if (wpMedia) {
      ctx.save();
      if (wallpaper.blur > 0) ctx.filter = `blur(${Math.round(wallpaper.blur * 1.4)}px)`;
      drawCoverMedia(ctx, wpMedia, -24, -24, W + 48, H + 48);
      ctx.restore();
      const dimVal = wallpaper.dim !== undefined ? Number(wallpaper.dim) : 20;
      const dimAlpha = Math.max(0, Math.min(0.85, dimVal / 100));
      if (dimAlpha > 0) {
        ctx.fillStyle = isDark ? `rgba(0,0,0,${dimAlpha})` : `rgba(255,255,255,${dimAlpha})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
  }

  // 2. 顶部留白（锁屏模式顶部预留锁屏时钟区域）
  const padX = isLock ? 42 : 52;
  const topY = isLock ? 430 : 48;
  const headerH = isLock ? 96 : 84;
  const footerH = 44;

  // 标题栏
  ctx.fillStyle = label;
  ctx.font = `700 ${isLock ? 40 : 34}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(title, padX, topY + 26);

  if (subtitle) {
    ctx.fillStyle = label2;
    ctx.font = `500 ${isLock ? 22 : 19}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
    ctx.fillText(subtitle, padX, topY + (isLock ? 66 : 60));
  }

  // 右上角徽标
  ctx.save();
  ctx.fillStyle = accent;
  ctx.font = `600 ${isLock ? 20 : 18}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
  const badgeText = "广西职业技术大学";
  const bw = ctx.measureText(badgeText).width + 28;
  drawRoundRect(ctx, W - padX - bw, topY + 10, bw, 38, 19);
  ctx.globalAlpha = 0.14;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillText(badgeText, W - padX - bw + 14, topY + 29);
  ctx.restore();

  // 3. 课表主体卡片容器
  const gridX = padX;
  const gridY = topY + headerH + 10;
  const gridW = W - padX * 2;
  const gridH = H - gridY - footerH - 22;

  ctx.save();
  drawRoundRect(ctx, gridX, gridY, gridW, gridH, 22);
  ctx.fillStyle = (wallpaper?.image || isLiquidGlass)
    ? (isDark ? "rgba(18,22,34,0.64)" : "rgba(255,255,255,0.68)")
    : sidebar;
  ctx.fill();
  ctx.strokeStyle = isLiquidGlass
    ? (isDark ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.82)")
    : hairline;
  ctx.lineWidth = isLiquidGlass ? 2.5 : 2;
  ctx.stroke();
  ctx.clip();

  const dayList = visibleDayIndices.length ? visibleDayIndices : [0, 1, 2, 3, 4, 5, 6];
  const periodW = isLock ? 76 : 104;
  const headRowH = isLock ? 78 : 66;
  const totalSlots = Math.max(1, rows.reduce((s, r) => s + (r.span || 1), 0));
  const slotH = (gridH - headRowH) / totalSlots;
  const colW = (gridW - periodW) / dayList.length;

  // 表头
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.02)";
  ctx.fillRect(gridX, gridY, gridW, headRowH);
  ctx.strokeStyle = hairline;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(gridX, gridY + headRowH);
  ctx.lineTo(gridX + gridW, gridY + headRowH);
  ctx.stroke();

  ctx.fillStyle = label2;
  ctx.font = `600 ${isLock ? 20 : 18}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText("节次", gridX + periodW / 2, gridY + headRowH / 2);

  dayList.forEach((d, idx) => {
    const cx = gridX + periodW + idx * colW + colW / 2;
    const isTodayCol = Boolean(nowDate && dates[d]?.iso === nowDate);
    if (isTodayCol) {
      ctx.save();
      ctx.fillStyle = accent;
      ctx.globalAlpha = isDark ? 0.14 : 0.08;
      ctx.fillRect(gridX + periodW + idx * colW, gridY, colW, headRowH);
      ctx.restore();
    }
    ctx.fillStyle = isTodayCol ? accent : label;
    ctx.font = `700 ${isLock ? 22 : 20}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
    ctx.fillText(days[d] || "", cx, gridY + headRowH * 0.38);
    if (dates[d]?.short) {
      ctx.fillStyle = isTodayCol ? accent : label2;
      ctx.font = `500 ${isLock ? 16 : 15}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
      ctx.fillText(dates[d].short, cx, gridY + headRowH * 0.72);
    }
    if (gridLineStyle !== "none") {
      ctx.save();
      if (gridLineStyle === "dashed") ctx.setLineDash([6, 6]);
      ctx.strokeStyle = hairline;
      ctx.beginPath();
      ctx.moveTo(gridX + periodW + idx * colW, gridY);
      ctx.lineTo(gridX + periodW + idx * colW, gridY + gridH);
      ctx.stroke();
      ctx.restore();
    }
  });

  // 预加载课程卡片背景图（单课独立背景或全局卡片背景）
  const cardBgSources = new Set();
  for (const d of dayList) {
    for (const g of (columns[d] || [])) {
      for (const b of (g.blocks || [])) {
        const src = cardBgFor ? cardBgFor(b.lesson) : (wallpaper?.cardBgImage || "");
        if (src) cardBgSources.add(src);
      }
    }
  }
  const cardBgMap = new Map();
  if (cardBgSources.size) {
    await Promise.all([...cardBgSources].map(async (src) => {
      const media = await loadMediaDrawable(src);
      if (media) cardBgMap.set(src, media);
    }));
  }

  // 建立 gridRow -> slotIndex 映射（如有午休/休息带且未隐藏，保留轻量分隔线提示）
  const breakAfterRow = new Map();
  if (!hideBreaks && Array.isArray(breaks)) {
    for (const br of breaks) {
      if (br && typeof br.gridRow === "number") {
        breakAfterRow.set(br.gridRow - 1, br.shortLabel || br.label || (br.kind === "lunch" ? "中午休息" : "下午休息"));
      }
    }
  }

  const rowToSlot = new Map();
  let curSlot = 0;
  for (const sec of rows) {
    const startY = gridY + headRowH + curSlot * slotH;
    const h = sec.span * slotH;
    for (let k = 0; k < sec.span; k++) rowToSlot.set(sec.gridRow + k, curSlot + k);
    ctx.fillStyle = label2;
    ctx.font = `600 ${Math.round((isLock ? 18 : 17) * fontScale)}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(sec.start === sec.end ? `${sec.start}节` : `${sec.start}-${sec.end}`, gridX + periodW / 2, startY + h * (showTime && sec.startTime ? 0.38 : 0.5));
    if (showTime && sec.startTime) {
      ctx.fillStyle = label2;
      ctx.globalAlpha = 0.75;
      ctx.font = `400 ${Math.round((isLock ? 14 : 13) * fontScale)}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
      ctx.fillText(sec.startTime, gridX + periodW / 2, startY + h * 0.68);
      ctx.globalAlpha = 1;
    }
    if (gridLineStyle !== "none") {
      ctx.save();
      if (gridLineStyle === "dashed") ctx.setLineDash([6, 6]);
      ctx.strokeStyle = hairline;
      ctx.beginPath();
      ctx.moveTo(gridX, startY + h);
      ctx.lineTo(gridX + gridW, startY + h);
      ctx.stroke();
      ctx.restore();
    }
    const brLabel = breakAfterRow.get(sec.gridRow + sec.span - 1);
    if (brLabel) {
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.28;
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(gridX, startY + h);
      ctx.lineTo(gridX + gridW, startY + h);
      ctx.stroke();
      ctx.restore();
    }
    curSlot += sec.span;
  }

  // 绘制课程卡片
  const isFilled = effectiveCardStyle === "filled" || effectiveCardStyle === "gradient";
  const cardAlpha = Math.max(0.4, Math.min(1, Number(wallpaper?.cardOpacity ?? 92) / 100));
  const cardBgDim = Math.max(0.1, Math.min(0.85, Number(wallpaper?.cardBgDim ?? 45) / 100));

  dayList.forEach((d, colIdx) => {
    const groups = columns[d] || [];
    for (const g of groups) {
      const baseSlot = rowToSlot.get(g.gridRow);
      if (baseSlot === undefined) continue;
      for (const b of g.blocks) {
        const laneW = colW / Math.max(1, g.lanes || 1);
        const bx = gridX + periodW + colIdx * colW + b.lane * laneW + 5;
        const by = gridY + headRowH + (baseSlot + b.relRowStart - 1) * slotH + 5;
        const bw = laneW - 10;
        const bh = b.relRowSpan * slotH - 10;
        const cIdx = colorFor ? colorFor(b.lesson) : 0;
        const tone = toneSet[Math.abs(cIdx) % toneSet.length] || { bar: accent, bg: "rgba(0,122,255,0.12)", ink: label };
        const swatch = tone.bar;
        const name = displayNameFor ? displayNameFor(b.lesson) : (b.lesson.Name || "");
        const room = b.lesson.Room || "";
        const floorBadge = roomInfoFor ? (roomInfoFor(b.lesson)?.badge || "") : "";
        const teacher = b.lesson.Teacher || "";
        const isExam = Boolean(b.lesson.IsExam);
        const bgSrc = cardBgFor ? cardBgFor(b.lesson) : (wallpaper?.cardBgImage || "");
        const bgMedia = bgSrc ? cardBgMap.get(bgSrc) : null;
        const hasCardBg = Boolean(bgMedia);
        const useWhiteInk = isFilled || hasCardBg;

        ctx.save();
        drawRoundRect(ctx, bx, by, bw, bh, cardR);
        if (hasCardBg) {
          ctx.clip();
          ctx.globalAlpha = cardAlpha;
          drawCoverMedia(ctx, bgMedia, bx, by, bw, bh);
          ctx.globalAlpha = 1;
          ctx.fillStyle = `rgba(0,0,0,${cardBgDim})`;
          ctx.fillRect(bx, by, bw, bh);
          if (effectiveCardStyle === "topband") {
            ctx.fillStyle = swatch;
            ctx.fillRect(bx, by, bw, 5);
          } else if (effectiveCardStyle === "stripe") {
            ctx.fillStyle = swatch;
            ctx.fillRect(bx, by, 5, bh);
          } else if (effectiveCardStyle === "outline") {
            ctx.strokeStyle = swatch;
            ctx.lineWidth = 2.5;
            drawRoundRect(ctx, bx + 1, by + 1, bw - 2, bh - 2, Math.max(2, cardR - 1));
            ctx.stroke();
          }
        } else {
          ctx.globalAlpha = cardAlpha;
          if (effectiveCardStyle === "gradient") {
            const cg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
            cg.addColorStop(0, swatch);
            cg.addColorStop(1, accent);
            ctx.fillStyle = cg;
            ctx.fill();
          } else if (isFilled) {
            ctx.fillStyle = swatch;
            ctx.fill();
          } else if (effectiveCardStyle === "outline") {
            ctx.fillStyle = isDark ? "rgba(24,24,28,0.85)" : "rgba(255,255,255,0.92)";
            ctx.fill();
            ctx.strokeStyle = swatch;
            ctx.lineWidth = 2.5;
            ctx.stroke();
          } else {
            ctx.fillStyle = tone.bg;
            ctx.fill();
            if (isLiquidGlass || effectiveCardStyle === "glass") {
              ctx.globalAlpha = isDark ? 0.28 : 0.68;
              ctx.strokeStyle = isDark ? "rgba(255,255,255,0.26)" : "rgba(255,255,255,0.88)";
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
            ctx.globalAlpha = cardAlpha;
            ctx.fillStyle = swatch;
            ctx.clip();
            if (effectiveCardStyle === "topband") {
              ctx.fillRect(bx, by, bw, 6);
            } else if (effectiveCardStyle !== "glass") {
              ctx.fillRect(bx, by, 5, bh);
            }
          }
        }
        ctx.restore();

        // 课程文字
        ctx.save();
        drawRoundRect(ctx, bx + 4, by + 4, bw - 8, bh - 8, Math.max(4, cardR - 3));
        ctx.clip();
        ctx.textAlign = textAlignMode;
        ctx.textBaseline = "top";
        if (hasCardBg) {
          ctx.shadowColor = "rgba(0,0,0,0.45)";
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
        }
        const textX = textAlignMode === "center" ? bx + bw / 2 : bx + 12;
        const baseTitle = isLock ? (dayList.length <= 5 ? 21 : 17) : (dayList.length <= 5 ? 19 : 16);
        const titleSize = Math.round(baseTitle * fontScale);
        const displayTitle = isExam ? `[考试] ${name}` : name;
        ctx.font = `700 ${titleSize}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
        ctx.fillStyle = useWhiteInk ? "#FFFFFF" : tone.ink;
        const maxTitleLines = showTeacher && teacher ? (bh > 135 ? 2 : 1) : (bh > 120 ? 3 : 2);
        const tLines = wrapLines(ctx, displayTitle, bw - 22, maxTitleLines);
        let curY = by + 11;
        tLines.forEach((ln) => {
          ctx.fillText(ln, textX, curY);
          curY += titleSize + 5;
        });

        const metaSize = Math.max(11, Math.round((baseTitle - 4) * fontScale));
        if (showTeacher && teacher && curY + metaSize < by + bh - metaSize - 10) {
          ctx.font = `500 ${metaSize}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
          ctx.fillStyle = useWhiteInk ? "rgba(255,255,255,0.85)" : label2;
          const teaLines = wrapLines(ctx, teacher, bw - 22, 1);
          if (teaLines[0]) ctx.fillText(teaLines[0], textX, curY + 2);
        }

        const roomLabel = room ? (floorBadge && bw > 140 ? `${room} · ${floorBadge}` : room) : "";
        if (roomLabel) {
          ctx.font = `500 ${metaSize}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
          ctx.fillStyle = useWhiteInk ? "rgba(255,255,255,0.9)" : label2;
          const rLines = wrapLines(ctx, roomLabel, bw - 22, 1);
          if (rLines[0]) ctx.fillText(rLines[0], textX, by + bh - metaSize - 11);
        }
        ctx.restore();
      }
    }
  });
  ctx.restore();

  // 底部水印
  ctx.fillStyle = label2;
  ctx.globalAlpha = 0.72;
  ctx.font = `500 ${isLock ? 18 : 15}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText("由 广职课表 生成 · 广西职业技术大学", W / 2, H - 24);
  ctx.globalAlpha = 1;

  return canvas.toDataURL("image/png");
}
