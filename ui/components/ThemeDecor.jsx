import React, { memo } from "react";

// 每个主题的迷你标志性元素图标（用于侧边栏品牌角标 & 主题预览色卡）
export function ThemeEmblem({ palette, size = 16 }) {
  const s = { width: size, height: size, display: "block", flexShrink: 0 };
  switch (palette) {
    case "sakura":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2.5c1.5 2.4 2.1 4.6 0 7.1-2.1-2.5-1.5-4.7 0-7.1Z" opacity="0.95"/>
          <path d="M21 9.2c-2.5 1.1-4.8 1.3-7-1.1 2.7-1.5 4.9-.9 7 1.1Z" opacity="0.88"/>
          <path d="M17.8 20c-2-2-2.9-4.1-1.3-6.8 2.4 1.9 2.6 4.2 1.3 6.8Z" opacity="0.9"/>
          <path d="M6.2 20c-1.3-2.6-1.1-4.9 1.3-6.8 1.6 2.7.7 4.8-1.3 6.8Z" opacity="0.88"/>
          <path d="M3 9.2c2.1-2 4.3-2.6 7-1.1-2.2 2.4-4.5 2.2-7 1.1Z" opacity="0.95"/>
          <circle cx="12" cy="11.6" r="1.9" fill="#FFE4EE"/>
        </svg>
      );
    case "peach":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 6.5c-4.2-2.6-8.2.9-7.4 5.8.7 4.4 4.8 7.5 7.4 8.7 2.6-1.2 6.7-4.3 7.4-8.7.8-4.9-3.2-8.4-7.4-5.8Z" opacity="0.92"/>
          <path d="M12.2 6.2c.4-2.2 2.2-3.7 4.6-3.7-.3 2.3-1.9 3.8-4.6 3.7Z" fill="#52C480"/>
        </svg>
      );
    case "lavender":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2l2.1 6.7L21 11l-6.9 2.3L12 20l-2.1-6.7L3 11l6.9-2.3L12 2Z" opacity="0.94"/>
          <circle cx="18.5" cy="5.5" r="1.4" opacity="0.7"/>
          <circle cx="5.5" cy="18.5" r="1.2" opacity="0.6"/>
        </svg>
      );
    case "matcha":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19.5 4.5C12 4.5 6.5 9.2 5.5 18.5c8.8-.8 14-6.2 14-14Z" fill="currentColor" fillOpacity="0.22"/>
          <path d="M5.5 18.5C9.5 14 13.5 10.2 19.5 4.5"/>
        </svg>
      );
    case "sky":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M7.5 18h9.6a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 8.4 4.2 4.2 0 0 0 7.5 18Z" opacity="0.92"/>
        </svg>
      );
    case "cyber":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
          <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/>
          <polygon points="12,7 16.5,12 12,17 7.5,12" fill="currentColor" fillOpacity="0.3"/>
        </svg>
      );
    case "obsidian":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <polygon points="12,2.5 20.5,12 12,21.5 3.5,12" fill="currentColor" fillOpacity="0.2"/>
          <polygon points="12,6.5 16.5,12 12,17.5 7.5,12" fill="currentColor" fillOpacity="0.65"/>
        </svg>
      );
    case "crimson":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="miter" aria-hidden="true">
          <polygon points="12,2.5 21,8 18,20.5 6,20.5 3,8" fill="currentColor" fillOpacity="0.18"/>
          <path d="M12 6.5v10M8 11.5l4-5 4 5"/>
        </svg>
      );
    case "aurora":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
          <path d="M3 16c3-7 6-9 9-4s6 3 9-5" opacity="0.95"/>
          <path d="M3 19c3-5 6-6.5 9-2.5s6 2 9-4" opacity="0.5"/>
          <circle cx="7" cy="6" r="1.2" fill="currentColor" stroke="none"/>
          <circle cx="17.5" cy="18.5" r="1" fill="currentColor" stroke="none"/>
        </svg>
      );
    case "starry":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.6 14.8A7.6 7.6 0 0 1 9.2 5.4a7.8 7.8 0 1 0 9.4 9.4Z"/>
          <path d="M17.5 4l.8 2.2L20.5 7l-2.2.8-.8 2.2-.8-2.2L14.5 7l2.2-.8L17.5 4Z" opacity="0.9"/>
        </svg>
      );
    case "ocean":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
          <path d="M2.5 14c2.4-2.2 4.6-2.2 7 0s4.6 2.2 7 0 3.6-1.8 5-1"/>
          <path d="M2.5 18.2c2.4-2.2 4.6-2.2 7 0s4.6 2.2 7 0 3.6-1.8 5-1" opacity="0.55"/>
          <circle cx="8" cy="7.5" r="2" fill="currentColor" fillOpacity="0.22"/>
          <circle cx="15" cy="5.5" r="1.3" fill="currentColor" fillOpacity="0.35"/>
        </svg>
      );
    case "forest":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2.5L6.5 10h3l-4 6.5h4.8V21h3.4v-4.5h4.8L14.5 10h3L12 2.5Z" opacity="0.9"/>
        </svg>
      );
    case "pixel":
      return (
        <svg style={s} viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="2"/>
          <rect x="7" y="13" width="2" height="2"/>
          <rect x="1" y="7" width="2" height="2"/>
          <rect x="13" y="7" width="2" height="2"/>
          <rect x="5" y="5" width="6" height="6" opacity="0.88"/>
          <rect x="7" y="7" width="2" height="2" fill="#FFFFFF"/>
        </svg>
      );
    case "ink":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2.5 18.5L9 9.5l4.2 5.4 3.3-4.2 5 7.8H2.5Z" fill="currentColor" opacity="0.72"/>
          <rect x="16.2" y="4" width="4.4" height="4.4" rx="1" fill="#C84B31"/>
        </svg>
      );
    case "sunset":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="13" r="5.5" fill="currentColor" opacity="0.88"/>
          <path d="M3 16.5h18M5.5 19.5h13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.7"/>
          <path d="M6.5 6.5c1.1-.9 2.1-.6 2.8.2.7-.8 1.7-1.1 2.8-.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.8"/>
        </svg>
      );
    case "snow":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25l-16.4 9.5"/>
          <path d="M9.8 4.8L12 6.8l2.2-2M9.8 19.2L12 17.2l2.2 2"/>
        </svg>
      );
    case "maple":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2.5l2.2 4.6 3.8-1.4-1.3 4.3 4.3 1.4-3.7 2.8 1 3.3-5.3-1.4V21h-2v-4.9l-5.3 1.4 1-3.3L3 11.4 7.3 10 6 5.7l3.8 1.4L12 2.5Z" opacity="0.92"/>
        </svg>
      );
    case "matrix":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2.5" fill="currentColor" fillOpacity="0.14"/>
          <path d="M7.5 9.5l3 2.5-3 2.5M12.5 14.5h4"/>
        </svg>
      );
    case "vapor":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="11.5" r="7" fill="currentColor" opacity="0.88"/>
          <path d="M4.5 12.5h15M5.5 15h13M7.5 17.5h9" stroke="#150924" strokeWidth="1.5"/>
        </svg>
      );
    case "strawberry":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 7c-4.4 0-6.8 3.2-5.6 7.5 1 3.6 3.5 6.8 5.6 7 2.1-.2 4.6-3.4 5.6-7C18.8 10.2 16.4 7 12 7Z" opacity="0.92"/>
          <path d="M9 6.6c1.1-2 2.4-3 3-3.6.6.6 1.9 1.6 3 3.6-1.8-.6-4.2-.6-6 0Z" fill="#34C759"/>
          <circle cx="10" cy="12" r="0.8" fill="#FFE4EA"/><circle cx="14" cy="12.4" r="0.8" fill="#FFE4EA"/><circle cx="12" cy="15.8" r="0.8" fill="#FFE4EA"/>
        </svg>
      );
    case "cream":
      return (
        <svg style={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="12" r="5" opacity="0.92"/>
          <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
        </svg>
      );
    default:
      return null;
  }
}

