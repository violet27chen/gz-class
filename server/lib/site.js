// 官网首页（单页静态 HTML，由 Worker 在 / 直接提供）
// 版本与下载信息实时读取 /api/update，安装包经 /api/download/:platform 分流（CNB 优先）
//
// 文件结构：
//   ICON / LOGO      图标字节与 <img> 片段
//   STYLES           首页样式（浅色主体 + 深色功能区）
//   BODY             首页骨架
//   SCRIPT           首页交互（下载面板、更新日志、滚动动效）
//   privacyPage()    /privacy 隐私政策页
//   handleSite()     路由分发
import { CORS_HEADERS, escapeHtml } from "./common.js";
import { ICON_PNG_B64 } from "./icon.js";
import PRIVACY_MARKDOWN from "./privacyContent.js";

// ───────────────────────────── 图标 ─────────────────────────────

let iconBytes = null;
function getIconBytes() {
  if (!iconBytes) iconBytes = Uint8Array.from(atob(ICON_PNG_B64), (c) => c.charCodeAt(0));
  return iconBytes;
}

// logo 与软件图标统一走同一份图标字节：线上 /icon.png 由 handleIcon 提供，
// 离线 / file:// 等取不到绝对路径的环境回退到同一张 PNG 的内联 data URI。
// 数据只在 head 里放一次，三处 <img> 共用，避免把 base64 重复塞进 HTML。
const ICON_DATA_URI = "data:image/png;base64," + ICON_PNG_B64;
const LOGO_IMG =
  '<img src="/icon.png" alt="" width="192" height="192" decoding="async" ' +
  `onerror="this.onerror=null;this.src=window.__GZ_ICON__">`;

// ───────────────────────────── 样式 ─────────────────────────────

