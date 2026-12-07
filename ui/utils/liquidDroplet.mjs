// iOS 26 Liquid Glass Droplet Engine — Unified 60fps Spring Physics
// Drives both direct clicks AND press-drag with one continuous spring-damper loop:
// - Instant finger-follow on pointerdown (no dead lag)
// - Velocity-driven liquid stretch & squash during both click-glides and drags
// - Real-time optical refraction & chromatic tinting on passed-over options
// - Magnetic nearest-option snap on release with zero-jump & zero-stuck guarantees

const TRACK_SELECTOR = ".seg-control, .theme-mode-seg, .theme-top-tabs, .m-topbar-nav, .ios-tabbar";
const instances = new WeakMap();
const attachedTracks = new Set();

function readMotionTuning() {
  const s = document.documentElement.style;
  const speed = Math.max(0.5, Math.min(2, Number(s.getPropertyValue("--motion-speed")) || 1));
  const smooth = Math.max(0, Math.min(1, (Number(s.getPropertyValue("--motion-smooth")) || 65) / 100));
  const intensity = Math.max(0.2, Math.min(1.5, (Number(s.getPropertyValue("--motion-intensity")) || 100) / 100));
  const trail = Math.max(0, Math.min(1, (Number(s.getPropertyValue("--motion-trail")) || 35) / 100));
  return { speed, smooth, intensity, trail };
}

function isLiquidGlassActive() {
  return document.documentElement.dataset.liquidGlass === "1" && document.documentElement.dataset.reduceMotion !== "1";
}

function getButtons(track) {
  return Array.from(track.children).filter(
    (el) => el.tagName === "BUTTON" && !el.disabled && el.offsetParent !== null
  );
}

