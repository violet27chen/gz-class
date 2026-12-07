// 官网首页（单页静态 HTML，由 Worker 在 / 直接提供；下载与版本信息实时读取 /api/update）
import { CORS_HEADERS } from "./common.js";

const LOGO_SVG = String.raw`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cc4ff"/><stop offset="1" stop-color="#3a7bff"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/><path d="M32 10c7 10 12 16 12 23a12 12 0 0 1-24 0c0-7 5-13 12-23z" fill="#fff" fill-opacity=".92"/><path d="M26 34h12M26 39h8" stroke="#3a7bff" stroke-width="2.6" stroke-linecap="round"/></svg>`;

const PAGE = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>广职课表 - 广西职业技术大学校园课表与 AI 助手</title>
<meta name="description" content="广职课表：教务直连登录、周视图课表、AI 课表助手、校园步行导航、多人空课雷达。支持 Windows / macOS / Linux / Android。">
<meta name="theme-color" content="#eaf3ff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b1220" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
:root{
  --bg1:#e3efff;--bg2:#f7faff;--ink:#0a1626;--sub:#3d4e66;--acc:#2f7bff;--acc2:#59b7ff;
  --glass:rgba(255,255,255,.68);--glass-b:rgba(255,255,255,.85);--glass-s:rgba(40,80,160,.14);
  --card:rgba(255,255,255,.78);--chip:rgba(255,255,255,.75);--navbg:rgba(247,250,255,.82);
}
@media(prefers-color-scheme:dark){:root{
  --bg1:#080f20;--bg2:#0f1932;--ink:#f3f6ff;--sub:#bac7de;--acc:#5b9bff;--acc2:#6fd0ff;
  --glass:rgba(24,36,68,.72);--glass-b:rgba(255,255,255,.2);--glass-s:rgba(0,0,0,.5);
  --card:rgba(24,36,68,.8);--chip:rgba(255,255,255,.12);--navbg:rgba(10,16,32,.8);
}}
*{box-sizing:border-box;margin:0}
html{scroll-behavior:smooth}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:var(--ink);background:linear-gradient(170deg,var(--bg1),var(--bg2));min-height:100vh;overflow-x:hidden;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.blobs{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.blobs i{position:absolute;border-radius:50%;filter:blur(80px);opacity:.38;animation:float 24s ease-in-out infinite}
.blobs i:nth-child(1){width:46vw;height:46vw;left:-12vw;top:-12vw;background:#7cc4ff}
.blobs i:nth-child(2){width:38vw;height:38vw;right:-10vw;top:22vh;background:#b3a6ff;animation-delay:-8s}
.blobs i:nth-child(3){width:42vw;height:42vw;left:28vw;bottom:-20vw;background:#74e6d2;animation-delay:-14s}
@media(prefers-color-scheme:dark){.blobs i{opacity:.26}}
@keyframes float{50%{transform:translate(4vw,5vh) scale(1.12)}}
.glass{position:relative;background:var(--glass);backdrop-filter:blur(20px) saturate(160%);-webkit-backdrop-filter:blur(20px) saturate(160%);border:1px solid var(--glass-b);border-radius:28px;box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 30px 70px var(--glass-s);overflow:hidden}
.glass::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(280px circle at var(--mx,50%) var(--my,0%),rgba(255,255,255,.34),transparent 70%);opacity:0;transition:opacity .3s}
.glass:hover::before{opacity:1}
#prog{position:fixed;top:0;left:0;height:2px;width:100%;transform-origin:0 50%;transform:scaleX(0);background:linear-gradient(90deg,var(--acc2),var(--acc),#a89bff);z-index:60}
nav{position:fixed;top:0;left:0;right:0;z-index:40;height:52px;display:flex;align-items:center;justify-content:center;background:var(--navbg);backdrop-filter:blur(22px) saturate(190%);-webkit-backdrop-filter:blur(22px) saturate(190%);border-bottom:1px solid transparent;transition:border-color .3s}
nav.sc{border-bottom-color:var(--glass-b)}
nav .in{width:min(1040px,100%);padding:0 20px;display:flex;align-items:center;gap:4px}
nav .brand{display:flex;align-items:center;gap:9px;font-weight:700;margin-right:auto}
nav .brand svg{width:24px;height:24px}
nav a.l{padding:6px 13px;border-radius:999px;font-size:13.5px;color:var(--sub);transition:.2s}
nav a.l:hover,nav a.l.on{color:var(--ink)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:13px 26px;border-radius:999px;font-weight:600;font-size:16px;border:1px solid var(--glass-b);cursor:pointer;transition:transform .3s cubic-bezier(.3,1.5,.5,1),box-shadow .3s;color:var(--ink);background:var(--chip);backdrop-filter:blur(16px);font-family:inherit}
.btn:hover{transform:scale(1.045)}
.btn:active{transform:scale(.97)}
.btn.pri{color:#fff;border-color:rgba(255,255,255,.5);background:linear-gradient(180deg,var(--acc2),var(--acc));box-shadow:inset 0 1px 0 rgba(255,255,255,.6),0 10px 30px rgba(47,123,255,.4)}
.btn.sm{padding:7px 16px;font-size:13.5px}
section{max-width:1080px;margin:0 auto;padding:0 20px}
/* hero */
.hero{padding-top:150px;text-align:center}
.hero .ic0{width:84px;height:84px;margin:0 auto 26px;filter:drop-shadow(0 18px 28px rgba(47,123,255,.45))}
.hero h1{font-size:clamp(46px,9vw,104px);line-height:1.02;letter-spacing:-.035em;font-weight:800;background:linear-gradient(120deg,var(--ink) 20%,var(--acc) 90%);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero p.lead{margin:22px auto 30px;font-size:clamp(17px,2.2vw,23px);color:var(--sub);line-height:1.6;max-width:28em}
.cta{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:center}
.ver{margin-top:16px;font-size:13px;color:var(--sub)}
.tx{}
.stagew{perspective:1400px;margin-top:70px;padding-bottom:30px}
.win{max-width:960px;margin:0 auto;border-radius:26px;transform-origin:50% 0}
.win .bar{display:flex;gap:7px;padding:14px 18px}
.win .bar b{width:11px;height:11px;border-radius:50%;background:#ff6159}
.win .bar b:nth-child(2){background:#ffbd2e}.win .bar b:nth-child(3){background:#28c940}
.win .body{display:grid;grid-template-columns:150px 1fr;gap:14px;padding:0 16px 18px}
.side{display:flex;flex-direction:column;gap:8px;font-size:13px}
.side span{padding:10px 12px;border-radius:14px;background:var(--chip);color:var(--sub)}
.side span.on{background:linear-gradient(180deg,var(--acc2),var(--acc));color:#fff}
.grid{display:grid;grid-template-columns:repeat(5,1fr);grid-auto-rows:clamp(34px,6vw,64px);gap:8px}
.grid div{border-radius:13px;padding:8px 10px;font-size:clamp(9px,1.5vw,13px);line-height:1.35;font-weight:600;color:#10243f}
.c1{background:rgba(255,170,170,.78)}.c2{background:rgba(150,215,255,.82)}.c3{background:rgba(190,170,255,.78)}.c4{background:rgba(150,235,200,.82)}.c5{background:rgba(255,210,140,.82)}
.grid .e{background:var(--chip)}
/* statement */
.statement{padding:140px 20px 120px;max-width:900px}
.statement p{font-size:clamp(26px,4.4vw,48px);line-height:1.35;font-weight:700;letter-spacing:-.02em}
.statement p span{opacity:.3;transition:opacity .12s linear}
/* pinned story */
.story{height:520vh;position:relative;max-width:none;padding:0}
.pin{position:sticky;top:0;height:100vh;display:grid;grid-template-columns:1fr 1.1fr;align-items:center;gap:40px;max-width:1080px;margin:0 auto;padding:60px 20px 0}
.txs{position:relative;height:300px}
.sc-tx{position:absolute;left:0;right:0;top:50%;margin-top:-110px}
.sc-tx small{color:var(--acc);font-weight:700;font-size:15px;letter-spacing:.04em}
.sc-tx h3{font-size:clamp(34px,5vw,58px);line-height:1.08;letter-spacing:-.03em;margin:10px 0 16px;font-weight:800}
.sc-tx p{color:var(--sub);font-size:clamp(16px,1.8vw,19px);line-height:1.7;max-width:24em}
.vis{position:relative;height:min(56vh,480px)}
.sc-v{position:absolute;inset:0;display:grid;place-items:center}
.sc-v .glass{width:100%;max-width:520px;padding:24px}
.dots{position:absolute;right:14px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:10px}
.dots i{width:7px;height:7px;border-radius:50%;background:var(--sub);opacity:.35;transition:.3s}
.dots i.on{opacity:1;background:var(--acc);transform:scale(1.5)}
.nx{display:flex;align-items:center;gap:14px}
.nx .big{font-size:46px;font-weight:800;letter-spacing:-.03em;color:var(--acc)}
.nx .t{font-weight:700;font-size:20px}.nx .s{color:var(--sub);font-size:14px;margin-top:3px}
.mini{margin-top:18px;display:grid;gap:10px}
.mini div{padding:13px 15px;border-radius:16px;font-weight:600;font-size:15px;color:#10243f;display:flex;justify-content:space-between}
.mini div span{font-weight:500;opacity:.7;font-size:13px}
.bub{max-width:82%;padding:12px 16px;border-radius:20px;font-size:15px;line-height:1.55;margin-bottom:12px}
.bub.u{margin-left:auto;background:linear-gradient(180deg,var(--acc2),var(--acc));color:#fff;border-bottom-right-radius:6px}
.bub.a{background:var(--chip);border:1px solid var(--glass-b);border-bottom-left-radius:6px}
.mapsv{width:100%;height:auto;display:block}
.steps{margin-top:8px;font-size:14px;color:var(--sub);line-height:1.9}
.radar{display:grid;grid-template-columns:repeat(6,1fr);gap:7px}
.radar i{aspect-ratio:1.25;border-radius:10px;background:var(--chip)}
.radar i.p{background:rgba(120,190,255,.55)}.radar i.f{background:rgba(60,214,160,.85);box-shadow:0 0 14px rgba(60,214,160,.55)}
.legend{display:flex;gap:16px;margin-top:14px;font-size:13px;color:var(--sub)}
.legend b{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
/* stats */
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding-top:90px;padding-bottom:30px;text-align:center}
.stats b{display:block;font-size:clamp(40px,6vw,68px);font-weight:800;letter-spacing:-.03em;background:linear-gradient(120deg,var(--acc2),var(--acc));-webkit-background-clip:text;background-clip:text;color:transparent}
.stats span{color:var(--sub);font-size:15px}
h2{font-size:clamp(32px,5vw,54px);letter-spacing:-.03em;text-align:center;margin-bottom:12px;font-weight:800}
.sec-sub{text-align:center;color:var(--sub);margin-bottom:44px;font-size:18px}
.bento{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
.card{padding:30px;background:var(--card)}
.card h3{font-size:22px;margin:14px 0 8px}
.card p{color:var(--sub);line-height:1.7;font-size:15.5px}
.ic{width:48px;height:48px;border-radius:15px;display:grid;place-items:center;background:linear-gradient(160deg,var(--acc2),var(--acc));box-shadow:inset 0 1px 0 rgba(255,255,255,.6),0 8px 20px rgba(47,123,255,.35)}
.ic svg{width:24px;height:24px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.dl{padding:34px;margin-top:10px}
.tabs{display:inline-flex;gap:4px;padding:5px;border-radius:999px;background:var(--chip);margin-bottom:22px;flex-wrap:wrap}
.tabs button{border:0;background:none;color:var(--sub);padding:9px 20px;border-radius:999px;font-size:15px;font-weight:600;cursor:pointer;font-family:inherit;transition:.25s}
.tabs button.on{background:linear-gradient(180deg,var(--acc2),var(--acc));color:#fff;box-shadow:0 6px 16px rgba(47,123,255,.4)}
.pk{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}
.pk a,.pk div.no{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:15px 18px;border-radius:20px;background:var(--chip);border:1px solid var(--glass-b);transition:transform .3s cubic-bezier(.3,1.5,.5,1)}
.pk a:hover{transform:translateY(-3px) scale(1.02)}
.pk .t{font-weight:600;font-size:15px}.pk .s{font-size:12.5px;color:var(--sub);margin-top:3px}
.pk .go{font-size:13px;font-weight:700;color:var(--acc)}
.pk div.no{opacity:.5}
.note{margin-top:18px;font-size:13px;color:var(--sub);line-height:1.7}
pre.cl{white-space:pre-wrap;font-family:inherit;color:var(--sub);line-height:1.8;font-size:14.5px;max-height:340px;overflow:auto;padding:26px}
.priv{padding:34px;display:grid;grid-template-columns:repeat(3,1fr);gap:22px}
.priv h3{font-size:17px;margin-bottom:6px}.priv p{color:var(--sub);font-size:14.5px;line-height:1.7}
footer{text-align:center;color:var(--sub);font-size:13px;padding:56px 20px 44px;line-height:2}
footer a{color:var(--acc)}
section.blk{padding-top:110px}
.rip{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:2px solid rgba(120,190,255,.9);pointer-events:none;z-index:70;animation:rip .9s ease-out forwards}
@keyframes rip{to{transform:scale(11);opacity:0}}
.rv{transition:transform .12s linear,opacity .12s linear,filter .12s linear}
@media(max-width:860px){
  .hero{padding-top:110px}
  .win .body{grid-template-columns:1fr}.side{display:none}
  .pin{grid-template-columns:1fr;gap:0;padding-top:70px;align-content:start}
  .txs{height:250px}.sc-tx{margin-top:-90px}
  .vis{height:42vh}
  .dots{display:none}
  .bento,.priv{grid-template-columns:1fr}
  .stats{grid-template-columns:repeat(2,1fr);row-gap:34px}
  nav a.l.hide{display:none}
}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.story{height:auto}.pin{position:static;height:auto;display:block}.txs,.vis{height:auto}.sc-tx,.sc-v{position:static;margin:0 0 40px}.statement p span{opacity:1}}
</style>
</head>
<body>
<div id="prog"></div>
<div class="blobs" id="blobs"><i></i><i></i><i></i></div>
<nav id="nav"><div class="in">
  <a class="brand" href="/">__LOGO__<span>广职课表</span></a>
  <a class="l hide" href="#story">功能</a>
  <a class="l hide" href="#privacy">隐私</a>
  <a class="l hide" href="#changelog">更新</a>
  <a class="btn pri sm" href="#download">下载</a>
</div></nav>

<section class="hero">
  <div class="tx" id="tx">
    <div class="ic0" id="ic0">__LOGO__</div>
    <h1>你的课表，<br>清澈而简单。</h1>
    <p class="lead">教务直连、AI 助手、校园导航、多人空课雷达。四个平台，一个干净的界面。</p>
    <div class="cta">
      <a id="mainDl" class="btn pri" href="#download">下载广职课表</a>
      <a class="btn" href="#story">了解功能</a>
    </div>
    <div class="ver" id="ver">正在获取最新版本…</div>
  </div>
  <div class="stagew">
    <div class="glass win" id="win">
      <div class="bar"><b></b><b></b><b></b></div>
      <div class="body">
        <div class="side"><span class="on">课表</span><span>AI 助手</span><span>校园导航</span><span>空课雷达</span><span>学习通</span><span>导出</span></div>
        <div class="grid">
          <div class="c2" style="grid-row:span 2">高等数学<br>2-301</div><div class="e"></div><div class="c1" style="grid-row:span 2">大学英语<br>实训2</div><div class="e"></div><div class="c4">程序设计</div>
          <div class="e"></div><div class="c3" style="grid-row:span 2">思政课<br>1-201</div><div class="e"></div><div class="c5" style="grid-row:span 2">体育<br>操场</div><div class="e"></div>
          <div class="c4" style="grid-row:span 2">人工智能<br>产教楼</div><div class="e"></div><div class="c2">线性代数</div><div class="e"></div><div class="c1">劳动教育</div>
          <div class="e"></div><div class="c5">数据库</div><div class="e"></div><div class="e"></div><div class="c3">计算机网络</div>
        </div>
      </div>
    </div>
  </div>
</section>

<section class="statement"><p id="stmt">课表只是开始。广职课表把教务、AI、导航、学习通和通知放进同一个清澈的界面，让你少翻几个软件，多留一点时间给自己。</p></section>

<section class="story" id="story">
  <div class="pin">
    <div class="txs">
      <div class="sc-tx"><small>课表</small><h3>一眼看清今天</h3><p>周视图、日视图、全部周。休息时段独立成行，下节课倒计时始终在手边。</p></div>
      <div class="sc-tx"><small>AI 助手</small><h3>开口就能排课</h3><p>问「今天还有什么课」，或说「周三下午 3 点开班会」。它按真实校历算准周次，再写入日程。</p></div>
      <div class="sc-tx"><small>校园导航</small><h3>走最近的那条路</h3><p>内置校内路网与教室楼层，沿真实道路生成路线，语音一路提醒。</p></div>
      <div class="sc-tx"><small>空课雷达</small><h3>找到大家都有空的时间</h3><p>宿舍或小组 2 到 6 人，全员空课的格子一眼就能看出来。</p></div>
    </div>
    <div class="vis">
      <div class="sc-v"><div class="glass">
        <div class="nx"><div class="big">17</div><div><div class="t">分钟后上课</div><div class="s">高等数学 · 2-301 · 2 楼</div></div></div>
        <div class="mini">
          <div class="c2">高等数学<span>08:00 - 09:25</span></div>
          <div class="c4">程序设计<span>09:45 - 11:10</span></div>
          <div class="c5">中午休息<span>11:10 - 14:00</span></div>
        </div>
      </div></div>
      <div class="sc-v"><div class="glass">
        <div class="bub u">周三下午 3 点开班会</div>
        <div class="bub a">已写入第 15 周，周三 15:00。地点和老师未提到，已留空。</div>
        <div class="bub u">今天还有什么课？</div>
        <div class="bub a" style="margin-bottom:0">现在是 14:20，还剩 1 节：人工智能基础，产教融合楼。</div>
      </div></div>
      <div class="sc-v"><div class="glass">
        <svg class="mapsv" viewBox="0 0 320 250"><defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#59b7ff"/><stop offset="1" stop-color="#7a6bff"/></linearGradient></defs>
          <path d="M20 224 C84 224 84 150 150 150 S244 84 296 40" fill="none" stroke="rgba(120,150,200,.28)" stroke-width="10" stroke-linecap="round"/>
          <path id="route" d="M20 224 C84 224 84 150 150 150 S244 84 296 40" fill="none" stroke="url(#pg)" stroke-width="6" stroke-linecap="round" stroke-dasharray="1" stroke-dashoffset="1" pathLength="1"/>
          <circle cx="20" cy="224" r="9" fill="#59b7ff" stroke="#fff" stroke-width="3"/><circle cx="296" cy="40" r="9" fill="#7a6bff" stroke="#fff" stroke-width="3"/>
        </svg>
        <div class="steps">西门出发 · 沿主干道直行 · 右转进入产教融合楼<br>到达后提示：教室在 2 楼</div>
      </div></div>
      <div class="sc-v"><div class="glass">
        <div class="radar" id="radar"></div>
        <div class="legend"><span><b style="background:rgba(60,214,160,.85)"></b>全员空课</span><span><b style="background:rgba(120,190,255,.55)"></b>部分人空</span><span><b style="background:var(--chip)"></b>有课</span></div>
      </div></div>
    </div>
    <div class="dots" id="dots"><i></i><i></i><i></i><i></i></div>
  </div>
</section>

<section class="stats" id="stats">
  <div><b data-n="22">0</b><span>套界面主题</span></div>
  <div><b data-n="6">0</b><span>款液态玻璃图标</span></div>
  <div><b data-n="4">0</b><span>个平台</span></div>
  <div><b data-n="6">0</b><span>人同时对比空课</span></div>
</section>

<section class="blk" id="features">
  <h2 class="rv hd">还有这些</h2>
  <p class="sec-sub rv">每一个细节，都顺手。</p>
  <div class="bento">
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 19a2 2 0 0 0 4 0"/></svg></div><h3>提醒与班群通知</h3><p>课前提醒、每日早报。Android 端可选监听班群通知，交给 AI 归纳要点。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg></div><h3>导出与共享</h3><p>高清图片、A4 打印版 PDF、标准 .ics 日历，还能生成公网共享链接，免装 App 网页直接查看。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H4zM8 20h8M12 16v4"/></svg></div><h3>学习通集成</h3><p>课程任务、作业与资料目录一处查看，文档可在软件内直接预览。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3c3 3 3 15 0 18M3 12h18"/></svg></div><h3>主题、图标与小组件</h3><p>主题和图标随心切换。桌面端有悬浮小课表，Android 有桌面小组件。</p></div>
  </div>
</section>

<section class="blk" id="download">
  <h2 class="rv hd">下载</h2>
  <p class="sec-sub rv">国内网络优先走 CNB 高速镜像，自动选择最近的线路。</p>
  <div class="glass dl rv">
    <div class="tabs" id="tabs"></div>
    <div class="pk" id="pk"></div>
    <p class="note" id="note"></p>
  </div>
</section>

<section class="blk" id="privacy">
  <h2 class="rv hd">你的数据，留在你手里</h2>
  <p class="sec-sub rv">需要权限的功能都是可选的，默认关闭。</p>
  <div class="glass priv rv">
    <div><h3>本地加密</h3><p>教务与学习通凭据只在本机加密保存，不上传到我们的服务器。</p></div>
    <div><h3>主动授权</h3><p>班群通知监听需要你手动授予权限并开启开关，默认屏蔽验证码、支付与红包类内容。</p></div>
    <div><h3>开源可查</h3><p>代码以 GPL-3.0 开源，具体行为以 <a style="color:var(--acc)" href="https://github.com/violet27chen/gz-class/blob/main/PRIVACY_AND_DISCLAIMER.md">隐私政策与免责声明</a> 为准。</p></div>
  </div>
</section>

<section class="blk" id="changelog">
  <h2 class="rv hd">最近更新</h2>
  <p class="sec-sub rv" id="clv"></p>
  <div class="glass rv"><pre class="cl" id="cl">加载中…</pre></div>
</section>

<footer>
  广职课表 · 非广西职业技术大学官方应用<br>
  <a href="https://github.com/violet27chen/gz-class">GitHub</a> · <a href="https://github.com/violet27chen/gz-class/releases">全部版本</a> · GPL-3.0
</footer>

<script>
(function(){
  var qs=function(s){return document.querySelector(s)};
  var qa=function(s){return [].slice.call(document.querySelectorAll(s))};
  var reduce=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  function clamp(v){return v<0?0:v>1?1:v}
  function ease(t){return 1-Math.pow(1-t,3)}

  // 玻璃光泽跟随指针
  document.addEventListener("pointermove",function(e){
    var t=e.target.closest&&e.target.closest(".glass");
    if(!t)return;var r=t.getBoundingClientRect();
    t.style.setProperty("--mx",(e.clientX-r.left)+"px");t.style.setProperty("--my",(e.clientY-r.top)+"px");
  });
  // 点击涟漪
  document.addEventListener("pointerdown",function(e){
    var d=document.createElement("div");d.className="rip";d.style.left=e.clientX+"px";d.style.top=e.clientY+"px";
    document.body.appendChild(d);setTimeout(function(){d.remove()},950);
  });

  // 声明文字逐字点亮
  var st=qs("#stmt"),chars=[];
  (function(){var s=st.textContent;st.textContent="";
    for(var i=0;i<s.length;i++){var sp=document.createElement("span");sp.textContent=s[i];st.appendChild(sp);chars.push(sp)}})();

  // 空课雷达格子
  var rd=qs("#radar"),pat="000010100100020001100010200010100020000100010120";
  for(var i=0;i<30;i++){var c=document.createElement("i");var v=(i*7+i%5*3)%11;c.className=v<2?"f":v<5?"p":"";rd.appendChild(c)}

  // 普通元素随滚动渐入渐出（可逆）
  var rvs=qa(".rv");
  rvs.forEach(function(el){
    var sib=[].slice.call(el.parentNode.children).filter(function(c){return c.classList.contains("rv")});
    el._off=(sib.indexOf(el)%2)*40;el._rx=0;el._ry=0;
  });
  function applyRv(el){
    var r=el.getBoundingClientRect(),vh=innerHeight;
    var t=reduce?1:ease(clamp((vh-r.top-el._off-vh*.04)/(vh*.4)));
    var out=reduce?0:clamp((vh*.1-r.bottom)/(vh*.2));
    var tilt=Math.abs(el._rx)+Math.abs(el._ry)>.01;
    if(t>.995&&out===0&&!tilt){el.style.opacity=1;el.style.transform="none";el.style.filter="none";return}
    el.style.opacity=t*(1-out*.6);
    el.style.transform="perspective(900px) translateY("+((1-t)*60-out*20)+"px) scale("+(.9+.1*t)+") rotateX("+((1-t)*12+el._rx)+"deg) rotateY("+el._ry+"deg)";
    if(el.classList.contains("hd"))el.style.filter="blur("+((1-t)*6)+"px)";
  }
  qa(".card").forEach(function(c){
    c.addEventListener("pointermove",function(e){var r=c.getBoundingClientRect();
      c._ry=((e.clientX-r.left)/r.width-.5)*9;c._rx=-((e.clientY-r.top)/r.height-.5)*9;applyRv(c)});
    c.addEventListener("pointerleave",function(){c._rx=0;c._ry=0;applyRv(c)});
  });

  // 数字滚动
  var cio=new IntersectionObserver(function(es){es.forEach(function(en){if(!en.isIntersecting)return;cio.unobserve(en.target);
    var b=en.target,n=+b.dataset.n,t0=performance.now();
    (function f(t){var k=reduce?1:clamp((t-t0)/1400);b.textContent=Math.round(n*ease(k));if(k<1)requestAnimationFrame(f)})(t0);
  })},{threshold:.6});
  qa("[data-n]").forEach(function(b){cio.observe(b)});

  var nav=qs("#nav"),prog=qs("#prog"),tx=qs("#tx"),ic0=qs("#ic0"),win=qs("#win"),bl=qs("#blobs"),
      story=qs("#story"),stx=qa(".sc-tx"),sv=qa(".sc-v"),dots=qa("#dots i"),route=qs("#route");
  var secs=qa("section[id]"),links=qa("nav a.l");
  var tick=false;
  function onScroll(){
    var y=scrollY,vh=innerHeight,max=document.documentElement.scrollHeight-vh;
    prog.style.transform="scaleX("+(max>0?y/max:0)+")";
    nav.classList.toggle("sc",y>10);
    bl.style.transform="translateY("+(-y*.1)+"px)";
    if(!reduce){
      // 首屏：文字上浮淡出，图标缩小
      var hp=clamp(y/(vh*.7));
      tx.style.transform=hp<.001?"none":"translateY("+(-hp*60)+"px) scale("+(1-hp*.06)+")";tx.style.opacity=1-hp*1.15;
      ic0.style.transform=hp<.001?"none":"scale("+(1-hp*.35)+") rotate("+(hp*-12)+"deg)";
      // 产品窗口：从后仰缩小翻转为正面铺满
      var r=win.getBoundingClientRect();
      var wt=ease(clamp((vh-r.top)/(vh*.95)));
      win.style.transform=wt>.995?"none":"translateY("+((1-wt)*50)+"px) rotateX("+((1-wt)*34)+"deg) scale("+(.78+.22*wt)+")";
      win.style.opacity=wt>.995?1:.35+.65*wt;
      // 声明文字
      var sr=st.getBoundingClientRect();
      var sp=clamp((vh*.86-sr.top)/(vh*.55+sr.height*.5));
      chars.forEach(function(c,i){c.style.opacity=.3+.7*clamp(sp*chars.length*1.12-i)});
      // 固定舞台：四幕随滚动交叉淡入
      var sr2=story.getBoundingClientRect(),span=sr2.height-vh;
      var p=clamp(-sr2.top/span),idx=p*4;
      stx.forEach(function(el,i){
        var d=idx-(i+.5),a=Math.abs(d),o=clamp(1.15-(a-.18)*3.4);
        if(a<.06){el.style.opacity=1;el.style.transform="none";el.style.filter="none";el.style.pointerEvents="auto";return}
        el.style.opacity=o;el.style.transform="translateY("+(-d*90)+"px) scale("+(1-Math.min(a,1)*.06)+")";
        el.style.filter="blur("+(Math.max(0,Math.min(a,1)-.25)*8)+"px)";el.style.pointerEvents=o>.5?"auto":"none";
      });
      sv.forEach(function(el,i){
        var d=idx-(i+.5),a=Math.abs(d),o=clamp(1.15-(a-.18)*3.4);
        if(a<.06){el.style.opacity=1;el.style.transform="none";el.style.filter="none";return}
        el.style.opacity=o;el.style.transform="translateY("+(-d*70)+"px) scale("+(1-Math.min(a,1)*.14)+")";
        el.style.filter="blur("+(Math.max(0,Math.min(a,1)-.25)*10)+"px)";
      });
      var cur=Math.min(3,Math.floor(idx));
      dots.forEach(function(el,i){el.classList.toggle("on",i===cur)});
      var lp=clamp(idx-2-.05);var lp2=clamp((idx-2)/1.0);
      route.style.strokeDashoffset=1-clamp((idx-1.75)/0.7);
      rvs.forEach(applyRv);
    } else {route.style.strokeDashoffset=0;chars.forEach(function(c){c.style.opacity=1})}
    var cs="";secs.forEach(function(s){var q=s.getBoundingClientRect();if(q.top<vh*.45&&q.bottom>vh*.3)cs=s.id});
    links.forEach(function(a){a.classList.toggle("on",a.getAttribute("href")==="#"+cs)});
  }
  function req(){if(!tick){tick=true;requestAnimationFrame(function(){tick=false;onScroll()})}}
  addEventListener("scroll",req,{passive:true});addEventListener("resize",req);
  onScroll();

  var G=[
    {id:"windows",name:"Windows",items:[
      ["windowsSetup","windows-setup","安装程序 x64","推荐，Win10 / Win11 64 位"],
      ["windows","windows","便携版 x64","免安装，双击即用"],
      ["windowsMsi","windows-msi","MSI 安装包 x64","适合批量部署"],
      ["windowsArm64Setup","windows-arm64-setup","安装程序 ARM64","骁龙等 ARM 设备"],
      ["windowsArm64","windows-arm64","便携版 ARM64","免安装"]]},
    {id:"mac",name:"macOS",items:[
      ["macArm64","mac-arm64","DMG Apple 芯片","M1 / M2 / M3 / M4"],
      ["macX64","mac-x64","DMG Intel 芯片","Intel 处理器"],
      ["macArm64Zip","mac-arm64-zip","ZIP Apple 芯片","免挂载压缩包"],
      ["macX64Zip","mac-x64-zip","ZIP Intel 芯片","免挂载压缩包"]]},
    {id:"linux",name:"Linux",items:[
      ["linuxDeb","linux-deb","DEB x64","Ubuntu / Debian / 统信 UOS"],
      ["linuxArm64Deb","linux-arm64-deb","DEB ARM64","国产 ARM 平台"],
      ["linuxRpm","linux-rpm","RPM x64","Fedora / CentOS / openSUSE"],
      ["linuxArm64Rpm","linux-arm64-rpm","RPM ARM64","ARM64 发行版"],
      ["linuxAppImage","linux-appimage","AppImage x64","通用单文件"],
      ["linuxArm64AppImage","linux-arm64-appimage","AppImage ARM64","通用单文件"]]},
    {id:"android",name:"Android",items:[
      ["android","android","APK 通用安装包","支持应用内自动更新"]]}
  ];
  var meta=null,cur="windows";
  function size(n){return n>0?(n/1048576).toFixed(1)+" MB":""}
  function render(){
    var tabs=qs("#tabs");tabs.innerHTML="";
    G.forEach(function(g){var b=document.createElement("button");b.textContent=g.name;if(g.id===cur)b.className="on";
      b.onclick=function(){cur=g.id;render()};tabs.appendChild(b)});
    var pk=qs("#pk");pk.innerHTML="";
    var g=G.filter(function(x){return x.id===cur})[0];
    g.items.forEach(function(it){
      var a=meta&&meta[it[0]];
      var el=document.createElement(a?"a":"div");
      if(a){el.href="/api/download/"+it[1]}else{el.className="no"}
      el.innerHTML='<div><div class="t">'+it[2]+'</div><div class="s">'+it[3]+(a&&a.size?" · "+size(a.size):"")+'</div></div><span class="go">'+(a?"下载":"暂无")+'</span>';
      pk.appendChild(el);
    });
    qs("#note").textContent=cur==="mac"?"未做苹果开发者签名：首次打开请在「系统设置 → 隐私与安全性」中点击「仍要打开」。":
      cur==="android"?"首次安装需允许浏览器或文件管理器「安装未知应用」。":
      cur==="windows"?"未做代码签名，Windows SmartScreen 可能提示，选择「更多信息 → 仍要运行」即可。":"AppImage 需先赋予可执行权限：chmod +x 文件名。";
  }
  function detect(){
    var ua=navigator.userAgent||"",p=(navigator.userAgentData&&navigator.userAgentData.platform)||navigator.platform||"";
    var os="windows";
    if(/android/i.test(ua))os="android";
    else if(/iPhone|iPad/i.test(ua))os="ios";
    else if(/Mac/i.test(p+ua))os="mac";
    else if(/Linux|X11/i.test(p+ua))os="linux";
    return os;
  }
  function pick(os,arch){
    var arm=/arm/i.test(arch||"");
    if(os==="android")return["android","android"];
    if(os==="mac")return arm?["macArm64","mac-arm64"]:["macX64","mac-x64"];
    if(os==="linux")return arm?["linuxArm64Deb","linux-arm64-deb"]:["linuxDeb","linux-deb"];
    return arm?["windowsArm64Setup","windows-arm64-setup"]:["windowsSetup","windows-setup"];
  }
  var os=detect();if(G.some(function(g){return g.id===os}))cur=os;
  render();
  function applyMain(arch){
    var a=qs("#mainDl");
    if(os==="ios"){a.textContent="iOS 暂不支持";a.removeAttribute("href");return}
    var k=pick(os,arch);
    if(meta&&meta[k[0]]){a.href="/api/download/"+k[1];
      a.textContent="下载 "+({windows:"Windows",mac:"macOS",linux:"Linux",android:"Android"}[os])+" 版"}
  }
  var archP=(navigator.userAgentData&&navigator.userAgentData.getHighEntropyValues)?navigator.userAgentData.getHighEntropyValues(["architecture"]).then(function(v){return v.architecture||""}).catch(function(){return ""}):Promise.resolve("");
  fetch("/api/update").then(function(r){return r.json()}).then(function(d){
    meta=d;render();
    archP.then(applyMain);
    qs("#ver").textContent=d.tag?("最新版本 "+d.tag+(d.publishedAt?" · "+d.publishedAt.slice(0,10):"")):"暂未获取到版本信息";
    qs("#clv").textContent=d.tag||"";
    var n=(d.notes||"").replace(/^#+\s*/gm,"").replace(/\*\*/g,"").replace(/\x60/g,"").replace(/[\u2600-\u27BF\uFE0F\u200D]|[\uD83C-\uD83E][\uDC00-\uDFFF]/g,"").replace(/^[ \t]+(?=\S)/gm,function(m){return m}).replace(/[ \t]+$/gm,"");
    qs("#cl").textContent=n||"暂无更新说明";
  }).catch(function(){qs("#ver").textContent="版本信息暂时无法获取";qs("#cl").textContent="暂时无法获取更新说明"});
})();
</script>
</body>
</html>`;

export function handleSite(pathname, method) {
  if (pathname === "/favicon.svg" || pathname === "/favicon.ico") {
    return new Response(method === "HEAD" ? null : LOGO_SVG, {
      status: 200,
      headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400", ...CORS_HEADERS }
    });
  }
  const page = PAGE.split("__LOGO__").join(LOGO_SVG);
  return new Response(method === "HEAD" ? null : page, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin"
    }
  });
}
