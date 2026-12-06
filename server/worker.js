// Cloudflare Worker (Headless API) + Cloudflare KV + AMap Security Proxy
//
// 环境变量 / Secrets：
//   SCHEDULES    -> Cloudflare KV Namespace
//   AMAP_KEY     -> 高德 Web端 (JS API) Key（通过 wrangler secret put AMAP_KEY 设置）
//   AMAP_JSCODE  -> 高德安全密钥（通过 wrangler secret put AMAP_JSCODE 设置）
//
// 接口规范：
//   GET    /health                  健康检查
//   GET    /:code                   读取共享课表 JSON（支持 ETag / If-None-Match）
//   GET    /api/share/:code         同 GET /:code
//   PUT    /api/share/:code         创建或更新共享课表（通过 X-Share-Token 校验所有者权限）
//   DELETE /api/share/:code         停止共享并从 KV 彻底删除（通过 X-Share-Token 校验）
//   GET    /api/avatar/:id          读取账号关联云端头像（支持 ETag / If-None-Match）
//   PUT    /api/avatar/:id          上传或更新云端头像（通过 X-Avatar-Token 校验，永久保留）
//   DELETE /api/avatar/:id          清除云端头像（通过 X-Avatar-Token 校验）
//   GET    /api/update                   自动更新源（读取最新 GitHub Release，边缘缓存、0 KV 消耗）
//   GET/HEAD /api/download/android       转发最新 Android APK 安装包
//   GET/HEAD /api/download/windows       转发最新 Windows 便携版 EXE
//   GET/HEAD /api/download/windows-setup 转发最新 Windows Setup 安装程序
//   GET/HEAD /api/download/mac-arm64     转发最新 macOS Apple Silicon DMG
//   GET/HEAD /api/download/mac-x64       转发最新 macOS Intel DMG
//   GET/HEAD /api/download/linux-deb     转发最新 Ubuntu/Debian DEB
//   GET/HEAD /api/download/linux-rpm     转发最新 CentOS/RHEL/Fedora RPM
//   GET    /_AMapService/loader.js  代理加载高德 JS API 2.0（服务端注入 AMAP_KEY）
//   GET    /_AMapService/*          高德官方安全密钥反向代理（服务端注入 AMAP_JSCODE）

const DOMAIN = "https://class.violet27chen.com";
const GITHUB_REPO = "violet27chen/gz-class";
const CNB_REPO = "comfyui27/gz-class";
const CODE_RE = /^[a-zA-Z0-9_-]{4,32}$/;
const AVATAR_ID_RE = /^[a-f0-9]{16,64}$/;
const AVATAR_DATAURL_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX_BYTES = 64 * 1024;
const MAX_BYTES = 200 * 1024;
const TTL_SECONDS = 60 * 60 * 24 * 180; // 180 天无更新自动过期清理
const FORBIDDEN_KEYS = new Set(["password", "pwd", "mm", "cookies", "cookie", "jsessionid", "xh", "xh_id"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Share-Token, X-Avatar-Token, If-None-Match",
  "Access-Control-Expose-Headers": "ETag"
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function hasForbiddenKeys(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 5) return false;
  if (Array.isArray(obj)) return obj.some(item => hasForbiddenKeys(item, depth + 1));
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) return true;
    if (v && typeof v === "object" && hasForbiddenKeys(v, depth + 1)) return true;
  }
  return false;
}

function sanitizePayload(raw) {
  const lessons = raw.lessons.slice(0, 300).filter(l => l && typeof l === "object" && typeof l.Name === "string" && l.Name.trim()).map(l => ({
    Day: String(l.Day || ""),
    Period: String(l.Period || ""),
    Name: String(l.Name || "").trim(),
    Room: String(l.Room || ""),
    Building: String(l.Building || ""),
    Floor: String(l.Floor || ""),
    RoomType: String(l.RoomType || ""),
    Weeks: String(l.Weeks || ""),
    Teacher: String(l.Teacher || ""),
    CampusId: String(l.CampusId || ""),
    Starts: l.Starts || null,
    Ends: l.Ends || null
  }));
  const clock = (raw.clock && typeof raw.clock === "object")
    ? { Monday: raw.clock.Monday || null, Bells: (raw.clock.Bells && typeof raw.clock.Bells === "object") ? raw.clock.Bells : {} }
    : { Monday: null, Bells: {} };
  return {
    version: 1,
    app: "guangzhi-schedule",
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
    term: String(raw.term || ""),
    className: String(raw.className || ""),
    sharedBy: String(raw.sharedBy || raw.className || "同班同学"),
    lessons,
    clock
  };
}

function getEdgeCache() {
  return (typeof caches !== "undefined" && caches && caches.default) ? caches.default : null;
}

function shareCacheRequest(code) {
  return new Request(`${DOMAIN}/__edge_cache/share/${encodeURIComponent(code)}`, { method: "GET" });
}

function assetCacheRequest(pathname) {
  return new Request(`${DOMAIN}/__edge_cache/asset${pathname}`, { method: "GET" });
}

