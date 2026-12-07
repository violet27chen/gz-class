// 应用图标预设（6 套液态玻璃徽章）与自定义图片裁剪/Canvas PNG 渲染工具
export const APP_ICON_KEY = "gz_app_icon_v1";

export const APP_ICON_PRESETS = [
  {
    id: "default",
    name: "液态蓝",
    desc: "默认经典",
    c1: "#1A8CFF", c2: "#0066F5", c3: "#06B6D4",
    glow: "rgba(147,229,255,0.58)", dot: "#38BDF8", pill: "#E0F2FE"
  },
  {
    id: "obsidian",
    name: "暗夜黑金",
    desc: "奢雅曜石",
    c1: "#2A2A32", c2: "#121218", c3: "#423418",
    glow: "rgba(245,196,81,0.52)", dot: "#F5B942", pill: "#FEF3C7"
  },
  {
    id: "sakura",
    name: "樱花粉雾",
    desc: "温柔甜心",
    c1: "#FF7AA8", c2: "#F43F7E", c3: "#FDA4AF",
    glow: "rgba(255,228,236,0.62)", dot: "#FDE047", pill: "#FFF1F5"
  },
  {
    id: "matcha",
    name: "抹茶青翠",
    desc: "护眼森系",
    c1: "#34D399", c2: "#10B981", c3: "#059669",
    glow: "rgba(209,250,229,0.58)", dot: "#BEF264", pill: "#ECFDF5"
  },
  {
    id: "sunset",
    name: "落日橘海",
    desc: "暖秋晚霞",
    c1: "#FF8A4C", c2: "#EA580C", c3: "#E11D48",
    glow: "rgba(254,215,170,0.58)", dot: "#FDE047", pill: "#FFF7ED"
  },
  {
    id: "cyber",
    name: "赛博霓虹",
    desc: "电光机能",
    c1: "#6D28D9", c2: "#1E1B4B", c3: "#0891B2",
    glow: "rgba(56,189,248,0.60)", dot: "#22D3EE", pill: "#E0F2FE"
  }
];

export const DEFAULT_APP_ICON = {
  mode: "preset", // "preset" | "custom"
  presetId: "default",
  customImage: ""
};

export function readSavedAppIcon() {
  try {
    const raw = localStorage.getItem(APP_ICON_KEY);
    if (!raw) return { ...DEFAULT_APP_ICON };
    const o = JSON.parse(raw);
    if (!o || typeof o !== "object") return { ...DEFAULT_APP_ICON };
    const validPreset = APP_ICON_PRESETS.some((p) => p.id === o.presetId) ? o.presetId : "default";
    const customImage = typeof o.customImage === "string" && o.customImage.startsWith("data:image/") ? o.customImage : "";
    const mode = o.mode === "custom" && customImage ? "custom" : "preset";
    return { mode, presetId: validPreset, customImage };
  } catch {
    return { ...DEFAULT_APP_ICON };
  }
}

export function saveAppIconConfig(cfg) {
  try {
    localStorage.setItem(APP_ICON_KEY, JSON.stringify({
      mode: cfg?.mode === "custom" && cfg?.customImage ? "custom" : "preset",
      presetId: APP_ICON_PRESETS.some((p) => p.id === cfg?.presetId) ? cfg.presetId : "default",
      customImage: typeof cfg?.customImage === "string" && cfg.customImage.startsWith("data:image/") ? cfg.customImage : ""
    }));
  } catch {}
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// 用 Canvas 离屏渲染 256x256 高清预设 PNG（供桌面端 Electron 实时切换任务栏/托盘/Dock 图标）
export function renderPresetIconPng(presetId, size = 256) {
  const pal = APP_ICON_PRESETS.find((p) => p.id === presetId) || APP_ICON_PRESETS[0];
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const s = size / 512;

  // 1. Squircle background gradient
  roundRectPath(ctx, 18 * s, 18 * s, 476 * s, 476 * s, 114 * s);
  const bgGrad = ctx.createLinearGradient(18 * s, 18 * s, 494 * s, 494 * s);
  bgGrad.addColorStop(0, pal.c1);
  bgGrad.addColorStop(0.52, pal.c2);
  bgGrad.addColorStop(1, pal.c3);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // 2. Top-left specular glow
  ctx.save();
  roundRectPath(ctx, 18 * s, 18 * s, 476 * s, 476 * s, 114 * s);
  ctx.clip();
  const glow = ctx.createRadialGradient(150 * s, 150 * s, 10 * s, 150 * s, 150 * s, 270 * s);
  glow.addColorStop(0, pal.glow);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Rim highlight
  roundRectPath(ctx, 21 * s, 21 * s, 470 * s, 470 * s, 111 * s);
  ctx.strokeStyle = "rgba(255,255,255,0.34)";
  ctx.lineWidth = Math.max(1, 5 * s);
  ctx.stroke();

  // 3. Frosted calendar card
  roundRectPath(ctx, 96 * s, 108 * s, 320 * s, 296 * s, 56 * s);
  const cardGrad = ctx.createLinearGradient(96 * s, 108 * s, 380 * s, 404 * s);
  cardGrad.addColorStop(0, "rgba(255,255,255,0.45)");
  cardGrad.addColorStop(1, "rgba(255,255,255,0.17)");
  ctx.fillStyle = cardGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.58)";
  ctx.lineWidth = Math.max(1, 4 * s);
  ctx.stroke();

  // 4. Binder rings & divider
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  roundRectPath(ctx, 166 * s, 84 * s, 30 * s, 54 * s, 15 * s); ctx.fill();
  roundRectPath(ctx, 316 * s, 84 * s, 30 * s, 54 * s, 15 * s); ctx.fill();

  ctx.beginPath();
  ctx.moveTo(126 * s, 184 * s);
  ctx.lineTo(386 * s, 184 * s);
  ctx.strokeStyle = "rgba(255,255,255,0.36)";
  ctx.lineWidth = Math.max(1, 4 * s);
  ctx.lineCap = "round";
  ctx.stroke();

  // 5. Course pills & status dot
  roundRectPath(ctx, 132 * s, 212 * s, 114 * s, 68 * s, 22 * s);
  const p1 = ctx.createLinearGradient(132 * s, 212 * s, 246 * s, 280 * s);
  p1.addColorStop(0, "#FFFFFF");
  p1.addColorStop(1, pal.pill);
  ctx.fillStyle = p1;
  ctx.fill();

  roundRectPath(ctx, 266 * s, 212 * s, 114 * s, 68 * s, 22 * s);
  ctx.fillStyle = "rgba(255,255,255,0.36)";
  ctx.fill();

  roundRectPath(ctx, 132 * s, 298 * s, 166 * s, 64 * s, 22 * s);
  ctx.fillStyle = "rgba(255,255,255,0.48)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(348 * s, 330 * s, 28 * s, 0, Math.PI * 2);
  ctx.fillStyle = pal.dot;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = Math.max(1, 5 * s);
  ctx.stroke();

  return canvas.toDataURL("image/png");
}

// 居中裁剪用户上传的图片为 256x256 圆角 PNG 图标
export function cropAppIconFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//i.test(file.type || "")) {
      reject(new Error("请选择有效的图片文件（PNG / JPG / WebP）。"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败。"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("无法解析该图片。"));
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          roundRectPath(ctx, 6, 6, size - 12, size - 12, 54);
          ctx.clip();
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = (img.height - side) / 2;
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          reject(new Error("裁剪自定义图标失败。"));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}