// 全屏轻量级主题氛围装饰层（pointer-events: none，不遮挡文字与交互，仅渲染当前激活主题）
export const ThemeDecor = memo(function ThemeDecor({ palette }) {
  if (!palette || palette === "apple") return null;

  if (palette === "sakura") {
    const petals = [
      { left: "14%", delay: "0s", dur: "14s", scale: 0.95 },
      { left: "34%", delay: "-4.5s", dur: "17s", scale: 0.78 },
      { left: "58%", delay: "-9s", dur: "15.5s", scale: 1.05 },
      { left: "78%", delay: "-2.2s", dur: "13.5s", scale: 0.84 },
      { left: "91%", delay: "-7s", dur: "16.5s", scale: 0.9 }
    ];
    return (
      <div className="td-layer td-sakura" aria-hidden="true">
        <svg className="td-corner-tr td-sakura-branch" viewBox="0 0 260 180" fill="none">
          <path d="M265 14C215 36 172 64 118 82M204 42C186 24 166 16 144 14M165 65C154 88 134 106 106 118" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.34"/>
          <g fill="currentColor" opacity="0.42">
            <circle cx="144" cy="18" r="7"/><circle cx="154" cy="24" r="6"/><circle cx="136" cy="26" r="5.5"/>
            <circle cx="195" cy="54" r="8"/><circle cx="206" cy="48" r="6.5"/><circle cx="188" cy="44" r="6"/>
            <circle cx="118" cy="84" r="7.5"/><circle cx="109" cy="76" r="6"/><circle cx="127" cy="76" r="5.5"/>
            <circle cx="104" cy="120" r="6.5"/><circle cx="96" cy="113" r="5"/>
          </g>
        </svg>
        {petals.map((p, i) => (
          <svg
            key={i}
            className="td-petal"
            style={{ left: p.left, animationDelay: p.delay, animationDuration: p.dur, "--s": p.scale }}
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2C16.2 6.8 18.2 12.2 15.2 18.5C13.6 16.9 12.5 16.7 12 18.6C11.5 16.7 10.4 16.9 8.8 18.5C5.8 12.2 7.8 6.8 12 2Z"/>
          </svg>
        ))}
      </div>
    );
  }

  if (palette === "peach") {
    return (
      <div className="td-layer td-peach" aria-hidden="true">
        <div className="td-glow td-peach-g1"/>
        <div className="td-glow td-peach-g2"/>
        <span className="td-orb td-p-o1"/>
        <span className="td-orb td-p-o2"/>
        <span className="td-orb td-p-o3"/>
      </div>
    );
  }

  if (palette === "lavender") {
    const stars = [
      { top: "10%", right: "8%", size: 20, delay: "0s" },
      { top: "24%", right: "18%", size: 12, delay: "1.4s" },
      { bottom: "16%", left: "19%", size: 16, delay: "0.7s" },
      { bottom: "9%", right: "12%", size: 14, delay: "2.1s" }
    ];
    return (
      <div className="td-layer td-lavender" aria-hidden="true">
        <div className="td-glow td-lav-g1"/>
        {stars.map((st, i) => (
          <svg
            key={i}
            className="td-twinkle"
            style={{ top: st.top, right: st.right, bottom: st.bottom, left: st.left, width: st.size, height: st.size, animationDelay: st.delay }}
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 1.5l2.2 7.3L21.5 11l-7.3 2.2L12 20.5l-2.2-7.3L2.5 11l7.3-2.2L12 1.5Z"/>
          </svg>
        ))}
      </div>
    );
  }

  if (palette === "matcha") {
    return (
      <div className="td-layer td-matcha" aria-hidden="true">
        <svg className="td-corner-br td-bamboo" viewBox="0 0 240 240" fill="none">
          <path d="M210 245C198 184 182 126 154 70" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity="0.34"/>
          <path d="M180 154C144 148 118 134 98 114C128 114 156 126 180 154Z" fill="currentColor" opacity="0.28"/>
          <path d="M168 112C188 86 212 72 238 66C222 92 200 108 168 112Z" fill="currentColor" opacity="0.24"/>
          <path d="M156 80C124 72 102 56 86 36C114 42 138 56 156 80Z" fill="currentColor" opacity="0.22"/>
          <path d="M192 192C212 174 228 164 244 162C230 182 214 192 192 192Z" fill="currentColor" opacity="0.26"/>
        </svg>
      </div>
    );
  }

  if (palette === "sky") {
    return (
      <div className="td-layer td-sky" aria-hidden="true">
        <svg className="td-cloud td-c1" viewBox="0 0 180 70" fill="currentColor">
          <path d="M36 60h106a20 20 0 0 0 4-39.6A28 28 0 0 0 92 14a24 24 0 0 0-43 10.5A18 18 0 0 0 36 60Z"/>
        </svg>
        <svg className="td-cloud td-c2" viewBox="0 0 160 64" fill="currentColor">
          <path d="M30 56h96a18 18 0 0 0 3-35.7A25 25 0 0 0 80 13a21 21 0 0 0-37 9.5A16 16 0 0 0 30 56Z"/>
        </svg>
      </div>
    );
  }

  if (palette === "cyber") {
    return (
      <div className="td-layer td-cyber" aria-hidden="true">
        <div className="td-cyber-scan"/>
        <span className="td-hud-bracket tl"/>
        <span className="td-hud-bracket tr"/>
        <span className="td-hud-bracket bl"/>
        <span className="td-hud-bracket br"/>
      </div>
    );
  }

  if (palette === "obsidian") {
    return (
      <div className="td-layer td-obsidian" aria-hidden="true">
        <div className="td-gold-line"/>
        <svg className="td-corner-tr td-gold-prism" viewBox="0 0 160 160" fill="none">
          <polygon points="120,14 148,42 120,70 92,42" stroke="currentColor" strokeWidth="1.2" opacity="0.34"/>
          <polygon points="120,24 138,42 120,60 102,42" stroke="currentColor" strokeWidth="0.9" opacity="0.22"/>
          <path d="M52 0L160 108M86 0L160 74" stroke="currentColor" strokeWidth="0.8" opacity="0.18"/>
        </svg>
      </div>
    );
  }

  if (palette === "crimson") {
    return (
      <div className="td-layer td-crimson" aria-hidden="true">
        <div className="td-mecha-stripe top"/>
        <div className="td-mecha-stripe bottom"/>
        <span className="td-mecha-reticle tr"/>
        <span className="td-mecha-reticle bl"/>
      </div>
    );
  }

  if (palette === "aurora") {
    return (
      <div className="td-layer td-aurora" aria-hidden="true">
        <div className="td-aurora-ribbon r1"/>
        <div className="td-aurora-ribbon r2"/>
        <span className="td-spark s1"/><span className="td-spark s2"/><span className="td-spark s3"/>
      </div>
    );
  }

  if (palette === "starry") {
    const stars = [
      { top: "11%", right: "17%", size: 15, delay: "0s" },
      { top: "20%", right: "9%", size: 10, delay: "1.1s" },
      { top: "7%", right: "32%", size: 11, delay: "2.3s" },
      { bottom: "18%", right: "10%", size: 14, delay: "0.6s" },
      { bottom: "11%", left: "22%", size: 12, delay: "1.8s" }
    ];
    return (
      <div className="td-layer td-starry" aria-hidden="true">
        <svg className="td-corner-tr td-moon-orbit" viewBox="0 0 220 180" fill="none">
          <ellipse cx="148" cy="64" rx="76" ry="26" transform="rotate(-18 148 64)" stroke="currentColor" strokeWidth="1.1" strokeDasharray="3 5" opacity="0.34"/>
          <path d="M168 68A24 24 0 0 1 138 38a24.5 24.5 0 1 0 30 30Z" fill="var(--motif-2, currentColor)" opacity="0.52"/>
        </svg>
        {stars.map((st, i) => (
          <svg
            key={i}
            className="td-twinkle td-star-gold"
            style={{ top: st.top, right: st.right, bottom: st.bottom, left: st.left, width: st.size, height: st.size, animationDelay: st.delay }}
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2l2.1 7.2L21 11.5l-6.9 2.3L12 21l-2.1-7.2L3 11.5l6.9-2.3L12 2Z"/>
          </svg>
        ))}
      </div>
    );
  }

  if (palette === "ocean") {
    const bubbles = [
      { left: "12%", size: 10, delay: "0s", dur: "11s" },
      { left: "28%", size: 7, delay: "-3.5s", dur: "14s" },
      { left: "66%", size: 12, delay: "-6s", dur: "13s" },
      { left: "84%", size: 8, delay: "-1.8s", dur: "10.5s" },
      { left: "92%", size: 14, delay: "-8s", dur: "15s" }
    ];
    return (
      <div className="td-layer td-ocean" aria-hidden="true">
        <svg className="td-ocean-waves" viewBox="0 0 1440 120" preserveAspectRatio="none">
          <path d="M0,56 C240,104 480,8 720,56 C960,104 1200,8 1440,56 L1440,120 L0,120 Z" fill="currentColor" opacity="0.11"/>
          <path d="M0,78 C300,32 600,114 900,66 C1140,28 1300,84 1440,68 L1440,120 L0,120 Z" fill="var(--motif-2, currentColor)" opacity="0.10"/>
        </svg>
        {bubbles.map((b, i) => (
          <span
            key={i}
            className="td-bubble"
            style={{ left: b.left, width: b.size, height: b.size, animationDelay: b.delay, animationDuration: b.dur }}
          />
        ))}
      </div>
    );
  }

  if (palette === "forest") {
    return (
      <div className="td-layer td-forest" aria-hidden="true">
        <div className="td-sunbeam"/>
        <svg className="td-corner-br td-fern" viewBox="0 0 220 220" fill="none">
          <path d="M206 226C184 166 154 114 106 66" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.34"/>
          <g fill="currentColor" opacity="0.25">
            <ellipse cx="144" cy="112" rx="18" ry="6" transform="rotate(-38 144 112)"/>
            <ellipse cx="164" cy="138" rx="20" ry="6.5" transform="rotate(-32 164 138)"/>
            <ellipse cx="180" cy="168" rx="21" ry="7" transform="rotate(-26 180 168)"/>
            <ellipse cx="122" cy="94" rx="15" ry="5" transform="rotate(34 122 94)"/>
            <ellipse cx="138" cy="126" rx="17" ry="5.5" transform="rotate(38 138 126)"/>
            <ellipse cx="156" cy="158" rx="18" ry="6" transform="rotate(42 156 158)"/>
          </g>
        </svg>
      </div>
    );
  }

  if (palette === "pixel") {
    return (
      <div className="td-layer td-pixel" aria-hidden="true">
        <svg className="td-px-sticker tr" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
          <rect x="6" y="1" width="4" height="2"/>
          <rect x="4" y="3" width="8" height="2"/>
          <rect x="2" y="5" width="12" height="4"/>
          <rect x="4" y="9" width="2" height="2"/>
          <rect x="10" y="9" width="2" height="2"/>
          <rect x="2" y="11" width="2" height="2"/>
          <rect x="12" y="11" width="2" height="2"/>
          <rect x="5" y="6" width="2" height="2" fill="var(--motif-2, #34D399)"/>
          <rect x="9" y="6" width="2" height="2" fill="var(--motif-2, #34D399)"/>
        </svg>
        <svg className="td-px-sticker br" viewBox="0 0 14 14" fill="var(--motif-2, currentColor)" shapeRendering="crispEdges">
          <rect x="6" y="1" width="2" height="12"/>
          <rect x="1" y="6" width="12" height="2"/>
          <rect x="4" y="4" width="6" height="6" opacity="0.6"/>
        </svg>
      </div>
    );
  }

  if (palette === "ink") {
    return (
      <div className="td-layer td-ink" aria-hidden="true">
        <svg className="td-ink-mountains" viewBox="0 0 1440 160" preserveAspectRatio="none">
          <path d="M0,160 L0,118 Q180,62 360,108 T740,86 T1120,104 T1440,76 L1440,160 Z" fill="currentColor" opacity="0.09"/>
          <path d="M0,160 L0,136 Q240,94 480,126 T960,104 T1440,124 L1440,160 Z" fill="currentColor" opacity="0.12"/>
        </svg>
        <div className="td-ink-seal">广职</div>
      </div>
    );
  }

  if (palette === "sunset") {
    return (
      <div className="td-layer td-sunset" aria-hidden="true">
        <div className="td-sunset-glow"/>
        <svg className="td-corner-tr td-sunset-sun" viewBox="0 0 220 170" fill="none">
          <circle cx="152" cy="58" r="34" fill="var(--motif-2, currentColor)" opacity="0.24"/>
          <circle cx="152" cy="58" r="21" fill="currentColor" opacity="0.22"/>
          <path d="M74 62c6-5 12-4 16 1 4-5 10-6 16-1M46 86c5-4 10-3 13 1 3-4 8-5 13-1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.34"/>
        </svg>
      </div>
    );
  }

  if (palette === "snow") {
    const flakes = [
      { left: "16%", delay: "0s", dur: "14s", scale: 0.9 },
      { left: "38%", delay: "-5s", dur: "18s", scale: 0.72 },
      { left: "62%", delay: "-9s", dur: "15.5s", scale: 1.05 },
      { left: "80%", delay: "-2.5s", dur: "13.5s", scale: 0.8 },
      { left: "92%", delay: "-7.2s", dur: "17s", scale: 0.92 }
    ];
    return (
      <div className="td-layer td-snow" aria-hidden="true">
        {flakes.map((f, i) => (
          <svg
            key={i}
            className="td-flake"
            style={{ left: f.left, animationDelay: f.delay, animationDuration: f.dur, "--s": f.scale }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25l-16.4 9.5"/>
          </svg>
        ))}
      </div>
    );
  }

  if (palette === "maple") {
    const leaves = [
      { left: "18%", delay: "0s", dur: "15s", scale: 0.92 },
      { left: "44%", delay: "-6s", dur: "18s", scale: 0.78 },
      { left: "72%", delay: "-3s", dur: "14.5s", scale: 1.02 },
      { left: "89%", delay: "-10s", dur: "16.5s", scale: 0.86 }
    ];
    return (
      <div className="td-layer td-maple" aria-hidden="true">
        {leaves.map((lf, i) => (
          <svg
            key={i}
            className="td-petal td-maple-leaf"
            style={{ left: lf.left, animationDelay: lf.delay, animationDuration: lf.dur, "--s": lf.scale }}
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2.5l2.2 4.6 3.8-1.4-1.3 4.3 4.3 1.4-3.7 2.8 1 3.3-5.3-1.4V21h-2v-4.9l-5.3 1.4 1-3.3L3 11.4 7.3 10 6 5.7l3.8 1.4L12 2.5Z"/>
          </svg>
        ))}
      </div>
    );
  }

  if (palette === "matrix") {
    const streams = [
      { left: "10%", delay: "0s", dur: "8.5s" },
      { left: "29%", delay: "-3.2s", dur: "10.5s" },
      { left: "54%", delay: "-5.8s", dur: "9.2s" },
      { left: "77%", delay: "-1.9s", dur: "7.8s" },
      { left: "93%", delay: "-4.6s", dur: "11s" }
    ];
    return (
      <div className="td-layer td-matrix" aria-hidden="true">
        {streams.map((st, i) => (
          <span
            key={i}
            className="td-code-drop"
            style={{ left: st.left, animationDelay: st.delay, animationDuration: st.dur }}
          />
        ))}
        <span className="td-hud-bracket tl"/>
        <span className="td-hud-bracket br"/>
      </div>
    );
  }

  if (palette === "vapor") {
    return (
      <div className="td-layer td-vapor" aria-hidden="true">
        <svg className="td-corner-tr td-vapor-sun" viewBox="0 0 180 150" fill="none">
          <defs>
            <linearGradient id="vaporSunGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F472B6"/>
              <stop offset="100%" stopColor="#22D3EE"/>
            </linearGradient>
          </defs>
          <circle cx="116" cy="64" r="40" fill="url(#vaporSunGrad)" opacity="0.26"/>
          <path d="M70 68h92M74 78h84M80 88h72M88 97h56" stroke="var(--canvas)" strokeWidth="2.8"/>
        </svg>
        <div className="td-vapor-horizon"/>
      </div>
    );
  }

  if (palette === "strawberry") {
    const hearts = [
      { top: "14%", right: "7%", size: 15, delay: "0s" },
      { top: "27%", right: "14%", size: 11, delay: "1.2s" },
      { bottom: "15%", right: "9%", size: 14, delay: "0.6s" },
      { bottom: "24%", left: "21%", size: 11, delay: "1.9s" }
    ];
    return (
      <div className="td-layer td-strawberry" aria-hidden="true">
        <div className="td-glow td-straw-g1"/>
        {hearts.map((h, i) => (
          <svg
            key={i}
            className="td-twinkle"
            style={{ top: h.top, right: h.right, bottom: h.bottom, left: h.left, width: h.size, height: h.size, animationDelay: h.delay }}
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 21s-7-4.5-9.2-8.7C1 8.8 3.2 5 6.8 5c2 0 3.7 1.1 5.2 2.8C13.5 6.1 15.2 5 17.2 5c3.6 0 5.8 3.8 4 7.3C19 16.5 12 21 12 21Z"/>
          </svg>
        ))}
      </div>
    );
  }

  if (palette === "cream") {
    return (
      <div className="td-layer td-cream" aria-hidden="true">
        <div className="td-glow td-cream-g1"/>
        <svg className="td-corner-tr td-cream-sun" viewBox="0 0 160 140" fill="none">
          <circle cx="116" cy="46" r="22" fill="var(--motif-2, currentColor)" opacity="0.22"/>
          <circle cx="116" cy="46" r="34" stroke="var(--motif-2, currentColor)" strokeWidth="1.2" strokeDasharray="4 6" opacity="0.34"/>
        </svg>
        <span className="td-orb td-c-o1"/>
        <span className="td-orb td-c-o2"/>
      </div>
    );
  }

  return null;
});