async function computeContentHash(obj) {
  if (!obj || typeof obj !== "object") return "";
  const canonical = JSON.stringify({
    term: String(obj.term || ""),
    className: String(obj.className || ""),
    sharedBy: String(obj.sharedBy || ""),
    lessons: Array.isArray(obj.lessons) ? obj.lessons : [],
    clock: (obj.clock && typeof obj.clock === "object")
      ? { Monday: obj.clock.Monday || null, Bells: obj.clock.Bells || {} }
      : { Monday: null, Bells: {} }
  });
  return (await sha256Hex(canonical)).slice(0, 24);
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

function renderShareWebPage(code, jsonText) {
  let data = {};
  try { data = JSON.parse(jsonText); } catch {}
  const title = `${data.sharedBy || data.className || "同班同学"} 的广职课表`;
  const term = data.term || "广西职业技术大学";
  const safeJson = String(jsonText || "{}").replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  const safeCode = escapeHtml(code);
  const safeTitle = escapeHtml(title);
  const safeTerm = escapeHtml(term);

  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${safeTitle}</title>
<style>
:root{--accent:#007AFF;--accent-soft:rgba(0,122,255,.11);--canvas:#FFFFFF;--sidebar:#F5F5F7;--line:rgba(60,60,67,.12);--line-soft:rgba(60,60,67,.06);--label:#1D1D1F;--label2:#6E6E73;--label3:#86868B;--fill:rgba(120,120,128,.09)}
@media(prefers-color-scheme:dark){:root{--accent:#0A84FF;--accent-soft:rgba(10,132,255,.2);--canvas:#000000;--sidebar:#161618;--line:rgba(255,255,255,.12);--line-soft:rgba(255,255,255,.06);--label:#F5F5F7;--label2:#98989D;--label3:#636366;--fill:rgba(255,255,255,.09)}}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei UI",sans-serif;-webkit-font-smoothing:antialiased;background:var(--canvas);color:var(--label)}
.topbar{position:sticky;top:0;z-index:10;background:var(--canvas);border-bottom:1px solid var(--line)}
.topbar-in{max-width:760px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;min-width:0}.logo{width:30px;height:30px;border-radius:8px;flex:none;display:grid;place-items:center;background:var(--accent);color:#fff;font-size:16px;font-weight:600}
.title b{display:block;font-size:15px;font-weight:600;letter-spacing:-.02em}.title span{font-size:12px;color:var(--label2)}
.acts{display:flex;gap:6px;align-items:center}
.btn{border:0;background:var(--fill);color:var(--label);border-radius:8px;height:32px;padding:0 12px;font-weight:500;font-size:12.5px;cursor:pointer}
.btn:hover{opacity:.85}.btn.pri{background:var(--accent);color:#fff}
.wrap{max-width:760px;margin:0 auto;padding:12px 16px 36px}
.spot{background:var(--sidebar);border:1px solid var(--line);border-radius:10px;padding:9px 12px;margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px}
.spot .tag{background:var(--accent-soft);color:var(--accent);font-weight:600;font-size:11px;padding:2px 7px;border-radius:5px}
.bar{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px}
.wctl{display:flex;align-items:center;gap:6px}.wctl select{height:32px;border-radius:8px;border:1px solid var(--line);background:var(--canvas);color:var(--label);padding:0 10px;font-weight:600;font-size:13px}
.days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;padding:6px 0 10px;border-bottom:1px solid var(--line);margin-bottom:12px}
.day-btn{border:0;background:transparent;color:var(--label);padding:4px 0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px}
.day-btn .wk{font-size:11px;color:var(--label2);font-weight:500}
.day-btn .num{width:32px;height:32px;border-radius:999px;display:grid;place-items:center;font-size:14px;font-weight:500;font-variant-numeric:tabular-nums}
.day-btn.on .num{background:var(--accent);color:#fff;font-weight:600}
.day-btn small{font-size:10px;color:var(--label3)}
.cards{display:flex;flex-direction:column;gap:8px}
.row{display:flex;gap:12px;align-items:stretch}
.tm{width:48px;flex:none;text-align:right;display:flex;flex-direction:column;justify-content:center;font-variant-numeric:tabular-nums}.tm b{font-size:13px;font-weight:600}.tm span{font-size:11px;color:var(--label3)}
.card{flex:1;min-width:0;border-left:3.5px solid var(--accent);border-radius:9px;padding:10px 13px;display:flex;flex-direction:column;gap:4px}
.card strong{font-size:14.5px;font-weight:600;line-height:1.3}.card p{margin:0;font-size:12px;opacity:.85;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}.meta-it{display:inline-flex;align-items:center;gap:4px}.spot-loc{display:inline-flex;align-items:center;gap:4px;color:var(--label2)}.fl{display:inline-block;padding:0 5px;border-radius:4px;background:rgba(0,0,0,.07);font-size:10px;font-weight:500;margin-left:3px}
.empty{padding:48px 16px;text-align:center;color:var(--label2);font-size:14px}
.foot{margin-top:24px;padding-top:14px;border-top:1px solid var(--line-soft);text-align:center;font-size:12px;color:var(--label3)}
</style></head><body>
<div class="topbar"><div class="topbar-in">
  <div class="brand"><div class="logo">广</div><div class="title"><b>${safeTitle}</b><span>${safeTerm} · 免装 App 网页直看</span></div></div>
  <div class="acts">
    <button class="btn" id="copyBtn">复制短码 ${safeCode}</button>
    <button class="btn pri" id="icsBtn">导出 .ics 日历</button>
  </div>
</div></div>
<div class="wrap">
<div id="spot"></div>
<div class="bar">
  <div class="wctl">
    <button class="btn" id="prevW">‹</button>
    <select id="weekSel"></select>
    <button class="btn" id="nextW">›</button>
    <button class="btn" id="nowW">本周</button>
  </div>
  <span id="meta" style="font-size:12px;color:var(--label2)"></span>
</div>
<div class="days" id="dayBar"></div>
<div class="cards" id="list"></div>
<div class="foot">广职课表公网共享 · 仅展示脱敏课程安排 · 可在客户端粘贴短码 <b>${safeCode}</b> 订阅</div>
</div>
<script id="gz-data" type="application/json">${safeJson}</script>
<script>
(function(){
const data=JSON.parse(document.getElementById("gz-data").textContent||"{}");
const lessons=Array.isArray(data.lessons)?data.lessons:[];
const DEF={1:{Start:"08:00",End:"08:40"},2:{Start:"08:45",End:"09:25"},3:{Start:"09:45",End:"10:25"},4:{Start:"10:30",End:"11:10"},5:{Start:"11:20",End:"12:00"},6:{Start:"14:00",End:"14:40"},7:{Start:"14:45",End:"15:25"},8:{Start:"15:45",End:"16:25"},9:{Start:"16:30",End:"17:10"},10:{Start:"19:00",End:"19:40"},11:{Start:"19:45",End:"20:25"},12:{Start:"20:35",End:"21:15"},13:{Start:"21:20",End:"22:00"}};
const bells=(data.clock&&data.clock.Bells&&Object.keys(data.clock.Bells).length)?data.clock.Bells:DEF;
const monday=(data.clock&&data.clock.Monday)||"2026-08-31";
const DAY_NAMES=["周一","周二","周三","周四","周五","周六","周日"];
const SHORT_DAYS=["一","二","三","四","五","六","日"];
const PALETTES=[
  ["#007AFF","rgba(0,122,255,.11)","#004999"],["#FF2D55","rgba(255,45,85,.10)","#9E1432"],
  ["#FF9500","rgba(255,149,0,.12)","#9A5500"],["#AF52DE","rgba(175,82,222,.11)","#6A2491"],
  ["#30B0C7","rgba(48,176,199,.12)","#116475"],["#5856D6","rgba(88,86,214,.11)","#343299"],
  ["#34C759","rgba(52,199,89,.12)","#166B2C"],["#A2845E","rgba(162,132,94,.13)","#5E482C"]
];
const PIN_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></svg>';
const USER_SVG='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><circle cx="12" cy="7.5" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/></svg>';
function wd(s){const d=String(s||"").trim().replace(/^(星期|礼拜|周)/,"").replace("天","日");if(/^[1-7]$/.test(d))return +d-1;return "一二三四五六日".indexOf(d);}
function ps(t){const out=[];const p=String(t||"").replace(/[（(]\\s*\\d{1,2}[:：].*$/,"");for(const x of p.replace(/第|节|\\s/g,"").split(/[,，、]/)){const m=x.match(/^(\\d+)(?:[-~～—–至](\\d+))?$/);if(!m)continue;for(let i=+m[1];i<=+(m[2]||m[1]);i++)out.push(i);}return out;}
function occ(r,w){for(const part of String(r||"").replace(/\\s/g,"").split(/[,，、;；]/)){if(part==="每周"||part==="全周")return true;const m=part.match(/^第?(\\d+)(?:[-~～—–至](\\d+))?周?(?:[（(]?([单双])周?[）)]?)?$/);if(!m)continue;if(w>=+m[1]&&w<=+(m[2]||m[1])&&(!m[3]||(m[3]==="单")===(w%2===1)))return true;}return false;}
function times(l){const a=ps(l.Period);let s=l.Starts||"",e=l.Ends||"";for(const k of a)if(bells[k]&&bells[k].Start){s=bells[k].Start;break;}for(let i=a.length-1;i>=0;i--)if(bells[a[i]]&&bells[a[i]].End){e=bells[a[i]].End;break;}return {s,e,p0:a[0]||99};}
const nowD=new Date(Date.now()+8*3600000), todayIso=nowD.toISOString().slice(0,10), nowHm=nowD.toISOString().slice(11,16), todayDay=(nowD.getUTCDay()+6)%7;
const curWeek=Math.max(1,Math.min(24,Math.floor((Date.parse(todayIso+"T00:00:00Z")-Date.parse(monday+"T00:00:00Z"))/86400000/7)+1));
let selWeek=curWeek, selDay=todayDay;
const sel=document.getElementById("weekSel");
for(let w=1;w<=24;w++){const o=document.createElement("option");o.value=w;o.textContent=w===curWeek?("本周 · 第 "+w+" 周"):("第 "+w+" 周");sel.appendChild(o);}
function floorTag(l){
  const f=String(l.Floor||"").trim();
  if(f){const m=f.match(/^0?(\\d{1,2})(?:楼|层|F)?$/i);if(m)return m[1]+"楼";if(/楼$/.test(f))return f;}
  const r=String(l.Room||"").trim();
  if(!r||/体育场|田径场|操场|足球场|篮球场|室外|户外/.test(r))return "";
  const nk=r.replace(/\\s+/g,"").replace(/[－—_]/g,"-").toUpperCase();
  const known={"2-1T":"3楼阶梯","二教1T":"3楼阶梯","2教1T":"3楼阶梯","第二教学楼1T":"3楼阶梯","2-2T":"4楼阶梯","二教2T":"4楼阶梯","2教2T":"4楼阶梯","第二教学楼2T":"4楼阶梯","2-3T":"5楼阶梯","二教3T":"5楼阶梯","2教3T":"5楼阶梯","第二教学楼3T":"5楼阶梯"};
  if(known[nk])return known[nk];
  if(/(?:^|[-－—_\\s教楼训])([1-9])\\s*[Tt](?:[^\\da-z]|$)/.test(r))return "阶梯";
  const st=r.replace(/第?[一二三四五六七八九十\\d]+(?:号)?(?:教学楼|实训楼|食堂|区)/g," ").replace(/(?:实训|教学楼|教|楼)[一二三四五六七八九十\\d]+\\s*[-－—_]?/g," ").replace(/^\\d\\s*[-－—_]\\s*/," ");
  const nm=st.match(/(?:^|[^\\d])([1-9]\\d{2,3})(?!\\s*栋|\\d)/);
  if(nm){const n=nm[1].length===4?+nm[1].slice(0,2):+nm[1].slice(0,1);if(n>=1&&n<=20)return n+"楼";}
  return "";
}
function render(){
  sel.value=String(selWeek);
  const wList=lessons.filter(l=>occ(l.Weeks,selWeek));
  document.getElementById("meta").textContent="第 "+selWeek+" 周共 "+wList.length+" 节课";
  const db=document.getElementById("dayBar"); db.innerHTML="";
  for(let d=0;d<7;d++){
    const cnt=wList.filter(l=>wd(l.Day)===d).length;
    const b=document.createElement("button"); b.className="day-btn"+(d===selDay?" on":"");
    b.innerHTML='<span class="wk">'+SHORT_DAYS[d]+'</span><span class="num">'+(d+1)+'</span><small>'+(cnt?cnt+"节":"·")+"</small>";
    b.onclick=()=>{selDay=d;render();}; db.appendChild(b);
  }
  const dList=wList.filter(l=>wd(l.Day)===selDay).map(l=>({l,t:times(l)})).sort((a,b)=>a.t.p0-b.t.p0);
  const box=document.getElementById("list"); box.innerHTML="";
  if(!dList.length){box.innerHTML='<div class="empty">'+DAY_NAMES[selDay]+'无课</div>';}
  else dList.forEach((it,idx)=>{
    const pal=PALETTES[idx%PALETTES.length];
    const row=document.createElement("div"); row.className="row";
    const fb=floorTag(it.l);
    const isDark=window.matchMedia&&window.matchMedia("(prefers-color-scheme:dark)").matches;
    row.innerHTML='<div class="tm"><b>'+(it.t.s||"--:--")+'</b><span>'+(it.t.e||"")+'</span></div>'
      +'<div class="card" style="border-left-color:'+pal[0]+';background:'+(isDark?"rgba(10,132,255,.18)":pal[1])+';color:'+(isDark?"#F5F5F7":pal[2])+'">'
      +'<strong>'+it.l.Name.replace(/</g,"&lt;")+'</strong><p><span class="meta-it">'+PIN_SVG+(it.l.Room||"地点待定").replace(/</g,"&lt;")+(fb?'<span class="fl">'+fb+'</span>':"")+'</span>'+(it.l.Teacher?'<span class="meta-it">'+USER_SVG+it.l.Teacher.replace(/</g,"&lt;")+'</span>':"")+'<span class="meta-it">'+(it.l.Period||"")+' · '+(it.l.Weeks||"")+'</span></p></div>';
    box.appendChild(row);
  });
  const nextToday=lessons.filter(l=>occ(l.Weeks,curWeek)&&wd(l.Day)===todayDay).map(l=>({l,t:times(l)})).filter(x=>x.t.s&&x.t.s>nowHm).sort((a,b)=>a.t.s.localeCompare(b.t.s))[0];
  const nfb=nextToday?floorTag(nextToday.l):"";
  document.getElementById("spot").innerHTML=nextToday?('<div class="spot"><span class="tag">今日下节课</span><b>'+nextToday.t.s+' '+nextToday.l.Name.replace(/</g,"&lt;")+'</b><span class="spot-loc">'+PIN_SVG+(nextToday.l.Room||"地点待定").replace(/</g,"&lt;")+(nfb?'<span class="fl">'+nfb+'</span>':"")+'</span></div>'):"";
}
sel.onchange=()=>{selWeek=+sel.value;render();};
document.getElementById("prevW").onclick=()=>{if(selWeek>1){selWeek--;render();}};
document.getElementById("nextW").onclick=()=>{if(selWeek<24){selWeek++;render();}};
document.getElementById("nowW").onclick=()=>{selWeek=curWeek;selDay=todayDay;render();};
document.getElementById("copyBtn").onclick=()=>{
  const code="${safeCode}";
  let done=false;
  try{const ta=document.createElement("textarea");ta.value=code;ta.setAttribute("readonly","");ta.style.cssText="position:fixed;left:-9999px;opacity:0";document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,code.length);done=document.execCommand("copy");document.body.removeChild(ta);}catch{}
  if(!done&&navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(code).catch(()=>{});}
  const btn=document.getElementById("copyBtn");btn.textContent="已复制 "+code;setTimeout(()=>{btn.textContent="复制短码 "+code;},2200);
};
document.getElementById("icsBtn").onclick=()=>{
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Guangzhi Schedule//Web//ZH-CN","X-WR-TIMEZONE:Asia/Shanghai"];
  for(let w=1;w<=20;w++)lessons.forEach((l,i)=>{
    const d=wd(l.Day); if(d<0||!occ(l.Weeks,w))return; const t=times(l); if(!t.s||!t.e)return;
    const iso=new Date(Date.parse(monday+"T00:00:00Z")+((w-1)*7+d)*86400000).toISOString().slice(0,10).replace(/-/g,"");
    lines.push("BEGIN:VEVENT","UID:gz-"+iso+"-"+i+"-"+w+"@class.violet27chen.com","DTSTART;TZID=Asia/Shanghai:"+iso+"T"+t.s.replace(":","")+"00","DTEND;TZID=Asia/Shanghai:"+iso+"T"+t.e.replace(":","")+"00","SUMMARY:"+String(l.Name||"").replace(/[,;\\\\]/g,""),"LOCATION:"+String(l.Room||"").replace(/[,;\\\\]/g,""),"BEGIN:VALARM","ACTION:DISPLAY","TRIGGER:-PT30M","DESCRIPTION:即将上课","END:VALARM","END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([lines.join("\\r\\n")],{type:"text/calendar;charset=utf-8"})); a.download="广职课表_${safeCode}.ics"; a.click();
};
render();
})();
</script></body></html>`;
}

async function handleRead(code, request, env, forceHtml = false) {
  const url = new URL(request.url);
  const accept = (request.headers.get("Accept") || "").toLowerCase();
  const wantHtml = forceHtml || (url.searchParams.get("format") !== "json" && accept.includes("text/html") && !accept.includes("application/json"));
  const cache = getEdgeCache();
  const cacheKey = shareCacheRequest(code);
  const inm = request.headers.get("If-None-Match");

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        if (wantHtml) {
          const txt = await cached.text();
          return new Response(renderShareWebPage(code, txt), {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Cache": "HIT" }
          });
        }
        const cachedEtag = cached.headers.get("ETag") || "";
        if (cachedEtag && inm && inm === cachedEtag) {
          return new Response(null, { status: 304, headers: { ETag: cachedEtag, "Cache-Control": "no-store", ...CORS_HEADERS } });
        }
        const headers = {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Cache": "HIT",
          ...CORS_HEADERS
        };
        if (cachedEtag) headers["ETag"] = cachedEtag;
        return new Response(cached.body, { status: 200, headers });
      }
    } catch {}
  }

  const { value, metadata } = await env.SCHEDULES.getWithMetadata(code, "text");
  if (!value) {
    if (wantHtml) {
      return new Response("<!DOCTYPE html><html lang='zh-CN'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>共享课表不存在</title><body style='font-family:sans-serif;text-align:center;padding:60px 20px;color:#334155'><h2>该共享课表不存在或已停止共享</h2><p>请向分享者索取最新的广职课表共享链接。</p></body></html>", { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return json({ ok: false, error: "共享课表不存在或已停止共享" }, 404);
  }
  const etag = metadata && metadata.etag ? `"${metadata.etag}"` : "";

  if (cache) {
    try {
      const cacheHeaders = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=120"
      };
      if (etag) cacheHeaders["ETag"] = etag;
      await cache.put(cacheKey, new Response(value, { status: 200, headers: cacheHeaders }));
    } catch {}
  }

  if (wantHtml) {
    return new Response(renderShareWebPage(code, value), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Cache": "MISS" }
    });
  }

  if (etag && inm && inm === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-store", ...CORS_HEADERS } });
  }
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Cache": "MISS",
    ...CORS_HEADERS
  };
  if (etag) headers["ETag"] = etag;
  return new Response(value, { status: 200, headers });
}

async function handlePut(code, request, env) {
  const rawText = await request.text();
  if (!rawText) return json({ ok: false, error: "请求体不能为空" }, 400);
  if (new TextEncoder().encode(rawText).byteLength > MAX_BYTES) {
    return json({ ok: false, error: "课表数据超过大小限制" }, 413);
  }

  let parsed;
  try { parsed = JSON.parse(rawText); } catch {
    return json({ ok: false, error: "无效的 JSON 格式" }, 400);
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.lessons)) {
    return json({ ok: false, error: "缺少有效的课程列表字段 lessons" }, 400);
  }
  if (hasForbiddenKeys(parsed)) {
    return json({ ok: false, error: "拒绝接收包含敏感凭据字段的数据" }, 400);
  }

  const token = (request.headers.get("X-Share-Token") || "").trim();
  const tokenHash = token ? await sha256Hex(token) : "";

  // 校验短码所有权：若已存在且设置了 tokenHash，必须携带相同令牌才允许覆写
  const existing = await env.SCHEDULES.getWithMetadata(code, "text");
  if (existing && existing.value && existing.metadata && existing.metadata.tokenHash) {
    if (!tokenHash || tokenHash !== existing.metadata.tokenHash) {
      return json({ ok: false, error: "无权修改该共享短链（编辑令牌不匹配）" }, 403);
    }
  }

  const clean = sanitizePayload(parsed);
  const contentHash = await computeContentHash(clean);

  // 关键省流优化：课表内容实质未变化时直接跳过 KV put（0 次 KV 写入），防止免费版每日 1000 次写入额度被轮询耗尽
  if (existing && existing.value) {
    let existingContentHash = existing.metadata && existing.metadata.contentHash ? String(existing.metadata.contentHash) : "";
    if (!existingContentHash) {
      try {
        existingContentHash = await computeContentHash(JSON.parse(existing.value));
      } catch {}
    }
    if (existingContentHash && existingContentHash === contentHash) {
      const prevEtag = (existing.metadata && existing.metadata.etag) || contentHash.slice(0, 16);
      const prevUpdatedAt = (existing.metadata && existing.metadata.updatedAt) || clean.updatedAt;
      return json({
        ok: true,
        unchanged: true,
        code,
        url: `${DOMAIN}/${code}`,
        updatedAt: prevUpdatedAt,
        etag: prevEtag
      }, 200, { ETag: `"${prevEtag}"` });
    }
  }

  const serialized = JSON.stringify(clean);
  const etag = (await sha256Hex(serialized)).slice(0, 16);
  const ownerHash = (existing && existing.metadata && existing.metadata.tokenHash) || tokenHash;

  await env.SCHEDULES.put(code, serialized, {
    expirationTtl: TTL_SECONDS,
    metadata: { tokenHash: ownerHash, etag, contentHash, updatedAt: clean.updatedAt }
  });

  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(shareCacheRequest(code)); } catch {}
  }

  return json({
    ok: true,
    unchanged: false,
    code,
    url: `${DOMAIN}/${code}`,
    updatedAt: clean.updatedAt,
    etag
  }, 200, { ETag: `"${etag}"` });
}

async function handleDelete(code, request, env) {
  const existing = await env.SCHEDULES.getWithMetadata(code, "text");
  if (!existing || !existing.value) {
    return json({ ok: true, deleted: false });
  }
  if (existing.metadata && existing.metadata.tokenHash) {
    const token = (request.headers.get("X-Share-Token") || "").trim();
    const tokenHash = token ? await sha256Hex(token) : "";
    if (!tokenHash || tokenHash !== existing.metadata.tokenHash) {
      return json({ ok: false, error: "无权删除该共享短链（编辑令牌不匹配）" }, 403);
    }
  }
  await env.SCHEDULES.delete(code);
  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(shareCacheRequest(code)); } catch {}
  }
  return json({ ok: true, deleted: true });
}

function updateMetaCacheRequest() {
  return new Request(`${DOMAIN}/__edge_cache/update/latest`, { method: "GET" });
}

function stripHtmlTags(html) {
  return String(html || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h[1-6]|div)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchLatestViaWebFallback() {
  const latestRes = await fetch(`https://github.com/${GITHUB_REPO}/releases/latest`, {
    redirect: "manual",
    headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
  });
  const loc = latestRes.headers.get("location") || "";
  const tagMatch = loc.match(/\/releases\/tag\/([^/?#]+)/);
  if (!tagMatch) {
    return { ok: true, version: "", tag: "", publishedAt: "", notes: "", htmlUrl: `https://github.com/${GITHUB_REPO}/releases`, android: null, windows: null };
  }
  const tag = decodeURIComponent(tagMatch[1]);
  const version = tag.replace(/^[vV]/, "");

  const [assetsRes, atomRes] = await Promise.all([
    fetch(`https://github.com/${GITHUB_REPO}/releases/expanded_assets/${encodeURIComponent(tag)}`, {
      headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
    }),
    fetch(`https://github.com/${GITHUB_REPO}/releases.atom`, {
      headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
    })
  ]);

  let apkUrl = "", exePortableUrl = "", exeSetupUrl = "", exeAnyUrl = "";
  let macArm64Url = "", macX64Url = "", linuxDebUrl = "", linuxRpmUrl = "";
  if (assetsRes.ok) {
    const html = await assetsRes.text();
    const re = new RegExp(`href="(\\/${GITHUB_REPO.replace("/", "\\/")}\\/releases\\/download\\/[^"]+)"`, "g");
    for (const m of html.matchAll(re)) {
      const full = `https://github.com${m[1]}`;
      const low = full.toLowerCase();
      if (!apkUrl && low.endsWith(".apk")) apkUrl = full;
      if (low.endsWith(".exe")) {
        if (!exeAnyUrl) exeAnyUrl = full;
        if (/setup|installer/i.test(low)) {
          if (!exeSetupUrl) exeSetupUrl = full;
        } else if (/portable/i.test(low) || !exePortableUrl) {
          if (!exePortableUrl || /portable/i.test(low)) exePortableUrl = full;
        }
      }
      if (low.endsWith(".dmg")) {
        if (/arm64|aarch64/i.test(low) && !macArm64Url) macArm64Url = full;
        else if (/x64|x86_64|intel/i.test(low) && !macX64Url) macX64Url = full;
        else if (!macArm64Url) macArm64Url = full;
      }
      if (!linuxDebUrl && low.endsWith(".deb")) linuxDebUrl = full;
      if (!linuxRpmUrl && low.endsWith(".rpm")) linuxRpmUrl = full;
    }
  }
  const exeUrl = exePortableUrl || exeAnyUrl;

  let notes = "", publishedAt = "";
  if (atomRes.ok) {
    const xml = await atomRes.text();
    const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
    if (entryMatch) {
      const entry = entryMatch[1];
      const upd = entry.match(/<updated>([^<]+)<\/updated>/);
      if (upd) publishedAt = upd[1].trim();
      const body = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/);
      if (body) notes = stripHtmlTags(body[1]).slice(0, 4000);
    }
  }

  return {
    ok: true,
    version,
    tag,
    name: `广职课表 ${tag}`,
    publishedAt,
    notes,
    htmlUrl: `https://github.com/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
    android: apkUrl ? {
      name: `广职课表-${tag}.apk`,
      size: 0,
      url: `${DOMAIN}/api/download/android?v=${encodeURIComponent(version)}`,
      directUrl: apkUrl
    } : null,
    windows: exeUrl ? {
      name: `广职课表-${tag}-Electron.exe`,
      size: 0,
      url: `${DOMAIN}/api/download/windows?v=${encodeURIComponent(version)}`,
      directUrl: exeUrl
    } : null,
    windowsSetup: exeSetupUrl ? {
      name: `广职课表-${tag}-Setup.exe`,
      size: 0,
      url: `${DOMAIN}/api/download/windows-setup?v=${encodeURIComponent(version)}`,
      directUrl: exeSetupUrl
    } : null,
    macArm64: macArm64Url ? {
      name: `guangzhi-schedule-${tag}-mac-arm64.dmg`,
      size: 0,
      url: `${DOMAIN}/api/download/mac-arm64?v=${encodeURIComponent(version)}`,
      directUrl: macArm64Url
    } : null,
    macX64: macX64Url ? {
      name: `guangzhi-schedule-${tag}-mac-x64.dmg`,
      size: 0,
      url: `${DOMAIN}/api/download/mac-x64?v=${encodeURIComponent(version)}`,
      directUrl: macX64Url
    } : null,
    linuxDeb: linuxDebUrl ? {
      name: `guangzhi-schedule-${tag}-linux-x64.deb`,
      size: 0,
      url: `${DOMAIN}/api/download/linux-deb?v=${encodeURIComponent(version)}`,
      directUrl: linuxDebUrl
    } : null,
    linuxRpm: linuxRpmUrl ? {
      name: `guangzhi-schedule-${tag}-linux-x64.rpm`,
      size: 0,
      url: `${DOMAIN}/api/download/linux-rpm?v=${encodeURIComponent(version)}`,
      directUrl: linuxRpmUrl
    } : null
  };
}

async function fetchLatestReleaseMeta(env, forceRefresh = false) {
  const cache = getEdgeCache();
  const cacheKey = updateMetaCacheRequest();
  if (cache && !forceRefresh) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return await hit.json();
    } catch {}
  }

  let payload = null;
  const headers = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "guangzhi-schedule-worker/1.0"
  };
  if (env && env.GITHUB_TOKEN) {
    headers["Authorization"] = `Bearer ${String(env.GITHUB_TOKEN).trim()}`;
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, { headers });
    if (res.status === 404) {
      payload = { ok: true, version: "", tag: "", publishedAt: "", notes: "", htmlUrl: `https://github.com/${GITHUB_REPO}/releases`, android: null, windows: null };
    } else if (res.ok) {
      const rel = await res.json();
      const tag = String(rel?.tag_name || "").trim();
      const version = tag.replace(/^[vV]/, "");
      const assets = Array.isArray(rel?.assets) ? rel.assets : [];
      const apkAsset = assets.find(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".apk")) || null;
      const exeAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".exe"));
      const exeSetupAsset = exeAssets.find(a => /setup|installer/i.test(a.name)) || null;
      const exeAsset = exeAssets.find(a => /portable/i.test(a.name))
        || exeAssets.find(a => !/setup|installer/i.test(a.name))
        || exeAssets[0]
        || null;
      const dmgAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".dmg"));
      const macArm64Asset = dmgAssets.find(a => /arm64|aarch64/i.test(a.name)) || dmgAssets[0] || null;
      const macX64Asset = dmgAssets.find(a => /x64|x86_64|intel/i.test(a.name)) || null;
      const linuxDebAsset = assets.find(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".deb")) || null;
      const linuxRpmAsset = assets.find(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".rpm")) || null;
      const checksumAsset = assets.find(a => typeof a?.name === "string" && /^sha256sums/i.test(a.name)) || null;
      const wrapAsset = (a, slug) => a ? {
        name: a.name,
        size: Number(a.size || 0),
        url: `${DOMAIN}/api/download/${slug}?v=${encodeURIComponent(version)}`,
        cnbUrl: tag && a.name ? `https://cnb.cool/${CNB_REPO}/-/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(a.name)}` : "",
        directUrl: String(a.browser_download_url || "")
      } : null;
      payload = {
        ok: true,
        version,
        tag,
        name: String(rel?.name || tag),
        publishedAt: String(rel?.published_at || ""),
        notes: String(rel?.body || "").slice(0, 4000),
        htmlUrl: String(rel?.html_url || `https://github.com/${GITHUB_REPO}/releases`),
        checksumsUrl: checksumAsset ? String(checksumAsset.browser_download_url || "") : "",
        android: wrapAsset(apkAsset, "android"),
        windows: wrapAsset(exeAsset, "windows"),
        windowsSetup: wrapAsset(exeSetupAsset, "windows-setup"),
        macArm64: wrapAsset(macArm64Asset, "mac-arm64"),
        macX64: wrapAsset(macX64Asset, "mac-x64"),
        linuxDeb: wrapAsset(linuxDebAsset, "linux-deb"),
        linuxRpm: wrapAsset(linuxRpmAsset, "linux-rpm")
      };
    }
  } catch {}

  // Cloudflare 共享出口 IP 若命中 GitHub API 403 限流，无缝切换至无限流的 Releases Web/Atom 通道
  if (!payload) {
    payload = await fetchLatestViaWebFallback();
  }

  if (cache && payload && payload.version) {
    try {
      await cache.put(cacheKey, new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=900" }
      }));
    } catch {}
  }
  return payload;
}

