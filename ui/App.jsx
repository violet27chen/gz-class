import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  academicCalendar, buildCourseColorMap, campusTime, courseToneIndex, findNextLesson,
  formatCountdown, lessonColorKey, lessonEndTime, lessonStartTime, lessonsForView,
  level, mondayOfDate, parseRoomInfo, weekDates, weekNumber
} from "./clock.mjs";
import { timetable } from "./timetable.mjs";
import { CampusMapDialog, prefetchAmapSdk } from "./campusMap.jsx";
import { buildIcsCalendar } from "./icsExport.mjs";
import {
  AVATAR_API_BASE, CACHE_KEY, COMPARE_FRIEND_KEY, COMPARE_FRIENDS_KEY, COURSE_NOTES_KEY, COURSE_OVERRIDES_KEY,
  CUSTOM_LESSONS_KEY, LAYOUT_KEY, LAYOUT_PRESETS, PALETTE_KEY, ROOM_FLOORS_KEY,
  THEME_KEY, THEME_PALETTES, USER_AVATAR_ETAG_KEY, USER_AVATAR_KEY,
  WALLPAPER_KEY, cropAvatarFile, days, readLocalJson,
  readSavedLayout, readSavedPalette, readSavedTheme, readSavedWallpaper,
  safeApi, sha256HexSync
} from "./utils/platform.mjs";
import { Dialog, ErrorBoundary, Icon, Spinner } from "./components/Primitives.jsx";
import {
  AboutDialog, AddCustomDialog, ClosePromptDialog, ConfirmDialog, LegalDialog, LoginDialog,
  ReminderDialog, UpdateDialog
} from "./components/Dialogs.jsx";
import { ThemeDialog } from "./components/ThemeDialog.jsx";
import { TermDialog } from "./components/TermDialog.jsx";
import { CompareDialog, PosterDialog, StatsDialog } from "./components/FeatureDialogs.jsx";
import { ChaoxingDialog } from "./components/ChaoxingPanel.jsx";
import {
  AllWeeksView, DayAgenda, EventBlock, LessonInspectorBody,
  MobileWeekGrid
} from "./components/ScheduleViews.jsx";
import { AiAssistantPanel } from "./components/AiAssistant.jsx";
import { ThemeDecor } from "./components/ThemeDecor.jsx";
import { DynamicBg } from "./components/DynamicBg.jsx";
import { ImportCurtain } from "./components/ImportCurtain.jsx";
import { DesktopSidebar } from "./components/DesktopSidebar.jsx";
import { MobileMeView } from "./components/MobileMeView.jsx";
import { playWaterSplash, removeBootSplashCurtain } from "./utils/splashAnim.mjs";
import { readSavedAppIcon, saveAppIconConfig } from "./utils/appIcons.mjs";
import { initLiquidDroplets } from "./utils/liquidDroplet.mjs";
import { useResolvedMedia } from "./utils/mediaStore.mjs";
import { canUseTimetable, resolveAccessView } from "./utils/access.mjs";