function getActiveButton(buttons) {
  return (
    buttons.find(
      (b) =>
        b.classList.contains("active") ||
        b.getAttribute("aria-selected") === "true" ||
        b.getAttribute("aria-checked") === "true"
    ) || null
  );
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function rubberBand(val, min, max, limit = 8) {
  if (val < min) {
    const d = min - val;
    return min - (d * limit) / (d + limit * 2.2);
  }
  if (val > max) {
    const d = val - max;
    return max + (d * limit) / (d + limit * 2.2);
  }
  return val;
}

function attachTrack(track) {
  if (!track || instances.has(track)) return;

  const droplet = document.createElement("span");
  droplet.className = "lg-droplet";
  droplet.setAttribute("aria-hidden", "true");
  droplet.dataset.lgDroplet = "1";
  track.insertBefore(droplet, track.firstChild);
  track.dataset.lgTrack = "1";

  const state = {
    track,
    droplet,
    initialized: false,
    pointerId: null,
    pressing: false,
    dragging: false,
    startX: 0,
    startY: 0,
    grabOffset: 0,
    // Unified spring physics state
    curX: 0,
    targetX: 0,
    velX: 0,
    curW: 0,
    targetW: 0,
    velW: 0,
    curPress: 0,
    velPress: 0,
    lastTs: 0,
    rafId: 0,
    rects: [],
    trackRect: null,
    snapLockUntil: 0,
    suppressClickUntil: 0,
    syntheticClick: false,
    disposed: false,
  };

  function clearRefraction() {
    const btns = getButtons(track);
    for (const b of btns) {
      b.style.removeProperty("--lg-ov");
      b.style.removeProperty("--lg-dx");
      b.classList.remove("lg-under-lens");
    }
  }

  function measureMetrics() {
    const tr = track.getBoundingClientRect();
    const btns = getButtons(track);
    const rects = btns.map((el) => {
      const r = el.getBoundingClientRect();
      const left = r.left - tr.left;
      return {
        el,
        left,
        width: r.width,
        center: left + r.width * 0.5,
      };
    });
    return { tr, rects };
  }

  function interpolateWidth(centerX) {
    const rects = state.rects;
    if (!rects.length) return state.curW || 48;
    if (rects.length === 1) return rects[0].width;
    if (centerX <= rects[0].center) return rects[0].width;
    const last = rects[rects.length - 1];
    if (centerX >= last.center) return last.width;
    for (let i = 0; i < rects.length - 1; i++) {
      const a = rects[i];
      const b = rects[i + 1];
      if (centerX >= a.center && centerX <= b.center) {
        const span = Math.max(1, b.center - a.center);
        const t = (centerX - a.center) / span;
        return a.width + (b.width - a.width) * t;
      }
    }
    return rects[0].width;
  }

  function updateRefraction(centerX, lensW, intensity = 1) {
    if (!state.rects.length || intensity <= 0.02) {
      clearRefraction();
      return;
    }
    const halfLens = Math.max(18, lensW * 0.54);
    for (const item of state.rects) {
      const dist = item.center - centerX;
      const norm = dist / (halfLens + item.width * 0.35);
      const absN = Math.abs(norm);
      if (absN < 1) {
        const ov = 0.5 * (1 + Math.cos(Math.PI * absN)) * intensity;
        const dx = clamp(norm, -1, 1);
        item.el.style.setProperty("--lg-ov", ov.toFixed(3));
        item.el.style.setProperty("--lg-dx", dx.toFixed(3));
        item.el.classList.add("lg-under-lens");
      } else {
        item.el.style.removeProperty("--lg-ov");
        item.el.style.removeProperty("--lg-dx");
        item.el.classList.remove("lg-under-lens");
      }
    }
  }

  function renderDroplet(cx, w, sx, sy, specPct) {
    if (!track.isConnected || !track.matches(TRACK_SELECTOR)) {
      state.dispose();
      return;
    }
    const left = cx - w * 0.5;
    droplet.style.setProperty("--lg-x", `${left.toFixed(2)}px`);
    droplet.style.setProperty("--lg-w", `${Math.max(24, w).toFixed(2)}px`);
    droplet.style.setProperty("--lg-sx", sx.toFixed(3));
    droplet.style.setProperty("--lg-sy", sy.toFixed(3));
    droplet.style.setProperty("--lg-spec", `${specPct.toFixed(1)}%`);
    droplet.classList.add("is-ready");
    track.classList.add("lg-has-ready");
  }

  function startLoop() {
    if (state.rafId || state.disposed) return;
    state.lastTs = performance.now();
    state.rafId = requestAnimationFrame(stepPhysics);
  }

  function stepPhysics(now) {
    state.rafId = 0;
    if (state.disposed) return;

    const mt = readMotionTuning();
    const dt = Math.min(0.036, Math.max(0.004, ((now - state.lastTs) / 1000) * mt.speed));
    state.lastTs = now;

    // 丝滑程度调节弹簧刚度与阻尼：越高越柔和跟手，越低越干脆直达
    const smoothMul = 1.32 - mt.smooth * 0.56; // 1.32 (crisp) -> 0.76 (silky)
    const stiffness = (state.dragging ? 560 : 320) * smoothMul;
    const damping = (state.dragging ? 34 : 25) * (1.15 - mt.smooth * 0.30);

    const forceX = (state.targetX - state.curX) * stiffness;
    state.velX += (forceX - state.velX * damping) * dt;
    state.curX += state.velX * dt;

    if (state.dragging && state.rects.length) {
      state.targetW = interpolateWidth(state.curX);
    }
    const forceW = (state.targetW - state.curW) * stiffness;
    state.velW += (forceW - state.velW * damping) * dt;
    state.curW += state.velW * dt;

    const speedPxPerSec = Math.abs(state.velX);
    const distLeft = Math.abs(state.targetX - state.curX);
    const isMoving = state.dragging || speedPxPerSec > 28 || distLeft > 1.2;

    // Smooth spring for juicy water-drop press expansion (0 -> 1)
    const targetPress = state.pressing || state.dragging ? 1 : 0;
    state.velPress += ((targetPress - state.curPress) * 380 - state.velPress * 24) * dt;
    state.curPress += state.velPress * dt;
    const p = clamp(state.curPress, 0, 1.25);

    // 过渡强度与拖影效果联动水滴拉伸、折射和尾迹光影
    const normSpeed = Math.min(1, speedPxPerSec / 1050);
    const baseSX = 1.0 + (p * 0.16 + (isMoving && !state.pressing ? 0.05 : 0)) * mt.intensity;
    const baseSY = 1.0 + (p * 0.28 + (isMoving && !state.pressing ? 0.09 : 0)) * mt.intensity;
    const stretchFactor = 0.12 + mt.trail * 0.24;
    const sx = baseSX + normSpeed * stretchFactor * mt.intensity;
    const sy = Math.max(0.95, baseSY - normSpeed * 0.07 * mt.intensity);
    const specPct = clamp(50 + state.velX / 42, 16, 84);
    const trailOffsetX = clamp(-state.velX * 0.018 * mt.trail, -22, 22);
    const trailAlpha = clamp(normSpeed * mt.trail * 0.85, 0, 0.75);

    droplet.classList.toggle("is-moving", isMoving);
    track.classList.toggle("lg-is-active-lens", state.pressing || state.dragging || isMoving);
    droplet.style.setProperty("--lg-trail-x", `${trailOffsetX.toFixed(1)}px`);
    droplet.style.setProperty("--lg-trail-op", trailAlpha.toFixed(3));

    renderDroplet(state.curX, state.curW, sx, sy, specPct);

    // Apply live optical refraction on press, drag, AND click-glide
    const rawRefract = state.dragging
      ? 1
      : state.pressing
      ? clamp(0.45 + p * 0.45, 0, 0.92)
      : clamp(normSpeed * 1.45 + (distLeft > 4 ? 0.35 : 0), 0, 1);
    updateRefraction(state.curX, state.curW, clamp(rawRefract * mt.intensity, 0, 1.35));

    const settled =
      !state.pressing &&
      !state.dragging &&
      distLeft < 0.25 &&
      speedPxPerSec < 8 &&
      Math.abs(state.targetW - state.curW) < 0.25 &&
      Math.abs(state.velW) < 8 &&
      Math.abs(state.curPress) < 0.01 &&
      Math.abs(state.velPress) < 0.05;

    if (settled) {
      state.curX = state.targetX;
      state.curW = state.targetW;
      state.velX = 0;
      state.velW = 0;
      state.curPress = 0;
      state.velPress = 0;
      droplet.classList.remove("is-moving");
      track.classList.remove("lg-is-active-lens");
      clearRefraction();
      renderDroplet(state.curX, state.curW, 1, 1, 50);
      return;
    }

    state.rafId = requestAnimationFrame(stepPhysics);
  }

  function syncToActive(instant = false) {
    if (state.disposed || state.dragging || state.pressing) return;
    if (!instant && performance.now() < state.snapLockUntil) return;

    const { tr, rects } = measureMetrics();
    if (!tr.width || !rects.length) {
      droplet.classList.remove("is-ready");
      track.classList.remove("lg-has-ready");
      return;
    }
    state.trackRect = tr;
    state.rects = rects;

    const active = getActiveButton(rects.map((r) => r.el));
    const item = rects.find((r) => r.el === active);
    if (!item) {
      droplet.classList.remove("is-ready");
      track.classList.remove("lg-has-ready");
      return;
    }

    if (instant || !state.initialized) {
      state.initialized = true;
      state.curX = item.center;
      state.targetX = item.center;
      state.velX = 0;
      state.curW = item.width;
      state.targetW = item.width;
      state.velW = 0;
      droplet.classList.remove("is-moving");
      track.classList.remove("lg-is-active-lens");
      clearRefraction();
      renderDroplet(item.center, item.width, 1, 1, 50);
      return;
    }

    // Smooth liquid spring glide to newly active option
    state.targetX = item.center;
    state.targetW = item.width;
    startLoop();
  }

  function findNearestItem(centerX) {
    let best = null;
    let bestDist = Infinity;
    for (const item of state.rects) {
      const d = Math.abs(item.center - centerX);
      if (d < bestDist) {
        bestDist = d;
        best = item;
      }
    }
    return best;
  }

  function endDrag(shouldCommit) {
    if (!state.pressing && !state.dragging) return;

    const wasDragging = state.dragging;
    const pid = state.pointerId;
    state.pressing = false;
    state.dragging = false;
    state.pointerId = null;

    if (pid !== null) {
      try {
        if (track.hasPointerCapture?.(pid)) track.releasePointerCapture(pid);
      } catch {}
    }

    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerCancel, true);
    window.removeEventListener("blur", onWindowBlur);
    track.classList.remove("lg-is-dragging", "lg-is-pressing");
    droplet.classList.remove("is-dragging", "is-pressing");

    if (wasDragging) {
      state.suppressClickUntil = performance.now() + 260;
      const commitX = Number.isFinite(state.targetX) ? state.targetX : state.curX;
      const target = shouldCommit ? findNearestItem(commitX) : null;
      if (target) {
        state.snapLockUntil = performance.now() + 240;
        state.targetX = target.center;
        state.targetW = target.width;
        startLoop();

        const alreadyActive =
          target.el.classList.contains("active") ||
          target.el.getAttribute("aria-selected") === "true" ||
          target.el.getAttribute("aria-checked") === "true";

        if (!alreadyActive) {
          state.syntheticClick = true;
          try {
            target.el.click();
          } finally {
            state.syntheticClick = false;
          }
        }
      } else {
        syncToActive(false);
      }
    } else {
      // Direct tap/click: let native click update active state, keep spring gliding smoothly
      startLoop();
      requestAnimationFrame(() => syncToActive(false));
    }
  }

  function onWindowBlur() {
    endDrag(false);
  }

  function onPointerDown(e) {
    if (!isLiquidGlassActive()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (state.pressing || state.dragging) return;

    const { tr, rects } = measureMetrics();
    if (!tr.width || rects.length < 2) return;

    const pointerLocalX = e.clientX - tr.left;
    let btn = e.target?.closest?.("button");
    if (btn && (btn.parentElement !== track || btn.disabled)) return;
    if (!btn) {
      // 允许按住轨道内边距或水滴边缘直接拖动
      const nearest = rects.reduce((best, r) =>
        !best || Math.abs(r.center - pointerLocalX) < Math.abs(best.center - pointerLocalX) ? r : best
      , null);
      btn = nearest?.el || null;
      if (!btn || btn.disabled) return;
    }

    state.trackRect = tr;
    state.rects = rects;
    state.pointerId = e.pointerId;
    state.pressing = true;
    state.dragging = false;
    state.startX = e.clientX;
    state.startY = e.clientY;

    const active = getActiveButton(rects.map((r) => r.el));
    const activeItem = rects.find((r) => r.el === active) || rects[0];
    const pressedItem = rects.find((r) => r.el === btn) || activeItem;

    if (!state.initialized) {
      state.initialized = true;
      state.curX = activeItem.center;
      state.curW = activeItem.width;
    }

    const grabbedActive =
      pointerLocalX >= state.curX - state.curW * 0.5 - 8 &&
      pointerLocalX <= state.curX + state.curW * 0.5 + 8;

    // Instant finger-follow: if pressing another option, immediately launch the droplet toward it!
    if (grabbedActive) {
      state.grabOffset = pointerLocalX - state.curX;
      state.targetX = state.curX;
      state.targetW = state.curW;
    } else {
      state.grabOffset = 0;
      state.targetX = pressedItem.center;
      state.targetW = pressedItem.width;
    }

    track.classList.add("lg-is-pressing", "lg-has-ready");
    droplet.classList.add("is-pressing", "is-ready");
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    window.addEventListener("blur", onWindowBlur);
    startLoop();
  }

  function onPointerMove(e) {
    if (!state.pressing || e.pointerId !== state.pointerId) return;

    const dx = e.clientX - state.startX;

    if (!state.dragging) {
      if (Math.abs(dx) < 4) return;

      state.dragging = true;
      track.classList.add("lg-is-dragging");
      droplet.classList.add("is-dragging");
    }

    if (e.cancelable) e.preventDefault();
    const first = state.rects[0];
    const last = state.rects[state.rects.length - 1];
    const rawCenter = e.clientX - state.trackRect.left - state.grabOffset;
    state.targetX = rubberBand(rawCenter, first.center, last.center, 8);
    startLoop();
  }

  function onPointerUp(e) {
    if (e.pointerId !== state.pointerId) return;
    endDrag(true);
  }

  function onPointerCancel(e) {
    if (e.pointerId !== state.pointerId) return;
    endDrag(false);
  }

  function onLostCapture(e) {
    if (e.pointerId !== state.pointerId) return;
    endDrag(true);
  }

  function onClickCapture(e) {
    if (state.syntheticClick) return;
    if (performance.now() < state.suppressClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function onTouchMoveGuard(e) {
    if (state.pressing || state.dragging) {
      if (e.cancelable) e.preventDefault();
    }
  }

  function onDragStartGuard(e) {
    e.preventDefault();
  }

  track.addEventListener("pointerdown", onPointerDown);
  track.addEventListener("touchmove", onTouchMoveGuard, { passive: false });
  track.addEventListener("dragstart", onDragStartGuard);
  track.addEventListener("lostpointercapture", onLostCapture);
  track.addEventListener("click", onClickCapture, true);

  const mo = new MutationObserver(() => {
    if (!track.isConnected || !track.matches(TRACK_SELECTOR)) {
      state.dispose();
      return;
    }
    if (!state.dragging && !state.pressing) {
      requestAnimationFrame(() => syncToActive(false));
    }
  });
  mo.observe(track, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "aria-selected", "aria-checked"],
  });

  const ro =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (!track.isConnected || !track.matches(TRACK_SELECTOR)) {
            state.dispose();
            return;
          }
          if (!state.dragging) {
            syncToActive(true);
          }
        })
      : null;
  ro?.observe(track);

  state.sync = (instant) => {
    if (!track.isConnected || !track.matches(TRACK_SELECTOR)) {
      state.dispose();
      return;
    }
    syncToActive(instant);
  };
  state.dispose = () => {
    if (state.disposed) return;
    state.disposed = true;
    endDrag(false);
    if (state.rafId) cancelAnimationFrame(state.rafId);
    mo.disconnect();
    ro?.disconnect();
    track.removeEventListener("pointerdown", onPointerDown);
    track.removeEventListener("touchmove", onTouchMoveGuard);
    track.removeEventListener("dragstart", onDragStartGuard);
    track.removeEventListener("lostpointercapture", onLostCapture);
    track.removeEventListener("click", onClickCapture, true);
    droplet.remove();
    track.classList.remove("lg-has-ready");
    delete track.dataset.lgTrack;
    instances.delete(track);
    attachedTracks.delete(track);
  };

  instances.set(track, state);
  attachedTracks.add(track);
  requestAnimationFrame(() => syncToActive(true));
}

export function initLiquidDroplets() {
  let scanQueued = false;

  const scan = () => {
    scanQueued = false;
    // Purge any track that was detached or recycled by React into a non-track class
    for (const t of Array.from(attachedTracks)) {
      if (!t.isConnected || !t.matches(TRACK_SELECTOR)) {
        instances.get(t)?.dispose();
      }
    }
    const tracks = document.querySelectorAll(TRACK_SELECTOR);
    for (const t of tracks) {
      if (!instances.has(t)) {
        attachTrack(t);
      } else {
        instances.get(t)?.sync(true);
      }
    }
  };

  const scheduleScan = () => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(scan);
  };

  const docMo = new MutationObserver(scheduleScan);
  docMo.observe(document.body, { childList: true, subtree: true });

  const rootMo = new MutationObserver(scheduleScan);
  rootMo.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-liquid-glass", "data-layout", "data-theme"],
  });

  window.addEventListener("resize", scheduleScan);
  scan();

  return () => {
    docMo.disconnect();
    rootMo.disconnect();
    window.removeEventListener("resize", scheduleScan);
    for (const t of Array.from(attachedTracks)) {
      instances.get(t)?.dispose();
    }
  };
}
