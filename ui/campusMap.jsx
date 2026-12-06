import React,{useEffect,useMemo,useRef,useState} from "react";
import {CAMPUS_CENTER,CAMPUS_GATES,OFFICIAL_BUILDINGS,buildAmapVoicePrompt,distMeters,isInsideCampus,planCampusRoute,trackRouteProgress} from "./campusRouter.mjs";

const AMAP_SERVICE_HOST="https://class.violet27chen.com/_AMapService";
const AMAP_PLUGINS="AMap.PlaceSearch,AMap.Walking,AMap.Scale";
const PIN_STORE_KEY="gz_campus_building_pins_v3";
const NAV_MUTE_KEY="gz_nav_voice_muted_v1";

const VERIFIED_TIERED_FLOORS = {
  "2-1T": "3楼阶梯教室",
  "2-2T": "4楼阶梯教室",
  "2-3T": "5楼阶梯教室"
};

function readVoiceMuted() {
  try { return localStorage.getItem(NAV_MUTE_KEY)==="1"; } catch { return false; }
}

function pickWebChineseVoice() {
  if(typeof window==="undefined" || !window.speechSynthesis) return null;
  const voices=window.speechSynthesis.getVoices()||[];
  if(!voices.length) return null;
  const zh=voices.filter(v=>/^zh/i.test(v.lang||""));
  if(!zh.length) return null;
  const score=v=>{
    let s=0;
    const n=(v.name||"").toLowerCase();
    if(/zh[-_]cn/i.test(v.lang||"")) s+=100;
    if(/xiaoxiao|yunxi|xiaoyi|yaoyao|huihui|kangkang|natural|neural|online/.test(n)) s+=80;
    if(/xiaoxiao|yaoyao|huihui|female|女/.test(n)) s+=30;
    if(v.localService) s+=20;
    return s;
  };
  return [...zh].sort((a,b)=>score(b)-score(a))[0];
}

function NavArrow({action="straight"}) {
  const s={width:28,height:28,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2.4,strokeLinecap:"round",strokeLinejoin:"round"};
  if(action==="left") return <svg {...s}><path d="M15 20V11a3 3 0 0 0-3-3H5"/><path d="M9 4 5 8l4 4"/></svg>;
  if(action==="right") return <svg {...s}><path d="M9 20V11a3 3 0 0 1 3-3h7"/><path d="M15 4l4 4-4 4"/></svg>;
  if(action==="slight-left") return <svg {...s}><path d="M14 20v-6l-6-7"/><path d="M8 12V7h5"/></svg>;
  if(action==="slight-right") return <svg {...s}><path d="M10 20v-6l6-7"/><path d="M16 12V7h-5"/></svg>;
  if(action==="arrive") return <svg {...s}><circle cx="12" cy="10" r="3"/><path d="M12 2a8 8 0 0 0-8 8c0 5.5 8 12 8 12s8-6.5 8-12a8 8 0 0 0-8-8Z"/></svg>;
  return <svg {...s}><path d="M12 20V5"/><path d="M7 10l5-5 5 5"/></svg>;
}

function loadCustomPins() {
  try {
    const raw=localStorage.getItem(PIN_STORE_KEY);
    const obj=raw ? JSON.parse(raw) : {};
    return obj && typeof obj==="object" ? obj : {};
  } catch { return {}; }
}
function saveCustomPins(pins) {
  try { localStorage.setItem(PIN_STORE_KEY,JSON.stringify(pins)); } catch {}
}