const STYLES = String.raw`
:root{
  --bg:#ffffff;--bg2:#f5f5f7;--ink:#1d1d1f;--sub:#6e6e73;--line:#d2d2d7;
  --blue:#0071e3;--blue-h:#0077ed;--link:#0066cc;
  --dark:#000000;--dark2:#1d1d1f;--dark3:#2c2c2e;--dink:#f5f5f7;--dsub:#a1a1a6;
  --ease:cubic-bezier(.28,.11,.32,1);
  --font:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
}
*{box-sizing:border-box;margin:0}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{font-family:var(--font);color:var(--ink);background:var(--bg);font-size:17px;line-height:1.47;overflow-x:hidden;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;position:relative}
a{color:inherit;text-decoration:none}
ul{list-style:none}
.wrap{max-width:1080px;margin:0 auto;padding:0 22px}
.bg2{background:var(--bg2)}
.pad{padding:120px 0}

/* 通用标题 */
.eyebrow{font-size:clamp(17px,2vw,21px);font-weight:600;color:var(--sub);text-align:center}
h2.big{font-size:clamp(34px,5.4vw,56px);line-height:1.08;letter-spacing:-.01em;font-weight:600;text-align:center;margin-top:10px}
.sec-sub{text-align:center;color:var(--sub);font-size:clamp(17px,2vw,21px);line-height:1.55;margin:18px auto 0;max-width:32em}

/* 按钮与链接 */
.pill{display:inline-flex;align-items:center;justify-content:center;border-radius:999px;background:var(--blue);color:#fff;font-weight:400;transition:background .2s,transform .2s}
.pill:hover{background:var(--blue-h)}
.pill:active{transform:scale(.97)}
.pill.sm{padding:4px 12px;font-size:12px;margin-left:8px}
.pill.lg{padding:12px 24px;font-size:17px}
.tl{color:var(--link);font-size:17px}
.tl::after{content:" \203A"}
.tl:hover{text-decoration:underline}

/* 导航 */
nav{position:fixed;top:0;left:0;right:0;z-index:50;height:48px;background:rgba(255,255,255,.8);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);border-bottom:1px solid transparent;transition:border-color .3s}
nav.sc{border-bottom-color:rgba(0,0,0,.1)}
nav .in{max-width:1024px;height:100%;margin:0 auto;padding:0 22px;display:flex;align-items:center;gap:6px}
nav .brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;margin-right:auto}
nav .brand img{width:22px;height:22px;border-radius:6px}
nav a.l{padding:0 10px;font-size:12px;color:rgba(0,0,0,.8);transition:color .2s}
nav a.l:hover{color:#000}

/* ── 首屏 ── */
.hero{padding:112px 0 0;text-align:center;background:var(--bg)}
.hero .ic0{width:72px;height:72px;margin:0 auto 22px;filter:drop-shadow(0 8px 16px rgba(0,0,0,.18))}
.hero .ic0 img{width:100%;height:100%;display:block}
.hero h1{font-size:clamp(46px,8.4vw,92px);line-height:1.05;letter-spacing:-.015em;font-weight:600}
.hero .lead1{margin:18px auto 0;font-size:clamp(21px,3vw,28px);line-height:1.25;font-weight:400}
.hero .lead2{margin:12px auto 0;font-size:17px;color:var(--sub);line-height:1.6}
.cta{display:flex;flex-wrap:wrap;gap:12px 26px;align-items:center;justify-content:center;margin-top:28px}
.ver{margin-top:14px;font-size:12px;color:var(--sub)}

/* 应用窗口示意 */
.stagew{position:relative;margin-top:60px;padding:0 22px 110px}
.win{max-width:1000px;margin:0 auto;border-radius:20px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.06),0 30px 80px rgba(0,0,0,.16);overflow:hidden;transform-origin:50% 100%;will-change:transform;text-align:left}
.win .bar{display:flex;align-items:center;gap:7px;padding:13px 18px;background:#fafafa;border-bottom:1px solid #ececf0}
.win .bar b{width:11px;height:11px;border-radius:50%;background:#ff5f57}
.win .bar b:nth-child(2){background:#febc2e}
.win .bar b:nth-child(3){background:#28c840}
.win .bar span{margin-left:10px;font-size:12px;color:var(--sub)}
.win .body{display:grid;grid-template-columns:176px 1fr;gap:18px;padding:18px}

.side{display:flex;flex-direction:column;gap:14px}
.cal{border-radius:12px;background:var(--bg2);padding:12px 10px}
.cal-h{font-size:12px;font-weight:600;text-align:center;margin-bottom:8px}
.cal-g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;font-size:10px;text-align:center;color:var(--sub)}
.cal-g i{font-style:normal;padding:3px 0;border-radius:5px}
.cal-g i.o{opacity:.35}
.cal-g i.on{background:var(--blue);color:#fff;font-weight:600}
.side-nav{display:flex;flex-direction:column;gap:2px;font-size:13px}
.side-nav span{padding:8px 12px;border-radius:10px;color:var(--sub)}
.side-nav span.on{background:var(--bg2);color:var(--ink);font-weight:600}

.tt{display:grid;grid-template-columns:52px repeat(5,minmax(0,1fr));gap:6px}
.tt .dh{padding:7px 4px;border-radius:10px;text-align:center;line-height:1.25}
.tt .dh span{display:block;font-size:11px;color:var(--sub)}
.tt .dh b{font-size:16px;font-weight:600}
.tt .dh.on{background:var(--bg2)}
.tt .dh.on b{color:var(--blue)}
.tt .tm{padding-top:5px;font-size:11px;color:var(--sub);line-height:1.3}
.tt .tm b{display:block;font-weight:600;color:var(--ink);font-size:12px}
.tt .c{border-radius:10px;padding:8px 9px;min-height:62px;display:flex;flex-direction:column;gap:2px;line-height:1.3}
.tt .c b{font-size:13px;font-weight:600}
.tt .c span{font-size:11px;color:rgba(0,0,0,.58)}
.tt .x{border-radius:10px;background:var(--bg2);opacity:.55;min-height:62px}
.tt .brk{grid-column:2/-1;display:flex;align-items:center;justify-content:center;height:26px;border-radius:8px;background:var(--bg2);font-size:11px;color:var(--sub)}
.c1{background:#ffd9d9}.c2{background:#d6ebff}.c3{background:#e6dcff}.c4{background:#d4f5e3}.c5{background:#ffe9c7}

.next-float{position:absolute;right:max(22px,calc(50% - 500px));bottom:70px;width:252px;padding:16px 18px;border-radius:18px;background:rgba(255,255,255,.86);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);box-shadow:0 0 0 1px rgba(0,0,0,.06),0 18px 40px rgba(0,0,0,.18);text-align:left}
.next-float .k{font-size:11px;font-weight:600;color:var(--blue);letter-spacing:.04em}
.next-float .n{display:flex;align-items:baseline;gap:6px;margin-top:2px}
.next-float .n b{font-size:38px;font-weight:600;letter-spacing:-.02em;line-height:1}
.next-float .n span{font-size:14px;color:var(--sub)}
.next-float .d{margin-top:6px;font-size:13px;color:var(--sub)}

/* ── 项目：四个入口汇成一处 ── */
.conv{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:58px;margin-top:60px}
.conv-col{display:flex;flex-direction:column;gap:12px}
.conv-col li{position:relative;display:flex;align-items:center;gap:12px;padding:14px 18px;border-radius:16px;background:radial-gradient(420px circle at var(--mx,50%) var(--my,50%),rgba(0,113,227,calc(var(--so,0)*.12)),transparent 62%) #fff;box-shadow:0 0 0 1px rgba(0,0,0,.05);transition:box-shadow .3s,transform .3s var(--ease)}
.conv-col li:hover{--so:1;transform:translateY(-2px);box-shadow:0 0 0 1px rgba(0,113,227,.2),0 12px 28px rgba(0,0,0,.08)}
.conv-col li b{font-size:16px;font-weight:600}
.conv-col li small{display:block;font-size:13px;color:var(--sub);margin-top:1px}
.conv-col li i{flex:none;width:10px;height:10px;border-radius:50%}
.conv-col.src li{justify-content:flex-end;text-align:right;flex-direction:row-reverse}
.conv-mid{display:flex;flex-direction:column;align-items:center;gap:10px}
.conv-mid .ring{display:grid;place-items:center;width:104px;height:104px;border-radius:28px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.05),0 16px 36px rgba(0,0,0,.12)}
.conv-mid .ring img{width:64px;height:64px;border-radius:16px}
.conv-mid span{font-size:13px;font-weight:600;color:var(--sub)}

.chapters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin-top:64px;padding-top:40px;border-top:1px solid var(--line)}
.chap .no{font-size:13px;font-weight:600;color:var(--blue);letter-spacing:.04em}
.chap h3{font-size:21px;line-height:1.25;font-weight:600;margin:10px 0 12px}
.chap p{color:var(--sub);font-size:15px;line-height:1.75}

/* ── 核心功能（深色） ── */
.dark{background:var(--dark);color:var(--dink);padding:120px 0 100px}
.dark .eyebrow{color:var(--dsub)}
.dark h2.big{color:#fff}
.dark .sec-sub{color:var(--dsub)}
.frow{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:64px;padding:64px 0}
.frow.rev .ftx{order:2}
.fnum{display:block;font-size:13px;font-weight:600;letter-spacing:.06em;color:var(--dsub)}
.ftx h3{font-size:clamp(30px,4vw,44px);line-height:1.1;letter-spacing:-.015em;font-weight:600;color:#fff;margin:10px 0 16px}
.ftx p{color:var(--dsub);font-size:17px;line-height:1.7;max-width:26em}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}
.chips li{padding:6px 14px;border-radius:999px;background:var(--dark3);color:var(--dink);font-size:14px}
.fvis{display:grid;place-items:center}
.card-d{width:100%;max-width:480px;padding:26px;border-radius:28px;background:var(--dark2);box-shadow:0 0 0 1px rgba(255,255,255,.08),0 30px 60px rgba(0,0,0,.5)}

.nx{display:flex;align-items:center;gap:16px}
.nx .big{font-size:52px;font-weight:600;letter-spacing:-.02em;color:#2997ff;line-height:1}
.nx .t{font-weight:600;font-size:19px;color:#fff}
.nx .s{color:var(--dsub);font-size:14px;margin-top:3px}
.tl-list{margin-top:20px;display:grid;gap:8px}
.tl-list li{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;font-weight:600;font-size:15px;color:var(--ink)}
.tl-list li span{margin-left:auto;font-weight:400;font-size:12px;opacity:.72}
.tl-list li em{font-style:normal;font-weight:400;font-size:12px;opacity:.72}
.tl-list li.brk{background:var(--dark3);color:var(--dsub);font-weight:400}

.bub{max-width:86%;padding:11px 15px;border-radius:20px;font-size:15px;line-height:1.55;margin-bottom:10px}
.bub.u{margin-left:auto;background:var(--blue);color:#fff;border-bottom-right-radius:6px}
.bub.a{background:var(--dark3);color:var(--dink);border-bottom-left-radius:6px}
.tools{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 12px}
.tools span{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:rgba(48,209,88,.14);color:#30d158;font-size:12px}
.tools span::before{content:"";width:5px;height:5px;border-radius:50%;background:#30d158}

.mapsv{width:100%;height:auto;display:block;border-radius:16px;background:#161618}
.steps{margin-top:14px;display:grid;gap:6px;font-size:14px;color:var(--dsub)}
.steps li{display:flex;gap:10px}
.steps li b{flex:none;width:18px;height:18px;border-radius:50%;background:var(--dark3);color:var(--dink);font-size:11px;font-weight:600;display:grid;place-items:center}

.radar{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.radar i{aspect-ratio:1.3;border-radius:8px;background:var(--dark3)}
.radar i.p{background:#2a5a9a}
.radar i.f{background:#30d158}
.radar-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;font-size:13px;color:var(--dsub)}
.members{display:flex}
.members i{width:22px;height:22px;border-radius:50%;margin-left:-6px;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:600;color:#fff;box-shadow:0 0 0 2px var(--dark2)}
.members i:first-child{margin-left:0}
.legend{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:14px;font-size:12px;color:var(--dsub)}
.legend b{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;vertical-align:0}

/* ── 数据 ── */
.stats{display:grid;grid-template-columns:repeat(4,1fr);max-width:1080px;margin:0 auto;padding:100px 22px;text-align:center}
.stats>div{padding:0 18px;border-left:1px solid var(--line)}
.stats>div:first-child{border-left:0}
.stats b{display:block;font-size:clamp(48px,7vw,84px);font-weight:600;letter-spacing:-.02em;line-height:1.05}
.stats span{color:var(--sub);font-size:17px}

/* ── 更多能力 ── */
.bento{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin-top:64px}
.card{background:#fff;border-radius:28px;padding:40px;display:flex;flex-direction:column;min-height:260px}
.card.wide{grid-column:1/-1;flex-direction:row;align-items:center;gap:40px}
.card .ic{flex:none;width:40px;height:40px;margin-bottom:20px}
.card.wide .ic{margin-bottom:0}
.card .ic svg{width:100%;height:100%;stroke:var(--blue);fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.card h3{font-size:clamp(22px,2.6vw,28px);line-height:1.2;font-weight:600;margin-bottom:10px}
.card p{color:var(--sub);font-size:17px;line-height:1.7}
.card .tx{flex:1;min-width:0}
.card .viz{flex:none;display:flex;flex-wrap:wrap;gap:8px;max-width:360px;justify-content:flex-end}
.tag{padding:7px 14px;border-radius:999px;background:var(--bg2);font-size:14px;color:var(--ink)}
.note-stack{display:grid;gap:8px;width:100%;max-width:360px}
.note-stack div{display:flex;align-items:center;gap:10px;padding:11px 14px;border-radius:14px;background:var(--bg2);font-size:14px}
.note-stack div i{flex:none;width:8px;height:8px;border-radius:50%}
.note-stack div em{font-style:normal;color:var(--sub);font-size:12px;margin-left:auto}
.swatches{display:flex;gap:10px}
.swatches i{width:44px;height:44px;border-radius:12px;box-shadow:0 0 0 1px rgba(0,0,0,.06)}

/* ── 下载 ── */
.dl{max-width:760px;margin:56px auto 0}
.seg{display:flex;width:fit-content;max-width:100%;margin:0 auto 28px;padding:3px;border-radius:999px;background:#e8e8ed}
.seg button{border:0;background:none;color:var(--ink);padding:8px 22px;border-radius:999px;font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;transition:background .25s,box-shadow .25s}
.seg button.on{background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.18)}
@media(max-width:480px){#tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;width:100%;border-radius:16px}#tabs button{min-width:0;padding:8px 2px}}
.pk{border-top:1px solid var(--line)}
.pk a,.pk div.no{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:20px 4px;border-bottom:1px solid var(--line)}
.pk .t{font-weight:600;font-size:17px;display:flex;align-items:center;gap:8px}
.pk .rec{padding:2px 8px;border-radius:999px;background:rgba(0,113,227,.1);color:var(--blue);font-size:11px;font-weight:600}
.pk .s{font-size:14px;color:var(--sub);margin-top:2px}
.pk .go{flex:none;padding:7px 18px;border-radius:999px;background:var(--blue);color:#fff;font-size:14px;transition:background .2s}
.pk a:hover .go{background:var(--blue-h)}
.pk div.no{opacity:.45}
.pk div.no .go{background:#e8e8ed;color:var(--sub)}
.note{margin-top:20px;font-size:13px;color:var(--sub);line-height:1.7;text-align:center}

/* ── 隐私 ── */
.priv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;margin-top:64px}
.priv .card{min-height:0;padding:34px 32px}
.priv h3{font-size:22px;line-height:1.2;font-weight:600;margin-bottom:10px}
.priv p{color:var(--sub);font-size:16px;line-height:1.7}
.priv a{color:var(--link)}
.priv a:hover{text-decoration:underline}

/* ── 更新日志 ── */
.cl-wrap{display:grid;grid-template-columns:200px 1fr;gap:40px;align-items:start;margin-top:56px}
.cl-side{position:sticky;top:76px}
.cl-ver{font-size:clamp(30px,4vw,40px);font-weight:600;letter-spacing:-.01em;line-height:1.1}
.cl-date{margin-top:6px;font-size:14px;color:var(--sub)}
.cl-side .tl{display:inline-block;margin-top:16px;font-size:14px}
.cl{background:var(--bg2);border-radius:24px;color:var(--sub);line-height:1.75;font-size:15.5px;max-height:520px;overflow:auto;padding:32px 36px}
.cl h3{color:var(--ink);font-size:21px;line-height:1.3;margin:26px 0 8px;font-weight:600}
.cl h3:first-child{margin-top:0}
.cl h4{color:var(--ink);font-size:17px;margin:16px 0 6px;font-weight:600}
.cl p{margin:6px 0}
.cl ul,.cl ol{margin:6px 0 12px;padding-left:22px;list-style:revert}
.cl li{padding:2px 0 2px 2px}
.cl strong{color:var(--ink);font-weight:600}
.cl code{padding:1px 6px;border-radius:6px;background:#e8e8ed;font-size:.9em}

/* ── 页脚 ── */
footer{background:var(--bg2);border-top:1px solid var(--line);color:var(--sub);font-size:12px;text-align:center;padding:34px 22px calc(34px + env(safe-area-inset-bottom));line-height:1.8}
footer .repo-link{display:inline-grid;place-items:center;width:34px;height:34px;margin:10px 8px 0;border-radius:50%;color:var(--sub);vertical-align:middle;transition:color .2s}
footer .repo-link:hover{color:var(--ink)}
footer .repo-link svg{width:20px;height:20px;fill:currentColor}

/* ── 滚动出现 ── */
.rv{opacity:0;transform:translateY(28px);filter:blur(10px);transition:opacity .9s var(--ease),transform .9s var(--ease),filter .9s var(--ease);transition-delay:var(--d,0s)}
.rv.in{opacity:1;transform:none;filter:none}

/* 汇聚图连线：SVG 精确连接卡片与中心图标 */
.conv{position:relative}
.conv-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;overflow:visible}
.conv-lines path{fill:none;stroke:#9ab8d8;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;opacity:.9}
.conv-lines path.main{stroke:var(--blue);stroke-width:2}
.conv-lines circle{fill:#fff;stroke:var(--blue);stroke-width:2;opacity:1}
.conv.in .conv-mid .ring{animation:ringPulse 2.4s ease-out .5s 2}
@keyframes ringPulse{0%,100%{box-shadow:0 0 0 1px rgba(0,113,227,.05),0 16px 36px rgba(0,0,0,.12)}50%{box-shadow:0 0 0 1px rgba(0,113,227,.5),0 0 0 10px rgba(0,113,227,.08),0 16px 36px rgba(0,0,0,.12)}}
.conv-mid{z-index:2}
.conv-col{position:relative;z-index:2}

/* ── 高级动效 ── */
/* 顶部滚动进度条 */
#prog{position:fixed;top:0;left:0;z-index:60;width:100%;height:2px;transform-origin:0 50%;transform:scaleX(0);background:linear-gradient(90deg,#2997ff,#bf5af2);pointer-events:none}

/* 首屏极光背景 */
.hero{position:relative;overflow:hidden}
.hero .wrap,.hero .stagew{position:relative;z-index:1}
.aur{position:absolute;inset:0;z-index:0;overflow:hidden;pointer-events:none}
.aur i{position:absolute;border-radius:50%;filter:blur(90px);animation:aur 20s ease-in-out infinite alternate}
.aur i:nth-child(1){width:560px;height:560px;left:-10%;top:-200px;background:#8cc8ff;opacity:.55}
.aur i:nth-child(2){width:480px;height:480px;right:-8%;top:-40px;background:#cdb0ff;opacity:.5;animation-delay:-7s}
.aur i:nth-child(3){width:400px;height:400px;left:36%;top:560px;background:#a9f2d2;opacity:.38;animation-delay:-13s}
@keyframes aur{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(46px,34px,0) scale(1.16)}}

/* 主标题流动渐变：以墨色为主，一道高光缓慢扫过 */
.hero h1{background:linear-gradient(100deg,#1d1d1f 0%,#1d1d1f 38%,#0071e3 50%,#bf5af2 58%,#1d1d1f 70%,#1d1d1f 100%);background-size:260% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent;animation:shine 11s ease-in-out infinite alternate}
@keyframes shine{from{background-position:130% 50%}to{background-position:-30% 50%}}

/* 窗口 3D 倾斜与高光 */
.stagew{perspective:1800px}
.win{position:relative;transform:translateY(var(--ty,0px)) scale(var(--sc,1)) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))}
.win::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:radial-gradient(620px circle at var(--gx,50%) var(--gy,0%),rgba(255,255,255,.55),transparent 58%);opacity:var(--gl,0);transition:opacity .45s;mix-blend-mode:soft-light}

/* 聚光灯卡片 */
.spot{position:relative}
.spot::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:0;transition:opacity .4s;background:radial-gradient(420px circle at var(--mx,50%) var(--my,50%),rgba(0,113,227,.11),transparent 62%)}
.spot::after{content:"";position:absolute;inset:0;border-radius:inherit;padding:1px;pointer-events:none;opacity:0;transition:opacity .4s;background:radial-gradient(280px circle at var(--mx,50%) var(--my,50%),rgba(0,113,227,.55),transparent 62%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.spot:hover::before,.spot:hover::after{opacity:1}
.dark .spot::before{background:radial-gradient(460px circle at var(--mx,50%) var(--my,50%),rgba(255,255,255,.14),transparent 62%)}
.dark .spot::after{background:radial-gradient(320px circle at var(--mx,50%) var(--my,50%),rgba(255,255,255,.75),transparent 62%)}

/* 主按钮：磁吸 + 扫光 */
.pill.lg{position:relative;overflow:hidden;transition:background .2s,transform .28s var(--ease)}
.pill.lg::after{content:"";position:absolute;top:0;bottom:0;left:-130%;width:60%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.5),transparent);transform:skewX(-18deg);animation:sweep 4.6s ease-in-out infinite;pointer-events:none}
@keyframes sweep{0%,58%{left:-130%}100%{left:170%}}

/* 统计数字渐变 */
.stats b{background:linear-gradient(180deg,#1d1d1f 35%,#0071e3 130%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent}

/* ── 响应式 ── */
@media(max-width:1024px){
  .frow{gap:40px}
  .chapters{grid-template-columns:repeat(2,minmax(0,1fr))}
  .card.wide{gap:28px}
  .cl-wrap{grid-template-columns:1fr;gap:20px}
  .cl-side{position:static;display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px}
  .cl-side .tl{margin-top:0}
}
@media(max-width:860px){
  html{scroll-behavior:auto}
  nav a.l{display:none}
  .hero{padding-top:92px}
  .stagew{margin-top:44px;padding-bottom:84px}
  .win .body{grid-template-columns:1fr}
  .side{display:none}
  .next-float{position:static;width:auto;max-width:440px;margin:16px auto 0}
  .pad,.dark{padding:84px 0}
  .conv{grid-template-columns:1fr;gap:18px;margin-top:44px}
  .conv-col{flex-direction:row;flex-wrap:wrap}
  .conv-col li{flex:1 1 44%}
  .conv-col.src li{justify-content:flex-start;text-align:left;flex-direction:row}
  .conv-lines{display:none}
  .conv-col li small{display:none}
  .chapters{margin-top:44px;padding-top:32px;gap:28px 20px}
  .frow{grid-template-columns:1fr;gap:28px;padding:44px 0}
  .frow.rev .ftx{order:0}
  .stats{grid-template-columns:repeat(2,1fr);row-gap:40px;padding:80px 22px}
  .stats>div{border-left:0;padding:0}
  .bento{margin-top:44px;gap:14px}
  .card{min-height:0;padding:30px 26px;border-radius:24px}
  .card.wide{flex-direction:column;align-items:flex-start;gap:20px}
  .card .viz{justify-content:flex-start;max-width:none}
  .priv{grid-template-columns:1fr;gap:14px;margin-top:44px}
  .dl{margin-top:36px}
  .rv{transition-duration:.6s}
}
@media(max-width:560px){
  .wrap{padding:0 18px}
  .hero .ic0{width:64px;height:64px;margin-bottom:18px}
  .cta{flex-direction:column;gap:14px}
  .win{border-radius:16px}
  .win .bar{padding:11px 14px}
  .win .body{padding:12px}
  .tt{grid-template-columns:42px repeat(5,minmax(0,1fr));gap:4px}
  .tt .c{min-height:50px;padding:5px 6px;border-radius:8px}
  .tt .c b{font-size:11px}
  .tt .c span{display:none}
  .tt .x{min-height:50px;border-radius:8px}
  .tt .dh b{font-size:14px}
  .tt .brk{height:22px;font-size:10px}
  .chapters{grid-template-columns:1fr}
  .card-d{padding:20px;border-radius:22px}
  .nx .big{font-size:42px}
  .nx .t{font-size:18px}
  .bub{font-size:14px;padding:10px 13px}
  .tl-list li{padding:11px 13px;font-size:14px}
  .seg{width:100%}
  .seg button{flex:1;padding:8px 4px;font-size:13px}
  .pk a,.pk div.no{padding:16px 0}
  .cl{padding:22px 20px;font-size:14.5px;border-radius:20px;max-height:420px}
  .stats span{font-size:15px}
  .swatches i{width:36px;height:36px}
}
@media(prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  *{animation:none!important;transition:none!important}
  .rv{opacity:1;transform:none;filter:none}
  #prog,.aur{display:none}
  .hero h1,.stats b{background:none;-webkit-text-fill-color:currentColor;color:inherit}
  .win::after,.spot::before,.spot::after,.pill.lg::after{display:none}
}
`;

