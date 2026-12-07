// 全平台通用 3D 水滴波纹与圆形复合水滴消散开屏动画引擎
// 1. 水滴坠落入水 -> 2. 3D 波纹荡开 -> 3. 3D 视角缓慢转至顶部平视的过程中圆形复合水滴 Logo 慢慢显现 -> 4. 真实水滴粒子消散进入主界面

import { THEME_PALETTES, readSavedLayout } from "./platform.mjs";
import { APP_ICON_PRESETS, readSavedAppIcon } from "./appIcons.mjs";

function buildCircularBadgeSvg(c1, c2, dotColor = null) {
  return `<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="gzSpBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <radialGradient id="gzSpGlow" cx="28%" cy="20%" r="72%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.58"/>
      <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="${c1}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gzSpGlass" x1="0" y1="0" x2="0.85" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.46"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.16"/>
    </linearGradient>
  </defs>
  <circle cx="256" cy="256" r="246" fill="url(#gzSpBg)"/>
  <circle cx="256" cy="256" r="246" fill="url(#gzSpGlow)"/>
  <circle cx="256" cy="256" r="242" fill="none" stroke="#FFFFFF" stroke-opacity="0.40" stroke-width="6"/>
  <rect x="116" y="132" width="280" height="258" rx="50" fill="url(#gzSpGlass)" stroke="#FFFFFF" stroke-opacity="0.56" stroke-width="4"/>
  <rect x="176" y="110" width="26" height="48" rx="13" fill="#FFFFFF" fill-opacity="0.94"/>
  <rect x="310" y="110" width="26" height="48" rx="13" fill="#FFFFFF" fill-opacity="0.94"/>
  <line x1="144" y1="198" x2="368" y2="198" stroke="#FFFFFF" stroke-opacity="0.34" stroke-width="4" stroke-linecap="round"/>
  <rect x="148" y="222" width="100" height="60" rx="20" fill="#FFFFFF" fill-opacity="0.96"/>
  <rect x="264" y="222" width="100" height="60" rx="20" fill="#FFFFFF" fill-opacity="0.34"/>
  <rect x="148" y="298" width="144" height="56" rx="19" fill="#FFFFFF" fill-opacity="0.46"/>
  <circle cx="336" cy="326" r="25" fill="${dotColor || c2}" stroke="#FFFFFF" stroke-width="5" stroke-opacity="0.92"/>
  <ellipse cx="186" cy="116" rx="78" ry="30" transform="rotate(-24 186 116)" fill="#FFFFFF" fill-opacity="0.22"/>
</svg>`;
}

function easeOutPow(t, p) { return 1 - Math.pow(1 - t, p); }
function easeInQuad(t) { return t * t; }
function easeInOutPow(t, p) {
  return t < 0.5 ? Math.pow(2, p - 1) * Math.pow(t, p) : 1 - Math.pow(-2 * t + 2, p) / 2;
}
function clamp01(v) { return Math.max(0, Math.min(1, v)); }

let activeCleanup = null;

export function removeBootSplashCurtain() {
  try {
    const boot = document.getElementById("gz-splash-boot");
    if (boot) boot.remove();
  } catch {}
}

