// 公网课表共享 KV 读写与免装 App 网页直看渲染
import { CORS_HEADERS, DOMAIN, escapeHtml, getEdgeCache, json, sha256Hex } from "./common.js";
import baseCss from "../../ui/styles/base.css";
import scheduleCss from "../../ui/styles/schedule.css";
import { buildCourseColorMap, lessonColorKey, courseToneIndex } from "../../ui/clock.mjs";
const themeCss = (baseCss.match(/^:root(?:\[data-(?:theme|palette)="[a-z]+"\])*\s*\{[^}]*\}/gm)||[]).join("\n");
const courseCss = (scheduleCss.match(/^(?::root\[data-theme="dark"\] )?\.p-\d+\s*\{[^}]*\}/gm)||[]).join("\n");
const palettes = new Set(["apple",...Array.from(themeCss.matchAll(/data-palette="([a-z]+)"/g),m=>m[1])]);
function normalizeAppearance(raw){const a=raw&&typeof raw==="object"?raw:{};return {theme:["light","dark","auto"].includes(a.theme)?a.theme:"auto",palette:palettes.has(a.palette)?a.palette:"apple",cardStyle:["stripe","filled","gradient","topband","outline","glass"].includes(a.cardStyle)?a.cardStyle:"stripe"};}

export const CODE_RE = /^[a-zA-Z0-9_-]{4,32}$/;
const MAX_BYTES = 200 * 1024;
const TTL_SECONDS = 60 * 60 * 24 * 180; // 180 天无更新自动过期清理
const FORBIDDEN_KEYS = new Set(["password", "pwd", "mm", "cookies", "cookie", "jsessionid", "xh", "xh_id"]);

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
    clock,
    appearance: normalizeAppearance(raw.appearance)
  };
}

function shareCacheRequest(code) {
  return new Request(`${DOMAIN}/__edge_cache/share/${encodeURIComponent(code)}`, { method: "GET" });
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
      : { Monday: null, Bells: {} },
    appearance: normalizeAppearance(obj.appearance)
  });
  return (await sha256Hex(canonical)).slice(0, 24);
}