// ───────────────────────────── 页面骨架 ─────────────────────────────

const BODY = String.raw`
<i id="prog" aria-hidden="true"></i>
<nav id="nav"><div class="in">
  <a class="brand" href="/">__LOGO__<span>广职课表</span></a>
  <a class="l" href="#project">项目</a>
  <a class="l" href="#features">功能</a>
  <a class="l" href="#privacy">隐私</a>
  <a class="l" href="#changelog">更新</a>
  <a class="pill sm" href="#download">下载</a>
</div></nav>

<section class="hero">
  <div class="aur" aria-hidden="true"><i></i><i></i><i></i></div>
  <div class="wrap">
    <div class="ic0">__LOGO__</div>
    <h1>你的课表<br>清澈而简单</h1>
    <p class="lead1">面向广西职业技术大学在校学生</p>
    <p class="lead2">独立开发 · 免费开源 · 非学校官方应用<br>教务导入 · 校园导航 · 学习通提醒 一处完成</p>
    <div class="cta">
      <a id="mainDl" class="pill lg" href="#download">下载广职课表</a>
      <a class="tl" href="#features">了解功能</a>
    </div>
    <div class="ver" id="ver">正在获取最新版本</div>
  </div>

  <div class="stagew">
    <div class="win" id="win">
      <div class="bar"><b></b><b></b><b></b><span>广职课表 · 2026 秋季第 15 周</span></div>
      <div class="body">
        <aside class="side">
          <div class="cal">
            <div class="cal-h">2026 年 12 月</div>
            <div class="cal-g" id="cal"></div>
          </div>
          <div class="side-nav"><span class="on">课表</span><span>AI 助手</span><span>校园导航</span><span>空课雷达</span><span>学习通</span><span>导出</span></div>
        </aside>
        <div class="tt">
          <div class="tm"></div>
          <div class="dh"><span>周一</span><b>7</b></div>
          <div class="dh on"><span>周二</span><b>8</b></div>
          <div class="dh"><span>周三</span><b>9</b></div>
          <div class="dh"><span>周四</span><b>10</b></div>
          <div class="dh"><span>周五</span><b>11</b></div>

          <div class="tm"><b>08:00</b>至 09:25</div>
          <div class="c c2"><b>高等数学</b><span>2-301 · 2 楼</span></div>
          <div class="c c1"><b>大学英语</b><span>实训楼 2</span></div>
          <div class="x"></div>
          <div class="c c4"><b>程序设计</b><span>1-405 · 4 楼</span></div>
          <div class="x"></div>

          <div class="tm"><b>09:45</b>至 11:10</div>
          <div class="x"></div>
          <div class="c c3"><b>思政课</b><span>1-201 · 2 楼</span></div>
          <div class="c c2"><b>线性代数</b><span>2-301 · 2 楼</span></div>
          <div class="x"></div>
          <div class="c c5"><b>数据库</b><span>产教融合楼</span></div>

          <div class="brk">午休 11:10 – 14:00</div>

          <div class="tm"><b>14:00</b>至 15:25</div>
          <div class="c c4"><b>程序设计</b><span>1-405 · 4 楼</span></div>
          <div class="x"></div>
          <div class="c c4"><b>人工智能</b><span>产教融合楼</span></div>
          <div class="c c5"><b>体育</b><span>田径场</span></div>
          <div class="x"></div>

          <div class="tm"><b>15:45</b>至 17:10</div>
          <div class="x"></div>
          <div class="c c3"><b>计算机网络</b><span>1-405 · 4 楼</span></div>
          <div class="x"></div>
          <div class="x"></div>
          <div class="c c1"><b>劳动教育</b><span>2-201 · 2 楼</span></div>

          <div class="brk">傍晚休息 17:10 – 19:00</div>

          <div class="tm"><b>19:00</b>至 20:25</div>
          <div class="x"></div>
          <div class="x"></div>
          <div class="c c3"><b>公共选修</b><span>2-105 · 1 楼</span></div>
          <div class="x"></div>
          <div class="x"></div>
        </div>
      </div>
    </div>
    <div class="next-float">
      <div class="k">下节课</div>
      <div class="n"><b>17</b><span>分钟后上课</span></div>
      <div class="d">大学英语 · 实训楼 2 · 2 楼</div>
    </div>
  </div>
</section>

<section class="pad bg2" id="project"><div class="wrap">
  <p class="eyebrow rv">项目</p>
  <h2 class="big rv">从四个入口，汇成一个界面</h2>
  <p class="sec-sub rv">校园信息原本散落在不同地方<br>我们把它们接到同一处，按本校的校历和作息算准</p>

  <div class="conv rv">
    <svg class="conv-lines" aria-hidden="true"></svg>
    <ul class="conv-col src">
      <li class="gl"><i style="background:#2997ff"></i><div><b>教务系统</b><small>课表 · 校历 · 作息</small></div></li>
      <li class="gl"><i style="background:#bf5af2"></i><div><b>学习通</b><small>任务 · 作业 · 资料</small></div></li>
      <li class="gl"><i style="background:#30d158"></i><div><b>班群通知</b><small>调课 · 活动 · 截止</small></div></li>
      <li class="gl"><i style="background:#ff9f0a"></i><div><b>校园地图</b><small>楼宇 · 教室 · 路线</small></div></li>
    </ul>
    <div class="conv-mid">
      <div class="ring">__LOGO__</div>
      <span>广职课表</span>
    </div>
    <ul class="conv-col out">
      <li class="gl"><i style="background:#2997ff"></i><div><b>今天有什么课</b><small>周次与节次自动算好</small></div></li>
      <li class="gl"><i style="background:#bf5af2"></i><div><b>还有什么没做</b><small>任务与资料一处查看</small></div></li>
      <li class="gl"><i style="background:#30d158"></i><div><b>什么时候该出发</b><small>课前提醒与调课推送</small></div></li>
      <li class="gl"><i style="background:#ff9f0a"></i><div><b>教室怎么走</b><small>校内路网步行导航</small></div></li>
    </ul>
  </div>

  <div class="chapters">
    <div class="chap rv"><span class="no">01</span><h3>背景和痛点</h3><p>教务查课、学习通查作业、班群看通知、地图找教室。每件事都要单独打开一个入口，临时调课还容易漏掉。</p></div>
    <div class="chap rv"><span class="no">02</span><h3>服务对象和目标</h3><p>面向广西职业技术大学在校学生。少手工整理课程，随时查课、找教室、管理学习任务。</p></div>
    <div class="chap rv"><span class="no">03</span><h3>实现方式</h3><p>React 共用一套界面，覆盖 Electron 桌面端、Android 原生端与飞牛 fnOS 网页端，连接教务、学习通与校内路网。</p></div>
    <div class="chap rv"><span class="no">04</span><h3>项目特色</h3><p>按本校校历和作息计算周次，从教室号解析楼层并衔接语音导航，课程、任务与多人空课互相联动。</p></div>
  </div>
</div></section>

<section class="dark" id="features"><div class="wrap">
  <p class="eyebrow rv">核心功能</p>
  <h2 class="big rv">从看课表，到走进教室</h2>
  <p class="sec-sub rv">四个最常用的场景，做成打开就能用的样子</p>

  <div class="frow rv">
    <div class="ftx">
      <span class="fnum">01 课表</span>
      <h3>一眼看清今天</h3>
      <p>周视图、日视图与全部周随时切换，午休和傍晚休息独立成行，下节课倒计时一直在手边。</p>
      <ul class="chips"><li>周视图</li><li>日视图</li><li>全部周</li><li>下节课倒计时</li></ul>
    </div>
    <div class="fvis"><div class="card-d spot">
      <div class="nx"><div class="big">17</div><div><div class="t">分钟后上课</div><div class="s">大学英语 · 实训楼 2 · 2 楼</div></div></div>
      <ul class="tl-list">
        <li class="c1">大学英语<em>实训楼 2</em><span>08:00 – 09:25</span></li>
        <li class="c3">思政课<em>1-201</em><span>09:45 – 11:10</span></li>
        <li class="brk">午休<span>11:10 – 14:00</span></li>
        <li class="c3">计算机网络<em>1-405</em><span>15:45 – 17:10</span></li>
      </ul>
    </div></div>
  </div>

  <div class="frow rev rv">
    <div class="ftx">
      <span class="fnum">02 AI 助手</span>
      <h3>开口就能排课</h3>
      <p>大模型自己判断要不要查课表、找空课、写日程或发起导航。按真实校历算准周次，再落到你的课表里。</p>
      <ul class="chips"><li>查课表</li><li>找空课</li><li>写日程</li><li>发起导航</li><li>读写 Word</li></ul>
    </div>
    <div class="fvis"><div class="card-d spot">
      <div class="bub u">周三下午 3 点开班会</div>
      <div class="tools"><span>查课表</span><span>写入日程</span></div>
      <div class="bub a">已写入第 15 周 周三 15:00<br>地点和老师没提到，先留空</div>
      <div class="bub u">今天还有什么课</div>
      <div class="bub a" style="margin-bottom:0">现在 14:20，还剩 1 节<br>计算机网络 · 1-405 · 4 楼</div>
    </div></div>
  </div>

  <div class="frow rv">
    <div class="ftx">
      <span class="fnum">03 校园导航</span>
      <h3>走最近的那条路</h3>
      <p>内置校内路网与教室楼层，沿真实道路生成路线，不穿楼不越墙，语音一路提醒到教室门口。</p>
      <ul class="chips"><li>校内路网</li><li>楼层解析</li><li>实时定位</li><li>语音播报</li></ul>
    </div>
    <div class="fvis"><div class="card-d spot">
      <svg class="mapsv" viewBox="0 0 320 210" role="img" aria-label="校内步行导航示意">
        <defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#2997ff"/><stop offset="1" stop-color="#bf5af2"/></linearGradient></defs>
        <g fill="#242426">
          <rect x="18" y="24" width="62" height="44" rx="6"/><rect x="96" y="18" width="48" height="36" rx="6"/>
          <rect x="196" y="30" width="70" height="40" rx="6"/><rect x="30" y="120" width="56" height="50" rx="6"/>
          <rect x="230" y="120" width="58" height="56" rx="6"/><rect x="150" y="168" width="56" height="30" rx="6"/>
        </g>
        <path d="M20 190 C84 190 84 128 150 128 S244 78 296 44" fill="none" stroke="#3a3a3c" stroke-width="10" stroke-linecap="round"/>
        <path id="route" d="M20 190 C84 190 84 128 150 128 S244 78 296 44" fill="none" stroke="url(#pg)" stroke-width="6" stroke-linecap="round" stroke-dasharray="1" stroke-dashoffset="1" pathLength="1"/>
        <circle cx="20" cy="190" r="8" fill="#2997ff" stroke="#1d1d1f" stroke-width="3"/>
        <circle cx="296" cy="44" r="8" fill="#bf5af2" stroke="#1d1d1f" stroke-width="3"/>
        <text x="12" y="172" fill="#a1a1a6" font-size="11" font-family="sans-serif">西门</text>
        <text x="208" y="38" fill="#a1a1a6" font-size="11" font-family="sans-serif">产教融合楼</text>
      </svg>
      <ul class="steps">
        <li><b>1</b>从西门出发，沿主干道直行</li>
        <li><b>2</b>右转进入产教融合楼</li>
        <li><b>3</b>到达后提示教室在 2 楼</li>
      </ul>
    </div></div>
  </div>

  <div class="frow rev rv">
    <div class="ftx">
      <span class="fnum">04 空课雷达</span>
      <h3>找到大家都有空的时间</h3>
      <p>宿舍或小组 2 到 6 人，全员空课的格子一眼就能看出来。约饭、约自习、约球都不用再逐个问。</p>
      <ul class="chips"><li>2 至 6 人</li><li>共同空课</li><li>一键对比</li></ul>
    </div>
    <div class="fvis"><div class="card-d spot">
      <div class="radar-head"><span>周三 · 6 人对比</span><span class="members"><i style="background:#2997ff">陈</i><i style="background:#bf5af2">林</i><i style="background:#30d158">黄</i><i style="background:#ff9f0a">张</i><i style="background:#ff375f">李</i><i style="background:#64d2ff">王</i></span></div>
      <div class="radar" id="radar"></div>
      <div class="legend"><span><b style="background:#30d158"></b>全员空课</span><span><b style="background:#2a5a9a"></b>部分人空</span><span><b style="background:#2c2c2e"></b>有课</span></div>
    </div></div>
  </div>
</div></section>

<section class="stats" id="stats">
  <div><b data-n="22">22</b><span>套界面主题</span></div>
  <div><b data-n="6">6</b><span>款液态玻璃图标</span></div>
  <div><b data-n="5">5</b><span>个平台</span></div>
  <div><b data-n="6">6</b><span>人同时对比空课</span></div>
</section>

<section class="pad bg2" id="more"><div class="wrap">
  <p class="eyebrow rv">更多能力</p>
  <h2 class="big rv">为什么选择广职课表</h2>
  <p class="sec-sub rv">打开就看课表，没有广告和校园社交信息流<br>免费开源，支持 Windows macOS Linux Android 和飞牛 fnOS</p>

  <div class="bento">
    <div class="card wide spot rv">
      <div class="ic"><svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 19a2 2 0 0 0 4 0"/></svg></div>
      <div class="tx"><h3>提醒与班群通知</h3><p>课前提醒与每日早报。Android 端可选监听班群通知，交给 AI 归纳要点，默认屏蔽验证码、支付与红包内容。</p></div>
      <div class="viz"><div class="note-stack">
        <div><i style="background:#2997ff"></i>17 分钟后上课 · 大学英语<em>刚刚</em></div>
        <div><i style="background:#30d158"></i>周三 3-4 节调至 1-201<em>班群</em></div>
        <div><i style="background:#ff9f0a"></i>数据库作业明晚 23:59 截止<em>学习通</em></div>
      </div></div>
    </div>

    <div class="card spot rv">
      <div class="ic"><svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg></div>
      <h3>导出与共享</h3>
      <p>高清图片、A4 打印版 PDF 与标准 ics 日历。公网共享链接让同学免装 App 直接网页查看。</p>
      <div class="viz" style="margin-top:18px"><span class="tag">高清 PNG</span><span class="tag">A4 PDF</span><span class="tag">ics 日历</span><span class="tag">共享链接</span></div>
    </div>

    <div class="card spot rv">
      <div class="ic"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H4zM8 20h8M12 16v4"/></svg></div>
      <h3>学习通集成</h3>
      <p>课程任务、作业与多级资料目录一处查看，文档可在软件内直接预览。</p>
      <div class="viz" style="margin-top:18px"><span class="tag">任务点</span><span class="tag">作业</span><span class="tag">分组</span><span class="tag">资料目录</span><span class="tag">docx</span><span class="tag">pptx</span><span class="tag">pdf</span></div>
    </div>

    <div class="card wide spot rv">
      <div class="ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3c3 3 3 15 0 18M3 12h18"/></svg></div>
      <div class="tx"><h3>主题、图标与小组件</h3><p>22 套主题与 6 款图标随心切换，共享网页同步发布者的配色与课表样式。桌面端有悬浮小课表，Android 有桌面小组件。</p></div>
      <div class="viz"><div class="swatches">
        <i style="background:#0071e3"></i><i style="background:#30d158"></i><i style="background:#ff9f0a"></i>
        <i style="background:#bf5af2"></i><i style="background:#ff375f"></i><i style="background:#1d1d1f"></i>
      </div></div>
    </div>
  </div>
</div></section>

<section class="pad" id="download"><div class="wrap">
  <p class="eyebrow rv">下载</p>
  <h2 class="big rv">选择你的平台</h2>
  <p class="sec-sub rv">国内网络优先走 CNB 高速镜像，自动选择最近线路</p>
  <div class="dl rv">
    <div class="seg" id="tabs"></div>
    <div class="pk" id="pk"></div>
    <p class="note" id="note"></p>
  </div>
</div></section>

<section class="pad bg2" id="privacy"><div class="wrap">
  <p class="eyebrow rv">隐私</p>
  <h2 class="big rv">你的数据，留在你手里</h2>
  <p class="sec-sub rv">需要权限的功能都是可选的，默认关闭</p>
  <div class="priv">
    <div class="card spot rv"><div class="ic"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div><h3>本地加密</h3><p>教务与学习通凭据只在本机加密保存，不上传到我们的服务器。</p></div>
    <div class="card spot rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg></div><h3>主动授权</h3><p>班群通知监听需手动授权并开启，默认屏蔽验证码、支付与红包内容。</p></div>
    <div class="card spot rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M8 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-2M14 4h6v6M20 4l-9 9"/></svg></div><h3>开源可查</h3><p>代码以 GPL-3.0 开源，详见 <a href="/privacy">隐私政策与免责声明</a>。</p></div>
  </div>
</div></section>

<section class="pad" id="changelog"><div class="wrap">
  <p class="eyebrow rv">更新</p>
  <h2 class="big rv">最近更新</h2>
  <div class="cl-wrap rv">
    <aside class="cl-side">
      <div class="cl-ver" id="clv">加载中</div>
      <div class="cl-date" id="cld"></div>
      <a class="tl" id="cll" href="https://github.com/violet27chen/gz-class/releases" target="_blank" rel="noopener noreferrer">全部版本</a>
    </aside>
    <div class="cl" id="cl">加载中</div>
  </div>
</div></section>

<footer>
  广职课表&emsp;非广西职业技术大学官方应用<br>
  <a class="repo-link" href="https://github.com/violet27chen/gz-class" target="_blank" rel="noopener noreferrer" aria-label="GitHub 仓库" title="GitHub 仓库"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .7a11.3 11.3 0 0 0-3.58 22.02c.57.1.78-.25.78-.55v-2.1c-3.18.69-3.85-1.35-3.85-1.35-.52-1.32-1.27-1.67-1.27-1.67-1.04-.71.08-.7.08-.7 1.15.08 1.75 1.18 1.75 1.18 1.02 1.75 2.67 1.25 3.32.96.1-.74.4-1.25.72-1.54-2.54-.29-5.21-1.27-5.21-5.65 0-1.25.45-2.26 1.18-3.06-.12-.29-.51-1.45.11-3.02 0 0 .96-.31 3.11 1.17a10.8 10.8 0 0 1 5.66 0c2.15-1.48 3.1-1.17 3.1-1.17.62 1.57.23 2.73.12 3.02.73.8 1.17 1.81 1.17 3.06 0 4.39-2.67 5.35-5.22 5.64.41.35.77 1.05.77 2.12v3.11c0 .3.2.66.78.55A11.3 11.3 0 0 0 12 .7Z"/></svg></a><br>
  <span class="license">GPL-3.0</span>
</footer>
`;