async function handleUpdateCheck(url, env) {
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const meta = await fetchLatestReleaseMeta(env, forceRefresh);
  return json(meta, 200, { "Cache-Control": forceRefresh ? "no-store" : "public, max-age=300" });
}

const DOWNLOAD_PLATFORMS = {
  "android": { field: "android", mime: "application/vnd.android.package-archive", ext: "android.apk", friendly: (v) => `广职课表-${v}.apk` },
  "windows": { field: "windows", mime: "application/octet-stream", ext: "win-x64-portable.exe", friendly: (v) => `广职课表-${v}-Portable.exe` },
  "windows-setup": { field: "windowsSetup", fallback: "windows", mime: "application/octet-stream", ext: "win-x64-setup.exe", friendly: (v) => `广职课表-${v}-Setup.exe` },
  "mac-arm64": { field: "macArm64", mime: "application/x-apple-diskimage", ext: "mac-arm64.dmg", friendly: (v) => `广职课表-${v}-mac-arm64.dmg` },
  "mac-x64": { field: "macX64", mime: "application/x-apple-diskimage", ext: "mac-x64.dmg", friendly: (v) => `广职课表-${v}-mac-x64.dmg` },
  "linux-deb": { field: "linuxDeb", mime: "application/vnd.debian.binary-package", ext: "linux-x64.deb", friendly: (v) => `guangzhi-schedule-${v}-linux-x64.deb` },
  "linux-rpm": { field: "linuxRpm", mime: "application/x-rpm", ext: "linux-x64.rpm", friendly: (v) => `guangzhi-schedule-${v}-linux-x64.rpm` }
};