export function renderShareWebPage(code, jsonText) {
  let data = {};
  try { data = JSON.parse(jsonText); } catch {}
  const title = `${data.sharedBy || data.className || "同班同学"} 的广职课表`;
  const term = data.term || "广西职业技术大学";
  const lessons=Array.isArray(data.lessons)?data.lessons:[];
  const colors=buildCourseColorMap(lessons);
  const safeJson = JSON.stringify({...data,lessons:lessons.map(l=>({...l,ColorIndex:colors.get(lessonColorKey(l))??courseToneIndex(l.Name)}))}).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  const safeCode = escapeHtml(code);
  const safeTitle = escapeHtml(title);
  const safeTerm = escapeHtml(term);
  const appearance=normalizeAppearance(data.appearance);

  return `<!DOCTYPE html><html lang="zh-CN" data-theme="${appearance.theme === "dark" ? "dark" : "light"}" data-palette="${appearance.palette}" data-card-style="${appearance.cardStyle}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${safeTitle}</title>
<script>(function(){const mode=${JSON.stringify(appearance.theme)};const mq=matchMedia('(prefers-color-scheme: dark)');function apply(){document.documentElement.dataset.theme=mode==='auto'?(mq.matches?'dark':'light'):mode;document.documentElement.style.colorScheme=document.documentElement.dataset.theme;}apply();if(mode==='auto')mq.addEventListener?.('change',apply);})();</script>
<style>
${themeCss}
${courseCss}
:root{--line:var(--hairline);--line-soft:var(--hairline-soft);--label2:var(--label-2);--label3:var(--label-3)}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;font:14px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei UI",sans-serif;-webkit-font-smoothing:antialiased;background:var(--canvas);color:var(--label)}
.topbar{position:sticky;top:0;z-index:10;background:var(--canvas);border-bottom:1px solid var(--line)}
.topbar-in{max-width:1180px;margin:0 auto;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;min-width:0}.logo{width:30px;height:30px;border-radius:8px;flex:none;display:grid;place-items:center;background:var(--accent);color:#fff;font-size:16px;font-weight:600}
.title b{display:block;font-size:15px;font-weight:600;letter-spacing:-.02em}.title span{font-size:12px;color:var(--label2)}
.acts{display:flex;gap:6px;align-items:center}
.btn{border:0;background:var(--fill);color:var(--label);border-radius:8px;height:32px;padding:0 12px;font-weight:500;font-size:12.5px;cursor:pointer}
.btn:hover{opacity:.85}.btn.pri{background:var(--accent);color:#fff}
.wrap{max-width:1180px;margin:0 auto;padding:18px 20px 36px}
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
.card{border-left-color:var(--ev-bar);background:var(--ev-bg);color:var(--ev-ink)}
:root[data-card-style="filled"] .card{background:var(--ev-bar);color:white;border-left-color:transparent}:root[data-card-style="outline"] .card{background:var(--canvas);border:1px solid var(--ev-bar);border-left-width:3px}:root[data-card-style="glass"] .card{background:var(--ev-bg);border:1px solid var(--ev-bar)}:root[data-card-style="gradient"] .card{background:linear-gradient(135deg,var(--ev-bg),var(--accent-soft));border-left:0}:root[data-card-style="topband"] .card{border-left:0;border-top:4px solid var(--ev-bar)}
.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}.grid-day{min-width:0;border:1px solid var(--line);border-radius:12px;background:var(--sidebar);padding:6px;display:flex;flex-direction:column;gap:6px}.grid-day h3{font-size:12px;margin:3px;text-align:center;color:var(--label2)}.grid-day .card{padding:9px 7px;min-height:88px;overflow-wrap:anywhere}.grid-day .card strong{font-size:13px}.grid-day .card p{font-size:11px}.grid-day .card .grid-time{font-size:10px;color:inherit;opacity:.8}.day-btn.on .num{background:var(--accent)}.view-switch{display:flex;gap:4px;background:var(--fill);padding:3px;border-radius:10px}.view-switch .btn{background:transparent}.view-switch .btn.on{background:var(--elevated);color:var(--accent)}@media(max-width:680px){.wrap{padding:12px 12px 28px}.topbar-in{padding:10px 12px}.grid{grid-template-columns:repeat(7,minmax(105px,1fr));overflow-x:auto;padding-bottom:6px}.acts{flex-wrap:wrap}.title b{overflow-wrap:anywhere}}
</style></head><body>
<div class="topbar"><div class="topbar-in">
  <div class="brand"><img class="logo" src="/icon.png" alt="广职课表"><div class="title"><b>${safeTitle}</b><span>${safeTerm} · 共享课表</span></div></div>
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
  <div class="view-switch"><button class="btn" id="dayView">日视图</button><button class="btn" id="weekView">周视图</button></div>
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
let selWeek=curWeek, selDay=todayDay, view=matchMedia('(min-width: 760px)').matches?'week':'day';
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
  document.getElementById('dayView').classList.toggle('on',view==='day');document.getElementById('weekView').classList.toggle('on',view==='week');
  db.hidden=view==='week';
  const box=document.getElementById('list');box.replaceChildren();box.className=view==='week'?'grid':'cards';
  function items(d){return wList.filter(l=>wd(l.Day)===d).map(l=>({l,t:times(l)})).sort((a,b)=>a.t.p0-b.t.p0);}
  function elem(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;}
  function card(it,grid){const c=elem('div','card p-'+(Number(it.l.ColorIndex)||0));if(grid)c.append(elem('span','grid-time',(it.t.s||'--:--')+'–'+(it.t.e||'')));c.append(elem('strong','',it.l.Name));const p=elem('p');const where=elem('span','meta-it');where.innerHTML=PIN_SVG;where.append(document.createTextNode(it.l.Room||'地点待定'));const fb=floorTag(it.l);if(fb)where.append(elem('span','fl',fb));p.append(where);if(it.l.Teacher){const teacher=elem('span','meta-it');teacher.innerHTML=USER_SVG;teacher.append(document.createTextNode(it.l.Teacher));p.append(teacher);}p.append(elem('span','meta-it',(it.l.Period||'')+' · '+(it.l.Weeks||'')));c.append(p);return c;}
  if(view==='week'){for(let d=0;d<7;d++){const col=elem('section','grid-day');const date=new Date(Date.parse(monday+'T00:00:00Z')+((selWeek-1)*7+d)*86400000);col.append(elem('h3','',DAY_NAMES[d]+' '+(Number.isFinite(date.getTime())?date.toISOString().slice(5).replace('-','/') : '')));const list=items(d);if(!list.length)col.append(elem('div','empty','无课'));else list.forEach(it=>col.append(card(it,true)));box.append(col);}}
  else{const list=items(selDay);if(!list.length)box.append(elem('div','empty',DAY_NAMES[selDay]+'无课'));else list.forEach(it=>{const row=elem('div','row'),tm=elem('div','tm');tm.append(elem('b','',it.t.s||'--:--'),elem('span','',it.t.e||''));row.append(tm,card(it,false));box.append(row);});}
  const nextToday=lessons.filter(l=>occ(l.Weeks,curWeek)&&wd(l.Day)===todayDay).map(l=>({l,t:times(l)})).filter(x=>x.t.s&&x.t.s>nowHm).sort((a,b)=>a.t.s.localeCompare(b.t.s))[0];
  const nfb=nextToday?floorTag(nextToday.l):"";
  document.getElementById("spot").innerHTML=nextToday?('<div class="spot"><span class="tag">今日下节课</span><b>'+nextToday.t.s+' '+nextToday.l.Name.replace(/</g,"&lt;")+'</b><span class="spot-loc">'+PIN_SVG+(nextToday.l.Room||"地点待定").replace(/</g,"&lt;")+(nfb?'<span class="fl">'+nfb+'</span>':"")+'</span></div>'):"";
}
sel.onchange=()=>{selWeek=+sel.value;render();};
document.getElementById('dayView').onclick=()=>{view='day';render();};document.getElementById('weekView').onclick=()=>{view='week';render();};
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

export async function handleRead(code, request, env, forceHtml = false) {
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

export async function handlePut(code, request, env) {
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

  if(!parsed.appearance&&existing?.value){try{parsed.appearance=JSON.parse(existing.value).appearance;}catch{}}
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

export async function handleDelete(code, request, env) {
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