// ───────────────────────────── 交互脚本 ─────────────────────────────

const SCRIPT = String.raw`
(function(){
  var qs=function(s){return document.querySelector(s)};
  var qa=function(s){return [].slice.call(document.querySelectorAll(s))};
  var reduce=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  var lite=window.matchMedia&&matchMedia("(max-width: 860px), (hover: none)").matches;
  function clamp(v){return v<0?0:v>1?1:v}
  function ease(t){return 1-Math.pow(1-t,3)}

  // 首屏迷你月历：2026 年 12 月 1 日为周二
  (function(){
    var el=qs("#cal");if(!el)return;
    var first=2,days=31,prev=30,html="";
    for(var i=0;i<first;i++)html+='<i class="o">'+(prev-first+i+1)+"</i>";
    for(var d=1;d<=days;d++)html+='<i'+(d===8?' class="on"':"")+">"+d+"</i>";
    var tail=(7-((first+days)%7))%7;
    for(var j=1;j<=tail;j++)html+='<i class="o">'+j+"</i>";
    el.innerHTML=html;
  })();

  // 空课雷达格子：多数人有课，少数时段全员空课
  (function(){
    var rd=qs("#radar");if(!rd)return;
    var free=[7,8,13,14,19,20],part=[1,2,9,15,21,26,27];
    for(var i=0;i<30;i++){
      var c=document.createElement("i");
      c.className=free.indexOf(i)>=0?"f":part.indexOf(i)>=0?"p":"";
      rd.appendChild(c);
    }
  })();

  // 滚动出现：同组元素按文档顺序错峰，形成流程推进感
  var rvs=qa(".rv");
  rvs.forEach(function(el){
    var sibs=el.parentNode?[].slice.call(el.parentNode.children).filter(function(c){return c.classList.contains("rv")}):[];
    var i=sibs.indexOf(el);
    if(i>0)el.style.setProperty("--d",Math.min(i*110,440)+"ms");
  });
  if(reduce||!("IntersectionObserver" in window)){rvs.forEach(function(el){el.classList.add("in")})}
  else{
    var io=new IntersectionObserver(function(es){es.forEach(function(en){
      if(en.isIntersecting){en.target.classList.add("in");io.unobserve(en.target)}
    })},{threshold:.12,rootMargin:"0px 0px -6% 0px"});
    rvs.forEach(function(el){io.observe(el)});
  }

  // 数字滚动
  if(lite||reduce){qa("[data-n]").forEach(function(b){b.textContent=b.dataset.n})}
  else{
    var cio=new IntersectionObserver(function(es){es.forEach(function(en){
      if(!en.isIntersecting)return;cio.unobserve(en.target);
      var b=en.target,n=+b.dataset.n,t0=performance.now();
      (function f(t){var k=clamp((t-t0)/1400);b.textContent=Math.round(n*ease(k));if(k<1)requestAnimationFrame(f)})(t0);
    })},{threshold:.6});
    qa("[data-n]").forEach(function(b){cio.observe(b)});
  }

  // 导航线、进度条与首屏窗口：随滚动由小变大
  var nav=qs("#nav"),win=qs("#win"),prog=qs("#prog"),tick=false;
  function onScroll(){
    var y=scrollY,vh=innerHeight;
    nav.classList.toggle("sc",y>10);
    if(prog){
      var max=document.documentElement.scrollHeight-vh;
      prog.style.transform="scaleX("+(max>0?clamp(y/max):0)+")";
    }
    if(reduce||lite||!win)return;
    var r=win.getBoundingClientRect(),wt=ease(clamp((vh-r.top)/(vh*.9)));
    win.style.setProperty("--ty",((1-wt)*36).toFixed(2)+"px");
    win.style.setProperty("--sc",(.9+.1*wt).toFixed(4));
  }
  function req(){if(!tick){tick=true;requestAnimationFrame(function(){tick=false;onScroll()})}}
  addEventListener("scroll",req,{passive:true});addEventListener("resize",req);
  onScroll();

  // 窗口 3D 倾斜 + 表面高光（仅指针设备）
  if(win&&!reduce&&!lite&&window.matchMedia&&matchMedia("(hover: hover)").matches){
    var stage=qs(".stagew");
    if(stage){
      var tx=0,ty=0,cx=0,cy=0,run=false,inside=false;
      function loop(){
        cx+=(tx-cx)*.09;cy+=(ty-cy)*.09;
        win.style.setProperty("--rx",(-cy).toFixed(2)+"deg");
        win.style.setProperty("--ry",cx.toFixed(2)+"deg");
        if(Math.abs(tx-cx)>.02||Math.abs(ty-cy)>.02)requestAnimationFrame(loop);
        else run=false;
      }
      stage.addEventListener("pointermove",function(e){
        var r=stage.getBoundingClientRect();
        var px=clamp((e.clientX-r.left)/r.width),py=clamp((e.clientY-r.top)/r.height);
        tx=(px-.5)*7;ty=(py-.5)*4.5;inside=true;
        win.style.setProperty("--gx",(px*100).toFixed(1)+"%");
        win.style.setProperty("--gy",(py*100).toFixed(1)+"%");
        win.style.setProperty("--gl","1");
        if(!run){run=true;requestAnimationFrame(loop)}
      });
      stage.addEventListener("pointerleave",function(){
        tx=0;ty=0;inside=false;
        win.style.setProperty("--gl","0");
        if(!run){run=true;requestAnimationFrame(loop)}
      });
    }
  }

  // 聚光灯卡片：光斑跟随指针
  if(!reduce&&window.matchMedia&&matchMedia("(hover: hover)").matches){
    qa(".spot,.gl").forEach(function(el){
      el.addEventListener("pointermove",function(e){
        var r=el.getBoundingClientRect();
        el.style.setProperty("--mx",(e.clientX-r.left).toFixed(1)+"px");
        el.style.setProperty("--my",(e.clientY-r.top).toFixed(1)+"px");
      });
    });
  }

  // 主按钮磁吸
  var md=qs("#mainDl");
  if(md&&!reduce&&!lite&&window.matchMedia&&matchMedia("(hover: hover)").matches){
    md.addEventListener("pointermove",function(e){
      var r=md.getBoundingClientRect();
      md.style.transform="translate("+((e.clientX-r.left-r.width/2)*.16).toFixed(1)+"px,"+((e.clientY-r.top-r.height/2)*.3).toFixed(1)+"px)";
    });
    md.addEventListener("pointerleave",function(){md.style.transform=""});
  }

  // 导航路线：进入视口时描出
  var route=qs("#route");
  if(route){
    if(reduce||lite||!("IntersectionObserver" in window)){route.style.strokeDashoffset=0}
    else{
      var rio=new IntersectionObserver(function(es){es.forEach(function(en){
        if(!en.isIntersecting)return;rio.unobserve(en.target);
        var t0=performance.now();
        (function f(t){var k=clamp((t-t0)/1600);route.style.strokeDashoffset=1-ease(k);if(k<1)requestAnimationFrame(f)})(t0);
      })},{threshold:.4});
      rio.observe(route);
    }
  }

  // ── 汇聚图连线：标准流程图——支线汇入竖直总线，总线接入中心，带方向与汇流节点 ──
  (function(){
    var conv=qs(".conv"),svg=qs(".conv-lines");
    var ring=conv&&conv.querySelector(".conv-mid .ring");
    if(!conv||!svg||!ring)return;
    var NS="http://www.w3.org/2000/svg";
    var flowEls=[];

    function build(){
      var cb=conv.getBoundingClientRect(),rb=ring.getBoundingClientRect();
      var W=cb.width,H=cb.height;
      if(!W||!H)return;
      svg.setAttribute("viewBox","0 0 "+W+" "+H);
      svg.setAttribute("preserveAspectRatio","none");
      svg.replaceChildren();

      // 箭头定义（指向右，符合从左到右的阅读方向）
      var defs=document.createElementNS(NS,"defs");
      var mk=document.createElementNS(NS,"marker");
      mk.setAttribute("id","convArrow");mk.setAttribute("viewBox","0 0 10 10");
      mk.setAttribute("refX","9");mk.setAttribute("refY","5");
      mk.setAttribute("markerWidth","6");mk.setAttribute("markerHeight","6");
      mk.setAttribute("orient","auto-start-reverse");
      var ah=document.createElementNS(NS,"path");
      ah.setAttribute("d","M 0 1 L 9 5 L 0 9 z");ah.setAttribute("fill","#0071e3");
      mk.appendChild(ah);defs.appendChild(mk);svg.appendChild(defs);

      var cx=rb.left-cb.left+rb.width/2, cy=rb.top-cb.top+rb.height/2;
      var hw=rb.width/2;
      function side(sel,right){
        return [].slice.call(conv.querySelectorAll(sel)).map(function(li){
          var r=li.getBoundingClientRect();
          return {x:(right?r.right:r.left)-cb.left,y:r.top-cb.top+r.height/2};
        });
      }
      var L=side(".conv-col.src li",true),R=side(".conv-col.out li",false);
      if(L.length<2||R.length<2)return;

      flowEls=[];
      function path(d,cls,arrow){
        var p=document.createElementNS(NS,"path");
        p.setAttribute("d",d);
        if(cls)p.setAttribute("class",cls);
        if(arrow)p.setAttribute("marker-end","url(#convArrow)");
        svg.appendChild(p);
        flowEls.push(p);
        return p;
      }
      function dot(x,y){
        var c=document.createElementNS(NS,"circle");
        c.setAttribute("cx",x);c.setAttribute("cy",y);c.setAttribute("r","3.5");
        svg.appendChild(c);
      }
      function n(v){return Math.round(v*10)/10}

      var inX=cx-hw+2, outX=cx+hw-8;
      var busL=(L[0].x+inX)/2, busR=(outX+R[0].x)/2;

      // 从左到右的绘制顺序：左支线 → 左总线 → 汇入主线 → 流出主线 → 右总线 → 右支线
      L.forEach(function(p){
        path("M "+n(p.x)+" "+n(p.y)+" H "+n(busL));
      });
      path("M "+n(busL)+" "+n(L[0].y)+" V "+n(L[L.length-1].y));
      L.forEach(function(p){dot(busL,p.y)});
      path("M "+n(busL)+" "+n(cy)+" H "+n(inX),"main",true);
      path("M "+n(outX)+" "+n(cy)+" H "+n(busR),"main");
      path("M "+n(busR)+" "+n(R[0].y)+" V "+n(R[R.length-1].y));
      R.forEach(function(p){dot(busR,p.y)});
      R.forEach(function(p){
        path("M "+n(busR)+" "+n(p.y)+" H "+n(p.x),"",true);
      });
    }
    build();
    addEventListener("load",build);
    var rt;addEventListener("resize",function(){clearTimeout(rt);rt=setTimeout(build,180)});

    // 逐条流动绘制：用 WAAPI 临时覆盖，动画结束自动回到默认可见状态。
    // 关键：默认 CSS 就是完整可见的，即使动画不跑/不支持，线也一定在。
    var played=false;
    function flowDraw(){
      if(played||reduce||lite||!flowEls.length||!Element.prototype.animate)return;
      played=true;
      var step=95; // 每条线依次延迟
      flowEls.forEach(function(p,i){
        var len;
        try{len=p.getTotalLength()}catch(e){return}
        if(!len)return;
        var opts={duration:560,delay:i*step,easing:"cubic-bezier(.4,0,.2,1)",fill:"none"};
        try{
          p.animate(
            [{strokeDasharray:len+" "+len,strokeDashoffset:len},{strokeDasharray:len+" "+len,strokeDashoffset:0}],
            opts
          );
        }catch(e){}
      });
    }
    if("IntersectionObserver" in window){
      var io=new IntersectionObserver(function(es){
        es.forEach(function(en){if(en.isIntersecting){flowDraw();io.disconnect()}});
      },{threshold:.25});
      io.observe(conv);
    }else{
      addEventListener("scroll",function(){
        if(conv.getBoundingClientRect().top<innerHeight*.8)flowDraw();
      },{passive:true});
    }
  })();

  // ── 下载面板 ──
  var G=[
    {id:"windows",name:"Windows",items:[
      ["windowsSetup","windows-setup","安装程序 x64","推荐 Win10 Win11 64 位",1],
      ["windows","windows","便携版 x64","免安装 双击即用",0],
      ["windowsMsi","windows-msi","MSI 安装包 x64","适合批量部署",0],
      ["windowsArm64Setup","windows-arm64-setup","安装程序 ARM64","骁龙等 ARM 设备",0],
      ["windowsArm64","windows-arm64","便携版 ARM64","免安装",0]]},
    {id:"mac",name:"macOS",items:[
      ["macArm64","mac-arm64","DMG Apple 芯片","M1 M2 M3 M4",1],
      ["macX64","mac-x64","DMG Intel 芯片","Intel 处理器",0],
      ["macArm64Zip","mac-arm64-zip","ZIP Apple 芯片","免挂载压缩包",0],
      ["macX64Zip","mac-x64-zip","ZIP Intel 芯片","免挂载压缩包",0]]},
    {id:"linux",name:"Linux",items:[
      ["linuxDeb","linux-deb","DEB x64","Ubuntu Debian 统信 UOS",1],
      ["linuxArm64Deb","linux-arm64-deb","DEB ARM64","国产 ARM 平台",0],
      ["linuxRpm","linux-rpm","RPM x64","Fedora CentOS openSUSE",0],
      ["linuxArm64Rpm","linux-arm64-rpm","RPM ARM64","ARM64 发行版",0],
      ["linuxAppImage","linux-appimage","AppImage x64","通用单文件",0],
      ["linuxArm64AppImage","linux-arm64-appimage","AppImage ARM64","通用单文件",0]]},
    {id:"fnos",name:"fnOS",items:[
      ["fnos","fnos","FPK 安装包","应用中心手动安装 x64 / ARM64",1]]},
    {id:"android",name:"Android",items:[
      ["android","android","APK 通用安装包","支持应用内自动更新",1]]},
    {id:"harmony",name:"HarmonyOS",items:[]}
  ];
  var NOTES={
    mac:"未做苹果开发者签名，首次打开请到系统设置的隐私与安全性中点击仍要打开",
    android:"首次安装需允许浏览器或文件管理器安装未知应用",
    windows:"未做代码签名，SmartScreen 可能提示，选择更多信息后点仍要运行",
    linux:"AppImage 需先赋予可执行权限 chmod +x 文件名",
    fnos:"通过飞牛应用中心手动安装 FPK 依赖 Node.js v22 教务直连需 NAS 接入校园网"
  };
  var meta=null,cur="windows";
  function size(n){return n>0?(n/1048576).toFixed(1)+" MB":""}
  function render(){
    var tabs=qs("#tabs");tabs.replaceChildren();
    G.forEach(function(g){
      var b=document.createElement("button");
      b.textContent=g.name;b.type="button";b.setAttribute("aria-pressed",String(g.id===cur));
      if(g.id===cur)b.className="on";
      b.onclick=function(){cur=g.id;render()};
      tabs.appendChild(b);
    });
    var pk=qs("#pk");pk.replaceChildren();
    var g=G.filter(function(x){return x.id===cur})[0];
    if(!g.items.length){
      var empty=document.createElement("div");empty.className="no";
      var label=document.createElement("div");label.className="t";label.textContent="HarmonyOS 原生版暂未发布";
      var state=document.createElement("span");state.className="go";state.textContent="暂无安装包";
      empty.appendChild(label);empty.appendChild(state);pk.appendChild(empty);
    }
    g.items.forEach(function(it){
      var a=meta&&meta[it[0]];
      var el=document.createElement(a?"a":"div");
      if(a){el.href="/api/download/"+it[1]}else{el.className="no"}
      var left=document.createElement("div");
      var t=document.createElement("div");t.className="t";t.textContent=it[2];
      if(it[4]&&a){var r=document.createElement("span");r.className="rec";r.textContent="推荐";t.appendChild(r)}
      var s=document.createElement("div");s.className="s";
      s.textContent=it[3]+(a&&a.size?"\u2003"+size(a.size):"");
      left.appendChild(t);left.appendChild(s);
      var go=document.createElement("span");go.className="go";go.textContent=a?"下载":"暂无";
      el.appendChild(left);el.appendChild(go);
      pk.appendChild(el);
    });
    qs("#note").textContent=NOTES[cur]||"";
  }
  function detect(){
    var ua=navigator.userAgent||"",p=(navigator.userAgentData&&navigator.userAgentData.platform)||navigator.platform||"";
    if(/HarmonyOS|OpenHarmony/i.test(p+" "+ua))return "harmony";
    if(/android/i.test(ua))return "android";
    if(/iPhone|iPad/i.test(ua))return "ios";
    if(/Mac/i.test(p+ua))return "mac";
    if(/Linux|X11/i.test(p+ua))return "linux";
    return "windows";
  }
  function pick(os,arch){
    var arm=/arm/i.test(arch||"");
    if(os==="android")return ["android","android"];
    if(os==="mac")return arm?["macArm64","mac-arm64"]:["macX64","mac-x64"];
    if(os==="linux")return arm?["linuxArm64Deb","linux-arm64-deb"]:["linuxDeb","linux-deb"];
    return arm?["windowsArm64Setup","windows-arm64-setup"]:["windowsSetup","windows-setup"];
  }
  var os=detect();
  if(G.some(function(g){return g.id===os}))cur=os;
  render();
  if(os==="harmony")applyMain("");

  function applyMain(arch){
    var a=qs("#mainDl");
    if(os==="harmony"){a.textContent="查看 HarmonyOS";a.href="#download";return}
    if(os==="ios"){a.textContent="iOS 暂不支持";a.removeAttribute("href");return}
    var k=pick(os,arch);
    if(meta&&meta[k[0]]){
      a.href="/api/download/"+k[1];
      a.textContent="下载 "+({windows:"Windows",mac:"macOS",linux:"Linux",android:"Android"}[os])+" 版";
    }
  }

  // ── 更新日志（轻量 Markdown） ──
  function stripEmoji(text){return text.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u20E3\u200D]/gu,"")}
  function appendInline(parent,text){
    text=text.replace(/\[([^\]]+)\]\([^)]*\)/g,"$1");
    var tick=String.fromCharCode(96),re=new RegExp("(\\*\\*.+?\\*\\*|"+tick+"[^"+tick+"]+"+tick+")","g"),last=0,m;
    while((m=re.exec(text))){
      if(m.index>last)parent.appendChild(document.createTextNode(text.slice(last,m.index)));
      var bold=m[0].slice(0,2)==="**",node=document.createElement(bold?"strong":"code");
      node.textContent=m[0].slice(bold?2:1,bold?-2:-1);parent.appendChild(node);last=re.lastIndex;
    }
    if(last<text.length)parent.appendChild(document.createTextNode(text.slice(last)));
  }
  function renderNotes(markdown){
    var root=qs("#cl"),list=null,listTag="";root.replaceChildren();
    markdown.split(/\r?\n/).forEach(function(raw){
      var line=stripEmoji(raw).trim();if(!line){list=null;listTag="";return}
      if(/^[-*_]{3,}$/.test(line)){list=null;listTag="";return}
      var heading=line.match(/^(#{1,6})\s*(.*)$/);
      if(heading){
        var title=heading[2].trim();
        if(/^最近更新(?:$|[：:!！\s])/.test(title)){list=null;listTag="";return}
        list=null;listTag="";
        var h=document.createElement(heading[1].length<=2?"h3":"h4");appendInline(h,title);root.appendChild(h);return;
      }
      var item=line.match(/^(?:[-*+]\s+|\d+[.)]\s+)(.*)$/);
      if(item){
        var tag=/^\d+[.)]\s+/.test(line)?"ol":"ul";
        if(!list||tag!==listTag){list=document.createElement(tag);root.appendChild(list);listTag=tag}
        var li=document.createElement("li");appendInline(li,item[1]);list.appendChild(li);return;
      }
      list=null;listTag="";var p=document.createElement("p");appendInline(p,line);root.appendChild(p);
    });
    if(!root.childNodes.length)root.textContent="暂无更新说明";
  }

  var archP=(navigator.userAgentData&&navigator.userAgentData.getHighEntropyValues)
    ?navigator.userAgentData.getHighEntropyValues(["architecture"]).then(function(v){return v.architecture||""}).catch(function(){return ""})
    :Promise.resolve("");

  fetch("/api/update").then(function(r){return r.json()}).then(function(d){
    meta=d;render();
    archP.then(applyMain);
    qs("#ver").textContent=d.tag?("最新版本 "+d.tag+(d.publishedAt?"\u2003"+d.publishedAt.slice(0,10):"")):"暂未获取到版本信息";
    qs("#clv").textContent=d.tag||"暂无版本";
    qs("#cld").textContent=d.publishedAt?d.publishedAt.slice(0,10):"";
    if(d.htmlUrl)qs("#cll").href=d.htmlUrl;
    var n=(d.notes||"");
    var cut=n.search(/(^|\n)#{0,4}\s*安装包说明/);if(cut>=0)n=n.slice(0,cut);
    cut=n.search(/\n-{3,}\s*(\n|$)/);if(cut>=0)n=n.slice(0,cut);
    cut=n.indexOf("完整变更对比");if(cut>=0)n=n.slice(0,cut);
    renderNotes(n);
  }).catch(function(){
    qs("#ver").textContent="版本信息暂时无法获取";
    qs("#clv").textContent="暂无版本";
    qs("#cl").textContent="暂时无法获取更新说明";
  });
})();
`;

