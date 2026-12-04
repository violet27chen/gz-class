import React,{useEffect,useMemo,useRef,useState} from "react";
import {CAMPUS_CENTER,CAMPUS_GATES,OFFICIAL_BUILDINGS,OFFICIAL_OVERLAY_BOUNDS,distMeters,planCampusRoute} from "./campusRouter.mjs";
import OFFICIAL_OVERLAY_URL from "./campus-overlay.webp";

const AMAP_SERVICE_HOST="https://class.violet27chen.com/_AMapService";
const AMAP_PLUGINS="AMap.PlaceSearch,AMap.Walking,AMap.Scale";
const PIN_STORE_KEY="gz_campus_building_pins_v3";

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
      const d=m[1].replace(/^[A-Za-z]+/,"");
      floor=/[Tt]$/.test(d) ? d.slice(0,-1)+"楼阶梯教室" : d.slice(0,1)+"楼";
    }
  } else if(/^(2[-—–]|二教|第二教学楼|2号教学楼)/.test(text)) {
    buildingKey="第二教学楼"; building="第二教学楼";
    const m=text.match(/^2[-—–]([A-Za-z]?\d{1,2}[Tt]|[A-Za-z]?\d{3,4})/);
    if(m) {
      room=m[1];
      const d=m[1].replace(/^[A-Za-z]+/,"");
      floor=/[Tt]$/.test(d) ? d.slice(0,-1)+"楼阶梯教室" : d.slice(0,1)+"楼";
    }
  } else if(/^(3[-—–]|三教|第三教学楼|3号教学楼)/.test(text)) {
    buildingKey="第三教学楼"; building="第三教学楼";
    const m=text.match(/^3[-—–]([A-Za-z]?\d{1,2}[Tt]|[A-Za-z]?\d{3,4})/);
    if(m) {
      room=m[1];
      const d=m[1].replace(/^[A-Za-z]+/,"");
      floor=/[Tt]$/.test(d) ? d.slice(0,-1)+"楼阶梯教室" : d.slice(0,1)+"楼";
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

export function CampusMapDialog({focusRoom,nextInfo,lessons=[],close,DialogComponent,IconComponent}) {
  const initialRoom=focusRoom || nextInfo?.lesson?.Room || "";
  const [selectedRoom,setSelectedRoom]=useState(initialRoom);
  const parsed=useMemo(()=>parseRoomQuery(selectedRoom),[selectedRoom]);

  const [customQuery,setCustomQuery]=useState("");
  const [status,setStatus]=useState("正在加载校园彩图…");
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

  useEffect(()=>{ pinningRef.current=pinning; },[pinning]);
  useEffect(()=>{ pickingStartRef.current=pickingStart; },[pickingStart]);
  useEffect(()=>{ parsedRef.current=parsed; },[parsed]);
  useEffect(()=>{ customPinsRef.current=customPins; },[customPins]);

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
    try { walkingRef.current?.clear(); } catch {}
    for(const ov of routeOverlaysRef.current) { try { ov.setMap(null); } catch {} }
    routeOverlaysRef.current=[];
    setRouteInfo(null);
    setShowSteps(false);
  }

  function renderMyDot(lnglat,panToMe=false,accuracy=0) {
    const map=mapRef.current;
    const AMap=window.AMap;
    if(!map || !AMap || !lnglat) return;
    try { myMarkerRef.current?.setMap(null); } catch {}
    try { myCircleRef.current?.setMap(null); } catch {}
    if(accuracy>5 && accuracy<=250) {
      myCircleRef.current=new AMap.Circle({
        center:lnglat,
        radius:accuracy,
        fillColor:"#2563eb",
        fillOpacity:0.14,
        strokeColor:"#2563eb",
        strokeOpacity:0.45,
        strokeWeight:1,
        zIndex:125
      });
      myCircleRef.current.setMap(map);
    }
    myMarkerRef.current=new AMap.Marker({
      position:lnglat,
      anchor:"center",
      zIndex:130,
      content:`<div class="amap-me-dot" title="我的位置"><i/></div>`
    });
    myMarkerRef.current.setMap(map);
    if(panToMe) map.setZoomAndCenter(17.6,lnglat,false,300);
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

  function locateMeta(meta) {
    const map=mapRef.current;
    const ps=placeSearchRef.current;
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

    if(official) {
      dropTargetMarker(official.name,official.lnglat,meta,official.sub,false,official.entryLngLat);
      setStatus(`已定位：${official.name}`);
      return;
    }

    const fuzzyOfficial=searchOfficialBuildings(meta.buildingKey);
    if(fuzzyOfficial.length) {
      const first=fuzzyOfficial[0];
      dropTargetMarker(first.name,first.lnglat,meta,first.sub,false,first.entryLngLat);
      setStatus(`已定位：${first.name}`);
      return;
    }

    if(!ps) return;
    setStatus(`正在检索「${meta.building}」…`);
    ps.searchNearBy(meta.building,CAMPUS_CENTER,650,(st,result)=>{
      const hits=st==="complete" ? (result?.poiList?.pois||[]).filter(p=>{
        const full=(p.name||"")+(p.address||"");
        return !/师园|师范|演艺|理工|机电|经贸/.test(full) && (p.name||"").includes(meta.building);
      }) : [];
      if(hits.length) {
        setPois(hits.slice(0,5));
        dropTargetMarker(hits[0].name,[hits[0].location.lng,hits[0].location.lat],meta,"",false,null);
        setStatus(`已定位：${hits[0].name}`);
      } else {
        clearTargetMarker();
        setActivePoi(null);
        map.setZoomAndCenter(17.1,CAMPUS_CENTER,false,300);
        setStatus(`未找到「${meta.building}」，可点「微调位置」标记`);
      }
    });
  }

  function freeSearch(keyword) {
    const map=mapRef.current;
    if(!map) return;
    setPinning(false);
    clearRoute();

    const localHits=searchOfficialBuildings(keyword);
    if(localHits.length) {
      setPois(localHits.map(b=>({id:b.key,name:b.name,sub:b.sub,location:b.lnglat,entryLngLat:b.entryLngLat})));
      dropTargetMarker(localHits[0].name,localHits[0].lnglat,null,localHits[0].sub,false,localHits[0].entryLngLat);
      setStatus(`已定位：${localHits[0].name}`);
      return;
    }

    const ps=placeSearchRef.current;
    if(!ps) return;
    setStatus(`正在搜索「${keyword}」…`);
    ps.searchNearBy(keyword,CAMPUS_CENTER,750,(st,result)=>{
      const hits=st==="complete" ? (result?.poiList?.pois||[]).filter(p=>!/师园|师范|演艺/.test((p.name||"")+(p.address||""))) : [];
      if(hits.length) {
        setPois(hits.slice(0,6).map(p=>({id:p.id||p.name,name:p.name,location:[p.location.lng,p.location.lat]})));
        dropTargetMarker(hits[0].name,[hits[0].location.lng,hits[0].location.lat],null,"",false,null);
        setStatus(`找到 ${hits.length} 处：${hits[0].name}`);
      } else {
        setPois([]);
        setActivePoi(null);
        clearTargetMarker();
        map.setZoomAndCenter(17.1,CAMPUS_CENTER,false,300);
        setStatus(`校内未找到「${keyword}」`);
      }
    });
  }

  function runWalking(originLngLat,originLabel) {
    const map=mapRef.current;
    const AMap=window.AMap;
    if(!map || !AMap || !activePoi?.location) return;
    clearRoute();

    // 优先使用 2026 版官网彩图专属校内路网规划（100% 沿灰线校道折线，绝不穿楼）
    const campusPlan=planCampusRoute(originLngLat,activePoi.location,activePoi.entryLngLat);
    if(campusPlan && campusPlan.path.length>=2) {
      const outer=new AMap.Polyline({
        path:campusPlan.path,
        strokeColor:"#ffffff",
        strokeWeight:10,
        strokeOpacity:0.95,
        lineJoin:"round",
        lineCap:"round",
        zIndex:95
      });
      const inner=new AMap.Polyline({
        path:campusPlan.path,
        strokeColor:"#2563eb",
        strokeWeight:6.5,
        strokeOpacity:1,
        showDir:true,
        lineJoin:"round",
        lineCap:"round",
        zIndex:96
      });
      const startMarker=new AMap.Marker({
        position:originLngLat,
        anchor:"bottom-center",
        offset:new AMap.Pixel(0,-4),
        zIndex:115,
        content:`<div class="amap-start-pin">起</div>`
      });
      outer.setMap(map);
      inner.setMap(map);
      startMarker.setMap(map);
      routeOverlaysRef.current=[outer,inner,startMarker];
      try { map.setFitView([inner,startMarker,targetMarkerRef.current].filter(Boolean),false,[64,54,54,54],18.5); } catch {}
      setRouteInfo({
        summary:`${originLabel} → ${activePoi.name} · ${campusPlan.distance} 米 · 约 ${campusPlan.mins} 分钟`,
        steps:campusPlan.steps
      });
      setStatus(`步行 ${campusPlan.distance} 米 · 约 ${campusPlan.mins} 分钟`);
      return;
    }

    // 若起点在校外，自动回退高德公网步行规划
    const walking=walkingRef.current;
    if(!walking) return;
    setStatus("正在规划步行导航路线…");
    walking.search(originLngLat,activePoi.location,(st,res)=>{
      if(st==="complete" && res?.routes?.length) {
        const r=res.routes[0];
        const mins=Math.max(1,Math.round((r.time||60)/60));
        const steps=(r.steps||[]).map(s=>String(s.instruction||"").trim()).filter(Boolean);
        setRouteInfo({
          summary:`${originLabel} → ${activePoi.name} · ${r.distance} 米 · 约 ${mins} 分钟`,
          steps
        });
        setStatus(`步行 ${r.distance} 米 · 约 ${mins} 分钟`);
      } else {
        setRouteInfo({summary:"未规划出步行路线，请确认起终点位置",steps:[]});
        setStatus("步行路线规划失败");
      }
    });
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
      const planLayer=new AMap.ImageLayer({
        url:OFFICIAL_OVERLAY_URL,
        bounds:new AMap.Bounds(OFFICIAL_OVERLAY_BOUNDS[0],OFFICIAL_OVERLAY_BOUNDS[1]),
        zooms:[14,20],
        opacity:0.98,
        zIndex:12
      });

      const map=new AMap.Map(containerRef.current,{
        viewMode:"2D",
        zoom:17.2,
        center:CAMPUS_CENTER,
        mapStyle:"amap://styles/fresh",
        expandZoomRange:true,
        zooms:[15,20]
      });
      mapRef.current=map;
      try { map.add(planLayer); } catch {}
      try { map.addControl(new AMap.Scale({position:{left:"10px",bottom:"28px"}})); } catch {}

      map.on("click",e=>{
        if(!e?.lnglat) return;
        const lnglat=[Number(e.lnglat.getLng().toFixed(6)),Number(e.lnglat.getLat().toFixed(6))];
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

      placeSearchRef.current=new AMap.PlaceSearch({city:"南宁",citylimit:true,pageSize:8});
      walkingRef.current=new AMap.Walking({map,hideMarkers:false,autoFitView:true});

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
      clearRoute();
      clearTargetMarker();
      try { myMarkerRef.current?.setMap(null); } catch {}
      try { myCircleRef.current?.setMap(null); } catch {}
      try { mapRef.current?.destroy(); } catch {}
      mapRef.current=null;
    };
  },[]);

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

  return <DialogComponent title="广职校园地图与导航" close={close} className="map-dialog">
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
          <button type="button" className="mib-route-btn" onClick={()=>runWalking(CAMPUS_GATES.west.lnglat,"西门")}>西门</button>
          <button type="button" className="mib-route-btn" onClick={()=>runWalking(CAMPUS_GATES.south.lnglat,"南门")}>南门</button>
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

    {pickingStart && <div className="map-pin-banner">请点击地图中你现在所在的位置（如宿舍栋/食堂/路口），设为导航起点</div>}
    {pinning && <div className="map-pin-banner">请点击地图中「{parsed.building}」位置完成微调</div>}

    {routeInfo && <div className="map-route-box">
      <div className="map-route-head">
        <span>{routeInfo.summary}</span>
        {routeInfo.steps.length>0 && <button type="button" className="route-steps-btn" onClick={()=>setShowSteps(v=>!v)}>{showSteps?"收起路线":"路线详情"}</button>}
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

    <div className={"map-amap-wrap"+(pinning||pickingStart?" is-pinning":"")}>
      <div ref={containerRef} className="map-amap-canvas"/>
      <div className="map-zoom-pad">
        <button type="button" aria-label="放大" onClick={()=>stepZoom(1)}>+</button>
        <button type="button" aria-label="缩小" onClick={()=>stepZoom(-1)}>−</button>
        <button type="button" aria-label="定位我" title="GPS定位当前位置" onClick={()=>locateMe({pan:true}).catch(()=>{})}>⌖</button>
      </div>
      {error && <div className="map-error-mask">{error}</div>}
      {!error && status && <div className="map-status-chip">{status}</div>}
    </div>

    <div className="map-my-rooms">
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
    </div>
  </DialogComponent>;
}