async function isCnbAssetReady(cnbUrl) {
  if (!cnbUrl || !cnbUrl.startsWith(`https://cnb.cool/${CNB_REPO}/-/releases/download/`)) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(cnbUrl, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "guangzhi-schedule-worker/1.0" },
      signal: ctrl.signal
    });
    return res.status === 200 || (res.status >= 301 && res.status <= 308);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function handleReleaseDownload(platform, method, env) {
  const spec = DOWNLOAD_PLATFORMS[platform];
  if (!spec) return json({ ok: false, error: "不支持的平台" }, 404);
  const meta = await fetchLatestReleaseMeta(env);
  const asset = meta[spec.field] || (spec.fallback ? meta[spec.fallback] : null);
  if (!asset || !asset.directUrl) {
    return json({ ok: false, error: "暂未找到对应平台的安装包" }, 404);
  }
  // 优先走 CNB 腾讯云国内高速直链（302 跳转直连国内 COS 节点，跑满校园网带宽且不耗 Worker 出口流量）
  if (asset.cnbUrl && await isCnbAssetReady(asset.cnbUrl)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: asset.cnbUrl,
        "Cache-Control": "public, max-age=600",
        "X-Download-Mirror": "cnb",
        ...CORS_HEADERS
      }
    });
  }
  // 严格白名单：CNB 尚未同步时回退转发本仓库 GitHub Releases 附件
  const expectedPrefix = `https://github.com/${GITHUB_REPO}/releases/download/`;
  if (!asset.directUrl.startsWith(expectedPrefix)) {
    return json({ ok: false, error: "非法下载地址" }, 403);
  }
  const upstream = await fetch(asset.directUrl, {
    method: method === "HEAD" ? "HEAD" : "GET",
    redirect: "follow",
    headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
  });
  if (!upstream.ok) {
    return json({ ok: false, error: `下载源暂不可用（HTTP ${upstream.status}）` }, 502);
  }
  const verSuffix = meta.tag || (meta.version ? `v${meta.version}` : "latest");
  const asciiName = `guangzhi-schedule-${verSuffix}-${spec.ext}`;
  const friendlyName = spec.friendly(verSuffix);
  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", spec.mime);
  headers.set("Content-Disposition", `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(friendlyName)}`);
  headers.set("Cache-Control", "public, max-age=3600");
  const len = upstream.headers.get("content-length") || (asset.size > 0 ? String(asset.size) : "");
  if (len) headers.set("Content-Length", len);
  return new Response(method === "HEAD" ? null : upstream.body, { status: 200, headers });
}