export function playWaterSplash({ force = false, motion = null, onDone } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    onDone?.();
    return () => {};
  }

  if (activeCleanup) {
    try { activeCleanup(); } catch {}
    activeCleanup = null;
  }

  const root = document.documentElement;
  const reducedSys = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reducedApp = root.dataset.reduceMotion === "1";

  if (!force && (reducedSys || reducedApp)) {
    removeBootSplashCurtain();
    onDone?.();
    return () => {};
  }

  const savedL = motion || readSavedLayout();
  const speed = Math.max(0.5, Math.min(2, Number(savedL?.motionSpeed) || 1));
  const smoothNorm = Math.max(0, Math.min(1, (Number.isFinite(Number(savedL?.motionSmoothness)) ? Number(savedL.motionSmoothness) : 65) / 100));
  const intensity = Math.max(0.2, Math.min(1.5, (Number.isFinite(Number(savedL?.motionIntensity)) ? Number(savedL.motionIntensity) : 100) / 100));
  const trailNorm = Math.max(0, Math.min(1, (Number.isFinite(Number(savedL?.motionTrail)) ? Number(savedL.motionTrail) : 35) / 100));
  const easeExp = 2.0 + smoothNorm * 2.6; // 2.0 (干脆) -> 4.6 (极致丝滑)
  const startTiltDeg = 42 + intensity * 26; // 47° ~ 81°
  const maxBlur = 4 + intensity * 6; // 5.2px ~ 13px

  const cs = getComputedStyle(root);
  const palId = root.dataset.palette || "apple";
  const palObj = THEME_PALETTES.find((p) => p.id === palId) || null;
  const savedIcon = readSavedAppIcon();
  const iconPreset = (savedIcon.mode === "preset" && savedIcon.presetId !== "default")
    ? (APP_ICON_PRESETS.find((p) => p.id === savedIcon.presetId) || null)
    : null;
  const accent = (iconPreset?.c1 || palObj?.swatch || cs.getPropertyValue("--accent") || "#007AFF").trim();
  const accent2 = (iconPreset?.c3 || palObj?.swatch2 || cs.getPropertyValue("--accent") || "#38BDF8").trim();
  const orbCoreHtml = (savedIcon.mode === "custom" && savedIcon.customImage)
    ? `<img src="${savedIcon.customImage}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;"/>`
    : buildCircularBadgeSvg(accent, accent2, iconPreset?.dot || null);

  const overlay = document.createElement("div");
  overlay.className = "gz-water-splash";
  overlay.style.setProperty("--ws-c1", accent);
  overlay.style.setProperty("--ws-c2", accent2);
  overlay.setAttribute("role", "presentation");
  overlay.innerHTML = `
    <div class="gz-ws-backdrop"></div>
    <div class="gz-ws-drop"></div>
    <div class="gz-ws-3d">
      <div class="gz-ws-plane">
        <div class="gz-ws-caustic"></div>
        <div class="gz-ws-ring"></div>
        <div class="gz-ws-ring"></div>
        <div class="gz-ws-ring"></div>
        <div class="gz-ws-orb">
          <div class="gz-ws-orb-core">${orbCoreHtml}</div>
          <div class="gz-ws-orb-film"></div>
          <div class="gz-ws-orb-sheen"></div>
        </div>
      </div>
    </div>
    <div class="gz-ws-brand">
      <strong>广职课表</strong>
      <span>广西职业技术大学</span>
    </div>
    <canvas class="gz-ws-canvas"></canvas>
  `;

  document.body.appendChild(overlay);
  removeBootSplashCurtain();

  const dropEl = overlay.querySelector(".gz-ws-drop");
  const planeEl = overlay.querySelector(".gz-ws-plane");
  const causticEl = overlay.querySelector(".gz-ws-caustic");
  const rings = Array.from(overlay.querySelectorAll(".gz-ws-ring"));
  const orbEl = overlay.querySelector(".gz-ws-orb");
  const orbCoreEl = overlay.querySelector(".gz-ws-orb-core");
  const orbFilmEl = overlay.querySelector(".gz-ws-orb-film");
  const brandEl = overlay.querySelector(".gz-ws-brand");
  const canvas = overlay.querySelector(".gz-ws-canvas");
  const ctx = canvas.getContext("2d");

  let CW = window.innerWidth || 1024;
  let CH = window.innerHeight || 720;
  let cx = CW / 2;
  let cy = CH / 2;

  const resizeCanvas = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    CW = window.innerWidth || 1024;
    CH = window.innerHeight || 720;
    cx = CW / 2;
    cy = CH / 2;
    canvas.width = Math.round(CW * dpr);
    canvas.height = Math.round(CH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  const particles = [];
  let impactSpawned = false;
  let disperseSpawned = false;
  let sheenTriggered = false;
  let disposed = false;
  let skipped = false;
  let rafId = 0;

  const spawnImpact = () => {
    const cnt = Math.round(8 + intensity * 10);
    for (let i = 0; i < cnt; i++) {
      const ang = (Math.PI * 2 * i) / cnt + (Math.random() - 0.5) * 0.35;
      const spd = (1.4 + Math.random() * 2.6) * (0.75 + intensity * 0.35);
      particles.push({
        x: cx, y: cy, px: cx, py: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.45 - (1.6 + Math.random() * 2.2) * (0.8 + intensity * 0.25),
        g: 0.14, drag: 0.96,
        r: 2.0 + Math.random() * 2.4,
        life: 0, maxLife: 24 + Math.random() * 14,
        tint: accent2
      });
    }
  };

  const spawnDispersion = () => {
    const cnt = Math.round(22 + intensity * 34);
    for (let i = 0; i < cnt; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * 56;
      const spd = (2.4 + Math.random() * 6.4) * (0.75 + intensity * 0.35);
      const sx = cx + Math.cos(ang) * dist;
      const sy = cy + Math.sin(ang) * dist;
      particles.push({
        x: sx, y: sy, px: sx, py: sy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (0.5 + Math.random() * 1.4),
        g: 0.085, drag: 0.965,
        r: (3.6 + Math.random() * 10.5) * (0.8 + intensity * 0.25),
        life: 0, maxLife: 32 + Math.random() * 22,
        tint: i % 3 === 0 ? accent2 : accent
      });
    }
  };

  const drawDroplet = (p, alpha) => {
    const rad = Math.max(0.8, p.r * (1 - (p.life / p.maxLife) * 0.42));
    ctx.save();
    // 运动速度拖影尾迹（受 motionTrail 控制，采用当前主题清透水色）
    if (trailNorm > 0.04) {
      const tailLen = (2.0 + trailNorm * 6.8);
      const tx = p.x - p.vx * tailLen;
      const ty = p.y - p.vy * tailLen;
      const tg = ctx.createLinearGradient(p.x, p.y, tx, ty);
      tg.addColorStop(0, "rgba(255,255,255,0.72)");
      tg.addColorStop(0.35, p.tint || accent2);
      tg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = alpha * (0.22 + trailNorm * 0.42);
      ctx.strokeStyle = tg;
      ctx.lineWidth = Math.max(1.2, rad * 1.05);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    // 晶莹半透明液态水珠（中心清透 + 边缘主题色折射 + 顶部高光点）
    ctx.globalAlpha = alpha * 0.88;
    const grad = ctx.createRadialGradient(p.x - rad * 0.34, p.y - rad * 0.34, rad * 0.08, p.x, p.y, rad);
    grad.addColorStop(0, "rgba(255,255,255,0.96)");
    grad.addColorStop(0.45, "rgba(255,255,255,0.38)");
    grad.addColorStop(0.82, p.tint || accent);
    grad.addColorStop(1, "rgba(255,255,255,0.28)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.beginPath();
    ctx.arc(p.x - rad * 0.34, p.y - rad * 0.34, Math.max(1, rad * 0.25), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resizeCanvas);
    overlay.remove();
    if (activeCleanup === cleanup) activeCleanup = null;
    onDone?.();
  };
  activeCleanup = cleanup;

  overlay.addEventListener("click", () => {
    if (skipped || disposed) return;
    skipped = true;
    overlay.classList.add("is-dispersing");
    orbEl.style.opacity = "0";
    brandEl.classList.add("is-hide");
    if (!disperseSpawned) {
      disperseSpawned = true;
      spawnDispersion();
    }
    setTimeout(cleanup, 380);
  });

  const startTs = performance.now();

  const tick = (now) => {
    if (disposed) return;
    const t = (now - startTs) * speed;

    // 画面拖影衰减：trailNorm 越高，Canvas 残影停留越长（丝滑液态拖尾）
    if (trailNorm > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      const fadeAlpha = Math.max(0.10, 0.48 - trailNorm * 0.36);
      ctx.fillStyle = `rgba(0,0,0,${fadeAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, CW, CH);
      ctx.restore();
    } else {
      ctx.clearRect(0, 0, CW, CH);
    }

    // Act 1 (0 - 540ms): 水滴从容坠落至倾斜 3D 水面（带拖影尾迹）
    if (t <= 540) {
      const p = clamp01(t / 520);
      const y = -230 + easeInQuad(p) * 230;
      const sx = p > 0.88 ? 1 + (p - 0.88) * 4.8 : 0.90;
      const sy = p > 0.88 ? 1.24 - (p - 0.88) * 6.0 : 1.14 + p * (0.22 + trailNorm * 0.32);
      dropEl.style.opacity = p < 0.96 ? String(Math.min(1, p * 3.5)) : "0";
      dropEl.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${sx.toFixed(2)}, ${Math.max(0.38, sy).toFixed(2)})`;
      if (trailNorm > 0.08 && p > 0.1 && p < 0.94) {
        const dropY = cy + y;
        const tailH = 16 + trailNorm * 58 * p;
        const g = ctx.createLinearGradient(cx, dropY, cx, dropY - tailH);
        g.addColorStop(0, accent2);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.save();
        ctx.globalAlpha = 0.22 + trailNorm * 0.38;
        ctx.strokeStyle = g;
        ctx.lineWidth = 6.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx, dropY);
        ctx.lineTo(cx, dropY - tailH);
        ctx.stroke();
        ctx.restore();
      }
      planeEl.style.transform = `rotateX(${startTiltDeg.toFixed(1)}deg) rotateZ(${(-6 * intensity).toFixed(1)}deg) scale(0.90)`;
    } else {
      dropEl.style.opacity = "0";
      if (!impactSpawned) {
        impactSpawned = true;
        spawnImpact();
      }
    }

    // Act 2 (520 - 2100ms): 同心 3D 水面波纹温柔荡开，水面先泛起极隐约的圆形水滴光影
    if (t > 520 && t <= 2250) {
      const rT = t - 520;
      rings.forEach((ring, idx) => {
        const delay = idx * 170;
        const rp = clamp01((rT - delay) / 1150);
        if (rp > 0 && rp < 1) {
          const sc = 0.08 + easeOutPow(rp, easeExp) * ((1.28 + idx * 0.26) * (0.75 + intensity * 0.35));
          const op = (1 - rp) * (0.78 - idx * 0.16);
          ring.style.opacity = op.toFixed(3);
          ring.style.transform = `scale(${sc.toFixed(3)})`;
          ring.style.borderWidth = `${Math.max(0.8, 3.0 * (1 - rp)).toFixed(2)}px`;
        } else {
          ring.style.opacity = "0";
        }
      });

      const cP = clamp01(rT / 960);
      causticEl.style.opacity = (Math.sin(cP * Math.PI) * 0.78).toFixed(3);
      causticEl.style.transform = `scale(${(0.28 + easeOutPow(cP, easeExp) * 1.18).toFixed(3)})`;

      // 波纹阶段（540-1000ms）：仅浮现极克制、隐约的圆形水滴轮廓，不突兀跳出 Logo
      if (t < 1000) {
        const hintP = easeOutPow(clamp01((t - 540) / 460), easeExp);
        orbEl.style.opacity = (hintP * 0.58).toFixed(3);
        orbEl.style.transform = `translateZ(${(hintP * 5).toFixed(1)}px) scale(${(0.78 + hintP * 0.12).toFixed(3)})`;
        orbCoreEl.style.opacity = (hintP * 0.14).toFixed(3);
        orbCoreEl.style.filter = `blur(${(maxBlur - hintP * 1.5).toFixed(1)}px)`;
        orbFilmEl.style.opacity = (0.86 * hintP).toFixed(3);
      }
    }

    // Act 3 (960 - 2080ms，整整 1.12 秒从容运镜): 3D 视角缓缓转至 0° 正顶平视，圆形水滴里的 Logo 随视角同步慢慢清晰呈现
    if (t >= 960 && t < 2480 && !skipped) {
      const camP = clamp01((t - 960) / 1120);
      const camE = easeInOutPow(camP, easeExp);
      const rotX = startTiltDeg * (1 - camE);
      const rotZ = -6 * intensity * (1 - camE);
      const sc = 0.90 + camE * (0.08 + intensity * 0.08);
      planeEl.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale(${sc.toFixed(3)})`;

      const revealE = easeInOutPow(clamp01((camP - 0.08) / 0.88), easeExp);
      orbEl.style.opacity = (0.58 + revealE * 0.42).toFixed(3);
      orbEl.style.transform = `translateZ(${(5 * (1 - camE)).toFixed(1)}px) scale(${(0.90 + revealE * 0.10).toFixed(3)})`;
      orbCoreEl.style.opacity = (0.14 + revealE * 0.86).toFixed(3);
      orbCoreEl.style.filter = `blur(${((maxBlur - 1.5) * (1 - revealE)).toFixed(2)}px)`;
      orbFilmEl.style.opacity = (0.86 * (1 - revealE * 0.84)).toFixed(3);

      if (camP > 0.82 && !sheenTriggered) {
        sheenTriggered = true;
        orbEl.classList.add("is-sheen");
        brandEl.classList.add("is-show");
      }
    }

    // Act 4 (2480 - 3180ms): 400ms 正顶呼吸定格后，真实水滴微珠优雅消散进入主界面
    if (t >= 2480 && !skipped) {
      if (!disperseSpawned) {
        disperseSpawned = true;
        spawnDispersion();
        overlay.classList.add("is-dispersing");
        brandEl.classList.add("is-hide");
      }
      const dP = clamp01((t - 2480) / 560);
      const dE = easeOutPow(dP, easeExp);
      orbEl.style.opacity = Math.max(0, 1 - dE * 1.4).toFixed(3);
      orbEl.style.transform = `scale(${(1 + dE * (0.18 + intensity * 0.16)).toFixed(3)})`;
      orbEl.style.filter = `blur(${(dE * maxBlur * 1.2).toFixed(1)}px)`;
    }

    // 更新并绘制水花与消散水滴粒子
    let alive = 0;
    for (const p of particles) {
      if (p.life >= p.maxLife) continue;
      p.life += speed;
      p.vx *= Math.pow(p.drag, speed);
      p.vy = p.vy * Math.pow(p.drag, speed) + p.g * speed;
      p.x += p.vx * speed;
      p.y += p.vy * speed;
      drawDroplet(p, Math.max(0, 1 - p.life / p.maxLife));
      alive++;
    }

    if (t < 3220 || alive > 0) {
      rafId = requestAnimationFrame(tick);
    } else {
      cleanup();
    }
  };

  rafId = requestAnimationFrame(tick);
  return cleanup;
}
