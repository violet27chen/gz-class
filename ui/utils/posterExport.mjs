// 纯 Canvas 2D 高清课表长图 / 手机锁屏壁纸生成器（同步当前 22 套主题配色、意境装饰、液态玻璃与图片/视频壁纸）
import { THEME_PALETTES, days } from "./platform.mjs";
import { isIdbMediaRef, loadMediaEntry } from "./mediaStore.mjs";

const PALETTE_SWATCHES = [
  "#007AFF", "#FF2D55", "#FF9500", "#AF52DE", "#30B0C7", "#5856D6", "#34C759",
  "#FF3B30", "#32ADE6", "#A2845E", "#00C7BE", "#D97706", "#E11D48", "#636366"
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
  colorFor,
  displayNameFor,
  wallpaper = null,
  cardStyle = "stripe"
}) {
  const isLock = mode === "lockscreen";
  const W = isLock ? 1080 : 1600;
  const H = isLock ? 2160 : 1040;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const cs = getComputedStyle(document.documentElement);
  const ds = document.documentElement.dataset;
  const bg = (cs.getPropertyValue("--canvas") || "#FFFFFF").trim();
  const sidebar = (cs.getPropertyValue("--sidebar") || "#F5F5F7").trim();
  const accent = (cs.getPropertyValue("--accent") || "#007AFF").trim();
  const label = (cs.getPropertyValue("--label") || "#1D1D1F").trim();
  const label2 = (cs.getPropertyValue("--label-2") || "#6E6E73").trim();
  const hairline = (cs.getPropertyValue("--hairline") || "rgba(60,60,67,0.14)").trim();
  const isDark = ds.theme === "dark";
  const paletteId = ds.palette || "apple";
  const isLiquidGlass = ds.liquidGlass === "1";
  const textAlignMode = ds.textAlign === "center" ? "center" : "left";
  const gridLineStyle = ds.gridLines || "solid";
  const radiusMode = ds.radius || "normal";
  const cardR = radiusMode === "sharp" ? 4 : radiusMode === "pill" ? (isLock ? 20 : 16) : (isLock ? 14 : 11);
  const palObj = THEME_PALETTES.find((p) => p.id === paletteId) || THEME_PALETTES[THEME_PALETTES.length - 1];

  // 1. 背景底色 + 主题氛围光影/装饰 + 自定义图片/视频壁纸
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawThemeAtmosphere(ctx, W, H, paletteId, palObj?.swatch || accent, palObj?.swatch2 || accent, isDark, isLiquidGlass);

  if (wallpaper?.image) {
    const wpMedia = await loadMediaDrawable(wallpaper.image);
    if (wpMedia) {
      ctx.save();
      if (wallpaper.blur > 0) ctx.filter = `blur(${Math.round(wallpaper.blur * 1.4)}px)`;
      drawCoverMedia(ctx, wpMedia, -24, -24, W + 48, H + 48);
      ctx.restore();
      const dimAlpha = Math.max(0.08, Math.min(0.78, Number(wallpaper.dim || 20) / 100));
      ctx.fillStyle = isDark ? `rgba(0,0,0,${dimAlpha})` : `rgba(255,255,255,${dimAlpha})`;
      ctx.fillRect(0, 0, W, H);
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
    ctx.fillStyle = label;
    ctx.font = `700 ${isLock ? 22 : 20}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
    ctx.fillText(days[d] || "", cx, gridY + headRowH * 0.38);
    if (dates[d]?.short) {
      ctx.fillStyle = label2;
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

  // 建立 gridRow -> slotIndex 映射
  const rowToSlot = new Map();
  let curSlot = 0;
  for (const sec of rows) {
    const startY = gridY + headRowH + curSlot * slotH;
    const h = sec.span * slotH;
    for (let k = 0; k < sec.span; k++) rowToSlot.set(sec.gridRow + k, curSlot + k);
    ctx.fillStyle = label2;
    ctx.font = `600 ${isLock ? 18 : 17}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(sec.start === sec.end ? `${sec.start}节` : `${sec.start}-${sec.end}`, gridX + periodW / 2, startY + h * 0.38);
    if (sec.startTime) {
      ctx.fillStyle = label2;
      ctx.globalAlpha = 0.75;
      ctx.font = `400 ${isLock ? 14 : 13}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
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
    curSlot += sec.span;
  }

  // 绘制课程卡片
  const isFilled = cardStyle === "filled" || cardStyle === "gradient";
  const cardAlpha = Math.max(0.45, Math.min(1, Number(wallpaper?.cardOpacity ?? 92) / 100));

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
        const swatch = PALETTE_SWATCHES[cIdx % PALETTE_SWATCHES.length] || accent;
        const name = displayNameFor ? displayNameFor(b.lesson) : (b.lesson.Name || "");
        const room = b.lesson.Room || "";

        ctx.save();
        drawRoundRect(ctx, bx, by, bw, bh, cardR);
        ctx.globalAlpha = cardAlpha;
        if (cardStyle === "gradient") {
          const cg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
          cg.addColorStop(0, swatch);
          cg.addColorStop(1, accent);
          ctx.fillStyle = cg;
          ctx.fill();
        } else if (isFilled) {
          ctx.fillStyle = swatch;
          ctx.fill();
        } else if (cardStyle === "outline") {
          ctx.fillStyle = isDark ? "rgba(24,24,28,0.85)" : "rgba(255,255,255,0.92)";
          ctx.fill();
          ctx.strokeStyle = swatch;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else {
          ctx.fillStyle = swatch;
          ctx.globalAlpha = isDark ? 0.28 * cardAlpha : 0.15 * cardAlpha;
          ctx.fill();
          if (isLiquidGlass || cardStyle === "glass") {
            ctx.globalAlpha = isDark ? 0.28 : 0.65;
            ctx.strokeStyle = isDark ? "rgba(255,255,255,0.26)" : "rgba(255,255,255,0.85)";
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          ctx.globalAlpha = cardAlpha;
          ctx.fillStyle = swatch;
          if (cardStyle === "topband") {
            ctx.fillRect(bx, by, bw, 6);
          } else {
            ctx.fillRect(bx, by, 5, bh);
          }
        }
        ctx.restore();

        // 课程文字
        ctx.save();
        ctx.beginPath();
        drawRoundRect(ctx, bx + 4, by + 4, bw - 8, bh - 8, Math.max(4, cardR - 3));
        ctx.clip();
        ctx.textAlign = textAlignMode;
        ctx.textBaseline = "top";
        const textX = textAlignMode === "center" ? bx + bw / 2 : bx + 12;
        const titleSize = isLock ? (dayList.length <= 5 ? 21 : 17) : (dayList.length <= 5 ? 19 : 16);
        ctx.font = `700 ${titleSize}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
        ctx.fillStyle = isFilled ? "#FFFFFF" : (isDark ? "#F5F5F7" : label);
        const tLines = wrapLines(ctx, name, bw - 22, bh > 120 ? 3 : 2);
        tLines.forEach((ln, li) => {
          ctx.fillText(ln, textX, by + 11 + li * (titleSize + 5));
        });
        if (room) {
          const roomSize = Math.max(12, titleSize - 4);
          ctx.font = `500 ${roomSize}px "PingFang SC","Microsoft YaHei UI",sans-serif`;
          ctx.fillStyle = isFilled ? "rgba(255,255,255,0.88)" : label2;
          const rLines = wrapLines(ctx, room, bw - 22, 1);
          if (rLines[0]) ctx.fillText(rLines[0], textX, by + bh - roomSize - 11);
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