async function handleAmapProxy(url, env) {
  const key = String(env?.AMAP_KEY || "").trim();
  const jscode = String(env?.AMAP_JSCODE || "").trim();
  if (!key || !jscode) {
    return json({ ok: false, error: "服务端未配置高德地图密钥（AMAP_KEY / AMAP_JSCODE）" }, 503);
  }
  const subPath = url.pathname.slice("/_AMapService".length) || "/";

  // 1. JS API 2.0 loader（客户端无需写明文 Key）
  if (subPath === "/loader.js") {
    const plugins = url.searchParams.get("plugin") || "AMap.PlaceSearch,AMap.Walking,AMap.ControlBar,AMap.Scale";
    const upstream = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=${encodeURIComponent(plugins)}`;
    const r = await fetch(upstream);
    return new Response(r.body, {
      status: r.status,
      headers: {
        "Content-Type": r.headers.get("content-type") || "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        ...CORS_HEADERS
      }
    });
  }

  // 2. 高德 JS API 2.0 官方安全密钥反代路由规范
  let targetOrigin = "https://restapi.amap.com";
  if (subPath.startsWith("/v4/map/styles")) {
    targetOrigin = "https://webapi.amap.com";
  } else if (subPath.startsWith("/v3/vectormap")) {
    targetOrigin = "https://fmap01.amap.com";
  }
  const targetUrl = new URL(targetOrigin + subPath);
  url.searchParams.forEach((v, k) => {
    if (k.toLowerCase() !== "jscode") targetUrl.searchParams.append(k, v);
  });
  if (!targetUrl.searchParams.has("key")) targetUrl.searchParams.set("key", key);
  targetUrl.searchParams.set("jscode", jscode);

  const upstreamRes = await fetch(targetUrl.toString());
  const outHeaders = new Headers(CORS_HEADERS);
  const ct = upstreamRes.headers.get("content-type");
  if (ct) outHeaders.set("Content-Type", ct);
  const cc = upstreamRes.headers.get("cache-control");
  outHeaders.set("Cache-Control", cc || "public, max-age=300");
  return new Response(upstreamRes.body, { status: upstreamRes.status, headers: outHeaders });
}

function avatarCacheRequest(id) {
  return new Request(`${DOMAIN}/__edge_cache/avatar/${encodeURIComponent(id)}`, { method: "GET" });
}

async function handleAvatarGet(id, request, env) {
  const cache = getEdgeCache();
  const cacheKey = avatarCacheRequest(id);
  const inm = request.headers.get("If-None-Match");

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const cachedEtag = hit.headers.get("ETag") || "";
        if (cachedEtag && inm && inm === cachedEtag) {
          return new Response(null, { status: 304, headers: { ETag: cachedEtag, "Cache-Control": "no-store", ...CORS_HEADERS } });
        }
        const headers = {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Cache": "HIT",
          ...CORS_HEADERS
        };
        if (cachedEtag) headers["ETag"] = cachedEtag;
        return new Response(hit.body, { status: 200, headers });
      }
    } catch {}
  }

  const kvKey = `_avatar:${id}`;
  const { value, metadata } = await env.SCHEDULES.getWithMetadata(kvKey, "text");
  if (!value) {
    return json({ ok: false, error: "暂未设置云端头像" }, 404);
  }
  const etag = metadata && metadata.etag ? `"${metadata.etag}"` : "";

  if (cache) {
    try {
      const cacheHeaders = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" };
      if (etag) cacheHeaders["ETag"] = etag;
      await cache.put(cacheKey, new Response(value, { status: 200, headers: cacheHeaders }));
    } catch {}
  }

  if (etag && inm && inm === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-store", ...CORS_HEADERS } });
  }
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Cache": "MISS",
    ...CORS_HEADERS
  };
  if (etag) headers["ETag"] = etag;
  return new Response(value, { status: 200, headers });
}

async function handleAvatarPut(id, request, env) {
  const token = (request.headers.get("X-Avatar-Token") || "").trim();
  if (token.length < 16) {
    return json({ ok: false, error: "缺少头像同步校验令牌" }, 401);
  }
  const rawText = await request.text();
  if (!rawText) return json({ ok: false, error: "请求体不能为空" }, 400);
  if (new TextEncoder().encode(rawText).byteLength > AVATAR_MAX_BYTES) {
    return json({ ok: false, error: "头像体积超出限制（最大 64 KB）" }, 413);
  }
  let parsed;
  try { parsed = JSON.parse(rawText); } catch {
    return json({ ok: false, error: "请求体必须为合法 JSON" }, 400);
  }
  const avatar = String(parsed?.avatar || "").trim();
  if (!AVATAR_DATAURL_RE.test(avatar)) {
    return json({ ok: false, error: "仅支持 JPEG / PNG / WebP 头像图片" }, 400);
  }

  const kvKey = `_avatar:${id}`;
  const tokenHash = await sha256Hex(token);
  const existing = await env.SCHEDULES.getWithMetadata(kvKey, "text");
  if (existing && existing.value && existing.metadata && existing.metadata.tokenHash) {
    if (existing.metadata.tokenHash !== tokenHash) {
      return json({ ok: false, error: "头像校验令牌不匹配，无权覆盖" }, 403);
    }
  }

  const etag = (await sha256Hex(avatar)).slice(0, 24);
  if (existing && existing.value && existing.metadata && existing.metadata.etag === etag) {
    return json({ ok: true, id, updatedAt: existing.metadata.updatedAt || new Date().toISOString(), unchanged: true }, 200, { ETag: `"${etag}"` });
  }

  const updatedAt = new Date().toISOString();
  const bodyText = JSON.stringify({ ok: true, avatar, updatedAt });
  // 永久保留：不设置 expirationTtl
  await env.SCHEDULES.put(kvKey, bodyText, {
    metadata: { tokenHash, etag, updatedAt }
  });

  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(avatarCacheRequest(id)); } catch {}
  }

  return json({ ok: true, id, updatedAt, etag }, 200, { ETag: `"${etag}"` });
}

async function handleAvatarDelete(id, request, env) {
  const token = (request.headers.get("X-Avatar-Token") || "").trim();
  if (token.length < 16) {
    return json({ ok: false, error: "缺少头像同步校验令牌" }, 401);
  }
  const kvKey = `_avatar:${id}`;
  const existing = await env.SCHEDULES.getWithMetadata(kvKey, "text");
  if (!existing || !existing.value) {
    return json({ ok: true, deleted: true });
  }
  if (existing.metadata && existing.metadata.tokenHash) {
    const tokenHash = await sha256Hex(token);
    if (existing.metadata.tokenHash !== tokenHash) {
      return json({ ok: false, error: "头像校验令牌不匹配，无权删除" }, 403);
    }
  }
  await env.SCHEDULES.delete(kvKey);
  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(avatarCacheRequest(id)); } catch {}
  }
  return json({ ok: true, deleted: true });
}

export default {
  async fetch(request, env) {
    try {
      const method = request.method.toUpperCase();
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const pathname = url.pathname;

      if (method === "GET" && pathname.startsWith("/_AMapService/")) {
        return await handleAmapProxy(url, env);
      }

      if (method === "GET" && (pathname === "/health" || pathname === "/api/health")) {
        return json({
          ok: true,
          service: "guangzhi-schedule-kv",
          amapConfigured: Boolean(env?.AMAP_KEY && env?.AMAP_JSCODE),
          updateSource: `https://github.com/${GITHUB_REPO}/releases/latest`
        });
      }

      if (method === "GET" && pathname === "/api/update") {
        return await handleUpdateCheck(url, env);
      }

      if ((method === "GET" || method === "HEAD") && pathname.startsWith("/api/download/")) {
        const plat = pathname.slice("/api/download/".length);
        if (Object.prototype.hasOwnProperty.call(DOWNLOAD_PLATFORMS, plat)) {
          return await handleReleaseDownload(plat, method, env);
        }
      }

      if (method === "GET" && (pathname === "/campus-map.jpg" || pathname === "/campus-overlay.jpg")) {
        if (!env || !env.SCHEDULES) {
          return json({ ok: false, error: "KV 未配置" }, 500);
        }
        const cache = getEdgeCache();
        const assetKey = assetCacheRequest(pathname);
        if (cache) {
          try {
            const hit = await cache.match(assetKey);
            if (hit) return hit;
          } catch {}
        }
        const kvKey = pathname === "/campus-overlay.jpg" ? "_asset:campus-overlay-2026.jpg" : "_asset:campus-map-2026.jpg";
        const buf = await env.SCHEDULES.get(kvKey, "arrayBuffer");
        if (!buf) {
          return json({ ok: false, error: "校园平面图暂未上传" }, 404);
        }
        const res = new Response(buf, {
          status: 200,
          headers: {
            "Content-Type": "image/jpeg",
            "Cache-Control": "public, max-age=604800",
            ...CORS_HEADERS
          }
        });
        if (cache) {
          try { await cache.put(assetKey, res.clone()); } catch {}
        }
        return res;
      }

      if (!env || !env.SCHEDULES) {
        return json({ ok: false, error: "服务端未绑定 Cloudflare KV 命名空间 SCHEDULES" }, 500);
      }

      // /api/avatar/:id -> GET / PUT / DELETE（账号关联永久云端头像）
      const avatarMatch = pathname.match(/^\/api\/avatar\/([^/]+)\/?$/);
      if (avatarMatch) {
        const avatarId = avatarMatch[1];
        if (!AVATAR_ID_RE.test(avatarId)) return json({ ok: false, error: "头像标识格式无效" }, 400);
        if (method === "GET") return await handleAvatarGet(avatarId, request, env);
        if (method === "PUT") return await handleAvatarPut(avatarId, request, env);
        if (method === "DELETE") return await handleAvatarDelete(avatarId, request, env);
        return json({ ok: false, error: "不支持的请求方法" }, 405);
      }

      // /api/share/:code -> GET / PUT / DELETE（始终返回 JSON）
      const apiMatch = pathname.match(/^\/api\/share\/([^/]+)\/?$/);
      if (apiMatch) {
        const code = apiMatch[1];
        if (!CODE_RE.test(code)) return json({ ok: false, error: "共享短码格式无效" }, 400);
        if (method === "GET") {
          const jsonReq = new Request(request.url, { method: "GET", headers: { Accept: "application/json", ...(request.headers.get("If-None-Match") ? { "If-None-Match": request.headers.get("If-None-Match") } : {}) } });
          return await handleRead(code, jsonReq, env, false);
        }
        if (method === "PUT") return await handlePut(code, request, env);
        if (method === "DELETE") return await handleDelete(code, request, env);
        return json({ ok: false, error: "不支持的请求方法" }, 405);
      }

      // /view/:code -> 免装 App 网页直看课表
      const viewMatch = pathname.match(/^\/view\/([^/]+)\/?$/);
      if (method === "GET" && viewMatch && CODE_RE.test(viewMatch[1])) {
        return await handleRead(viewMatch[1], request, env, true);
      }

      // /:code -> 浏览器打开返回网页直看，客户端/API 返回 JSON
      const shortMatch = pathname.match(/^\/([^/]+)\/?$/);
      if (method === "GET" && shortMatch && CODE_RE.test(shortMatch[1])) {
        return await handleRead(shortMatch[1], request, env, false);
      }

      return json({ ok: false, error: "Not Found" }, 404);
    } catch (err) {
      return json({ ok: false, error: "服务端处理异常：" + (err && err.message ? err.message : "Internal Error") }, 500);
    }
  }
};