// ───────────────────────────── 组装 ─────────────────────────────

function homePage() {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>广职课表 广西职业技术大学学生的第三方课表工具</title>
<meta name="description" content="面向广西职业技术大学在校学生的独立第三方课表工具 非学校官方应用 适配本校教务 校历 作息与校园路线 免费开源 无广告">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/icon.png" type="image/png">
<link rel="apple-touch-icon" href="/icon.png">
<style>${STYLES}</style>
<script>window.__GZ_ICON__="${ICON_DATA_URI}"</script>
<noscript><style>.rv{opacity:1;transform:none;filter:none}</style></noscript>
</head>
<body>${BODY}<script>${SCRIPT}</script>
</body>
</html>`;
  return html.split("__LOGO__").join(LOGO_IMG);
}

function privacyPage() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#ffffff">
<title>隐私政策与免责声明 - 广职课表</title>
<link rel="icon" href="/icon.png" type="image/png">
<style>
:root{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;background:#fff;color:#1d1d1f}
body{margin:0;padding:24px 20px 80px}
.wrap{max-width:780px;margin:0 auto}
.back{display:inline-block;margin:12px 0 26px;color:#0066cc;text-decoration:none}
.back:hover{text-decoration:underline}
h1{font-size:clamp(28px,5vw,40px);line-height:1.2;margin:0 0 22px;font-weight:600}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:16px;line-height:1.85;margin:0;color:#1d1d1f}
</style>
</head>
<body><main class="wrap"><a class="back" href="/">返回官网</a><h1>隐私政策与免责声明</h1><pre>${escapeHtml(PRIVACY_MARKDOWN)}</pre></main></body>
</html>`;
}

// ───────────────────────────── 路由 ─────────────────────────────

export function handleSite(pathname, method) {
  const body = pathname === "/privacy" ? privacyPage() : homePage();
  return new Response(method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin"
    }
  });
}

export function handleIcon(method) {
  return new Response(method === "HEAD" ? null : getIconBytes(), {
    status: 200,
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", ...CORS_HEADERS }
  });
}
