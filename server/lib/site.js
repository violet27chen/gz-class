// 官网首页（单页静态 HTML，由 Worker 在 / 直接提供；下载与版本信息实时读取 /api/update）
import { CORS_HEADERS } from "./common.js";

const LOGO_SVG = String.raw`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cc4ff"/><stop offset="1" stop-color="#3a7bff"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/><path d="M32 10c7 10 12 16 12 23a12 12 0 0 1-24 0c0-7 5-13 12-23z" fill="#fff" fill-opacity=".92"/><path d="M26 34h12M26 39h8" stroke="#3a7bff" stroke-width="2.6" stroke-linecap="round"/></svg>`;

// 立体水滴：实色蓝渐变 + 白色描边 + 高光与反光弧，亮暗背景下都清晰可辨
function dropSvg(k) {
  return '<svg class="drop" viewBox="0 0 200 240" aria-hidden="true"><defs>'
    + '<linearGradient id="dg' + k + '" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#c4e8ff"/><stop offset=".5" stop-color="#4aa3ff"/><stop offset="1" stop-color="#1e56f5"/></linearGradient>'
    + '<radialGradient id="dh' + k + '" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>'
    + '<path d="M100 8C132 58 176 100 176 150a76 76 0 0 1-152 0C24 100 68 58 100 8z" fill="url(#dg' + k + ')" stroke="rgba(255,255,255,.95)" stroke-width="3"/>'
    + '<ellipse cx="68" cy="138" rx="20" ry="36" fill="url(#dh' + k + ')" transform="rotate(18 68 138)"/>'
    + '<path d="M54 170a52 52 0 0 0 76 32" stroke="rgba(255,255,255,.6)" stroke-width="5" fill="none" stroke-linecap="round"/>'
    + '<circle cx="134" cy="96" r="6" fill="#fff" fill-opacity=".8"/></svg>';
}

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
  --bg1:#dcecff;--bg2:#f4f8ff;--ink:#0d1b2e;--sub:#51627a;--acc:#2f7bff;--acc2:#59b7ff;
  --glass:rgba(255,255,255,.34);--glass-b:rgba(255,255,255,.62);--glass-s:rgba(40,80,160,.16);
  --card:rgba(255,255,255,.42);--chip:rgba(255,255,255,.55);
}
@media(prefers-color-scheme:dark){:root{
  --bg1:#0a1224;--bg2:#101a33;--ink:#eaf1ff;--sub:#9fb0cc;--acc:#5b9bff;--acc2:#6fd0ff;
  --glass:rgba(30,44,80,.38);--glass-b:rgba(255,255,255,.2);--glass-s:rgba(0,0,0,.45);
  --card:rgba(30,44,80,.46);--chip:rgba(255,255,255,.1);
}}
*{box-sizing:border-box;margin:0}
html{scroll-behavior:smooth}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:var(--ink);background:linear-gradient(160deg,var(--bg1),var(--bg2));min-height:100vh;overflow-x:hidden;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.blobs{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.blobs i{position:absolute;border-radius:50%;filter:blur(70px);opacity:.55;animation:float 22s ease-in-out infinite}
.blobs i:nth-child(1){width:46vw;height:46vw;left:-10vw;top:-12vw;background:#7cc4ff}
.blobs i:nth-child(2){width:38vw;height:38vw;right:-8vw;top:18vh;background:#a89bff;animation-delay:-7s}
.blobs i:nth-child(3){width:42vw;height:42vw;left:25vw;bottom:-18vw;background:#6fe3d0;animation-delay:-13s}
@media(prefers-color-scheme:dark){.blobs i{opacity:.28}}
@keyframes float{50%{transform:translate(4vw,5vh) scale(1.12)}}
.glass{position:relative;background:var(--glass);backdrop-filter:blur(26px) saturate(180%);-webkit-backdrop-filter:blur(26px) saturate(180%);border:1px solid var(--glass-b);border-radius:28px;box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 24px 60px var(--glass-s);overflow:hidden}
.glass::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(260px circle at var(--mx,50%) var(--my,0%),rgba(255,255,255,.38),transparent 70%);opacity:0;transition:opacity .3s}
.glass:hover::before{opacity:1}
nav{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:6px;padding:8px 10px 8px 14px;border-radius:999px;width:min(720px,calc(100% - 24px))}
nav .brand{display:flex;align-items:center;gap:9px;font-weight:700;margin-right:auto}
nav .brand svg{width:26px;height:26px}
nav a.l{padding:7px 13px;border-radius:999px;font-size:14px;color:var(--sub);transition:.2s}
nav a.l:hover{background:var(--chip);color:var(--ink)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 24px;border-radius:999px;font-weight:600;font-size:16px;border:1px solid var(--glass-b);cursor:pointer;transition:transform .25s cubic-bezier(.3,1.6,.5,1),box-shadow .25s;color:var(--ink);background:var(--chip);backdrop-filter:blur(16px);font-family:inherit}
.btn:hover{transform:translateY(-2px) scale(1.04)}
.btn:active{transform:scale(.96)}
.btn.pri{color:#fff;border-color:rgba(255,255,255,.5);background:linear-gradient(180deg,var(--acc2),var(--acc));box-shadow:inset 0 1px 0 rgba(255,255,255,.6),0 10px 30px rgba(47,123,255,.45)}
.btn.sm{padding:8px 16px;font-size:14px}
section{max-width:1080px;margin:0 auto;padding:0 20px}
.hero{min-height:100vh;display:grid;grid-template-columns:1.05fr .95fr;align-items:center;gap:30px;padding-top:96px;padding-bottom:40px}
.hero h1{font-size:clamp(44px,7vw,76px);line-height:1.04;letter-spacing:-.02em;font-weight:800;background:linear-gradient(120deg,var(--ink),var(--acc));-webkit-background-clip:text;background-clip:text;color:transparent}
.hero p.lead{margin:18px 0 28px;font-size:clamp(16px,2vw,20px);color:var(--sub);line-height:1.7;max-width:30em}
.cta{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.ver{margin-top:16px;font-size:13px;color:var(--sub)}
.stage{position:relative;height:520px;display:grid;place-items:center}
.dw{position:absolute;z-index:4;will-change:transform}
.dw.a{width:190px;left:-2%;top:0}
.dw.b{width:96px;right:2%;bottom:2%}
.drop{display:block;width:100%;height:auto;filter:drop-shadow(0 26px 30px rgba(30,91,255,.5)) drop-shadow(0 0 1px rgba(255,255,255,.9));animation:bob 6s ease-in-out infinite}
.dw.b .drop{animation-delay:-3s;animation-duration:7s}
@keyframes bob{50%{transform:translateY(-14px) rotate(3deg) scale(1.03)}}
.ww{width:100%;max-width:470px;will-change:transform;position:relative;z-index:2}
.win{width:100%;border-radius:24px}
nav{transition:padding .3s,background .3s,box-shadow .3s,width .3s}
nav.sc{padding:5px 8px 5px 12px;width:min(640px,calc(100% - 24px))}
nav a.l.on{background:var(--chip);color:var(--ink)}
#prog{position:fixed;top:0;left:0;height:3px;width:100%;transform-origin:0 50%;transform:scaleX(0);background:linear-gradient(90deg,var(--acc2),var(--acc),#a89bff);z-index:60;box-shadow:0 0 12px var(--acc)}
.hero .tx{will-change:transform,opacity}
.hd{will-change:filter}
.win .bar{display:flex;gap:7px;padding:13px 16px}
.win .bar b{width:11px;height:11px;border-radius:50%;background:#ff6159}
.win .bar b:nth-child(2){background:#ffbd2e}.win .bar b:nth-child(3){background:#28c940}
.win .body{display:grid;grid-template-columns:96px 1fr;gap:10px;padding:0 12px 14px}
.side{display:flex;flex-direction:column;gap:7px;font-size:11px}
.side span{padding:8px 9px;border-radius:12px;background:var(--chip);color:var(--sub)}
.side span.on{background:linear-gradient(180deg,var(--acc2),var(--acc));color:#fff}
.grid{display:grid;grid-template-columns:repeat(5,1fr);grid-auto-rows:46px;gap:6px}
.grid div{border-radius:11px;padding:6px 7px;font-size:10px;line-height:1.3;font-weight:600;color:#10243f}
.c1{background:rgba(255,170,170,.75)}.c2{background:rgba(150,215,255,.8)}.c3{background:rgba(190,170,255,.75)}.c4{background:rgba(150,235,200,.8)}.c5{background:rgba(255,210,140,.8)}
.grid .e{background:var(--chip)}
h2{font-size:clamp(30px,4.6vw,46px);letter-spacing:-.02em;text-align:center;margin-bottom:12px}
.sec-sub{text-align:center;color:var(--sub);margin-bottom:44px;font-size:17px}
.bento{display:grid;grid-template-columns:repeat(6,1fr);gap:16px}
.card{padding:26px;grid-column:span 2;background:var(--card)}
.card.w3{grid-column:span 3}.card.w4{grid-column:span 4}
.card h3{font-size:19px;margin:12px 0 8px}
.card p{color:var(--sub);line-height:1.65;font-size:15px}
.ic{width:46px;height:46px;border-radius:15px;display:grid;place-items:center;color:#fff;background:linear-gradient(160deg,var(--acc2),var(--acc));box-shadow:inset 0 1px 0 rgba(255,255,255,.6),0 8px 20px rgba(47,123,255,.35)}
.ic svg{width:24px;height:24px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.dl{padding:34px;margin-top:10px}
.tabs{display:inline-flex;gap:4px;padding:5px;border-radius:999px;background:var(--chip);margin-bottom:22px;flex-wrap:wrap}
.tabs button{border:0;background:none;color:var(--sub);padding:9px 20px;border-radius:999px;font-size:15px;font-weight:600;cursor:pointer;font-family:inherit;transition:.25s}
.tabs button.on{background:linear-gradient(180deg,var(--acc2),var(--acc));color:#fff;box-shadow:0 6px 16px rgba(47,123,255,.4)}
.pk{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.pk a,.pk div.no{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:15px 18px;border-radius:20px;background:var(--chip);border:1px solid var(--glass-b);transition:transform .25s cubic-bezier(.3,1.6,.5,1)}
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
section.blk{padding-top:92px}
.rip{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:2px solid rgba(120,190,255,.9);pointer-events:none;z-index:50;animation:rip .9s ease-out forwards}
@keyframes rip{to{transform:scale(11);opacity:0}}
.rv{will-change:transform,opacity;transition:transform .14s linear,opacity .14s linear,filter .14s linear}
@media(max-width:860px){
  .hero{grid-template-columns:1fr;text-align:center;padding-top:110px}
  .hero p.lead{margin-left:auto;margin-right:auto}.cta{justify-content:center}
  .stage{height:430px}.drop{left:0}
  .card,.card.w3,.card.w4{grid-column:span 6}
  .priv{grid-template-columns:1fr}
  nav a.l.hide{display:none}
}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div id="prog"></div>
<div class="blobs" id="blobs"><i></i><i></i><i></i></div>
<nav class="glass">
  <a class="brand" href="/">__LOGO__<span>广职课表</span></a>
  <a class="l hide" href="#features">功能</a>
  <a class="l hide" href="#privacy">隐私</a>
  <a class="l hide" href="#changelog">更新</a>
  <a class="btn pri sm" href="#download">下载</a>
</nav>

<section class="hero">
  <div class="tx" id="tx">
    <h1>你的课表，<br>清澈而简单。</h1>
    <p class="lead">教务直连登录，周视图一目了然。AI 助手能查课表、写日程，校园步行导航和多人空课雷达一并带上。Windows、macOS、Linux、Android 全平台可用。</p>
    <div class="cta">
      <a id="mainDl" class="btn pri" href="#download">下载广职课表</a>
      <a class="btn" href="#features">了解功能</a>
    </div>
    <div class="ver" id="ver">正在获取最新版本…</div>
  </div>
  <div class="stage">
    <div class="dw a" id="da">__DROP1__</div><div class="dw b" id="db">__DROP2__</div>
    <div class="ww" id="ww"><div class="glass win" id="win">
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
    </div></div>
  </div>
</section>

<section class="blk" id="features">
  <h2 class="rv hd">一个软件，装下整个学期</h2>
  <p class="sec-sub rv">界面是液态玻璃，背后是实打实的功能。</p>
  <div class="bento">
    <div class="glass card w4 rv"><div class="ic"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/></svg></div><h3>教务直连与周视图</h3><p>登录后自动同步课表，周视图、日视图、全部周三种看法。休息时段按「中午休息」「下午休息」独立显示，下节课倒计时一眼可见。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M12 3l2.2 5.3L20 10l-4.4 3.7L17 19.5 12 16.5 7 19.5l1.4-5.8L4 10l5.8-1.7z"/></svg></div><h3>AI 课表助手</h3><p>问「今天还有什么课」，或直接说「周三下午 3 点开班会」，它会按真实校历算准周次并写入日程。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></div><h3>校园步行导航</h3><p>内置校内路网与教室楼层，沿真实道路生成路线，支持语音播报。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.5 2.8-6 6-6s6 2.5 6 6M15.5 14.5c3 0 5.5 2 5.5 5"/></svg></div><h3>多人空课雷达</h3><p>宿舍或小组 2 到 6 人，一眼找到大家都有空的时间。</p></div>
    <div class="glass card rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 19a2 2 0 0 0 4 0"/></svg></div><h3>提醒与班群通知</h3><p>课前提醒、每日早报。Android 端可选监听班群通知，交给 AI 归纳要点。</p></div>
    <div class="glass card w3 rv"><div class="ic"><svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg></div><h3>导出与共享</h3><p>高清图片、A4 打印版 PDF、标准 .ics 日历，还能生成公网共享链接，免装 App 网页直接查看。</p></div>
    <div class="glass card w3 rv"><div class="ic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3c3 3 3 15 0 18M3 12h18"/></svg></div><h3>主题、图标与小组件</h3><p>22 套主题、6 款液态玻璃图标可切换。桌面端有悬浮小课表，Android 有桌面小组件。</p></div>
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
  // 光泽跟随指针
  document.addEventListener("pointermove",function(e){
    var t=e.target.closest&&e.target.closest(".glass");
    if(!t)return;var r=t.getBoundingClientRect();
    t.style.setProperty("--mx",(e.clientX-r.left)+"px");t.style.setProperty("--my",(e.clientY-r.top)+"px");
  });
  // 水滴涟漪
  document.addEventListener("pointerdown",function(e){
    var d=document.createElement("div");d.className="rip";d.style.left=e.clientX+"px";d.style.top=e.clientY+"px";
    document.body.appendChild(d);setTimeout(function(){d.remove()},950);
  });
  // 水滴鼠标视差
  var drops=document.querySelectorAll(".drop");
  document.addEventListener("pointermove",function(e){
    var x=(e.clientX/innerWidth-.5),y=(e.clientY/innerHeight-.5);
    drops.forEach(function(d,i){var k=i?-40:28;d.style.translate=(x*k)+"px "+(y*k)+"px"});
  });

  // 滚动联动：进度条、首屏视差与变形、元素随滚动渐入渐出、导航高亮
  var reduce=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  var rvs=[].slice.call(document.querySelectorAll(".rv"));
  rvs.forEach(function(el){
    var sib=[].slice.call(el.parentNode.children).filter(function(c){return c.classList.contains("rv")});
    el._off=(sib.indexOf(el)%3)*46;el._rx=0;el._ry=0;
  });
  function ease(t){return 1-Math.pow(1-t,3)}
  function clamp(v){return v<0?0:v>1?1:v}
  function applyRv(el){
    var r=el.getBoundingClientRect(),vh=innerHeight;
    var t=reduce?1:ease(clamp((vh-r.top-el._off-vh*.06)/(vh*.42)));
    var out=reduce?0:clamp((vh*.16-r.bottom)/(vh*.2));
    var p=t*(1-out*.6);
    el.style.opacity=p;
    el.style.transform="perspective(900px) translateY("+((1-t)*54-out*20)+"px) scale("+(.92+.08*t)+") rotateX("+((1-t)*10+el._rx)+"deg) rotateY("+el._ry+"deg)";
    if(el.classList.contains("hd"))el.style.filter="blur("+((1-t)*10)+"px)";
  }
  var secs=[].slice.call(document.querySelectorAll("section[id]")),links=[].slice.call(document.querySelectorAll("nav a.l"));
  var navEl=qs("nav"),prog=qs("#prog"),tx=qs("#tx"),ww=qs("#ww"),da=qs("#da"),db=qs("#db"),bl=qs("#blobs");
  var tick=false;
  function onScroll(){
    var y=scrollY,vh=innerHeight,max=document.documentElement.scrollHeight-vh;
    prog.style.transform="scaleX("+(max>0?y/max:0)+")";
    navEl.classList.toggle("sc",y>40);
    var hp=reduce?0:clamp(y/vh);
    tx.style.transform="translateY("+(-hp*70)+"px)";tx.style.opacity=1-hp*1.3;
    ww.style.transform="perspective(1100px) rotateY("+(-9+hp*9)+"deg) rotateX("+(4-hp*4)+"deg) translateY("+(-hp*50)+"px) scale("+(1-hp*.1)+")";
    da.style.transform="translateY("+(hp*vh*.55)+"px) scale("+(1-hp*.25)+") rotate("+(hp*40)+"deg)";
    db.style.transform="translateY("+(-hp*90)+"px) scale("+(1+hp*.3)+")";
    bl.style.transform="translateY("+(-y*.12)+"px) scale("+(1+y/vh*.04)+")";
    rvs.forEach(applyRv);
    var cur="";secs.forEach(function(s){var r=s.getBoundingClientRect();if(r.top<vh*.45&&r.bottom>vh*.3)cur=s.id});
    links.forEach(function(a){a.classList.toggle("on",a.getAttribute("href")==="#"+cur)});
  }
  function req(){if(!tick){tick=true;requestAnimationFrame(function(){tick=false;onScroll()})}}
  addEventListener("scroll",req,{passive:true});addEventListener("resize",req);
  // 卡片 3D 倾斜
  document.querySelectorAll(".card").forEach(function(c){
    c.addEventListener("pointermove",function(e){var r=c.getBoundingClientRect();
      c._ry=((e.clientX-r.left)/r.width-.5)*10;c._rx=-((e.clientY-r.top)/r.height-.5)*10;applyRv(c)});
    c.addEventListener("pointerleave",function(){c._rx=0;c._ry=0;applyRv(c)});
  });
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
    else if(/Mac/i.test(p+ua)&&!/iPhone|iPad/i.test(ua))os="mac";
    else if(/Linux|X11/i.test(p+ua))os="linux";
    else if(/iPhone|iPad/i.test(ua))os="ios";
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
    var n=(d.notes||"").replace(/^#+\s*/gm,"").replace(/\*\*/g,"").replace(/\x60/g,"");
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
  const page = PAGE.replace("__LOGO__", LOGO_SVG).replace("__DROP1__", dropSvg("1")).replace("__DROP2__", dropSvg("2"));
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