function App() {
  const [model,setModel]=useState(()=>{
    const hasHostBridge=typeof window!=="undefined" && Boolean(window.gzSchedule);
    return {
      snapshot:null,
      schoolAuthenticated:false,
      hydrated:!hasHostBridge,
      loading:true,
      login:true,
      status:"正在加载本地缓存并检测网络…",
      updated:"",
      account:"",
      student:null,
      hasCredentials:false,
      intranet:{state:"checking",latencyMs:0,message:"正在检测校园内网…"},
      credState:{state:"none",message:"尚未验证账号"},
      share:{mode:"account",publishEnabled:false,publishUrl:"",subscribeUrl:"",busy:false,error:""},
      toast:null,
      notify:{enabled:true,closeToTray:true,autoStart:false},
      auth:{busy:false,error:"",captcha:"",nonce:0}
    };
  });
  const [uiToast,setUiToast]=useState(null);
  const [now,setNow]=useState(()=>campusTime());
  const [view,setView]=useState("current"); // "current" | "all" | "1".."30"
  const [viewport,setViewport]=useState(()=>({
    w:document.documentElement?.clientWidth || window.innerWidth || 390,
    h:document.documentElement?.clientHeight || window.innerHeight || 800
  }));
  const viewportW=viewport.w;
  const viewportH=viewport.h;
  const [desktopMode,setDesktopMode]=useState("week"); // "week" | "day"
  const [mobileTab,setMobileTab]=useState("day"); // "day" | "week" | "ai" | "all" | "me"
  const [aiOpen,setAiOpen]=useState(false);
  const [sharedAiPayload,setSharedAiPayload]=useState(null);
  useEffect(()=>{
    window.__gzOnSharedToAi=(payload)=>{
      if(!payload || typeof payload!=="object") return;
      setSharedAiPayload({...payload, _ts:Date.now()});
      if(window.innerWidth<760) setMobileTab("ai");
      else setAiOpen(true);
    };
    return ()=>{ try{ delete window.__gzOnSharedToAi; }catch{} };
  },[]);
  const [layout,setLayout]=useState(()=>readSavedLayout());
  const [sidebarOpen,setSidebarOpen]=useState(()=>{const p=readSavedLayout().preset;return p!=="focus"&&p!=="topbar";});
  const [selectedDay,setSelectedDay]=useState(()=>campusTime().day);
  const [themeMode,setThemeMode]=useState(()=>readSavedTheme());
  const [palette,setPalette]=useState(()=>readSavedPalette());
  const [wallpaper,setWallpaper]=useState(()=>readSavedWallpaper());
  const [appIcon,setAppIcon]=useState(()=>readSavedAppIcon());
  const updateAppIcon=(nextCfg, pngDataUrl)=>{
    setAppIcon(nextCfg);
    saveAppIconConfig(nextCfg);
    const isAnd=(model.notify?.platform==="android");
    if(nextCfg.mode==="custom") {
      if(isAnd) {
        notifyUi("ok","自定义图标已保存！点击「添加到手机桌面」即可生成专属桌面图标。");
      } else {
        api.setAppIcon?.("custom", pngDataUrl || nextCfg.customImage || "");
      }
    } else {
      api.setAppIcon?.(nextCfg.presetId || "default", pngDataUrl || "");
    }
  };
  const [courseOverrides,setCourseOverrides]=useState(()=>{const o=readLocalJson(COURSE_OVERRIDES_KEY,{});return o&&typeof o==="object"&&!Array.isArray(o)?o:{};});
  const [holidaySwaps,setHolidaySwaps]=useState(()=>{const a=readLocalJson("gz_holiday_swaps_v1",[]);return Array.isArray(a)?a:[];});
  const addHolidaySwap=sw=>{
    setHolidaySwaps(prev=>{
      const next=[sw,...prev.filter(x=>!(x.week===sw.week && x.fromDay===sw.fromDay))].slice(0,20);
      try { localStorage.setItem("gz_holiday_swaps_v1",JSON.stringify(next)); } catch {}
      return next;
    });
    notifyUi("ok",`已应用第 ${sw.week} 周调休：${days[sw.fromDay]}课程已调至${days[sw.toDay]}。`);
  };
  const removeHolidaySwap=id=>{
    setHolidaySwaps(prev=>{
      const next=prev.filter(x=>x.id!==id);
      try { localStorage.setItem("gz_holiday_swaps_v1",JSON.stringify(next)); } catch {}
      return next;
    });
    notifyUi("info","已撤销该条调休补课设置。");
  };
  const [themeOpen,setThemeOpen]=useState(false);
  const [compareOpen,setCompareOpen]=useState(false);
  const [cxOpen,setCxOpen]=useState(false);
  const [cxState,setCxState]=useState({loggedIn:false,accountKey:"local",phone:"",uid:"",courses:[],updatedAt:0});
  useEffect(()=>{
    if(model.chaoxing && typeof model.chaoxing==="object") {
      setCxState(model.chaoxing);
    }
  },[model.chaoxing]);
  const [statsOpen,setStatsOpen]=useState(false);
  const [posterOpen,setPosterOpen]=useState(false);
  const [importCurtain,setImportCurtain]=useState(null); // null | { phase: "loading"|"show"|"lift", weekText, sub }
  const prevLessonCountRef=useRef(null);
  const curtainTimersRef=useRef([]);
  const [customLessons,setCustomLessons]=useState(()=>{const a=readLocalJson(CUSTOM_LESSONS_KEY,[]);return Array.isArray(a)?a:[];});
  const [courseNotes,setCourseNotes]=useState(()=>{const o=readLocalJson(COURSE_NOTES_KEY,{});return o&&typeof o==="object"&&!Array.isArray(o)?o:{};});
  const [roomFloors,setRoomFloors]=useState(()=>{const o=readLocalJson(ROOM_FLOORS_KEY,{});return o&&typeof o==="object"&&!Array.isArray(o)?o:{};});
  const [avatarUrl,setAvatarUrl]=useState(()=>{try{const s=localStorage.getItem(USER_AVATAR_KEY)||"";return s.startsWith("data:image/")?s:"";}catch{return "";}});
  const avatarInputRef=useRef(null);
  const [noteDraft,setNoteDraft]=useState("");
  const [floorEditOpen,setFloorEditOpen]=useState(false);
  const [floorDraft,setFloorDraft]=useState("");
  const [detail,setDetail]=useState(null);
  const [addCustomOpen,setAddCustomOpen]=useState(false);
  const [moreOpen,setMoreOpen]=useState(false);
  const [updateOpen,setUpdateOpen]=useState(false);
  const [updatePending,setUpdatePending]=useState(false);
  const [loginOpen,setLoginOpen]=useState(false);
  const [legalOpen,setLegalOpen]=useState(false);
  const [closePromptOpen,setClosePromptOpen]=useState(false);
  const [aboutOpen,setAboutOpen]=useState(false);
  const [notifyOpen,setNotifyOpen]=useState(false);
  const [termOpen,setTermOpen]=useState(false);
  const [mapState,setMapState]=useState(null);
  const [confirmAction,setConfirmAction]=useState(null);
  const lastUpdateNonceRef=useRef(0);
  const moreRef=useRef(null);
  const api=useMemo(()=>safeApi(),[]);

  const isAndroidApp=typeof window!=="undefined" && Boolean(window.__gzAndroid);
  const isMobile=viewportW<=768 || (isAndroidApp && (viewportW<=920 || Math.min(viewportW,viewportH)<=560));
  const isMini=isMobile && (viewportW<=360 || viewportH<=540);

  useEffect(()=>{
    if(!moreOpen) return;
    const onDoc=e=>{ if(moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false); };
    const onEsc=e=>{ if(e.key==="Escape") setMoreOpen(false); };
    document.addEventListener("mousedown",onDoc);
    document.addEventListener("keydown",onEsc);
    return ()=>{ document.removeEventListener("mousedown",onDoc); document.removeEventListener("keydown",onEsc); };
  },[moreOpen]);

  useEffect(()=>{
    const nonce=Number(model.update?.dialogNonce||0);
    if(nonce>0 && nonce!==lastUpdateNonceRef.current) {
      lastUpdateNonceRef.current=nonce;
      setUpdatePending(false);
    }
  },[model.update?.dialogNonce]);

  useEffect(()=>{
    if(!updatePending) return;
    const t=setTimeout(()=>setUpdatePending(false), 15000);
    return ()=>clearTimeout(t);
  },[updatePending]);

  useEffect(()=>{
    try { localStorage.setItem(THEME_KEY,themeMode); } catch {}
    const mq=window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const apply=()=>{
      const resolved=themeMode==="auto" ? (mq?.matches ? "dark" : "light") : themeMode;
      document.documentElement.dataset.theme=resolved;
      document.documentElement.style.colorScheme=resolved;
    };
    apply();
    if(themeMode==="auto" && mq) {
      if(mq.addEventListener) mq.addEventListener("change",apply);
      else if(mq.addListener) mq.addListener(apply);
      return ()=>{
        if(mq.removeEventListener) mq.removeEventListener("change",apply);
        else if(mq.removeListener) mq.removeListener(apply);
      };
    }
  },[themeMode]);

  useEffect(()=>{
    try { localStorage.setItem(PALETTE_KEY,palette); } catch {}
    if(palette && palette!=="apple") document.documentElement.dataset.palette=palette;
    else delete document.documentElement.dataset.palette;
  },[palette]);

  useEffect(()=>{
    try { localStorage.setItem(LAYOUT_KEY,JSON.stringify(layout)); } catch {}
    const d=document.documentElement.dataset;
    if(layout.preset && layout.preset!=="apple") d.layout=layout.preset; else delete d.layout;
    if(layout.cardStyle && layout.cardStyle!=="stripe") d.cardStyle=layout.cardStyle; else delete d.cardStyle;
    if(layout.sidebarPos==="right") d.sidebarPos="right"; else delete d.sidebarPos;
    if(layout.textAlign==="center") d.textAlign="center"; else delete d.textAlign;
    if(layout.radius && layout.radius!=="normal") d.radius=layout.radius; else delete d.radius;
    if(layout.fontScale && layout.fontScale!=="md") d.fontScale=layout.fontScale; else delete d.fontScale;
    if(layout.gridLines && layout.gridLines!=="solid") d.gridLines=layout.gridLines; else delete d.gridLines;
    if(layout.showTeacher) d.showTeacher="1"; else delete d.showTeacher;
    if(layout.showTime===false) d.showTime="0"; else delete d.showTime;
    if(layout.liquidGlass) d.liquidGlass="1"; else delete d.liquidGlass;
    if(layout.cardMotion && layout.cardMotion!=="none") d.cardMotion=layout.cardMotion; else delete d.cardMotion;
    if(layout.reduceMotion) d.reduceMotion="1"; else delete d.reduceMotion;
    const rs=document.documentElement.style;
    rs.setProperty("--motion-speed",String(Math.max(0.5,Math.min(2,Number(layout.motionSpeed)||1))));
    rs.setProperty("--motion-smooth",String(Math.max(0,Math.min(100,Number.isFinite(Number(layout.motionSmoothness)) ? Number(layout.motionSmoothness) : 65))));
    rs.setProperty("--motion-intensity",String(Math.max(20,Math.min(150,Number.isFinite(Number(layout.motionIntensity)) ? Number(layout.motionIntensity) : 100))));
    rs.setProperty("--motion-trail",String(Math.max(0,Math.min(100,Number.isFinite(Number(layout.motionTrail)) ? Number(layout.motionTrail) : 35))));
  },[layout]);

  useEffect(()=>{
    const initL=readSavedLayout();
    if(initL.splashAnim===true && !initL.reduceMotion) {
      return playWaterSplash();
    }
    removeBootSplashCurtain();
  },[]);

  const updateLayout=patch=>{
    setLayout(prev=>{
      const next={...prev,...patch};
      if(patch.preset && patch.preset!==prev.preset) {
        if(patch.preset==="focus" || patch.preset==="topbar") setSidebarOpen(false);
        else if(prev.preset==="focus" || prev.preset==="topbar") setSidebarOpen(true);
      }
      return next;
    });
  };

  const updateWallpaper=patch=>{
    setWallpaper(prev=>{
      const next={...prev,...patch};
      try { localStorage.setItem(WALLPAPER_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const wpMedia=useResolvedMedia(wallpaper.image);

  useEffect(()=>{
    const root=document.documentElement;
    root.style.setProperty("--card-opacity",String(Math.max(0.4,Math.min(1,(wallpaper.cardOpacity??92)/100))));
    root.style.setProperty("--card-bg-dim",String(Math.max(0.1,Math.min(0.85,(wallpaper.cardBgDim??45)/100))));
    if(wallpaper.image) root.dataset.hasWallpaper="1";
    else delete root.dataset.hasWallpaper;
    if(wallpaper.bgMotion && wallpaper.bgMotion!=="none") root.dataset.bgMotion=wallpaper.bgMotion;
    else delete root.dataset.bgMotion;
  },[wallpaper]);

  const courseOvKey=l=>String(l?.Name||"").trim() || lessonColorKey(l);

  const updateCourseOverride=(l,patch)=>{
    if(!l) return;
    const k=courseOvKey(l);
    setCourseOverrides(prev=>{
      const cur=prev[k]||{};
      const merged={...cur,...patch};
      if(merged.colorIdx===undefined) delete merged.colorIdx;
      if(!merged.alias) delete merged.alias;
      if(!merged.bgImage) delete merged.bgImage;
      if(!Array.isArray(merged.hiddenWeeks) || !merged.hiddenWeeks.length) delete merged.hiddenWeeks;
      const next={...prev};
      if(Object.keys(merged).length) next[k]=merged; else delete next[k];
      try { localStorage.setItem(COURSE_OVERRIDES_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const restoreHiddenForWeek=w=>{
    if(!w || w<=0) return;
    setCourseOverrides(prev=>{
      const next={};
      for(const [k,v] of Object.entries(prev)) {
        const hw=Array.isArray(v?.hiddenWeeks) ? v.hiddenWeeks.filter(x=>x!==w) : [];
        const copy={...v};
        if(hw.length) copy.hiddenWeeks=hw; else delete copy.hiddenWeeks;
        if(Object.keys(copy).length) next[k]=copy;
      }
      try { localStorage.setItem(COURSE_OVERRIDES_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    notifyUi("ok",`已恢复第 ${w} 周所有停课隐藏的课程。`);
  };

  const activePalette=THEME_PALETTES.find(p=>p.id===palette) || THEME_PALETTES[0];
  const activeLayoutPreset=LAYOUT_PRESETS.find(l=>l.id===layout.preset) || LAYOUT_PRESETS[0];
  const themeLabel=themeMode==="auto"?"自动":themeMode==="dark"?"深色":"浅色";
  const themeSummary=`${activePalette.name} · ${activeLayoutPreset.name}`;

  const getNote=l=>{
    if(!l) return "";
    const k=lessonColorKey(l);
    return String(courseNotes[k] || l.Note || "").trim();
  };

  const saveNoteForLesson=(l,text)=>{
    if(!l) return;
    const k=lessonColorKey(l);
    const val=String(text||"").trim();
    setCourseNotes(prev=>{
      const next={...prev};
      if(val) next[k]=val; else delete next[k];
      try { localStorage.setItem(COURSE_NOTES_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    if(l.IsCustom && l.id) {
      setCustomLessons(prev=>{
        const next=prev.map(x=>x.id===l.id?{...x,Note:val}:x);
        try { localStorage.setItem(CUSTOM_LESSONS_KEY,JSON.stringify(next)); } catch {}
        return next;
      });
    }
    setUiToast({id:Date.now(),kind:"ok",message:val?"备注已保存。":"已清除备注。"});
  };

  const addCustomLesson=item=>{
    const sig=x=>[x?.Name||"",x?.Day||"",x?.Weeks||"",x?.Period||"",x?.Starts||""].join("|").trim();
    const targetSig=sig(item);
    let replaced=false;
    setCustomLessons(prev=>{
      const idx=prev.findIndex(x=>sig(x)===targetSig);
      let next;
      if(idx>=0) {
        replaced=true;
        next=prev.map((x,i)=>i===idx?{...x,...item,id:x.id||item.id}:x);
      } else {
        next=[...prev,item];
      }
      try { localStorage.setItem(CUSTOM_LESSONS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setUiToast({id:Date.now(),kind:"ok",message:`${replaced?"已更新":"已添加"}${item.IsExam?"考试":item.IsDeadline?"截止事项":"日程"}「${item.Name}」。`});
  };

  const removeCustomLesson=item=>{
    if(!item?.id) return;
    setCustomLessons(prev=>{
      const next=prev.filter(x=>x.id!==item.id);
      try { localStorage.setItem(CUSTOM_LESSONS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setDetail(null);
    setUiToast({id:Date.now(),kind:"info",message:`已删除「${item.Name}」。`});
  };

  const roomInfoFor=l=>parseRoomInfo(l, roomFloors);

  const saveRoomFloor=(room, val)=>{
    const key=String(room||"").trim().replace(/\s+/g,"");
    if(!key) return;
    const clean=String(val||"").trim();
    setRoomFloors(prev=>{
      const next={...prev};
      if(clean) next[key]=clean; else delete next[key];
      try { localStorage.setItem(ROOM_FLOORS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setFloorEditOpen(false);
    setUiToast({id:Date.now(),kind:"ok",message:clean?`已将「${room}」楼层校准为 ${clean}。`:`已恢复「${room}」默认楼层。`});
  };

  useEffect(()=>{
    setNoteDraft("");
    setFloorEditOpen(false);
    setFloorDraft("");
  },[detail]);

  useEffect(()=>{
    // Retire the old renderer cache: native clients publish their own authenticated offline snapshots.
    try { localStorage.removeItem(CACHE_KEY); } catch {}
    const hasHostBridge=typeof window!=="undefined" && Boolean(window.gzSchedule);
    let bootTimer=hasHostBridge ? setTimeout(()=>{
      bootTimer=0;
      setModel(prev=>prev.hydrated ? prev : {...prev,hydrated:true});
    },2500) : 0;
    const unsub=api.onState(next=>{
      if(!next || typeof next!=="object") return;
      if(bootTimer) { clearTimeout(bootTimer); bootTimer=0; }
      const allowed=canUseTimetable(next);
      setModel(prev=>({ ...prev, ...next, hydrated:true, schoolAuthenticated:allowed,
        snapshot:allowed ? (next.snapshot!==undefined ? next.snapshot : prev.snapshot) : null,
        student:allowed ? (next.student ?? next.snapshot?.Student ?? null) : null
      }));
    });
    const unsubClose=api.onClosePrompt ? api.onClosePrompt(()=>setClosePromptOpen(true)) : ()=>{};
    api.ready();
    const tick=()=>{const next=campusTime();setNow(old=>old.date===next.date&&old.time===next.time?old:next);};
    const onOnline=()=>api.online();
    const onResize=()=>{
      const w=document.documentElement?.clientWidth || window.innerWidth || 390;
      const h=document.documentElement?.clientHeight || window.innerHeight || 800;
      setViewport(prev=>(prev.w===w && prev.h===h) ? prev : {w,h});
    };
    window.__gzOnViewportChange=onResize;
    let ro=null;
    if(typeof ResizeObserver!=="undefined" && document.documentElement) {
      ro=new ResizeObserver(onResize);
      ro.observe(document.documentElement);
    }
    const onErr=e=>setUiToast({id:Date.now(),kind:"error",message:"页面异常："+(e.message||"未知错误")});
    const onRej=e=>setUiToast({id:Date.now(),kind:"error",message:"异步操作失败："+(e.reason?.message||String(e.reason||"未知错误"))});
    const id=setInterval(tick,1000);
    const prefetchTimer=setTimeout(()=>prefetchAmapSdk(),1500);
    window.addEventListener("focus",tick);
    window.addEventListener("online",onOnline);
    window.addEventListener("resize",onResize);
    window.addEventListener("orientationchange",onResize);
    window.visualViewport?.addEventListener?.("resize",onResize);
    window.addEventListener("error",onErr);
    window.addEventListener("unhandledrejection",onRej);
    return ()=>{
      clearInterval(id); clearTimeout(prefetchTimer);
      if(bootTimer) clearTimeout(bootTimer);
      if(ro) ro.disconnect();
      if(window.__gzOnViewportChange===onResize) delete window.__gzOnViewportChange;
      window.removeEventListener("focus",tick);
      window.removeEventListener("online",onOnline);
      window.removeEventListener("resize",onResize);
      window.removeEventListener("orientationchange",onResize);
      window.visualViewport?.removeEventListener?.("resize",onResize);
      window.removeEventListener("error",onErr);
      window.removeEventListener("unhandledrejection",onRej);
      unsub();
      unsubClose();
    };
  },[api]);

  const activeToast=uiToast || model.toast;
  useEffect(()=>{
    if(!activeToast || activeToast.kind==="error" || activeToast.kind==="loading") return;
    const t=setTimeout(()=>{
      if(uiToast && activeToast.id===uiToast.id) setUiToast(null);
      else api.clearToast();
    },4000);
    return ()=>clearTimeout(t);
  },[activeToast?.id]);

  useEffect(()=>{
    if(uiToast?.kind==="loading" && !model.loading && !model.update?.checking && !model.share?.busy && model.intranet?.state!=="checking") {
      const t=setTimeout(()=>setUiToast(prev=>prev?.kind==="loading"?null:prev),300);
      return ()=>clearTimeout(t);
    }
  },[model.loading,model.update?.checking,model.share?.busy,model.intranet?.state,model.toast?.id,uiToast?.kind]);

  useEffect(()=>{
    if(model.toast && uiToast?.kind==="loading") setUiToast(null);
  },[model.toast?.id]);

  const dismissToast=()=>{ if(uiToast) setUiToast(null); if(model.toast) api.clearToast(); };

  const schoolAuthenticated=canUseTimetable(model);
  const snap=schoolAuthenticated ? model.snapshot : null;
  const lessons=useMemo(()=>[...(snap?.Lessons||[]),...customLessons],[snap?.Lessons,customLessons]);
  const share=model.share||{mode:"account"};
  const isSharedMode=share.mode==="shared";
  const student=model.student||snap?.Student||null;
  const displayUser=isSharedMode ? (share.sharedBy||"共享课表") : (student?.Name || model.account || "登录账号");
  const userInitial=(!isSharedMode && student?.Name && !student.IsShared) ? student.Name.slice(0,1) : "";

  const net=model.intranet||{state:"checking",message:"检测内网中…"};
  const cred=model.credState||{state:"none",message:"尚未登录"};
  const termConfig=model.termConfig||null;
  const termName=snap?.Term || termConfig?.activeName || "";
  const manualCalendar=useMemo(()=>{
    const monday=mondayOfDate(termConfig?.activeStartDate);
    return monday ? {Monday:monday} : null;
  },[termConfig?.activeStartDate]);
  const calendar=useMemo(()=>academicCalendar(snap?.Term,snap?.Clock,manualCalendar),[snap?.Term,snap?.Clock,manualCalendar]);
  const week=weekNumber(calendar.Monday,now.date);
  const rawFiltered=useMemo(()=>lessonsForView(lessons,view,week),[lessons,view,week]);
  const activeViewWeek=view==="current"?week:(view==="all"?null:Number(view));
  const {filtered,hiddenCountThisWeek}=useMemo(()=>{
    if(!activeViewWeek || activeViewWeek<=0) return {filtered:rawFiltered,hiddenCountThisWeek:0};
    let hidden=0;
    const swapsThisWeek=Array.isArray(holidaySwaps) ? holidaySwaps.filter(s=>Number(s?.week)===activeViewWeek) : [];
    const kept=[];
    for(const l of rawFiltered) {
      const ov=courseOverrides[courseOvKey(l)] || courseOverrides[lessonColorKey(l)];
      if(Array.isArray(ov?.hiddenWeeks) && ov.hiddenWeeks.includes(activeViewWeek)) {
        hidden++;
        continue;
      }
      let item=l;
      const mv=ov?.weekMoves?.[activeViewWeek];
      if(mv && (mv.Day || mv.Period || mv.Room!==undefined)) {
        item={...item,Day:mv.Day||item.Day,Period:mv.Period||item.Period,Room:mv.Room!==undefined?mv.Room:item.Room,_movedThisWeek:true};
      }
      if(swapsThisWeek.length) {
        const dIdx=weekday(item.Day);
        const sw=swapsThisWeek.find(s=>s.fromDay===dIdx);
        if(sw) {
          item={...item,Day:fullDays[sw.toDay]||item.Day,_holidaySwap:true};
        }
      }
      kept.push(item);
    }
    return {filtered:kept,hiddenCountThisWeek:hidden};
  },[rawFiltered,courseOverrides,holidaySwaps,activeViewWeek]);
  const waitingForWeek=!!snap && view==="current" && week===null;
  const nextInfo=useMemo(()=>findNextLesson(lessons,calendar,now),[lessons,calendar,now.date,now.time]);
  const liveLesson=useMemo(()=>lessons.find(l=>level(l,calendar,now,0)==="live")||null,[lessons,calendar,now.date,now.time]);

  // Apple Calendar 风格：同一门课保持同色（支持单门课程自定义颜色覆盖）
  const colorMap=useMemo(()=>buildCourseColorMap(lessons),[lessons]);
  const colorFor=l=>{
    const ov=courseOverrides[courseOvKey(l)] || courseOverrides[lessonColorKey(l)];
    if(ov && typeof ov.colorIdx==="number") return ov.colorIdx;
    const hit=colorMap.get(lessonColorKey(l));
    return hit!==undefined ? hit : courseToneIndex(l?.Name,-1);
  };
  const displayNameFor=l=>{
    const ov=courseOverrides[courseOvKey(l)] || courseOverrides[lessonColorKey(l)];
    return (ov?.alias||"").trim() || l?.Name || "";
  };
  const cardBgFor=l=>{
    const ov=courseOverrides[courseOvKey(l)] || courseOverrides[lessonColorKey(l)];
    return ov?.bgImage || wallpaper.cardBgImage || "";
  };

  const {columns,extra,rows,breaks,gridTemplateRows}=useMemo(()=>timetable(filtered,calendar.Bells),[filtered,calendar.Bells]);
  const desktopRowMin=layout.preset==="compact" ? "40px" : layout.preset==="focus" ? "62px" : (layout.preset==="card"||layout.preset==="journal") ? "58px" : "52px";
  const desktopGridRows=useMemo(()=>{
    let r=gridTemplateRows.replace(/^46px/,layout.preset==="compact"?"46px":"56px").replace(/\b50px\b/g,`minmax(${desktopRowMin}, 1fr)`);
    r=r.replace(/\b32px\b/g,layout.hideBreaks ? "0px" : (layout.preset==="compact" ? "minmax(44px, auto)" : "minmax(58px, auto)"));
    return r;
  },[gridTemplateRows,layout.preset,desktopRowMin,layout.hideBreaks]);
  const visibleDayIndices=useMemo(()=>{
    if(layout.weekendMode==="workdays") return [0,1,2,3,4];
    if(layout.weekendMode==="auto") {
      const out=[0,1,2,3,4];
      if(columns[5]?.length || breaks.some(b=>b.eventsByDay?.[5]?.length)) out.push(5);
      if(columns[6]?.length || breaks.some(b=>b.eventsByDay?.[6]?.length)) out.push(6);
      return out;
    }
    return [0,1,2,3,4,5,6];
  },[layout.weekendMode,columns,breaks]);
  const desktopPeriodCol=layout.showTime ? (layout.preset==="compact"?"58px":"clamp(66px, 5vw, 84px)") : "48px";
  const activeBreak=useMemo(()=>breaks.find(b=>b.start && b.end && now.time>=b.start && now.time<b.end)||null,[breaks,now.time]);
  const viewArg=view==="all"?-1:(view==="current"?0:Number(view));
  const isCurrentWeekView=activeViewWeek===null || activeViewWeek===week;
  const dates=useMemo(()=>weekDates(calendar.Monday,activeViewWeek),[calendar.Monday,activeViewWeek]);

  const monthHeading=useMemo(()=>{
    const iso=dates[3]?.iso || dates[0]?.iso || now.date;
    const p=String(iso||"").split("-");
    return p.length>=2 ? `${p[0]} 年 ${Number(p[1])} 月` : "";
  },[dates,now.date]);

  const avatarIdentity=useMemo(()=>{
    if(!schoolAuthenticated || isSharedMode) return null;
    const rawAcc=String(model.account || snap?.Student?.Id || "").trim();
    if(!rawAcc) return null;
    if(model.login && !model.hasCredentials && !snap) return null;
    const rawName=String((snap?.Student && !snap.Student.IsShared ? snap.Student.Name : "") || "").trim();
    const id=sha256HexSync("gz-avatar-id-v1:"+rawAcc).slice(0,32);
    const token=rawName ? sha256HexSync("gz-avatar-tok-v1:"+rawAcc+":"+rawName) : "";
    return {
      id,
      token,
      canWrite:Boolean(token),
      storageKey:`${USER_AVATAR_KEY}:${id}`,
      etagKey:`${USER_AVATAR_ETAG_KEY}:${id}`
    };
  },[schoolAuthenticated,isSharedMode,model.account,model.login,model.hasCredentials,snap?.Student?.Id,snap?.Student?.Name,snap?.Student?.IsShared]);

  // 登录教务账号后自动同步云端头像（不触碰教务系统，仅走 Cloudflare Worker）
  useEffect(()=>{
    if(!avatarIdentity) {
      if(isSharedMode) {
        try { setAvatarUrl(localStorage.getItem(USER_AVATAR_KEY)||""); } catch { setAvatarUrl(""); }
      } else if(model.login && !model.hasCredentials && !snap) {
        setAvatarUrl("");
      }
      return;
    }
    let cancelled=false;
    let localVal="", localEtag="";
    try {
      localVal=localStorage.getItem(avatarIdentity.storageKey)||"";
      localEtag=localStorage.getItem(avatarIdentity.etagKey)||"";
      if(!localVal) {
        const legacy=localStorage.getItem(USER_AVATAR_KEY)||"";
        if(legacy && legacy.startsWith("data:image/")) {
          localVal=legacy;
          localStorage.setItem(avatarIdentity.storageKey,legacy);
          localStorage.removeItem(USER_AVATAR_KEY);
        }
      }
    } catch {}
    setAvatarUrl(localVal);

    (async()=>{
      try {
        const headers={Accept:"application/json"};
        if(localVal && localEtag) headers["If-None-Match"]=localEtag;
        const res=await fetch(`${AVATAR_API_BASE}/${avatarIdentity.id}`,{method:"GET",headers});
        if(cancelled) return;
        if(res.status===304) return;
        if(res.ok) {
          const data=await res.json();
          const remoteAvatar=String(data?.avatar||"");
          if(remoteAvatar.startsWith("data:image/")) {
            const newEtag=res.headers.get("ETag")||"";
            setAvatarUrl(remoteAvatar);
            try {
              localStorage.setItem(avatarIdentity.storageKey,remoteAvatar);
              if(newEtag) localStorage.setItem(avatarIdentity.etagKey,newEtag);
            } catch {}
          }
          return;
        }
        // 云端尚未保存且本机已有离线/旧版头像 -> 自动补传备份到云端
        if(res.status===404 && localVal && avatarIdentity.canWrite) {
          const putRes=await fetch(`${AVATAR_API_BASE}/${avatarIdentity.id}`,{
            method:"PUT",
            headers:{"Content-Type":"application/json","X-Avatar-Token":avatarIdentity.token},
            body:JSON.stringify({avatar:localVal})
          });
          if(!cancelled && putRes.ok) {
            const newEtag=putRes.headers.get("ETag")||"";
            try { if(newEtag) localStorage.setItem(avatarIdentity.etagKey,newEtag); } catch {}
          }
        }
      } catch {}
    })();

    return ()=>{ cancelled=true; };
  },[avatarIdentity?.id,avatarIdentity?.canWrite,isSharedMode,model.login,model.hasCredentials,Boolean(snap)]);

  const notifyUi=(kind,message)=>setUiToast({id:Date.now()+Math.random(),kind,message});
  const triggerPickAvatar=()=>avatarInputRef.current?.click();
  const handleAvatarFile=async e=>{
    const file=e.target?.files?.[0];
    if(e.target) e.target.value="";
    if(!file) return;
    try {
      const dataUrl=await cropAvatarFile(file);
      setAvatarUrl(dataUrl);
      const key=avatarIdentity ? avatarIdentity.storageKey : USER_AVATAR_KEY;
      try { localStorage.setItem(key,dataUrl); } catch {}
      if(avatarIdentity && avatarIdentity.canWrite) {
        try {
          const res=await fetch(`${AVATAR_API_BASE}/${avatarIdentity.id}`,{
            method:"PUT",
            headers:{"Content-Type":"application/json","X-Avatar-Token":avatarIdentity.token},
            body:JSON.stringify({avatar:dataUrl})
          });
          if(res.ok) {
            const etag=res.headers.get("ETag")||"";
            try { if(etag) localStorage.setItem(avatarIdentity.etagKey,etag); } catch {}
            notifyUi("ok","头像已更新并永久同步至云端（换设备登录教务账号自动恢复）。");
          } else {
            notifyUi("warn","头像已保存到本地（云端同步暂不可用，下次上线自动同步）。");
          }
        } catch {
          notifyUi("warn","头像已保存到本地（当前离线，联网后将自动同步至云端）。");
        }
      } else {
        notifyUi("ok","个人头像已更新（登录自己教务账号后自动同步云端）。");
      }
    } catch(err) {
      notifyUi("error",err?.message||"更换头像失败。");
    }
  };
  const clearAvatar=async()=>{
    setAvatarUrl("");
    try {
      if(avatarIdentity) {
        localStorage.removeItem(avatarIdentity.storageKey);
        localStorage.removeItem(avatarIdentity.etagKey);
      } else {
        localStorage.removeItem(USER_AVATAR_KEY);
      }
    } catch {}
    if(avatarIdentity && avatarIdentity.canWrite) {
      try {
        await fetch(`${AVATAR_API_BASE}/${avatarIdentity.id}`,{
          method:"DELETE",
          headers:{"X-Avatar-Token":avatarIdentity.token}
        });
      } catch {}
      notifyUi("info","已恢复默认文字头像并同步清除云端头像。");
    } else {
      notifyUi("info","已恢复默认文字头像。");
    }
  };
  const onSyncClick=()=>{
    if(model.login && !isSharedMode) { setLoginOpen(true); return; }
    notifyUi("loading",isSharedMode?"正在从共享链接同步课表…":"正在同步最新课表…");
    api.sync();
    if(cxState.loggedIn) api.cxSyncCourses?.().then(r=>{ if(r?.ok && r.state) setCxState(r.state); }).catch(()=>{});
  };
  const triggerCheckUpdate=()=>{
    setUpdatePending(true);
    setUpdateOpen(true);
    api.checkUpdate?.();
  };
  const triggerCheckIntranet=()=>{
    notifyUi("loading","正在检测校园内网…");
    api.checkIntranet();
  };
  const isGlobalBusy=Boolean(model.loading || share.busy || model.update?.checking || model.auth?.busy || net.state==="checking" || uiToast?.kind==="loading");

  const handleExportIcs=()=>{
    if(!lessons.length) {
      notifyUi("warn","当前暂无课程可导出，请先同步或添加课程。");
      return;
    }
    const nowDateObj = new Date();
    const nowYearNum = nowDateObj.getFullYear();
    const academicStart = nowDateObj.getMonth() + 1 >= 9 ? nowYearNum : nowYearNum - 1;
    const {filename,content,eventCount}=buildIcsCalendar(lessons,calendar,{term:snap?.Term||`${academicStart}-${academicStart+1}`,noteLookup:getNote});
    if(!eventCount || !content) {
      notifyUi("warn","未解析到带日期的有效课程，请先同步完整校历。");
      return;
    }
    if(api.saveIcsFile) {
      api.saveIcsFile(filename,content);
      return;
    }
    try {
      const blob=new Blob([content],{type:"text/calendar;charset=utf-8"});
      const url=URL.createObjectURL(blob);
      const a=document.createElement("a");
      a.href=url; a.download=filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      notifyUi("ok",`已导出 ${eventCount} 节日程至 ${filename}`);
    } catch {
      notifyUi("error","导出 .ics 失败，请稍后重试。");
    }
  };

  const askClearTimetable=()=>setConfirmAction({
    title:"清空本地课表",
    message:isSharedMode
      ? "将清空本机缓存的课程表并退出当前共享订阅，是否继续？"
      : model.hasCredentials
        ? "将清空本机缓存的课程表，保留已保存的登录账号，是否继续？"
        : "将清空本机缓存的全部课程表数据，是否继续？",
    confirmText:"清空课表",
    run:()=>{
      try { localStorage.removeItem(CACHE_KEY); } catch {}
      setDetail(null); setLoginOpen(false); api.clearTimetable();
    }
  });

  const askLogout=()=>setConfirmAction({
    title:"退出登录",
    message:share.publishEnabled
      ? "退出后将清除本机加密凭据与课表缓存，并停止公网课表共享、删除远端数据，是否确认？"
      : isSharedMode
        ? "将退出当前共享订阅并清除本地缓存，是否确认？"
        : "退出后将清除本机加密账号密码、登录状态及课表缓存，是否确认？",
    confirmText:"退出登录",
    run:()=>{
      try { localStorage.removeItem(CACHE_KEY); } catch {}
      setDetail(null); setLoginOpen(false); setUiToast(null);
      setModel(m=>({...m,hydrated:true,schoolAuthenticated:false,snapshot:null,student:null,account:"",hasCredentials:false,login:true}));
      api.logout();
    }
  });

  const stepWeek=delta=>{
    const base=activeViewWeek||week||1;
    const target=Math.min(30,Math.max(1,base+delta));
    setView(target===week ? "current" : String(target));
  };
  const stepDay=delta=>{
    const nextDay=selectedDay+delta;
    if(nextDay>=0 && nextDay<=6) {
      setSelectedDay(nextDay);
    } else if(nextDay<0) {
      const base=activeViewWeek||week||1;
      if(base>1) {
        const target=base-1;
        setView(target===week ? "current" : String(target));
        setSelectedDay(6);
      }
    } else {
      const base=activeViewWeek||week||1;
      if(base<30) {
        const target=base+1;
        setView(target===week ? "current" : String(target));
        setSelectedDay(0);
      }
    }
  };
  const goToday=()=>{
    setView("current");
    setSelectedDay(now.day);
  };

  // 手机端左右滑动切换：周视图切上下周，日视图切前后天
  const swipeRef=useRef({active:false,lock:null,x0:0,y0:0,t0:0,dx:0});
  const [swipeDx,setSwipeDx]=useState(0);
  const [swipeAnim,setSwipeAnim]=useState("");
  const swipeAnimTimerRef=useRef(0);
  const canMobileSwipe=isMobile && (mobileTab==="day" || mobileTab==="week") && view!=="all";

  const triggerSwipeAnim=dir=>{
    if(layout.reduceMotion) return;
    if(swipeAnimTimerRef.current) clearTimeout(swipeAnimTimerRef.current);
    setSwipeAnim("");
    requestAnimationFrame(()=>{
      setSwipeAnim(dir>0 ? "swipe-in-next" : "swipe-in-prev");
      swipeAnimTimerRef.current=setTimeout(()=>setSwipeAnim(""),240);
    });
  };
  const onCanvasTouchStart=e=>{
    if(!canMobileSwipe || e.touches.length!==1 || document.querySelector("dialog[open]")) return;
    const t=e.touches[0];
    swipeRef.current={active:true,lock:null,x0:t.clientX,y0:t.clientY,t0:Date.now(),dx:0};
  };
  const onCanvasTouchMove=e=>{
    const s=swipeRef.current;
    if(!s.active || e.touches.length!==1) return;
    const t=e.touches[0];
    const dx=t.clientX-s.x0;
    const dy=t.clientY-s.y0;
    if(!s.lock) {
      if(Math.abs(dx)<10 && Math.abs(dy)<10) return;
      if(Math.abs(dx)>Math.abs(dy)*1.2) {
        s.lock="h";
      } else {
        s.lock="v";
        s.active=false;
        return;
      }
    }
    if(s.lock==="h") {
      s.dx=dx;
      if(!layout.reduceMotion) {
        const damped=Math.max(-46,Math.min(46,dx*0.32));
        setSwipeDx(damped);
      }
    }
  };
  const onCanvasTouchEnd=()=>{
    const s=swipeRef.current;
    swipeRef.current={active:false,lock:null,x0:0,y0:0,t0:0,dx:0};
    setSwipeDx(0);
    if(!s.active || s.lock!=="h") return;
    const dt=Date.now()-s.t0;
    const absX=Math.abs(s.dx);
    if(absX>=48 || (absX>=28 && dt<260)) {
      const delta=s.dx<0 ? 1 : -1;
      if(mobileTab==="week") stepWeek(delta);
      else stepDay(delta);
      triggerSwipeAnim(delta);
    }
  };
  const onCanvasTouchCancel=()=>{
    swipeRef.current={active:false,lock:null,x0:0,y0:0,t0:0,dx:0};
    setSwipeDx(0);
  };

  // 桌面快捷键：Esc 关闭 Inspector，左右键按视图切天/切周，T 回本周今天
  useEffect(()=>{
    const onKey=e=>{
      const tag=(e.target?.tagName||"").toLowerCase();
      if(tag==="input" || tag==="textarea" || tag==="select" || document.querySelector("dialog[open]")) return;
      if(e.key==="Escape" && detail) { setDetail(null); return; }
      if(e.key==="ArrowLeft" && view!=="all") { e.preventDefault(); if(desktopMode==="day") stepDay(-1); else stepWeek(-1); }
      if(e.key==="ArrowRight" && view!=="all") { e.preventDefault(); if(desktopMode==="day") stepDay(1); else stepWeek(1); }
      if((e.key==="t" || e.key==="T") && !e.ctrlKey && !e.metaKey && !e.altKey) { goToday(); }
    };
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[detail,view,desktopMode,activeViewWeek,week,selectedDay,now.day]);

  const activeSegment=view==="all" ? "all" : desktopMode;
  const setSegment=seg=>{
    if(seg==="all") { setView("all"); }
    else {
      if(view==="all") setView("current");
      setDesktopMode(seg);
    }
  };

  // 仅异常/需关注状态才显示提醒条，正常状态 0 噪音
  const alertBanner=useMemo(()=>{
    if(cred.state==="invalid") return {kind:"err",text:"教务账号或密码已失效",actionLabel:"重新登录",onAction:()=>setLoginOpen(true)};
    if(cred.state==="captcha") return {kind:"warn",text:"教务登录需要输入验证码",actionLabel:"去验证",onAction:()=>setLoginOpen(true)};
    if(net.state==="offline" && snap && !isSharedMode) return {kind:"warn",text:"当前未连接校园内网，正展示本地离线缓存",actionLabel:"重试检测",onAction:triggerCheckIntranet};
    if(model.update?.showBadge) return {kind:"info",text:`发现新版本 v${model.update.latestVersion}`,actionLabel:"查看更新",onAction:()=>setUpdateOpen(true)};
    return null;
  },[cred.state,net.state,snap,isSharedMode,model.update?.showBadge,model.update?.latestVersion]);

  const netDotClass=isSharedMode ? "shared" : (net.state==="ok" ? "ok" : net.state==="offline" ? "off" : "busy");
  const netShortText=isSharedMode ? "共享订阅"
    : net.state==="ok" ? (net.latencyMs>1 ? `内网 ${net.latencyMs}ms` : "内网正常")
    : net.state==="offline" ? "离线缓存" : "检测中…";

  const focusLesson=liveLesson || nextInfo?.lesson || null;

  const openDetailLesson=l=>{ setAiOpen(false); setDetail(l); };
  const toggleAiDesktop=()=>{
    setAiOpen(prev=>{
      const next=!prev;
      if(next) setDetail(null);
      return next;
    });
  };
  const saveNoteByCourseName=(courseName,note)=>{
    const kw=String(courseName||"").trim().toLowerCase();
    if(!kw) return false;
    const match=lessons.find(l=>String(l.Name||"").trim().toLowerCase()===kw)
      || lessons.find(l=>String(l.Name||"").trim().toLowerCase().includes(kw));
    if(!match) return false;
    saveNoteForLesson(match,note);
    return true;
  };
  const aiContextPayload=useMemo(()=>{
    const rawList=readLocalJson(COMPARE_FRIENDS_KEY,null);
    const legacyOne=readLocalJson(COMPARE_FRIEND_KEY,null);
    const friendArr=Array.isArray(rawList) && rawList.length
      ? rawList
      : (legacyOne && Array.isArray(legacyOne.lessons) ? [legacyOne] : []);
    const sanitizeFriend=f=>({
      name:String(f.nickname || f.name || "TA").trim(),
      rawName:String(f.name || "").trim(),
      nickname:String(f.nickname || "").trim(),
      lessons:(f.lessons || []).slice(0,220).map(l=>({
        Name:l.Name||"",
        Day:l.Day||"",
        Period:l.Period||"",
        Room:l.Room||"",
        Weeks:l.Weeks||""
      }))
    });
    const compareFriends=friendArr.filter(f=>f && Array.isArray(f.lessons) && f.lessons.length).slice(0,8).map(sanitizeFriend);
    const compareFriend=compareFriends[0] || null;
    return {
      now:{date:now.date,time:now.time,day:now.day,week},
      term:snap?.Term || "",
      student:{className:student?.ClassName || ""},
      monday:calendar.Monday || null,
      bells:calendar.Bells || {},
      compareFriend,
      compareFriends,
      chaoxing:{
        loggedIn:Boolean(cxState.loggedIn),
        courses:(cxState.courses || []).slice(0,60).map(c=>({
          name:c.name || "",
          teacher:c.teacher || "",
          courseId:c.courseId || "",
          classId:c.classId || "",
          cpi:c.cpi || ""
        }))
      },
      lessons:lessons.slice(0,220).map(l=>({
        Name:displayNameFor(l),
        Day:l.Day||"",
        Period:l.Period||"",
        Room:l.Room||"",
        Floor:roomInfoFor(l).badge || l.Floor || "",
        Weeks:l.Weeks||"",
        Teacher:l.Teacher||"",
        Starts:lessonStartTime(l,calendar) || l.Starts || "",
        Ends:lessonEndTime(l,calendar) || l.Ends || "",
        Note:getNote(l),
        IsExam:Boolean(l.IsExam)
      }))
    };
  },[now.date,now.time,now.day,week,snap?.Term,student?.ClassName,calendar.Monday,calendar.Bells,lessons,courseNotes,courseOverrides,roomFloors,compareOpen,cxState.loggedIn,cxState.courses]);

  const weekTitleText=view==="all"
    ? "全部周次"
    : (activeViewWeek>0 ? `第 ${activeViewWeek} 周` : "本周");

  // 首次导入/同步课表加载幕帘：平滑淡入 -> 导入中常驻 -> 导入成功后交叉淡入就绪态 -> 丝绸缓拉揭幕
  useEffect(()=>{
    if(!schoolAuthenticated) return;
    const clearTimers=()=>{
      for(const id of curtainTimersRef.current) clearTimeout(id);
      curtainTimersRef.current=[];
    };
    const count=lessons.length;
    const isImportingEmpty=count===0 && (
      Boolean(model.share?.busy)
      || (Boolean(model.loading) && Boolean(model.hasCredentials) && !model.login && !loginOpen)
    );

    if(prevLessonCountRef.current===null) {
      prevLessonCountRef.current=count;
      if(isImportingEmpty) {
        setImportCurtain({phase:"loading",weekText:"正在导入课表",sub:"正在拉取并整理你的课程表…"});
      }
      return;
    }

    const prev=prevLessonCountRef.current;
    prevLessonCountRef.current=count;

    // 1. 仍在空课表且正在导入 -> 平滑呈现加载幕帘，导入未完成绝不提前消失
    if(isImportingEmpty) {
      clearTimers();
      setImportCurtain(cur=>cur?.phase==="loading" ? cur : {phase:"loading",weekText:"正在导入课表",sub:"正在拉取并整理你的课程表…"});
      return;
    }

    // 2. 从 0 变为 >0 -> 真正导入成功！平滑切换为就绪态，短暂停顿后丝滑揭幕
    if(prev===0 && count>0) {
      clearTimers();
      const uniqueCourses=new Set(lessons.map(l=>String(l?.Name||"").trim()).filter(Boolean)).size || count;
      const wText=week>0 ? `第 ${week} 周` : "课表已就绪";
      const subText=[student?.ClassName||snap?.Term||"广职课表",`共 ${uniqueCourses} 门课程`].filter(Boolean).join(" · ");
      setImportCurtain({phase:"show",weekText:wText,sub:subText});
      const tLift=setTimeout(()=>setImportCurtain(c=>c?{...c,phase:"lift"}:null),560);
      const tDone=setTimeout(()=>setImportCurtain(null),1520);
      curtainTimersRef.current=[tLift,tDone];
      return;
    }

    // 3. 导入失败/取消 -> 平滑淡出后再卸载，不突兀闪断
    if(count===0 && !isImportingEmpty) {
      clearTimers();
      setImportCurtain(cur=>{
        if(!cur || cur.phase!=="loading") return cur;
        const tOut=setTimeout(()=>setImportCurtain(null),340);
        curtainTimersRef.current=[tOut];
        return {...cur,phase:"fadeout"};
      });
    }
  },[schoolAuthenticated,lessons.length,model.loading,model.share?.busy,model.hasCredentials,model.login,loginOpen,week,student?.ClassName,snap?.Term]);

  useEffect(()=>{
    if(!schoolAuthenticated) return;
    let alive=true;
    api.cxGetState?.().then(res=>{
      if(alive && res?.ok && res.state) setCxState(res.state);
    }).catch(()=>{});
    return ()=>{alive=false;};
  },[schoolAuthenticated]);

  useEffect(()=>{
    if(schoolAuthenticated) return;
    setDetail(null); setLoginOpen(false); setImportCurtain(null); setAiOpen(false); setSharedAiPayload(null);
    setCompareOpen(false); setCxOpen(false); setAboutOpen(false); setNotifyOpen(false);
    setThemeOpen(false); setStatsOpen(false); setPosterOpen(false); setAddCustomOpen(false);
    setMapState(null); setConfirmAction(null); setMoreOpen(false);
    setCxState({loggedIn:false,accountKey:"local",phone:"",uid:"",courses:[],updatedAt:0});
  },[schoolAuthenticated]);

  useEffect(()=>{
    const disposeDroplets=initLiquidDroplets();
    return ()=>{
      disposeDroplets();
      for(const id of curtainTimersRef.current) clearTimeout(id);
    };
  },[]);

  const accessView=resolveAccessView(model,model.hydrated);
  if(accessView==="boot") return <>
    <main className="app-boot-gate" aria-busy="true"/>
    {closePromptOpen&&<ClosePromptDialog onResolve={p=>api.resolveClose?.(p)} close={()=>setClosePromptOpen(false)}/>}
  </>;
  if(accessView==="login") return <>
    <LoginDialog required model={model} api={api} openLegal={()=>setLegalOpen(true)}/>
    {legalOpen&&<LegalDialog close={()=>setLegalOpen(false)}/>}
    {closePromptOpen&&<ClosePromptDialog onResolve={p=>api.resolveClose?.(p)} close={()=>setClosePromptOpen(false)}/>}
  </>;

  return <div className={"app-shell"+(isMobile?" is-mobile":"")+(isMini?" is-mini":"")+(sidebarOpen?"":" sidebar-collapsed")+(importCurtain?" is-curtain-"+importCurtain.phase:"")}>
    <ImportCurtain
      curtain={importCurtain}
      onDismiss={()=>{
        for(const id of curtainTimersRef.current) clearTimeout(id);
        setImportCurtain(c=>c?{...c,phase:"lift"}:null);
        curtainTimersRef.current=[setTimeout(()=>setImportCurtain(null),920)];
      }}
    />
    {wallpaper.image && wpMedia.url && (
      <div className="app-wallpaper" aria-hidden="true">
        {wpMedia.isVideo ? (
          <video className="app-wp-img app-wp-video" src={wpMedia.url} autoPlay loop muted playsInline style={{filter:wallpaper.blur>0?`blur(${wallpaper.blur}px)`:undefined}}/>
        ) : (
          <div className="app-wp-img" style={{backgroundImage:`url(${wpMedia.url})`,filter:wallpaper.blur>0?`blur(${wallpaper.blur}px)`:undefined}}/>
        )}
        <div className="app-wp-dim" style={{opacity:Math.max(0,Math.min(0.85,(wallpaper.dim??20)/100))}}/>
      </div>
    )}
    <DynamicBg mode={wallpaper.bgMotion}/>
    <ThemeDecor palette={palette}/>
    <input ref={avatarInputRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleAvatarFile}/>
    {activeToast && <div className={"toast-bar "+activeToast.kind} role="alert">
      {activeToast.kind==="loading" ? <Spinner size={14}/> : <Icon name={activeToast.kind==="error"?"alert":"check"} size={14}/>}
      <span>{activeToast.message}</span>
      <button type="button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={13}/></button>
    </div>}

    {/* ==================== 桌面端左侧边栏（macOS Calendar / 飞书风格） ==================== */}
    {!isMobile && (
      <DesktopSidebar
        palette={palette} activePalette={activePalette} student={student} snap={snap}
        calendar={calendar} activeViewWeek={activeViewWeek} week={week} now={now} selectedDay={selectedDay}
        onPickDate={(w,dow)=>{ setView(w===week?"current":String(w)); setSelectedDay(dow); }}
        focusLesson={focusLesson} liveLesson={liveLesson} activeBreak={activeBreak} nextInfo={nextInfo}
        onOpenDetail={setDetail} onOpenMap={room=>setMapState({room})}
        aiOpen={aiOpen} onToggleAi={toggleAiDesktop} share={share} isSharedMode={isSharedMode}
        notifyEnabled={model.notify?.enabled!==false} onOpenNotify={()=>setNotifyOpen(true)}
        onOpenTerm={isSharedMode || !termConfig ? null : ()=>setTermOpen(true)} termName={termName}
        onOpenAddCustom={()=>setAddCustomOpen(true)} onOpenCompare={()=>setCompareOpen(true)}
        cxLoggedIn={cxState.loggedIn} onOpenCx={()=>setCxOpen(true)}
        hasLessons={lessons.length>0} onOpenStats={()=>setStatsOpen(true)} onOpenPoster={()=>setPosterOpen(true)}
        onExportIcs={handleExportIcs} onOpenTheme={()=>setThemeOpen(true)}
        avatarIdentity={avatarIdentity} avatarUrl={avatarUrl} userInitial={userInitial}
        onPickAvatar={triggerPickAvatar} displayUser={displayUser}
        netDotClass={netDotClass} netShortText={netShortText}
        onOpenAccount={()=>setLoginOpen(true)}
      />
    )}

    {/* ==================== 主工作区（桌面端右侧满屏 / 移动端主视口） ==================== */}
    <div className="workspace">
      {!isMobile ? (
        <header className="toolbar">
          <div className="tb-left">
            <button type="button" className="tb-icon-btn" title={sidebarOpen?"收起侧边栏":"展开侧边栏"} onClick={()=>setSidebarOpen(v=>!v)}>
              <Icon name="sidebar" size={16}/>
            </button>
            <div className="tb-title-group">
              <div className="tb-week-picker">
                <select aria-label="选择教学周" value={view} onChange={e=>setView(e.target.value)}>
                  <option value="current">{week>0?`第 ${week} 周（本周）`:"本周"}</option>
                  <option value="all">全部周次</option>
                  {Array.from({length:30},(_,i)=><option key={i} value={i+1}>第 {i+1} 周</option>)}
                </select>
                <h1>{weekTitleText}</h1>
                <Icon name="chevron" size={14}/>
              </div>
              {view!=="all" && monthHeading && <span className="tb-sub">{monthHeading}</span>}
            </div>
          </div>

          <div className="tb-center">
            <div className="seg-control" role="tablist" aria-label="视图切换">
              <button type="button" role="tab" aria-selected={activeSegment==="day"} className={activeSegment==="day"?"active":""} onClick={()=>setSegment("day")}>按日</button>
              <button type="button" role="tab" aria-selected={activeSegment==="week"} className={activeSegment==="week"?"active":""} onClick={()=>setSegment("week")}>周表</button>
              <button type="button" role="tab" aria-selected={activeSegment==="all"} className={activeSegment==="all"?"active":""} onClick={()=>setSegment("all")}>全部周</button>
            </div>
          </div>

          <div className="tb-right">
            {view!=="all" && <div className="step-group">
              <button type="button" aria-label={desktopMode==="day"?"前一天":"上一周"} onClick={()=>desktopMode==="day"?stepDay(-1):stepWeek(-1)}><Icon name="left" size={14}/></button>
              <button type="button" className="step-today" onClick={goToday}>{desktopMode==="day"?"今天":"本周"}</button>
              <button type="button" aria-label={desktopMode==="day"?"后一天":"下一周"} onClick={()=>desktopMode==="day"?stepDay(1):stepWeek(1)}><Icon name="right" size={14}/></button>
            </div>}
            <button type="button" className={"tb-icon-btn"+(aiOpen?" ai-active":"")} title="AI 课表助手" onClick={toggleAiDesktop}>
              <Icon name="sparkle" size={16}/>
            </button>
            <button type="button" className="tb-icon-btn" title="添加课程 / 考试" onClick={()=>setAddCustomOpen(true)}>
              <Icon name="plus" size={16}/>
            </button>
            <button type="button" id="sync" className="tb-icon-btn" title={model.loading?"同步中…":(model.login&&!isSharedMode)?"登录":"立即同步"} disabled={model.loading} onClick={onSyncClick}>
              {model.loading ? <Spinner size={15}/> : <Icon name="sync" size={15}/>}
            </button>
            <div className="more-wrap" ref={moreRef}>
              <button type="button" id="more-tools-btn" className={"tb-icon-btn"+(moreOpen?" active":"")} aria-haspopup="menu" aria-expanded={moreOpen} title="更多" onClick={()=>setMoreOpen(v=>!v)}>
                <Icon name="more" size={16}/>
              </button>
              {moreOpen && <div className="more-menu" role="menu">
                <button type="button" role="menuitem" onClick={()=>{setMoreOpen(false);triggerCheckIntranet();}}>
                  <Icon name="wifi" size={15}/><span>检测校园内网</span>
                </button>
                <button type="button" role="menuitem" disabled={Boolean(model.update?.checking)} onClick={()=>{setMoreOpen(false);triggerCheckUpdate();}}>
                  {model.update?.checking?<Spinner size={14}/>:<Icon name="download" size={15}/>}
                  <span>{model.update?.checking?"正在检查更新…":"检查软件更新"}</span>
                </button>
                <button type="button" role="menuitem" onClick={()=>{setMoreOpen(false);setAboutOpen(true);}}>
                  <Icon name="shield" size={15}/><span>关于与开源协议</span>
                </button>
                <button type="button" role="menuitem" onClick={()=>{setMoreOpen(false);setLegalOpen(true);}}>
                  <Icon name="note" size={15}/><span>隐私与免责声明</span>
                </button>
                {lessons.length>0 && <div className="more-sep"/>}
                {lessons.length>0 && <button type="button" role="menuitem" className="danger" onClick={()=>{setMoreOpen(false);askClearTimetable();}}>
                  <Icon name="trash" size={15}/><span>清空本地课表</span>
                </button>}
                {(model.hasCredentials || isSharedMode) && <button type="button" role="menuitem" className="danger" onClick={()=>{setMoreOpen(false);askLogout();}}>
                  <Icon name="logout" size={15}/><span>退出登录</span>
                </button>}
              </div>}
            </div>
          </div>
          {isGlobalBusy && <div className="top-progress" aria-hidden="true"/>}
        </header>
      ) : (
        <header className="m-topbar">
          <div className="m-tb-left">
            {mobileTab==="me" ? (
              <h1>设置与账号</h1>
            ) : mobileTab==="ai" ? (
              <h1>AI 课表助手</h1>
            ) : (
              <div className="tb-week-picker mobile">
                <select aria-label="选择教学周" value={view} onChange={e=>setView(e.target.value)}>
                  <option value="current">{week>0?`第 ${week} 周（本周）`:"本周"}</option>
                  <option value="all">全部周次</option>
                  {Array.from({length:30},(_,i)=><option key={i} value={i+1}>第 {i+1} 周</option>)}
                </select>
                <h1>{weekTitleText}</h1>
                <Icon name="chevron" size={14}/>
              </div>
            )}
          </div>
          <div className="m-tb-right">
            {mobileTab!=="me" && mobileTab!=="ai" && view!=="current" && (
              <button type="button" className="m-today-btn" onClick={goToday}>今天</button>
            )}
            <button type="button" className="tb-icon-btn" aria-label="添加课程" onClick={()=>setAddCustomOpen(true)}><Icon name="plus" size={18}/></button>
            <button type="button" id="sync" className="tb-icon-btn" aria-label="同步课表" disabled={model.loading} onClick={onSyncClick}>
              {model.loading ? <Spinner size={16}/> : <Icon name="sync" size={17}/>}
            </button>
          </div>
          {isGlobalBusy && <div className="top-progress" aria-hidden="true"/>}
        </header>
      )}

      {!isMobile && layout.preset==="topbar" && (
        <div className="topbar-nav" aria-label="快捷导航">
          <div className="tbn-group">
            <button type="button" className={"tbn-pill"+(aiOpen?" active":"")} onClick={toggleAiDesktop}><Icon name="sparkle" size={13}/><span>AI 助手</span></button>
            <button type="button" className="tbn-pill" onClick={()=>setMapState({room:""})}><Icon name="map" size={13}/><span>地图</span></button>
            <button type="button" className="tbn-pill" onClick={()=>setNotifyOpen(true)}><Icon name="bell" size={13}/><span>提醒</span></button>
            <button type="button" className="tbn-pill" onClick={()=>setThemeOpen(true)}><Icon name="palette" size={13}/><span>{activePalette.name}</span></button>
          </div>
          <div className="tbn-group">
            {focusLesson && (
              <button type="button" className="tbn-focus" onClick={()=>setDetail(focusLesson)}>
                <i/>
                <span>{liveLesson?"上课中":"下节"}</span>
                <strong>{focusLesson.Name}</strong>
                {!liveLesson && nextInfo && <em>{formatCountdown(nextInfo.minutesUntil)}</em>}
              </button>
            )}
            <button type="button" className="tbn-pill" onClick={()=>setLoginOpen(true)}>
              <Icon name="user" size={13}/><span>{displayUser}</span>
            </button>
          </div>
        </div>
      )}

      {isMobile && layout.preset==="topbar" && (
        <div className="topbar-nav m-topbar-nav" aria-label="顶部导航">
          <button type="button" className={"tbn-pill"+(mobileTab==="day"?" active":"")} onClick={()=>{if(view==="all")setView("current");setMobileTab("day");}}><Icon name="calendar" size={13}/><span>按日</span></button>
          <button type="button" className={"tbn-pill"+(mobileTab==="week"?" active":"")} onClick={()=>{if(view==="all")setView("current");setMobileTab("week");}}><Icon name="grid" size={13}/><span>周表</span></button>
          <button type="button" className={"tbn-pill"+(mobileTab==="ai"?" active":"")} onClick={()=>setMobileTab("ai")}><Icon name="sparkle" size={13}/><span>AI</span></button>
          <button type="button" className="tbn-pill" onClick={()=>setMapState({room:""})}><Icon name="map" size={13}/><span>地图</span></button>
          <button type="button" className={"tbn-pill"+(mobileTab==="me"?" active":"")} onClick={()=>setMobileTab("me")}><Icon name="user" size={13}/><span>我的</span></button>
        </div>
      )}

      {alertBanner && (!isMobile || (mobileTab!=="me" && mobileTab!=="ai")) && <div className={"alert-strip "+alertBanner.kind}>
        <span>{alertBanner.text}</span>
        <button type="button" onClick={alertBanner.onAction}>{alertBanner.actionLabel}</button>
      </div>}

      {hiddenCountThisWeek>0 && (!isMobile || (mobileTab!=="me" && mobileTab!=="ai")) && (
        <div className="alert-strip info">
          <span>本周已隐藏 {hiddenCountThisWeek} 门停课课程</span>
          <button type="button" onClick={()=>restoreHiddenForWeek(activeViewWeek)}>全部恢复</button>
        </div>
      )}

      {/* 移动端仅在查看非今日或非按日视图时显示极简一行焦点条，避免与今日列表重复 */}
      {isMobile && layout.preset!=="focus" && mobileTab!=="me" && mobileTab!=="ai" && focusLesson && !(mobileTab==="day" && isCurrentWeekView && selectedDay===now.day) && <button type="button" className={"m-focus-line"+(liveLesson?" live":"")} onClick={()=>openDetailLesson(focusLesson)}>
        <span className="mfl-badge">{liveLesson?"上课中":"下节课"}</span>
        <strong className="mfl-title">{focusLesson.Name}</strong>
        <span className="mfl-meta">{focusLesson.Room||""}{!liveLesson && nextInfo ? ` · ${formatCountdown(nextInfo.minutesUntil)}` : ""}</span>
      </button>}

      <div className="stage">
        <div
          className={"canvas-pane"+(swipeAnim?" "+swipeAnim:"")}
          style={swipeDx ? {transform:`translate3d(${swipeDx}px,0,0)`,transition:"none"} : undefined}
          onTouchStart={onCanvasTouchStart}
          onTouchMove={onCanvasTouchMove}
          onTouchEnd={onCanvasTouchEnd}
          onTouchCancel={onCanvasTouchCancel}
        >
          {isMobile && mobileTab==="ai" ? (
            <AiAssistantPanel
              inline={true}
              api={api}
              cxState={cxState}
              accountScope={avatarIdentity?.id || "local"}
              contextPayload={aiContextPayload}
              schoolChanges={snap?.SchoolChanges}
              schoolChangesSupported={model.supportsSchoolChanges===true}
              sharedTimetable={isSharedMode}
              sharedPayload={sharedAiPayload}
              onConsumeShared={()=>setSharedAiPayload(null)}
              onNavigate={room=>setMapState({room})}
              onOpenCompare={()=>setCompareOpen(true)}
              onOpenCx={()=>setCxOpen(true)}
              onAddCustom={addCustomLesson}
              onSaveNote={saveNoteByCourseName}
              onOpenUrl={url=>api.openUpdateUrl?.(url)}
              onNotify={notifyUi}
            />
          ) : isMobile && mobileTab==="me" ? (
            <MobileMeView
              avatarUrl={avatarUrl} userInitial={userInitial} isSharedMode={isSharedMode}
              displayUser={displayUser} student={student} snap={snap} netShortText={netShortText}
              avatarIdentity={avatarIdentity} share={share} notifyEnabled={model.notify?.enabled!==false}
              themeSummary={themeSummary} hasLessons={lessons.length>0} hasCredentials={model.hasCredentials}
              updated={model.updated} onPickAvatar={triggerPickAvatar} onClearAvatar={clearAvatar}
              onOpenAccount={()=>setLoginOpen(true)}
              onOpenNotify={()=>setNotifyOpen(true)} onOpenTheme={()=>setThemeOpen(true)}
              onOpenCompare={()=>setCompareOpen(true)} cxLoggedIn={cxState.loggedIn} onOpenCx={()=>setCxOpen(true)} onOpenStats={()=>setStatsOpen(true)}
              onOpenPoster={()=>setPosterOpen(true)} onCheckIntranet={triggerCheckIntranet}
              onExportIcs={handleExportIcs} onCheckUpdate={triggerCheckUpdate}
              onOpenTerm={isSharedMode || !termConfig ? null : ()=>setTermOpen(true)} termSummary={termName || "未设置"}
              onOpenAbout={()=>setAboutOpen(true)} onClearTimetable={askClearTimetable} onLogout={askLogout}
            />
          ) : !filtered.length ? (
            <div className="empty">
              <span className="app-mark lg">广</span>
              <h2>{waitingForWeek?"待校准校历":snap?"本周无课":net.state==="offline"?"未连接校园网":"广职课表"}</h2>
              {!snap && <div className="empty-actions">
                <button type="button" className="btn-primary" onClick={()=>setLoginOpen(true)}>登录教务</button>
                {!isSharedMode && termConfig && <button type="button" className="btn-ghost" onClick={()=>setTermOpen(true)}>切换学期</button>}
              </div>}
              {snap && !isSharedMode && termConfig && <div className="empty-actions">
                <button type="button" className="btn-ghost" onClick={()=>setTermOpen(true)}>切换学期</button>
              </div>}
            </div>
          ) : (view==="all" || (isMobile && mobileTab==="all")) ? (
            <AllWeeksView lessons={lessons} calendar={calendar} currentWeek={week} now={now} nextInfo={nextInfo} colorFor={colorFor} onOpen={setDetail} roomInfoFor={roomInfoFor}/>
          ) : (isMobile && layout.preset==="split" && (mobileTab==="day" || mobileTab==="week")) ? (
            <div className="m-split-wrap">
              <div className="m-split-top">
                <MobileWeekGrid
                  filtered={filtered} columns={columns} rows={rows} breaks={breaks}
                  now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
                  calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
                  colorFor={colorFor} displayNameFor={displayNameFor} cardBgFor={cardBgFor}
                  onOpen={openDetailLesson}
                  onJumpDay={d=>setSelectedDay(d)}
                  roomInfoFor={roomInfoFor}
                  visibleDayIndices={visibleDayIndices}
                  layout={{...layout,preset:"compact"}}
                />
              </div>
              <div className="m-split-bottom">
                <div className="sap-head">
                  <strong>{days[selectedDay]}日程</strong>
                  <span>{dates[selectedDay]?.short || ""}</span>
                </div>
                <div className="sap-body">
                  <DayAgenda
                    filtered={filtered} dayIndex={selectedDay} onSelectDay={setSelectedDay}
                    now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
                    breaks={breaks} calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
                    colorFor={colorFor} displayNameFor={displayNameFor} cardBgFor={cardBgFor}
                    onOpen={openDetailLesson} getNote={getNote} roomInfoFor={roomInfoFor}
                    selectedLesson={detail} showStrip={false} hideBreaks={layout.hideBreaks}
                  />
                </div>
              </div>
            </div>
          ) : (!isMobile && desktopMode==="day") || (isMobile && mobileTab==="day") ? (
            <DayAgenda
              filtered={filtered} dayIndex={selectedDay} onSelectDay={setSelectedDay}
              now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
              breaks={breaks} calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
              colorFor={colorFor} displayNameFor={displayNameFor} cardBgFor={cardBgFor}
              onOpen={setDetail} getNote={getNote} roomInfoFor={roomInfoFor}
              selectedLesson={detail} showStrip={true} hideBreaks={layout.hideBreaks}
            />
          ) : isMobile ? (
            <MobileWeekGrid
              filtered={filtered} columns={columns} rows={rows} breaks={breaks}
              now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
              calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
              colorFor={colorFor} displayNameFor={displayNameFor} cardBgFor={cardBgFor}
              onOpen={setDetail}
              onJumpDay={d=>{setSelectedDay(d);setMobileTab("day");}}
              roomInfoFor={roomInfoFor}
              visibleDayIndices={visibleDayIndices}
              layout={layout}
            />
          ) : (
            <div className="week-scroll">
              <div
                className="matrix"
                style={{
                  gridTemplateColumns:`${desktopPeriodCol} repeat(${visibleDayIndices.length}, minmax(92px, 1fr))`,
                  gridTemplateRows:desktopGridRows
                }}
              >
                <div className="corner">{model.updated ? <span title={"同步于 "+model.updated}>节次</span> : "节次"}</div>
                {visibleDayIndices.map((d,colIdx)=>{
                  const isToday=d===now.day && isCurrentWeekView;
                  const dayNum=dates[d] ? dates[d].short.slice(3) : "";
                  return <button
                    type="button"
                    className={"day-head"+(isToday?" today":"")}
                    style={{gridColumn:colIdx+2}}
                    key={d}
                    title={layout.preset==="split"?"点击在右侧双栏查看当日日程":"点击查看当日详情"}
                    onClick={()=>{setSelectedDay(d);if(layout.preset!=="split")setDesktopMode("day");}}
                  >
                    <span className="dh-wk">{days[d]}</span>
                    <span className="dh-num">{dayNum || (d+1)}</span>
                  </button>;
                })}

                {rows.map(sec=><React.Fragment key={sec.start}>
                  <div className="period-cell" style={{gridRow:sec.gridRow+" / span "+sec.span,gridColumn:1}}>
                    <b>{sec.start===sec.end?sec.start+"节":sec.start+"–"+sec.end+"节"}</b>
                    {sec.startTime&&<small>{sec.startTime}</small>}
                    {sec.endTime&&<small className="p-end">{sec.endTime}</small>}
                  </div>
                  {visibleDayIndices.map((d,colIdx)=>{
                    const isToday=d===now.day && isCurrentWeekView;
                    return <div aria-hidden="true" className={"grid-slot"+(isToday?" today-col":"")} style={{gridRow:sec.gridRow+" / span "+sec.span,gridColumn:colIdx+2}} key={d}/>;
                  })}
                </React.Fragment>)}

                {!layout.hideBreaks && breaks.map(brk=>{
                  const active=isCurrentWeekView && brk.start && brk.end && now.time>=brk.start && now.time<brk.end;
                  const shortLbl=brk.shortLabel || (brk.kind==="lunch" ? "中午休息" : brk.kind==="dinner" ? "下午休息" : "课间休息");
                  return <React.Fragment key={brk.kind+"-"+brk.gridRow}>
                    <div className={"period-cell break-period-cell"+(active?" active":"")} style={{gridRow:brk.gridRow,gridColumn:1}}>
                      <b>{shortLbl}</b>
                      {brk.start&&<small>{brk.start}</small>}
                      {brk.end&&<small className="p-end">{brk.end}</small>}
                    </div>
                    {visibleDayIndices.map((d,colIdx)=>{
                      const isToday=d===now.day && isCurrentWeekView;
                      const dayEvs=brk.eventsByDay?.[d] || [];
                      const freeRanges=brk.freeByDay?.[d] || [];
                      return <div key={d} className={"grid-slot break-day-cell"+(isToday?" today-col":"")+(active && isToday?" is-live":"")} style={{gridRow:brk.gridRow,gridColumn:colIdx+2}}>
                        {dayEvs.length===0 ? (
                          <span className="bdc-empty">{shortLbl}</span>
                        ) : (
                          <>
                            {dayEvs.map((ev,ei)=><button
                              key={ei}
                              type="button"
                              className={"bdc-ev p-"+colorFor(ev)}
                              onClick={()=>openDetailLesson(ev)}
                            >
                              <strong>{displayNameFor(ev)}</strong>
                              <span>{[ev.Starts?(ev.Ends?`${ev.Starts}–${ev.Ends}`:ev.Starts):"", ev.Room].filter(Boolean).join(" · ")}</span>
                            </button>)}
                            {freeRanges.length>0 && <span className="bdc-free">{shortLbl} {freeRanges.join(" · ")}</span>}
                          </>
                        )}
                      </div>;
                    })}
                  </React.Fragment>;
                })}

                {visibleDayIndices.map((d,colIdx)=>columns[d].map(g=><div
                  className="course-group"
                  key={d+"-"+g.start}
                  style={{
                    gridColumn:colIdx+2,
                    gridRow:g.gridRow+" / span "+g.rowSpan,
                    gridTemplateRows:"repeat("+g.rowSpan+",minmax(0,1fr))",
                    gridTemplateColumns:"repeat("+g.lanes+",minmax(0,1fr))"
                  }}
                >
                  {g.blocks.map((b,i)=>{
                    const tone=level(b.lesson,calendar,now,viewArg,nextInfo);
                    const isSel=detail && lessonColorKey(detail)===lessonColorKey(b.lesson);
                    return <EventBlock
                      key={i}
                      lesson={b.lesson}
                      displayName={displayNameFor(b.lesson)}
                      cardBg={cardBgFor(b.lesson)}
                      tone={tone}
                      colorIdx={colorFor(b.lesson)}
                      isSelected={isSel}
                      tall={b.relRowSpan>=3}
                      noteText={getNote(b.lesson)}
                      floorBadge={roomInfoFor(b.lesson).badge}
                      style={{gridColumn:b.lane+1,gridRow:b.relRowStart+" / span "+b.relRowSpan}}
                      onOpen={openDetailLesson}
                    />;
                  })}
                </div>))}
              </div>

              {extra.length>0 && <div className="extra">
                <h3>其他实践与安排</h3>
                <div className="extra-grid">
                  {extra.map((l,i)=><EventBlock key={i} lesson={l} displayName={displayNameFor(l)} cardBg={cardBgFor(l)} tone={level(l,calendar,now,viewArg,nextInfo)} colorIdx={colorFor(l)} isSelected={detail && lessonColorKey(detail)===lessonColorKey(l)} noteText={getNote(l)} floorBadge={roomInfoFor(l).badge} onOpen={openDetailLesson}/>)}
                </div>
              </div>}
            </div>
          )}
        </div>

        {/* 桌面端双栏览课模式：右侧常驻今日/选中日时间轴面板 */}
        {!isMobile && layout.preset==="split" && viewportW>=960 && desktopMode==="week" && view!=="all" && !aiOpen && !detail && filtered.length>0 && (
          <aside className="split-agenda-pane" aria-label="当日日程双栏">
            <div className="sap-head">
              <strong>{days[selectedDay]}日程</strong>
              <span>{dates[selectedDay]?.short || ""}</span>
            </div>
            <div className="sap-body">
              <DayAgenda
                filtered={filtered} dayIndex={selectedDay} onSelectDay={setSelectedDay}
                now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
                breaks={breaks} calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
                colorFor={colorFor} displayNameFor={displayNameFor} cardBgFor={cardBgFor}
                onOpen={openDetailLesson} getNote={getNote} roomInfoFor={roomInfoFor}
                selectedLesson={detail} showStrip={false} hideBreaks={layout.hideBreaks}
              />
            </div>
          </aside>
        )}

        {/* 桌面端右侧滑出 AI Agent 助手抽屉 */}
        {!isMobile && aiOpen && !detail && (
          <AiAssistantPanel
            inline={false}
            api={api}
            cxState={cxState}
            accountScope={avatarIdentity?.id || "local"}
            contextPayload={aiContextPayload}
            schoolChanges={snap?.SchoolChanges}
            schoolChangesSupported={model.supportsSchoolChanges===true}
            sharedTimetable={isSharedMode}
            sharedPayload={sharedAiPayload}
            onConsumeShared={()=>setSharedAiPayload(null)}
            onNavigate={room=>setMapState({room})}
            onOpenCompare={()=>setCompareOpen(true)}
            onOpenCx={()=>setCxOpen(true)}
            onAddCustom={addCustomLesson}
            onSaveNote={saveNoteByCourseName}
            onOpenUrl={url=>api.openUpdateUrl?.(url)}
            onNotify={notifyUi}
            onClose={()=>setAiOpen(false)}
          />
        )}

        {/* 桌面端右侧滑出 Inspector 详情抽屉 */}
        {!isMobile && detail && <aside className="inspector" aria-label="课程详情">
          <LessonInspectorBody
            lesson={detail}
            colorIdx={colorFor(detail)}
            calendar={calendar}
            roomInfo={roomInfoFor(detail)}
            noteText={getNote(detail)}
            noteDraft={noteDraft}
            setNoteDraft={setNoteDraft}
            saveNote={saveNoteForLesson}
            floorEditOpen={floorEditOpen}
            setFloorEditOpen={setFloorEditOpen}
            floorDraft={floorDraft}
            setFloorDraft={setFloorDraft}
            saveFloor={saveRoomFloor}
            courseOverride={courseOverrides[courseOvKey(detail)] || courseOverrides[lessonColorKey(detail)]}
            onUpdateOverride={updateCourseOverride}
            activeViewWeek={activeViewWeek}
            onNotify={notifyUi}
            onOpenMap={r=>setMapState({room:r})}
            onDelete={removeCustomLesson}
            onClose={()=>setDetail(null)}
            cxState={cxState}
            api={api}
            onOpenCxLogin={()=>setCxOpen(true)}
          />
        </aside>}
      </div>

      {/* 移动端原生毛玻璃底部 Tab Bar（顶栏极简模式自动隐藏以释放底部空间） */}
      {isMobile && layout.preset!=="topbar" && <nav className="ios-tabbar has-ai" aria-label="主导航">
        <button type="button" className={mobileTab==="day"?"active":""} onClick={()=>{if(view==="all")setView("current");setMobileTab("day");}}>
          <Icon name="calendar" size={20}/><span>按日</span>
        </button>
        <button type="button" className={mobileTab==="week"?"active":""} onClick={()=>{if(view==="all")setView("current");setMobileTab("week");}}>
          <Icon name="grid" size={20}/><span>周表</span>
        </button>
        <button type="button" id="mobile-ai-btn" className={"tab-ai-center"+(mobileTab==="ai"?" active":"")} aria-label="AI 课表助手" onClick={()=>setMobileTab("ai")}>
          <div className="tab-ai-orb"><Icon name="sparkle" size={22}/></div>
          <span>AI 助手</span>
        </button>
        <button type="button" onClick={()=>setMapState({room:""})}>
          <Icon name="map" size={20}/><span>地图</span>
        </button>
        <button type="button" className={mobileTab==="me"?"active":""} onClick={()=>setMobileTab("me")}>
          <Icon name="user" size={20}/><span>我的</span>
        </button>
      </nav>}
    </div>

    {/* 移动端课程详情：iOS 底部半屏 Sheet */}
    {isMobile && detail && <div className="sheet-backdrop" onClick={e=>{if(e.target===e.currentTarget)setDetail(null);}}>
      <div className="ios-sheet" role="dialog" aria-label="课程详情">
        <LessonInspectorBody
          lesson={detail}
          colorIdx={colorFor(detail)}
          calendar={calendar}
          roomInfo={roomInfoFor(detail)}
          noteText={getNote(detail)}
          noteDraft={noteDraft}
          setNoteDraft={setNoteDraft}
          saveNote={saveNoteForLesson}
          floorEditOpen={floorEditOpen}
          setFloorEditOpen={setFloorEditOpen}
          floorDraft={floorDraft}
          setFloorDraft={setFloorDraft}
          saveFloor={saveRoomFloor}
          courseOverride={courseOverrides[courseOvKey(detail)] || courseOverrides[lessonColorKey(detail)]}
          onUpdateOverride={updateCourseOverride}
          activeViewWeek={activeViewWeek}
          onNotify={notifyUi}
          onOpenMap={r=>{setDetail(null);setMapState({room:r});}}
          onDelete={removeCustomLesson}
          onClose={()=>setDetail(null)}
          isSheet={true}
          cxState={cxState}
          api={api}
          onOpenCxLogin={()=>setCxOpen(true)}
        />
      </div>
    </div>}

    {loginOpen&&<LoginDialog model={model} api={api} close={()=>setLoginOpen(false)} openLegal={()=>setLegalOpen(true)} onRequestLogout={askLogout} onRequestClear={askClearTimetable} avatarUrl={avatarUrl} onPickAvatar={triggerPickAvatar} onClearAvatar={clearAvatar}/>}
    {notifyOpen&&<ReminderDialog model={model} api={api} close={()=>setNotifyOpen(false)} onExportIcs={handleExportIcs} onCheckUpdate={triggerCheckUpdate}/>}
    {termOpen&&termConfig&&<TermDialog model={model} api={api} close={()=>setTermOpen(false)} onNotify={notifyUi}/>}
    {closePromptOpen&&<ClosePromptDialog onResolve={p=>api.resolveClose?.(p)} close={()=>setClosePromptOpen(false)}/>}
    {themeOpen&&<ThemeDialog themeMode={themeMode} setThemeMode={setThemeMode} palette={palette} setPalette={setPalette} layout={layout} updateLayout={updateLayout} wallpaper={wallpaper} updateWallpaper={updateWallpaper} appIcon={appIcon} onUpdateAppIcon={updateAppIcon} onPinCustomIcon={(label,dataUrl)=>api.pinCustomShortcut?.(label,dataUrl)} isAndroid={model.notify?.platform==="android"} isMobile={isMobile} onPreviewSplash={()=>{setThemeOpen(false);playWaterSplash({force:true,motion:layout});}} onNotify={notifyUi} close={()=>setThemeOpen(false)}/>}
    {compareOpen&&<CompareDialog allowShareImport={false} myLessons={lessons} currentWeek={activeViewWeek||week||1} displayNameFor={displayNameFor} onNotify={notifyUi} close={()=>setCompareOpen(false)}/>}
    {cxOpen&&<ChaoxingDialog cxState={cxState} api={api} onStateChange={setCxState} onNotify={notifyUi} close={()=>setCxOpen(false)}/>}
    {statsOpen&&<StatsDialog lessons={lessons} currentWeek={week||activeViewWeek||1} nowDay={now.day} nowDate={now.date} calendar={calendar} holidaySwaps={holidaySwaps} onAddHolidaySwap={addHolidaySwap} onRemoveHolidaySwap={removeHolidaySwap} onAddExam={()=>{setStatsOpen(false);setAddCustomOpen(true);}} displayNameFor={displayNameFor} close={()=>setStatsOpen(false)}/>}
    {posterOpen&&<PosterDialog weekTitle={weekTitleText} subtitle={[student?.ClassName||snap?.Term||"",monthHeading].filter(Boolean).join(" · ")} visibleDayIndices={visibleDayIndices} dates={dates} rows={rows} columns={columns} breaks={breaks} nowDate={now.date} colorFor={colorFor} displayNameFor={displayNameFor} cardBgFor={cardBgFor} roomInfoFor={roomInfoFor} wallpaper={wallpaper} layout={layout} palette={palette} themeMode={themeMode} cardStyle={layout.cardStyle} api={api} onNotify={notifyUi} close={()=>setPosterOpen(false)}/>}
    {updateOpen&&<UpdateDialog update={model.update} pending={updatePending} platform={model.notify?.platform||"desktop"} api={api} close={()=>{setUpdateOpen(false);setUpdatePending(false);}} onRetry={triggerCheckUpdate}/>}
    {addCustomOpen&&<AddCustomDialog defaultWeek={activeViewWeek||week||1} defaultDay={selectedDay} onAdd={addCustomLesson} close={()=>setAddCustomOpen(false)}/>}
    {mapState&&<CampusMapDialog focusRoom={mapState.room} nextInfo={nextInfo} lessons={lessons} api={api} close={()=>setMapState(null)} DialogComponent={Dialog} IconComponent={Icon}/>}
    {legalOpen&&<LegalDialog close={()=>setLegalOpen(false)}/>}
    {aboutOpen&&<AboutDialog api={api} close={()=>setAboutOpen(false)} openLegal={()=>{setAboutOpen(false);setLegalOpen(true);}} onNotify={notifyUi}/>}
    {confirmAction&&<ConfirmDialog title={confirmAction.title} message={confirmAction.message} confirmText={confirmAction.confirmText} onConfirm={confirmAction.run} close={()=>setConfirmAction(null)}/>}
  </div>;
}

createRoot(document.getElementById("root")).render(<ErrorBoundary><App/></ErrorBoundary>);