function wgs84ToGcj02(lon,lat) {
  const a=6378245.0, ee=0.00669342162296594323;
  const tLat=(x,y)=> -100+2*x+3*y+0.2*y*y+0.1*x*y+0.2*Math.sqrt(Math.abs(x))
    +(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3
    +(20*Math.sin(y*Math.PI)+40*Math.sin(y/3*Math.PI))*2/3
    +(160*Math.sin(y/12*Math.PI)+320*Math.sin(y*Math.PI/30))*2/3;
  const tLon=(x,y)=> 300+x+2*y+0.1*x*x+0.1*x*y+0.1*Math.sqrt(Math.abs(x))
    +(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3
    +(20*Math.sin(x*Math.PI)+40*Math.sin(x/3*Math.PI))*2/3
    +(150*Math.sin(x/12*Math.PI)+300*Math.sin(x/30*Math.PI))*2/3;
  let dLat=tLat(lon-105,lat-35), dLon=tLon(lon-105,lat-35);
  const radLat=lat/180*Math.PI;
  let magic=Math.sin(radLat);
  magic=1-ee*magic*magic;
  const sqrtMagic=Math.sqrt(magic);
  dLat=(dLat*180)/((a*(1-ee))/(magic*sqrtMagic)*Math.PI);
  dLon=(dLon*180)/(a/sqrtMagic*Math.cos(radLat)*Math.PI);
  return [Number((lon+dLon).toFixed(6)),Number((lat+dLat).toFixed(6))];
}

let amapLoaderPromise=null;
function loadAmapSdk() {
  if(typeof window!=="undefined" && window.AMap) return Promise.resolve(window.AMap);
  if(amapLoaderPromise) return amapLoaderPromise;
  amapLoaderPromise=new Promise((resolve,reject)=>{
    window._AMapSecurityConfig={serviceHost:AMAP_SERVICE_HOST};
    const s=document.createElement("script");
    s.async=true;
    s.src=`${AMAP_SERVICE_HOST}/loader.js?plugin=${encodeURIComponent(AMAP_PLUGINS)}`;
    s.onload=()=>{
      if(window.AMap) resolve(window.AMap);
      else { amapLoaderPromise=null; reject(new Error("地图加载失败")); }
    };
    s.onerror=()=>{
      amapLoaderPromise=null;
      reject(new Error("无法连接地图服务，请检查公网连接"));
    };
    document.head.appendChild(s);
  });
  return amapLoaderPromise;
}

export function prefetchAmapSdk() {
  if(typeof window==="undefined" || window.AMap || amapLoaderPromise) return;
  loadAmapSdk().catch(()=>{});
}

export function parseRoomQuery(rawRoom) {
  const text=String(rawRoom||"").trim();
  if(!text) return {raw:"",buildingKey:"",building:"广西职业技术大学",floor:"",room:""};

  let buildingKey="", building=text, floor="", room=text;
  if(/产教融合|涉农/.test(text)) {
    buildingKey="涉农大楼"; building="涉农大楼（产教融合楼）";
    const m=text.match(/(\d{3,4})/);
    if(m) { room=m[1]+"室"; floor=(m[1].length===4 ? m[1].slice(0,2) : m[1].slice(0,1))+"楼"; }
  } else if(/综合实训/.test(text)) {
    buildingKey="综合实训楼"; building="综合实训楼";
    const m=text.match(/(\d{3,4})/);
    if(m) { room=m[1]+"室"; floor=m[1].slice(0,1)+"楼"; }
  } else if(/实训\s*1|第一实训|1号实训|一实训/.test(text)) {
    buildingKey="第一实训楼"; building="第一实训楼";
    const m=text.match(/[-—–]\s*(\d{3,4})|实训\s*1\s*(\d{3,4})/);
    const num=m && (m[1]||m[2]);
    if(num) { room=num+"室"; floor=num.slice(0,1)+"楼"; }
  } else if(/实训\s*2|第二实训|2号实训|二实训/.test(text)) {
    buildingKey="第二实训楼"; building="第二实训楼";
    const m=text.match(/[-—–]\s*(\d{3,4})|实训\s*2\s*(\d{3,4})/);
    const num=m && (m[1]||m[2]);
    if(num) { room=num+"室"; floor=num.slice(0,1)+"楼"; }
  } else if(/思源/.test(text)) {
    buildingKey="思源楼"; building="思源楼";
    const m=text.match(/(\d{3,4})/);
    if(m) { room=m[1]+"室"; floor=m[1].slice(0,1)+"楼"; }
  } else if(/综合楼/.test(text)) {
    buildingKey="综合楼"; building="综合楼";
    const m=text.match(/(\d{3,4})/);
    if(m) { room=m[1]+"室"; floor=m[1].slice(0,1)+"楼"; }
  } else if(/图信|图书|党性/.test(text)) {
    buildingKey="图书信息大楼"; building="图书信息大楼";
    const mf=text.match(/(\d{1,2})\s*[楼层Ff]/);
    if(mf) floor=mf[1]+"楼";
  } else if(/博闻/.test(text)) {
    buildingKey="博闻楼"; building="博闻楼";
  } else if(/文体馆|体育馆/.test(text)) {
    buildingKey="文体馆"; building="文体馆";
  } else if(/游泳馆/.test(text)) {
    buildingKey="游泳馆"; building="游泳馆";
  } else if(/智能制造/.test(text)) {
    buildingKey="智能制造实训中心"; building="智能制造实训中心";
  } else if(/自动化/.test(text)) {
    buildingKey="自动化技术实训中心"; building="自动化技术实训中心";
  } else if(/物流/.test(text)) {
    buildingKey="物流管理实训基地"; building="物流管理实训基地";
  } else if(/食品/.test(text)) {
    buildingKey="食品智能加工实训中心"; building="食品智能加工实训中心";
  } else if(/汽车|花卉/.test(text)) {
    buildingKey="汽车技术服务实训中心"; building="汽车 / 花卉实训中心";
  } else if(/茶叶博物馆|茶博/.test(text)) {
    buildingKey="广西茶叶博物馆"; building="广西茶叶博物馆";
  } else if(/茶礼|制茶/.test(text)) {
    buildingKey="茶礼馆"; building="茶礼馆 / 制茶中心";
  } else if(/户外|操场|田径|体育场|球场/.test(text)) {
    buildingKey="体育场"; building="田径体育场";
  } else if(/八桂书苑|卫生所/.test(text)) {
    buildingKey="八桂书苑"; building="八桂书苑";
  } else if(/^(1[-—–]|一教|第一教学楼|1号教学楼)/.test(text)) {
    buildingKey="第一教学楼"; building="第一教学楼";
    const m=text.match(/^1[-—–]([A-Za-z]?\d{1,2}[Tt]|[A-Za-z]?\d{3,4})/);
    if(m) {
      room=m[1];
      const d=m[1].replace(/^[A-Za-z]+/,"").toUpperCase();
      floor=VERIFIED_TIERED_FLOORS[`1-${d}`] || (/T$/.test(d) ? "阶梯教室" : d.slice(0,1)+"楼");
    }
  } else if(/^(2[-—–]|二教|第二教学楼|2号教学楼)/.test(text)) {
    buildingKey="第二教学楼"; building="第二教学楼";
    const m=text.match(/^2[-—–]([A-Za-z]?\d{1,2}[Tt]|[A-Za-z]?\d{3,4})/);
    if(m) {
      room=m[1];
      const d=m[1].replace(/^[A-Za-z]+/,"").toUpperCase();
      floor=VERIFIED_TIERED_FLOORS[`2-${d}`] || (/T$/.test(d) ? "阶梯教室" : d.slice(0,1)+"楼");
    }
  } else if(/^(3[-—–]|三教|第三教学楼|3号教学楼)/.test(text)) {
    buildingKey="第三教学楼"; building="第三教学楼";
    const m=text.match(/^3[-—–]([A-Za-z]?\d{1,2}[Tt]|[A-Za-z]?\d{3,4})/);
    if(m) {
      room=m[1];
      const d=m[1].replace(/^[A-Za-z]+/,"").toUpperCase();
      floor=VERIFIED_TIERED_FLOORS[`3-${d}`] || (/T$/.test(d) ? "阶梯教室" : d.slice(0,1)+"楼");
    }
  } else {
    buildingKey=text; building=text;
  }
  return {raw:text,buildingKey,building,floor,room};
}

function searchOfficialBuildings(keyword) {
  const q=String(keyword||"").trim().toLowerCase();
  if(!q) return [];
  const hits=[];
  for(const [key,b] of Object.entries(OFFICIAL_BUILDINGS)) {
    const hay=[key,b.name,b.sub,...(b.aliases||[])].join(" ").toLowerCase();
    if(hay.includes(q)) hits.push({key,...b});
  }
  return hits;
}

function escapeHtml(s) {
  return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function mapAmapAction(raw) {
  const s=String(raw||"").trim();
  if(/向左前|左前/.test(s)) return {action:"slight-left",label:"向左前方"};
  if(/向右前|右前/.test(s)) return {action:"slight-right",label:"向右前方"};
  if(/左转|向左/.test(s)) return {action:"left",label:"左转"};
  if(/右转|向右/.test(s)) return {action:"right",label:"右转"};
  if(/到达/.test(s)) return {action:"arrive",label:"到达"};
  return {action:"straight",label:"直行"};
}

function readLngLat(p) {
  if(!p) return null;
  if(Array.isArray(p) && p.length>=2) {
    const lng=Number(p[0]), lat=Number(p[1]);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng,lat] : null;
  }
  const lng=Number(typeof p.getLng==="function" ? p.getLng() : p.lng);
  const lat=Number(typeof p.getLat==="function" ? p.getLat() : p.lat);
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng,lat] : null;
}

function buildPlanFromAmapRoute(route, destName="目的地") {
  if(!route || !Array.isArray(route.steps) || !route.steps.length) return null;
  const path=[];
  const steps=[];
  const maneuvers=[];
  let cumDist=0;

  const pushPt=pt=>{
    if(!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return;
    const last=path[path.length-1];
    if(!last || distMeters(last,pt)>=0.5) path.push(pt);
  };

  for(let i=0;i<route.steps.length;i++) {
    const st=route.steps[i];
    const instr=String(st.instruction||"").trim();
    if(instr) steps.push(instr);
    const pts=(st.path||[]).map(readLngLat).filter(Boolean);
    const stepStart=pts[0] || path[path.length-1];
    const stepDist=Math.max(0,Math.round(Number(st.distance)||0));
    const road=String(st.road||"").trim();
    const dir=String(st.orientation||"").trim();
    const act=i===0 ? {action:"start",label:"出发"} : mapAmapAction(st.action||instr);

    if(stepStart) {
      maneuvers.push({
        index:maneuvers.length,
        point:stepStart,
        distFromStart:Math.round(cumDist),
        action:act.action,
        label:act.label,
        road,
        dir,
        segmentMeters:stepDist,
        instruction:instr || (road ? `${act.label}进入${road}` : `${act.label}继续前行`)
      });
    }
    for(const pt of pts) pushPt(pt);
    cumDist+=stepDist;
  }

  if(path.length<2) return null;
  const totalDist=Math.max(10,Math.round(Number(route.distance)||cumDist||0));
  const mins=Math.max(1,Math.round((Number(route.time)||Math.max(60,totalDist/1.25))/60));
  maneuvers.push({
    index:maneuvers.length,
    point:path[path.length-1],
    distFromStart:totalDist,
    action:"arrive",
    label:"到达",
    road:"",
    dir:"",
    segmentMeters:0,
    instruction:`到达${destName}`
  });

  return {path,distance:totalDist,mins,steps,maneuvers,source:"amap"};
}

const OTHER_SCHOOL_RE=/师园|师范|演艺|理工|机电|经贸|工商|外语|商贸|工业/;
function filterCampusPois(list) {
  return (list||[]).filter(p=>{
    const ll=readLngLat(p?.location);
    if(!ll) return false;
    const full=(p.name||"")+(p.address||"");
    if(OTHER_SCHOOL_RE.test(full)) return false;
    return distMeters(ll,CAMPUS_CENTER)<=1400;
  });
}

export function CampusMapDialog({focusRoom,nextInfo,lessons=[],api=null,close,DialogComponent,IconComponent}) {
  const initialRoom=focusRoom || nextInfo?.lesson?.Room || "";
  const [selectedRoom,setSelectedRoom]=useState(initialRoom);
  const parsed=useMemo(()=>parseRoomQuery(selectedRoom),[selectedRoom]);

  const [customQuery,setCustomQuery]=useState("");
  const [status,setStatus]=useState("正在加载高德地图…");
  const [error,setError]=useState("");
  const [pois,setPois]=useState([]);
  const [activePoi,setActivePoi]=useState(null);
  const [myPos,setMyPos]=useState(null);
  const [locating,setLocating]=useState(false);
  const [routeInfo,setRouteInfo]=useState(null);
  const [showSteps,setShowSteps]=useState(false);
  const [pinning,setPinning]=useState(false);
  const [pickingStart,setPickingStart]=useState(false);
  const [customPins,setCustomPins]=useState(()=>loadCustomPins());

  // 实时步行导航与语音播报状态
  const [navActive,setNavActive]=useState(false);
  const [navArrived,setNavArrived]=useState(false);
  const [navFollow,setNavFollow]=useState(true);
  const [navSimMode,setNavSimMode]=useState(false);
  const [voiceMuted,setVoiceMuted]=useState(()=>readVoiceMuted());
  const [navState,setNavState]=useState(null);
  const [lastVoiceText,setLastVoiceText]=useState("");

  const containerRef=useRef(null);
  const mapRef=useRef(null);
  const targetMarkerRef=useRef(null);
  const myMarkerRef=useRef(null);
  const myCircleRef=useRef(null);
  const routeOverlaysRef=useRef([]);
  const walkingRef=useRef(null);
  const placeSearchRef=useRef(null);
  const pinningRef=useRef(false);
  const pickingStartRef=useRef(false);
  const parsedRef=useRef(parsed);
  const customPinsRef=useRef(customPins);

  const navActiveRef=useRef(false);
  const navFollowRef=useRef(true);
  const navSimModeRef=useRef(false);
  const voiceMutedRef=useRef(voiceMuted);
  const activePlanRef=useRef(null);
  const activePoiRef=useRef(null);
  const watchIdRef=useRef(null);
  const headingRef=useRef(null);
  const spokenKeysRef=useRef(new Set());
  const lastNextIdxRef=useRef(-1);
  const lastRerouteAtRef=useRef(0);
  const reroutingRef=useRef(false);
  const simCursorRef=useRef(0);
  const lastVoiceRef=useRef("");
  const poiCacheRef=useRef(new Map());
  const gateCacheRef=useRef({});

  useEffect(()=>{ pinningRef.current=pinning; },[pinning]);
  useEffect(()=>{ pickingStartRef.current=pickingStart; },[pickingStart]);
  useEffect(()=>{ parsedRef.current=parsed; },[parsed]);
  useEffect(()=>{ customPinsRef.current=customPins; },[customPins]);
  useEffect(()=>{ navActiveRef.current=navActive; },[navActive]);
  useEffect(()=>{ navFollowRef.current=navFollow; },[navFollow]);
  useEffect(()=>{ navSimModeRef.current=navSimMode; },[navSimMode]);
  useEffect(()=>{ activePoiRef.current=activePoi; },[activePoi]);
  useEffect(()=>{
    voiceMutedRef.current=voiceMuted;
    try { localStorage.setItem(NAV_MUTE_KEY, voiceMuted?"1":"0"); } catch {}
    if(voiceMuted) stopVoice();
  },[voiceMuted]);

  function speakVoice(text, flush=true) {
    const clean=String(text||"").trim();
    if(!clean) return;
    lastVoiceRef.current=clean;
    setLastVoiceText(clean);
    if(voiceMutedRef.current) return;
    if(api && typeof api.speakNav==="function") {
      try { api.speakNav(clean, flush); return; } catch {}
    }
    if(typeof window!=="undefined" && window.speechSynthesis) {
      try {
        if(flush) window.speechSynthesis.cancel();
        const u=new SpeechSynthesisUtterance(clean);
        u.lang="zh-CN";
        u.rate=1.06;
        u.pitch=1.02;
        const v=pickWebChineseVoice();
        if(v) u.voice=v;
        window.speechSynthesis.speak(u);
      } catch {}
    }
  }

  function stopVoice() {
    if(api && typeof api.stopNavVoice==="function") {
      try { api.stopNavVoice(); } catch {}
    }
    if(typeof window!=="undefined" && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  function stopLiveNav(silent=false) {
    if(watchIdRef.current!==null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(watchIdRef.current); } catch {}
      watchIdRef.current=null;
    }
    if(!silent) stopVoice();
    try { api?.setKeepScreenOn?.(false); } catch {}
    navActiveRef.current=false;
    setNavActive(false);
    setNavArrived(false);
    setNavSimMode(false);
    setNavState(null);
  }

  const uniqueRooms=useMemo(()=>{
    const seen=new Set();
    const out=[];
    if(nextInfo?.lesson?.Room) { seen.add(nextInfo.lesson.Room); out.push({room:nextInfo.lesson.Room,isNext:true}); }
    for(const l of lessons) {
      const r=String(l?.Room||"").trim();
      if(r && !seen.has(r)) { seen.add(r); out.push({room:r,isNext:false}); }
    }
    return out;
  },[lessons,nextInfo]);

  function clearTargetMarker() {
    try { targetMarkerRef.current?.setMap(null); } catch {}
    targetMarkerRef.current=null;
  }

  function clearRoute() {
    stopLiveNav();
    try { walkingRef.current?.clear(); } catch {}
    for(const ov of routeOverlaysRef.current) { try { ov.setMap(null); } catch {} }
    routeOverlaysRef.current=[];
    activePlanRef.current=null;
    setRouteInfo(null);
    setShowSteps(false);
  }

  function renderMyDot(lnglat,panToMe=false,accuracy=0,heading=null) {
    const map=mapRef.current;
    const AMap=window.AMap;
    if(!map || !AMap || !lnglat) return;
    try { myMarkerRef.current?.setMap(null); } catch {}
    try { myCircleRef.current?.setMap(null); } catch {}
    if(accuracy>5 && accuracy<=250) {
      myCircleRef.current=new AMap.Circle({
        center:lnglat,
        radius:accuracy,
        fillColor:"#007AFF",
        fillOpacity:0.14,
        strokeColor:"#007AFF",
        strokeOpacity:0.45,
        strokeWeight:1,
        zIndex:125
      });
      myCircleRef.current.setMap(map);
    }
    const deg=Number.isFinite(heading) ? Math.round(heading) : (Number.isFinite(headingRef.current) ? Math.round(headingRef.current) : null);
    const cone=deg!==null ? `<b class="amap-me-cone" style="transform:rotate(${deg}deg)"></b>` : "";
    myMarkerRef.current=new AMap.Marker({
      position:lnglat,
      anchor:"center",
      zIndex:130,
      content:`<div class="amap-me-dot${navActiveRef.current?" nav-live":""}" title="我的位置">${cone}<i/></div>`
    });
    myMarkerRef.current.setMap(map);
    if(panToMe) map.setZoomAndCenter(navActiveRef.current?18.4:17.6,lnglat,false,300);
  }

  function drawRoutePolylines(remainingPath, traveledPath=[], originLngLat=null, fit=false) {
    const map=mapRef.current;
    const AMap=window.AMap;
    if(!map || !AMap) return;
    for(const ov of routeOverlaysRef.current) { try { ov.setMap(null); } catch {} }
    routeOverlaysRef.current=[];
    const overlays=[];
    if(Array.isArray(traveledPath) && traveledPath.length>=2) {
      const doneLine=new AMap.Polyline({
        path:traveledPath,
        strokeColor:"#94a3b8",
        strokeWeight:6,
        strokeOpacity:0.75,
        lineJoin:"round",
        lineCap:"round",
        zIndex:93
      });
      doneLine.setMap(map);
      overlays.push(doneLine);
    }
    if(Array.isArray(remainingPath) && remainingPath.length>=2) {
      const outer=new AMap.Polyline({
        path:remainingPath,
        strokeColor:"#ffffff",
        strokeWeight:10,
        strokeOpacity:0.95,
        lineJoin:"round",
        lineCap:"round",
        zIndex:95
      });
      const inner=new AMap.Polyline({
        path:remainingPath,
        strokeColor:"#007AFF",
        strokeWeight:6.5,
        strokeOpacity:1,
        showDir:true,
        lineJoin:"round",
        lineCap:"round",
        zIndex:96
      });
      outer.setMap(map);
      inner.setMap(map);
      overlays.push(outer,inner);
    }
    if(originLngLat && !navActiveRef.current) {
      const startMarker=new AMap.Marker({
        position:originLngLat,
        anchor:"bottom-center",
        offset:new AMap.Pixel(0,-4),
        zIndex:115,
        content:`<div class="amap-start-pin">起</div>`
      });
      startMarker.setMap(map);
      overlays.push(startMarker);
    }
    routeOverlaysRef.current=overlays;
    if(fit && overlays.length) {
      try { map.setFitView([...overlays,targetMarkerRef.current].filter(Boolean),false,[64,54,54,54],18.5); } catch {}
    }
  }

  function locateMe({pan=true}={}) {
    return new Promise((resolve,reject)=>{
      const map=mapRef.current;
      if(!map) { reject(new Error("地图未就绪")); return; }
      setPickingStart(false);
      setPinning(false);
      if(!navigator.geolocation) {
        setStatus("当前设备无 GPS，请点「点图选位置」在图上点一下你的位置");
        reject(new Error("不支持定位"));
        return;
      }
      setLocating(true);
      setStatus("正在通过设备 GPS 获取精准位置…");

      navigator.geolocation.getCurrentPosition(
        pos=>{
          setLocating(false);
          const gcj=wgs84ToGcj02(pos.coords.longitude,pos.coords.latitude);
          const acc=Math.round(pos.coords.accuracy||0);
          const dist=Math.round(distMeters(gcj,CAMPUS_CENTER));
          if(dist>2200) {
            setStatus(`当前定位距校园约 ${(dist/1000).toFixed(1)} km（电脑端无 GPS 易偏移），可点「点图选位置」手动标起点`);
            reject(new Error("定位在校外"));
            return;
          }
          setMyPos(gcj);
          renderMyDot(gcj,pan,acc);
          setStatus(acc>0 ? `GPS 已定位（误差约 ±${acc} 米）` : "GPS 已定位当前位置");
          resolve(gcj);
        },
        err=>{
          setLocating(false);
          const msg=err?.code===1
            ? "未允许定位权限，请允许定位或点「点图选位置」"
            : "电脑/室内暂未获取到 GPS 信号，可点「点图选位置」在图上标当前位置";
          setStatus(msg);
          reject(new Error(msg));
        },
        {enableHighAccuracy:true,timeout:10000,maximumAge:5000}
      );
    });
  }

  function dropTargetMarker(name,lnglat,roomMeta,subText="",isCustom=false,entryLngLat=null) {
    const map=mapRef.current;
    const AMap=window.AMap;
    if(!map || !AMap || !lnglat) return;
    setActivePoi({id:name,name,sub:subText,location:lnglat,entryLngLat:isCustom?null:entryLngLat,isCustom});
    clearRoute();
    clearTargetMarker();

    const roomPart=roomMeta && (roomMeta.floor || (roomMeta.room && roomMeta.room!==roomMeta.building))
      ? [roomMeta.floor,roomMeta.room!==roomMeta.building?roomMeta.room:""].filter(Boolean).join(" · ")
      : "";
    const sub=roomPart || subText;

    targetMarkerRef.current=new AMap.Marker({
      position:lnglat,
      offset:new AMap.Pixel(0,-10),
      anchor:"bottom-center",
      zIndex:120,
      content:`<div class="amap-gz-pin"><span class="amap-gz-title">${escapeHtml(name)}</span>${sub?`<span class="amap-gz-sub">${escapeHtml(sub)}</span>`:""}<i class="amap-gz-tail"></i></div>`
    });
    targetMarkerRef.current.setMap(map);
    map.setZoomAndCenter(18,lnglat,false,300);
  }

  function searchAmapCampusPoi(keyword, radius=950) {
    return new Promise(resolve=>{
      const ps=placeSearchRef.current;
      const q=String(keyword||"").trim();
      if(!ps || !q) { resolve([]); return; }
      const cacheKey=`${q}@${radius}`;
      if(poiCacheRef.current.has(cacheKey)) {
        resolve(poiCacheRef.current.get(cacheKey));
        return;
      }
      ps.searchNearBy(q,CAMPUS_CENTER,radius,(st,result)=>{
        const hits=st==="complete" ? filterCampusPois(result?.poiList?.pois) : [];
        if(hits.length) {
          const out=hits.map(p=>({
            id:p.id||p.name,
            name:String(p.name||q),
            sub:String(p.address||""),
            location:readLngLat(p.location)
          })).filter(x=>x.location);
          poiCacheRef.current.set(cacheKey,out);
          resolve(out);
          return;
        }
        // 二次尝试带上学校名称精确检索
        const fullQ=q.includes("广西职业") ? q : `广西职业技术大学 ${q}`;
        ps.searchNearBy(fullQ,CAMPUS_CENTER,1200,(st2,res2)=>{
          const hits2=st2==="complete" ? filterCampusPois(res2?.poiList?.pois) : [];
          const out2=hits2.map(p=>({
            id:p.id||p.name,
            name:String(p.name||q),
            sub:String(p.address||""),
            location:readLngLat(p.location)
          })).filter(x=>x.location);
          if(out2.length) poiCacheRef.current.set(cacheKey,out2);
          resolve(out2);
        });
      });
    });
  }

  async function locateMeta(meta) {
    const map=mapRef.current;
    if(!map) return;
    setPinning(false);
    clearRoute();
    setPois([]);

    if(!meta || !meta.buildingKey) {
      clearTargetMarker();
      setActivePoi(null);
      setStatus("广西职业技术大学（明阳大道 19 号）");
      map.setZoomAndCenter(17.1,CAMPUS_CENTER,false,300);
      return;
    }

    const savedPin=customPinsRef.current[meta.buildingKey];
    const official=OFFICIAL_BUILDINGS[meta.buildingKey];
    if(savedPin && Array.isArray(savedPin.lnglat)) {
      dropTargetMarker(official?.name || meta.building,savedPin.lnglat,meta,official?.sub || "",true,null);
      setStatus(`已定位：${official?.name || meta.building}`);
      return;
    }

    // 优先使用高德原生 POI 坐标，确保标注与高德平面图道路、建筑 100% 一致
    setStatus(`正在高德地图定位「${meta.building}」…`);
    const queries=[meta.buildingKey, official?.name, ...(official?.aliases||[]).slice(0,2)].filter((v,i,a)=>v && a.indexOf(v)===i);
    let hits=[];
    for(const q of queries) {
      hits=await searchAmapCampusPoi(q, 1000);
      if(hits.length) break;
    }
    if(hits.length) {
      setPois(hits.slice(0,6));
      dropTargetMarker(hits[0].name,hits[0].location,meta,hits[0].sub,false,null);
      setStatus(`已定位：${hits[0].name}`);
      return;
    }

    // 高德未收录该小楼栋时，回退本地参考坐标并允许微调
    const fallback=official || searchOfficialBuildings(meta.buildingKey)[0];
    if(fallback) {
      dropTargetMarker(fallback.name,fallback.lnglat,meta,fallback.sub,false,null);
      setStatus(`已定位：${fallback.name}（若略有偏移可点「微调位置」）`);
      return;
    }

    clearTargetMarker();
    setActivePoi(null);
    map.setZoomAndCenter(17.1,CAMPUS_CENTER,false,300);
    setStatus(`未找到「${meta.building}」，可点「微调位置」标记`);
  }

  async function freeSearch(keyword) {
    const map=mapRef.current;
    if(!map) return;
    setPinning(false);
    clearRoute();

    setStatus(`正在高德地图搜索「${keyword}」…`);
    const hits=await searchAmapCampusPoi(keyword, 1200);
    if(hits.length) {
      setPois(hits.slice(0,6));
      dropTargetMarker(hits[0].name,hits[0].location,null,hits[0].sub,false,null);
      setStatus(`找到 ${hits.length} 处：${hits[0].name}`);
      return;
    }

    const localHits=searchOfficialBuildings(keyword);
    if(localHits.length) {
      setPois(localHits.map(b=>({id:b.key,name:b.name,sub:b.sub,location:b.lnglat})));
      dropTargetMarker(localHits[0].name,localHits[0].lnglat,null,localHits[0].sub,false,null);
      setStatus(`已定位：${localHits[0].name}`);
      return;
    }

    setPois([]);
    setActivePoi(null);
    clearTargetMarker();
    map.setZoomAndCenter(17.1,CAMPUS_CENTER,false,300);
    setStatus(`校内未找到「${keyword}」`);
  }

  async function runFromGate(gateKey, label) {
    if(!activePoi?.location) return;
    let pt=gateCacheRef.current[gateKey];
    if(!pt) {
      setStatus(`正在定位学校${label}…`);
      const hits=await searchAmapCampusPoi(`广西职业技术大学${label}`, 1200);
      pt=hits[0]?.location || CAMPUS_GATES[gateKey]?.lnglat;
      if(pt) gateCacheRef.current[gateKey]=pt;
    }
    if(pt) runWalking(pt, label);
  }

  function runWalking(originLngLat,originLabel) {
    const map=mapRef.current;
    const AMap=window.AMap;
    if(!map || !AMap || !activePoi?.location) return;
    clearRoute();

    const destName=activePoi.name || parsedRef.current?.building || "目的地";
    const walking=walkingRef.current;

    const applyFallback=()=>{
      const campusPlan=planCampusRoute(originLngLat,activePoi.location,activePoi.entryLngLat);
      if(campusPlan && campusPlan.path.length>=2) {
        activePlanRef.current=campusPlan;
        drawRoutePolylines(campusPlan.path,[],originLngLat,true);
        setRouteInfo({
          summary:`${originLabel} → ${destName} · ${campusPlan.distance} 米 · 约 ${campusPlan.mins} 分钟`,
          steps:campusPlan.steps,
          plan:campusPlan
        });
        setStatus(`步行 ${campusPlan.distance} 米 · 约 ${campusPlan.mins} 分钟`);
      } else {
        setRouteInfo({summary:"未规划出步行路线，请确认起终点位置",steps:[],plan:null});
        setStatus("步行路线规划失败");
      }
    };

    if(!walking) { applyFallback(); return; }

    // 优先使用高德原生步行路网规划，确保导航折线与高德平面图道路 100% 一致
    setStatus("正在按高德真实道路规划步行路线…");
    walking.search(originLngLat,activePoi.location,(st,res)=>{
      if(st==="complete" && res?.routes?.length) {
        const plan=buildPlanFromAmapRoute(res.routes[0], destName);
        if(plan && plan.path.length>=2) {
          activePlanRef.current=plan;
          drawRoutePolylines(plan.path,[],originLngLat,true);
          setRouteInfo({
            summary:`${originLabel} → ${destName} · ${plan.distance} 米 · 约 ${plan.mins} 分钟`,
            steps:plan.steps,
            plan
          });
          setStatus(`步行 ${plan.distance} 米 · 约 ${plan.mins} 分钟`);
          return;
        }
      }
      applyFallback();
    });
  }

  function handleLivePosition(posLngLat, accuracy=0, heading=null) {
    if(!navActiveRef.current || !activePlanRef.current) return;
    setMyPos(posLngLat);
    renderMyDot(posLngLat, navFollowRef.current, accuracy, heading);

    const poi=activePoiRef.current;
    const destName=poi?.name || parsedRef.current?.building || "目的地";
    const floor=parsedRef.current?.floor || "";
    let plan=activePlanRef.current;
    let prog=trackRouteProgress(posLngLat, plan);
    if(!prog) return;

    // 偏航自动重算（优先走高德原生路网，至少间隔 12 秒，防 GPS 漂移抖动）
    const nowMs=Date.now();
    if(prog.offRoute && poi?.location && !reroutingRef.current && nowMs-lastRerouteAtRef.current>=12000) {
      const walking=walkingRef.current;
      if(walking) {
        lastRerouteAtRef.current=nowMs;
        reroutingRef.current=true;
        walking.search(posLngLat, poi.location, (st, res)=>{
          reroutingRef.current=false;
          if(!navActiveRef.current) return;
          if(st==="complete" && res?.routes?.length) {
            const replan=buildPlanFromAmapRoute(res.routes[0], destName);
            if(replan && replan.path.length>=2) {
              activePlanRef.current=replan;
              spokenKeysRef.current=new Set();
              lastNextIdxRef.current=-1;
              simCursorRef.current=0;
              const newProg=trackRouteProgress(posLngLat, replan);
              if(newProg) {
                drawRoutePolylines(newProg.remainingPath, newProg.traveledPath, null, false);
                setNavState({...newProg,destName,floor,accuracy:Math.round(accuracy||0)});
              }
              speakVoice(buildAmapVoicePrompt("reroute", {destName}), true);
              setRouteInfo(prev=>prev?{...prev,summary:`已重算 → ${destName} · ${replan.distance} 米 · 约 ${replan.mins} 分钟`,steps:replan.steps,plan:replan}:prev);
            }
          }
        });
      }
    }

    drawRoutePolylines(prog.remainingPath, prog.traveledPath, null, false);
    setNavState({
      ...prog,
      destName,
      floor,
      accuracy:Math.round(accuracy||0)
    });

    // 1. 到达播报
    if(prog.arrived) {
      if(!spokenKeysRef.current.has("arrive")) {
        spokenKeysRef.current.add("arrive");
        speakVoice(buildAmapVoicePrompt("arrive", {destName,floor}), true);
      }
      if(watchIdRef.current!==null && navigator.geolocation) {
        try { navigator.geolocation.clearWatch(watchIdRef.current); } catch {}
        watchIdRef.current=null;
      }
      try { api?.setKeepScreenOn?.(false); } catch {}
      setNavArrived(true);
      setStatus(`已到达 ${destName}`);
      return;
    }

    // 2. 转弯后进入长直路确认播报
    if(lastNextIdxRef.current>=0 && prog.nextIndex>lastNextIdxRef.current) {
      const entered=plan.maneuvers?.[prog.nextIndex-1];
      const contKey=`${prog.nextIndex-1}:continue`;
      if(entered && entered.segmentMeters>=65 && !spokenKeysRef.current.has(contKey)) {
        spokenKeysRef.current.add(contKey);
        const prompt=buildAmapVoicePrompt("continue",{road:entered.road,segmentMeters:entered.segmentMeters});
        if(prompt) speakVoice(prompt, false);
      }
    }
    lastNextIdxRef.current=prog.nextIndex;

    // 3. 高德式两段路口语音：提前 35-55 米预告 + 22 米内临近执行
    const mIdx=prog.nextIndex;
    const immKey=`${mIdx}:imminent`;
    const preKey=`${mIdx}:preview`;
    if(prog.distToNext<=22 && !spokenKeysRef.current.has(immKey)) {
      spokenKeysRef.current.add(immKey);
      spokenKeysRef.current.add(preKey);
      const prompt=buildAmapVoicePrompt("imminent",{destName,maneuver:prog.nextManeuver,dist:prog.distToNext});
      if(prompt) speakVoice(prompt, true);
    } else if(prog.distToNext<=52 && prog.distToNext>22 && !spokenKeysRef.current.has(preKey)) {
      spokenKeysRef.current.add(preKey);
      const prompt=buildAmapVoicePrompt("preview",{destName,maneuver:prog.nextManeuver,dist:prog.distToNext});
      if(prompt) speakVoice(prompt, true);
    }
  }

  function startLiveNav() {
    const plan=activePlanRef.current || routeInfo?.plan;
    if(!plan || !Array.isArray(plan.path) || plan.path.length<2) return;
    activePlanRef.current=plan;
    setPickingStart(false);
    setPinning(false);
    setShowSteps(false);
    setNavArrived(false);
    setNavFollow(true);
    setNavSimMode(false);
    navFollowRef.current=true;
    navActiveRef.current=true;
    setNavActive(true);
    spokenKeysRef.current=new Set();
    lastNextIdxRef.current=-1;
    lastRerouteAtRef.current=0;
    simCursorRef.current=0;

    try { api?.setKeepScreenOn?.(true); } catch {}
    const poi=activePoiRef.current;
    const destName=poi?.name || parsedRef.current?.building || "目的地";
    const startPt=myPos || plan.path[0];
    const firstM=plan.maneuvers?.[0];
    const initProg=trackRouteProgress(startPt, plan);
    if(initProg) {
      setNavState({...initProg,destName,floor:parsedRef.current?.floor||"",accuracy:0});
      drawRoutePolylines(initProg.remainingPath,initProg.traveledPath,null,false);
      renderMyDot(startPt,true,0);
    }
    const startPrompt=buildAmapVoicePrompt("start",{
      destName,
      distance:plan.distance,
      mins:plan.mins,
      firstRoad:firstM?.road||"",
      firstDir:firstM?.dir||""
    });
    speakVoice(startPrompt, true);

    if(!navigator.geolocation) {
      setNavSimMode(true);
      setStatus("无 GPS，点地图或点「模拟前进」体验导航");
      return;
    }
    setStatus("实时导航中 · 正在跟踪 GPS…");
    watchIdRef.current=navigator.geolocation.watchPosition(
      pos=>{
        if(!navActiveRef.current) return;
        const gcj=wgs84ToGcj02(pos.coords.longitude,pos.coords.latitude);
        const distCampus=distMeters(gcj,CAMPUS_CENTER);
        if(distCampus>2400) {
          setNavSimMode(true);
          setStatus("当前在校外，点地图或点「模拟前进」体验导航");
          return;
        }
        setNavSimMode(false);
        const hd=Number.isFinite(pos.coords.heading) && pos.coords.heading>=0 ? pos.coords.heading : null;
        if(hd!==null) headingRef.current=hd;
        handleLivePosition(gcj, pos.coords.accuracy||0, hd);
      },
      ()=>{
        if(!navActiveRef.current) return;
        setNavSimMode(true);
        setStatus("暂未获取 GPS，点地图或点「模拟前进」体验导航");
      },
      {enableHighAccuracy:true,maximumAge:1000,timeout:10000}
    );
  }

  function stepSimulation() {
    const plan=activePlanRef.current;
    if(!plan || !plan.path || plan.path.length<2) return;
    // 沿规划路径每次前进约 25 米，方便在电脑或室内完整体验转向语音与到达播报
    const pts=plan.path;
    const stepMeters=25;
    let targetDist=(simCursorRef.current+1)*stepMeters;
    simCursorRef.current+=1;
    let acc=0;
    let chosen=pts[pts.length-1];
    for(let i=1;i<pts.length;i++) {
      const seg=distMeters(pts[i-1],pts[i]);
      if(acc+seg>=targetDist) {
        const ratio=seg>0 ? (targetDist-acc)/seg : 1;
        chosen=[
          Number((pts[i-1][0]+(pts[i][0]-pts[i-1][0])*ratio).toFixed(6)),
          Number((pts[i-1][1]+(pts[i][1]-pts[i-1][1])*ratio).toFixed(6))
        ];
        const dx=pts[i][0]-pts[i-1][0], dy=pts[i][1]-pts[i-1][1];
        headingRef.current=(Math.atan2(dx,dy)*180/Math.PI+360)%360;
        break;
      }
      acc+=seg;
    }
    handleLivePosition(chosen, 6, headingRef.current);
  }

  async function navigateFromMe() {
    if(!activePoi?.location) return;
    if(myPos) {
      runWalking(myPos,"当前位置");
      return;
    }
    try {
      const pos=await locateMe({pan:false});
      runWalking(pos,"当前位置");
    } catch {}
  }

  function removeCustomPin() {
    if(!parsed.buildingKey) return;
    const next={...customPins};
    delete next[parsed.buildingKey];
    customPinsRef.current=next;
    setCustomPins(next);
    saveCustomPins(next);
    locateMeta(parsed);
  }

  useEffect(()=>{
    let disposed=false;
    loadAmapSdk().then(AMap=>{
      if(disposed || !containerRef.current) return;
      const map=new AMap.Map(containerRef.current,{
        viewMode:"2D",
        zoom:17.2,
        center:CAMPUS_CENTER,
        mapStyle:"amap://styles/normal",
        expandZoomRange:true,
        zooms:[15,20]
      });
      mapRef.current=map;
      try { map.addControl(new AMap.Scale({position:{left:"10px",bottom:"28px"}})); } catch {}

      map.on("click",e=>{
        if(!e?.lnglat) return;
        const lnglat=[Number(e.lnglat.getLng().toFixed(6)),Number(e.lnglat.getLat().toFixed(6))];
        if(navActiveRef.current && navSimModeRef.current) {
          handleLivePosition(lnglat, 8, headingRef.current);
          return;
        }
        if(pickingStartRef.current) {
          setPickingStart(false);
          setMyPos(lnglat);
          renderMyDot(lnglat,false,0);
          setStatus("已标记当前位置，可点「从当前位置导航」");
          return;
        }
        if(!pinningRef.current) return;
        const meta=parsedRef.current;
        if(!meta?.buildingKey) return;
        const next={...customPinsRef.current,[meta.buildingKey]:{lnglat}};
        customPinsRef.current=next;
        setCustomPins(next);
        saveCustomPins(next);
        setPinning(false);
        const official=OFFICIAL_BUILDINGS[meta.buildingKey];
        dropTargetMarker(official?.name || meta.building,lnglat,meta,official?.sub || "",true,null);
        setStatus(`已微调「${official?.name || meta.building}」位置`);
      });

      map.on("dragstart",()=>{
        if(navActiveRef.current && navFollowRef.current) {
          navFollowRef.current=false;
          setNavFollow(false);
        }
      });

      placeSearchRef.current=new AMap.PlaceSearch({city:"南宁",citylimit:true,pageSize:8});
      walkingRef.current=new AMap.Walking({hideMarkers:true,autoFitView:false});

      setError("");
      if(initialRoom) locateMeta(parseRoomQuery(initialRoom));
      else setStatus("广西职业技术大学（明阳大道 19 号）");
    }).catch(err=>{
      if(!disposed) {
        setError(err?.message || "校园地图加载失败");
        setStatus("");
      }
    });

    return ()=>{
      disposed=true;
      stopLiveNav();
      clearRoute();
      clearTargetMarker();
      try { myMarkerRef.current?.setMap(null); } catch {}
      try { myCircleRef.current?.setMap(null); } catch {}
      try { mapRef.current?.destroy(); } catch {}
      mapRef.current=null;
    };
  },[]);

  // 手机电子罗盘方向监听（实时旋转小蓝点朝向光束）
  useEffect(()=>{
    if(!navActive) return;
    const onOrient=e=>{
      let hd=null;
      if(typeof e.webkitCompassHeading==="number") hd=e.webkitCompassHeading;
      else if(typeof e.alpha==="number") hd=(360-e.alpha)%360;
      if(hd!==null && Number.isFinite(hd)) headingRef.current=hd;
    };
    window.addEventListener("deviceorientation",onOrient,true);
    return ()=>window.removeEventListener("deviceorientation",onOrient,true);
  },[navActive]);

  function stepZoom(delta) {
    const map=mapRef.current;
    if(!map) return;
    map.setZoom(Math.max(15,Math.min(20,Math.round(map.getZoom())+delta)));
  }

  function pickRoom(room) {
    setSelectedRoom(room);
    setCustomQuery("");
    locateMeta(parseRoomQuery(room));
  }

  function submitSearch(e) {
    e.preventDefault();
    const q=customQuery.trim();
    if(!q) { setSelectedRoom(""); locateMeta(null); return; }
    setSelectedRoom("");
    freeSearch(q);
  }

  const hasSavedCustom=Boolean(parsed.buildingKey && customPins[parsed.buildingKey]);

  return <DialogComponent title={navActive?"实时步行导航":"广职校园地图与导航"} close={()=>{stopLiveNav();close();}} className={"map-dialog"+(navActive?" is-navigating":"")}>
    {navActive && navState ? (
      <div className={"nav-hud"+(navArrived?" arrived":"")}>
        <button type="button" className="nav-hud-main" title="点击重播当前语音指引" onClick={()=>{if(lastVoiceRef.current) speakVoice(lastVoiceRef.current,true);}}>
          <div className="nav-hud-arrow">
            <NavArrow action={navArrived?"arrive":(navState.nextManeuver?.action||"straight")}/>
          </div>
          <div className="nav-hud-copy">
            {navArrived ? (
              <>
                <div className="nav-hud-primary">已到达 {navState.destName}</div>
                <div className="nav-hud-sub">{navState.floor ? `教室位置：${navState.floor}` : "本次步行导航结束"}</div>
              </>
            ) : (
              <>
                <div className="nav-hud-primary">
                  <span className="nav-hud-dist">{navState.distToNext} 米</span>
                  <span>{navState.nextManeuver?.action==="arrive" ? `到达 ${navState.destName}` : (navState.nextManeuver?.instruction || "沿路线直行")}</span>
                </div>
                <div className="nav-hud-sub">
                  剩余 {navState.remainingMeters} 米 · 约 {navState.remainingMins} 分钟{navState.currentRoad?` · ${navState.currentRoad}`:""}
                </div>
              </>
            )}
          </div>
        </button>
        <div className="nav-hud-bar">
          <button type="button" className={"nav-ctrl-btn"+(voiceMuted?" muted":"")} onClick={()=>setVoiceMuted(v=>!v)}>
            {voiceMuted?"已静音":"语音开"}
          </button>
          <button type="button" className={"nav-ctrl-btn"+(navFollow?" active":"")} onClick={()=>{
            navFollowRef.current=true;
            setNavFollow(true);
            if(myPos && mapRef.current) mapRef.current.setZoomAndCenter(18.4,myPos,false,260);
          }}>
            {navFollow?"视角跟随":"回当前位置"}
          </button>
          {navSimMode && !navArrived && (
            <button type="button" className="nav-ctrl-btn sim" onClick={stepSimulation}>模拟前进</button>
          )}
          <button type="button" className="nav-ctrl-btn stop" onClick={()=>stopLiveNav()}>结束导航</button>
        </div>
      </div>
    ) : (
      <>
        <div className="map-toolbar">
          <form className="map-search-form" onSubmit={submitSearch}>
            <div className="map-search-row">
              <input
                type="search"
                value={customQuery}
                placeholder="搜实训2 / 二教 / 思源楼 / 食堂…"
                onChange={e=>setCustomQuery(e.target.value)}
              />
              <button type="submit" className="map-mini-btn primary-search">搜索</button>
            </div>
            <div className="map-tool-btns">
              <button type="button" className="map-mini-btn" disabled={locating} onClick={()=>locateMe({pan:true}).catch(()=>{})}>{locating?"定位中…":"GPS定位"}</button>
              <button type="button" className={"map-mini-btn"+(pickingStart?" active-pick":"")} onClick={()=>{setPinning(false);setPickingStart(v=>!v);}}>{pickingStart?"点图设起点…":"点图选位置"}</button>
              <button type="button" className="map-mini-btn" onClick={()=>{setSelectedRoom("");setCustomQuery("");locateMeta(null);}}>回校园</button>
            </div>
          </form>
        </div>

        {(selectedRoom || activePoi) && <div className="map-info-bar">
          <div className="mib-left">
            <IconComponent name="pin" size={14}/>
            <strong>{activePoi?.name || parsed.building}</strong>
            {parsed.floor && <span className="mib-badge">{parsed.floor}</span>}
            {parsed.room && parsed.room!==parsed.building && <span className="mib-room">{parsed.room}</span>}
          </div>
          <div className="mib-actions">
            {activePoi?.location && <>
              <button type="button" className="mib-route-btn primary-nav" disabled={locating} onClick={navigateFromMe}>从当前位置导航</button>
              <button type="button" className="mib-route-btn" onClick={()=>runFromGate("west","西门")}>西门</button>
              <button type="button" className="mib-route-btn" onClick={()=>runFromGate("south","南门")}>南门</button>
              {routeInfo && <button type="button" className="mib-route-btn clear" onClick={clearRoute}>清路线</button>}
            </>}
            {parsed.buildingKey && (
              <button type="button" className={"mib-route-btn"+(pinning?" active-pin":"")} onClick={()=>setPinning(v=>!v)}>
                {pinning?"点地图微调…":"微调位置"}
              </button>
            )}
            {hasSavedCustom && <button type="button" className="mib-route-btn clear" onClick={removeCustomPin}>恢复默认</button>}
          </div>
        </div>}

        {pickingStart && <div className="map-pin-banner">请点击地图中你现在所在的位置，设为导航起点</div>}
        {pinning && <div className="map-pin-banner">请点击地图中「{parsed.building}」位置完成微调</div>}

        {routeInfo && <div className="map-route-box">
          <div className="map-route-head">
            <span>{routeInfo.summary}</span>
            <div className="map-route-btns">
              {routeInfo.plan && <button type="button" className="route-start-btn" onClick={startLiveNav}>开始导航</button>}
              {routeInfo.steps.length>0 && <button type="button" className="route-steps-btn" onClick={()=>setShowSteps(v=>!v)}>{showSteps?"收起":"路线详情"}</button>}
            </div>
          </div>
          {showSteps && routeInfo.steps.length>0 && <ol className="map-route-steps">
            {routeInfo.steps.map((s,i)=><li key={i}>{s}</li>)}
          </ol>}
        </div>}

        {pois.length>1 && <div className="map-poi-hits">
          {pois.map(p=><button key={p.id||p.name} type="button" className={"poi-hit"+(activePoi?.id===p.id?" active":"")} onClick={()=>dropTargetMarker(p.name,p.location,parsed,p.sub||"",false,p.entryLngLat||null)}>
            {p.name}
          </button>)}
        </div>}
      </>
    )}

    <div className={"map-amap-wrap"+(pinning||pickingStart?" is-pinning":"")+(navActive?" nav-tall":"")}>
      <div ref={containerRef} className="map-amap-canvas"/>
      <div className="map-zoom-pad">
        <button type="button" aria-label="放大" onClick={()=>stepZoom(1)}>+</button>
        <button type="button" aria-label="缩小" onClick={()=>stepZoom(-1)}>−</button>
        <button type="button" aria-label="定位我" title="GPS定位当前位置" onClick={()=>locateMe({pan:true}).catch(()=>{})}>⌖</button>
      </div>
      {error && <div className="map-error-mask">{error}</div>}
      {!error && status && <div className="map-status-chip">{status}</div>}
    </div>

    {!navActive && <div className="map-my-rooms">
      <span className="mmr-label">课表教室</span>
      <div className="mmr-list">
        {uniqueRooms.map(item=>{
          const m=parseRoomQuery(item.room);
          const pinned=Boolean(OFFICIAL_BUILDINGS[m.buildingKey] || customPins[m.buildingKey]);
          return <button key={item.room} type="button" className={"mmr-chip"+(selectedRoom===item.room?" active":"")+(item.isNext?" is-next":"")} onClick={()=>pickRoom(item.room)}>
            {item.isNext&&<em>下节</em>}
            <span>{item.room}</span>
            {pinned&&<i className="mmr-ok"/>}
          </button>;
        })}
      </div>
    </div>}
    {navActive && lastVoiceText && <div className="nav-voice-caption">{lastVoiceText}</div>}
  </DialogComponent>;
}
