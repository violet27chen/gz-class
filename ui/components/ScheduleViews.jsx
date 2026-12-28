import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  courseToneIndex, lessonColorKey, lessonEndTime, lessonStartTime,
  level, occurs, periods, weekDates, weekday, weekNumber
} from "../clock.mjs";
import { compressImageFile, days, fullDays, readLocalJson, sha256HexSync, shortDays } from "../utils/platform.mjs";
import { deleteVideoMedia, isIdbMediaRef, isVideoFile, saveVideoMedia, useResolvedMedia } from "../utils/mediaStore.mjs";

function CardBgVideo({src}) {
  const media=useResolvedMedia(src);
  if(!media.isVideo || !media.url) return null;
  return <video className="card-bg-video" src={media.url} autoPlay loop muted playsInline aria-hidden="true"/>;
}
import { Icon } from "./Primitives.jsx";
import { ChaoxingCourseCard } from "./ChaoxingPanel.jsx";

// macOS Calendar 风格迷你月历（显示当前查看周所在月份，支持直接点选跳转周与天，支持默认折叠）
export function MiniMonthCalendar({monday,activeWeek,currentWeek,nowDate,selectedDay,onPickDate,collapsible=false,defaultExpanded=true}) {
  const [expanded,setExpanded]=useState(defaultExpanded);
  const isOpen=!collapsible || expanded;
  const anchorIso=useMemo(()=>{
    const targetW=activeWeek || currentWeek || 1;
    const ds=weekDates(monday,targetW);
    return ds[3]?.iso || ds[0]?.iso || nowDate;
  },[monday,activeWeek,currentWeek,nowDate]);

  const {year,month,cells}=useMemo(()=>{
    const parts=String(anchorIso||nowDate||"").split("-").map(Number);
    const now=new Date();
    const y=parts[0]||now.getFullYear(), m=parts[1]||(now.getMonth()+1);
    const firstMs=Date.UTC(y,m-1,1);
    const firstDow=(new Date(firstMs).getUTCDay()+6)%7; // 0=Mon..6=Sun
    const startMs=firstMs-firstDow*86400000;
    const daysInMonth=new Date(Date.UTC(y,m,0)).getUTCDate();
    const totalCells=(firstDow+daysInMonth)>35 ? 42 : 35;
    const out=[];
    for(let i=0;i<totalCells;i++) {
      const d=new Date(startMs+i*86400000);
      const iso=d.toISOString().slice(0,10);
      const inMonth=d.getUTCMonth()===(m-1);
      const w=monday ? weekNumber(monday,iso) : null;
      const dow=(d.getUTCDay()+6)%7;
      out.push({iso,dayNum:d.getUTCDate(),inMonth,week:w,dow});
    }
    return {year:y,month:m,cells:out};
  },[anchorIso,monday]);

  return <div className={"mini-cal"+(isOpen?"":" is-collapsed")}>
    {collapsible ? (
      <button
        type="button"
        className="mini-cal-head is-toggle"
        aria-expanded={isOpen}
        onClick={()=>setExpanded(v=>!v)}
      >
        <strong>{year} 年 {month} 月</strong>
        <span className="mini-cal-head-right">
          {currentWeek>0 && <span>第 {currentWeek} 周</span>}
          <Icon name="chevron" size={12} className={"sb-fold-chev"+(isOpen?" is-open":"")} />
        </span>
      </button>
    ) : (
      <div className="mini-cal-head">
        <strong>{year} 年 {month} 月</strong>
        {currentWeek>0 && <span>第 {currentWeek} 周</span>}
      </div>
    )}
    {isOpen && <>
      <div className="mini-cal-weekdays">
        {shortDays.map(d=><span key={d}>{d}</span>)}
      </div>
      <div className="mini-cal-grid">
        {cells.map(c=>{
          const isToday=c.iso===nowDate;
          const inActiveWeek=activeWeek!==null && c.week===activeWeek;
          const isSel=inActiveWeek && c.dow===selectedDay;
          const clickable=c.week!==null && c.week>=1 && c.week<=30;
          return <button
            key={c.iso}
            type="button"
            disabled={!clickable}
            className={
              "mc-cell"
              +(c.inMonth?"":" out")
              +(inActiveWeek?" in-week":"")
              +(isSel&&!isToday?" is-sel":"")
              +(isToday?" is-today":"")
            }
            onClick={()=>clickable && onPickDate(c.week,c.dow)}
          >{c.dayNum}</button>;
        })}
      </div>
    </>}
  </div>;
}

// 课程详情面板内容（桌面端右侧 Inspector 抽屉 & 移动端底部 Bottom Sheet 共用）
export function LessonInspectorBody({
  lesson,colorIdx,calendar,roomInfo,noteText,
  noteDraft,setNoteDraft,saveNote,
  floorEditOpen,setFloorEditOpen,floorDraft,setFloorDraft,saveFloor,
  courseOverride,onUpdateOverride,activeViewWeek,onNotify,
  onOpenMap,onDelete,onClose,isSheet=false,
  cxState,api,onOpenCxLogin
}) {
  const [customOpen,setCustomOpen]=useState(false);
  const [aliasDraft,setAliasDraft]=useState("");
  const [moveOpen,setMoveOpen]=useState(false);
  const [moveDay,setMoveDay]=useState(()=>Math.max(0,weekday(lesson?.Day)));
  const [movePeriod,setMovePeriod]=useState(()=>String(lesson?.Period||"1-2节"));
  const [moveRoom,setMoveRoom]=useState(()=>String(lesson?.Room||""));
  const [todoDraft,setTodoDraft]=useState("");
  const [todos,setTodos]=useState(()=>{
    const map=readLocalJson("gz_course_todos_v1",{});
    return Array.isArray(map?.[lesson?.Name||""]) ? map[lesson.Name] : [];
  });
  const [pomoSec,setPomoSec]=useState(25*60);
  const [pomoRun,setPomoRun]=useState(false);
  const bgInputRef=useRef(null);

  useEffect(()=>{
    const map=readLocalJson("gz_course_todos_v1",{});
    setTodos(Array.isArray(map?.[lesson?.Name||""]) ? map[lesson.Name] : []);
    setMoveOpen(false);
    setMoveDay(Math.max(0,weekday(lesson?.Day)));
    setMovePeriod(String(lesson?.Period||"1-2节"));
    setMoveRoom(String(lesson?.Room||""));
  },[lesson?.Name,lesson?.Day,lesson?.Period,lesson?.Room]);

  useEffect(()=>{
    if(!pomoRun) return;
    const id=setInterval(()=>{
      setPomoSec(s=>{
        if(s<=1) {
          setPomoRun(false);
          onNotify?.("ok",`「${(courseOverride?.alias||"").trim()||lesson?.Name||"课程"}」25 分钟番茄专注已完成！休息一下吧～`);
          return 25*60;
        }
        return s-1;
      });
    },1000);
    return ()=>clearInterval(id);
  },[pomoRun]);

  if(!lesson) return null;
  const persistTodos=nextList=>{
    setTodos(nextList);
    try {
      const map=readLocalJson("gz_course_todos_v1",{});
      map[lesson.Name||""]=nextList;
      localStorage.setItem("gz_course_todos_v1",JSON.stringify(map));
    } catch {}
  };
  const addTodo=()=>{
    const t=todoDraft.trim();
    if(!t) return;
    persistTodos([{id:"td_"+Date.now(),text:t,done:false},...todos].slice(0,30));
    setTodoDraft("");
  };
  const weekMoveEntry=(activeViewWeek>0 && courseOverride?.weekMoves?.[activeViewWeek]) || null;
  const saveSingleWeekMove=()=>{
    if(!activeViewWeek || activeViewWeek<=0) return;
    const prevMoves=(courseOverride?.weekMoves && typeof courseOverride.weekMoves==="object") ? courseOverride.weekMoves : {};
    const nextMoves={...prevMoves,[activeViewWeek]:{Day:fullDays[moveDay]||"星期一",Period:movePeriod.trim()||lesson.Period,Room:moveRoom.trim()}};
    onUpdateOverride?.(lesson,{weekMoves:nextMoves});
    setMoveOpen(false);
    onNotify?.("ok",`已将第 ${activeViewWeek} 周的「${displayName}」临时调至 ${days[moveDay]} ${movePeriod.trim()||lesson.Period}。`);
  };
  const clearSingleWeekMove=()=>{
    if(!activeViewWeek || activeViewWeek<=0) return;
    const prevMoves={...(courseOverride?.weekMoves||{})};
    delete prevMoves[activeViewWeek];
    onUpdateOverride?.(lesson,{weekMoves:prevMoves});
    setMoveOpen(false);
    onNotify?.("info",`已恢复第 ${activeViewWeek} 周的「${displayName}」原定时间。`);
  };
  const pomoMin=String(Math.floor(pomoSec/60)).padStart(2,"0");
  const pomoRem=String(pomoSec%60).padStart(2,"0");
  const start=lessonStartTime(lesson,calendar);
  const end=lessonEndTime(lesson,calendar);
  const timeText=[lesson.Day,lesson.Period,start?`${start}–${end||""}`:""].filter(Boolean).join(" ");
  const displayName=(courseOverride?.alias||"").trim() || lesson.Name;
  const isHiddenThisWeek=Boolean(activeViewWeek>0 && Array.isArray(courseOverride?.hiddenWeeks) && courseOverride.hiddenWeeks.includes(activeViewWeek));
  const swatches=["var(--color-ink-blue)","var(--color-ink-ochre)","var(--color-ink-pine)","var(--color-ink-oxide)","var(--color-ink-slate)","var(--color-ink-teal)","var(--color-ink-olive)"];

  async function handlePickCourseBg(e) {
    const file=e.target?.files?.[0];
    if(e.target) e.target.value="";
    if(!file) return;
    try {
      const courseKey="course:"+sha256HexSync(String(lesson?.Name||"").trim() || "item").slice(0,16);
      if(isVideoFile(file)) {
        const ref=await saveVideoMedia(courseKey,file,{maxBytes:16*1024*1024});
        onUpdateOverride?.(lesson,{bgImage:ref});
        onNotify?.("ok",`已为「${displayName}」设置专属动态视频背景！`);
      } else {
        if(isIdbMediaRef(courseOverride?.bgImage)) await deleteVideoMedia(courseOverride.bgImage);
        const dataUrl=await compressImageFile(file,{maxSide:480,maxBytes:120000,quality:0.76});
        onUpdateOverride?.(lesson,{bgImage:dataUrl});
        onNotify?.("ok",`已为「${displayName}」设置专属卡片背景！`);
      }
    } catch(ex) {
      onNotify?.("error",ex?.message||"设置卡片背景失败。");
    }
  }

  function toggleHideWeek() {
    if(!activeViewWeek || activeViewWeek<=0) return;
    const prev=Array.isArray(courseOverride?.hiddenWeeks) ? courseOverride.hiddenWeeks : [];
    const next=isHiddenThisWeek ? prev.filter(w=>w!==activeViewWeek) : [...prev,activeViewWeek];
    onUpdateOverride?.(lesson,{hiddenWeeks:next});
    onNotify?.("info",isHiddenThisWeek?`已恢复第 ${activeViewWeek} 周的「${displayName}」。`:`已将第 ${activeViewWeek} 周的「${displayName}」标记为停课隐藏。`);
    if(!isHiddenThisWeek) onClose?.();
  }

  return <div className={"inspector-inner"+(isSheet?" is-sheet":"")}>
    <input ref={bgInputRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" style={{display:"none"}} onChange={handlePickCourseBg}/>
    {isSheet && <div className="sheet-grabber" aria-hidden="true"/>}
    <div className="inspector-head">
      <div className="inspector-title-wrap">
        <span className={"inspector-swatch p-"+colorIdx}/>
        <div className="inspector-title-col">
          <div className="inspector-tags">
            {lesson.IsExam && <span className="exam-pill">考试</span>}
            {lesson.IsCustom && !lesson.IsExam && <span className="custom-pill">自定义</span>}
            {lesson._movedThisWeek && <span className="custom-pill">本周调课</span>}
            {lesson._holidaySwap && <span className="custom-pill">调休补课</span>}
            {courseOverride?.alias && <span className="custom-pill">已设简称</span>}
          </div>
          <h3>{displayName}</h3>
        </div>
      </div>
      <button type="button" className="icon-close" aria-label="关闭详情" onClick={onClose}><Icon name="close" size={16}/></button>
    </div>

    <div className="inspector-body">
      <div className="insp-list">
        <div className="insp-row">
          <Icon name="clock" size={15}/>
          <div className="insp-val">
            <span className="insp-k">时间</span>
            <strong>{timeText || "待定"}</strong>
          </div>
        </div>
        <div className="insp-row">
          <Icon name="calendar" size={15}/>
          <div className="insp-val">
            <span className="insp-k">周次</span>
            <strong>{lesson.Weeks || "待定"}</strong>
          </div>
        </div>
        <div className="insp-row">
          <Icon name="pin" size={15}/>
          <div className="insp-val">
            <span className="insp-k">教室</span>
            <strong>{lesson.Room || "地点待定"}</strong>
            {lesson.Room && <div className="insp-sub-row">
              <span>{roomInfo.fullHint || roomInfo.floor || "楼层未标注"}</span>
              <button type="button" className="inline-link" onClick={()=>setFloorEditOpen(x=>!x)}>{floorEditOpen?"收起":"校准楼层"}</button>
            </div>}
          </div>
        </div>
        {floorEditOpen && lesson.Room && <div className="floor-cal-box">
          <div className="floor-quick-row">
            {["1楼","2楼","3楼","4楼","5楼","6楼"].map(f=><button key={f} type="button" className={"floor-qbtn"+(roomInfo.floor===f?" active":"")} onClick={()=>saveFloor(lesson.Room,f)}>{f}</button>)}
          </div>
          <div className="detail-note-row">
            <input type="text" value={floorDraft} onChange={e=>setFloorDraft(e.target.value)}/>
            <button type="button" className="btn-primary sm" onClick={()=>saveFloor(lesson.Room,floorDraft)}>保存</button>
            {roomInfo.source==="custom" && <button type="button" className="btn-ghost sm" onClick={()=>saveFloor(lesson.Room,"")}>默认</button>}
          </div>
        </div>}
        {lesson.Teacher && <div className="insp-row">
          <Icon name="teacher" size={15}/>
          <div className="insp-val">
            <span className="insp-k">教师</span>
            <strong>{lesson.Teacher}</strong>
          </div>
        </div>}
      </div>

      <div className="detail-note-box">
        <div className="detail-note-label"><Icon name="note" size={13}/><span>个人备注</span></div>
        {noteText && <div className="saved-note-bar">
          <span>{noteText}</span>
          <button type="button" className="inline-link" onClick={()=>saveNote(lesson,"")}>清除</button>
        </div>}
        <div className="detail-note-row">
          <input
            type="text"
            value={noteDraft}
            onChange={e=>setNoteDraft(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&noteDraft.trim()){saveNote(lesson,noteDraft);setNoteDraft("");}}}
            placeholder="备注"
          />
          <button type="button" className="btn-ghost sm" onClick={()=>{if(noteDraft.trim()){saveNote(lesson,noteDraft);setNoteDraft("");}}}>保存</button>
        </div>
      </div>

      <div className="detail-note-box">
        <div className="detail-note-label" style={{justifyContent:"space-between"}}>
          <span style={{display:"inline-flex",alignItems:"center",gap:5}}><Icon name="check" size={13}/><span>课程待办（{todos.filter(x=>!x.done).length} 项未完成）</span></span>
          <span className="pomo-pill">
            <Icon name="clock" size={12}/>
            <span>{pomoMin}:{pomoRem}</span>
            <button type="button" className="inline-link" onClick={()=>setPomoRun(v=>!v)}>{pomoRun?"暂停":"专注"}</button>
            {pomoSec<25*60 && <button type="button" className="inline-link" onClick={()=>{setPomoRun(false);setPomoSec(25*60);}}>重置</button>}
          </span>
        </div>
        <div className="detail-note-row">
          <input
            type="text"
            value={todoDraft}
            onChange={e=>setTodoDraft(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter") addTodo();}}
            placeholder="添加待办"
          />
          <button type="button" className="btn-ghost sm" onClick={addTodo}>添加</button>
        </div>
        {todos.length>0 && <div className="course-todo-list">
          {todos.map(td=><div key={td.id} className={"ctd-row"+(td.done?" is-done":"")}>
            <label className="ctd-check">
              <input type="checkbox" checked={Boolean(td.done)} onChange={()=>persistTodos(todos.map(x=>x.id===td.id?{...x,done:!x.done}:x))}/>
              <span>{td.text}</span>
            </label>
            <button type="button" className="ctd-del" aria-label="删除待办" onClick={()=>persistTodos(todos.filter(x=>x.id!==td.id))}><Icon name="close" size={11}/></button>
          </div>)}
        </div>}
      </div>

      {onUpdateOverride && activeViewWeek>0 && (
        <div className="detail-note-box">
          <div className="detail-note-label" style={{justifyContent:"space-between"}}>
            <span style={{display:"inline-flex",alignItems:"center",gap:5}}><Icon name="calendar" size={13}/><span>第 {activeViewWeek} 周临时调课</span></span>
            <button type="button" className="inline-link" onClick={()=>setMoveOpen(v=>!v)}>{moveOpen?"收起":(weekMoveEntry?"修改调课":"仅调本周")}</button>
          </div>
          {moveOpen && <div className="week-move-form">
            <div className="wm-row">
              <select value={moveDay} onChange={e=>setMoveDay(Number(e.target.value))} aria-label="调课星期">
                {days.map((d,i)=><option key={i} value={i}>{d}</option>)}
              </select>
              <input type="text" value={movePeriod} onChange={e=>setMovePeriod(e.target.value)} placeholder="节次"/>
              <input type="text" value={moveRoom} onChange={e=>setMoveRoom(e.target.value)} placeholder="教室"/>
            </div>
            <div className="wm-acts">
              <button type="button" className="btn-primary sm" onClick={saveSingleWeekMove}>保存本周调课</button>
              {weekMoveEntry && <button type="button" className="btn-ghost sm" onClick={clearSingleWeekMove}>恢复原时间</button>}
            </div>
          </div>}
        </div>
      )}

      {api && <ChaoxingCourseCard lesson={lesson} cxState={cxState} api={api} onOpenLogin={onOpenCxLogin}/>}

      {onUpdateOverride && (
        <div className="detail-note-box">
          <div className="detail-note-label" style={{justifyContent:"space-between"}}>
            <span style={{display:"inline-flex",alignItems:"center",gap:5}}><Icon name="palette" size={13}/><span>课程外观</span></span>
            <button type="button" className="inline-link" onClick={()=>{setCustomOpen(v=>!v);setAliasDraft(courseOverride?.alias||"");}}>
              {customOpen?"收起":"展开"}
            </button>
          </div>
          {customOpen && (
            <div className="course-custom-box">
              <div className="cc-row">
                <small>颜色</small>
                <div className="cc-swatches">
                  {swatches.map((hex,idx)=>(
                    <button
                      key={idx}
                      type="button"
                      className={"cc-swatch"+(courseOverride?.colorIdx===idx?" active":"")}
                      style={{background:hex}}
                      title={`色板 ${idx+1}`}
                      onClick={()=>onUpdateOverride(lesson,{colorIdx:idx})}
                    />
                  ))}
                  {courseOverride?.colorIdx!==undefined && (
                    <button type="button" className="inline-link" onClick={()=>onUpdateOverride(lesson,{colorIdx:undefined})}>默认</button>
                  )}
                </div>
              </div>
              <div className="cc-row">
                <small>简称</small>
                <div className="detail-note-row">
                  <input
                    type="text"
                    value={aliasDraft}
                    onChange={e=>setAliasDraft(e.target.value)}
                  />
                  <button type="button" className="btn-ghost sm" onClick={()=>{onUpdateOverride(lesson,{alias:aliasDraft.trim()});onNotify?.("ok",aliasDraft.trim()?"已更新简称。":"已恢复原名。");}}>应用</button>
                </div>
              </div>
              <div className="cc-row">
                <small>专属背景（图 / 视频）</small>
                <div className="cc-bg-acts">
                  <button type="button" className="btn-ghost sm" onClick={()=>bgInputRef.current?.click()}>
                    <Icon name="image" size={13}/><span>{courseOverride?.bgImage?"更换":"上传"}</span>
                  </button>
                  {courseOverride?.bgImage && (
                    <button type="button" className="btn-ghost sm" onClick={()=>{deleteVideoMedia(courseOverride.bgImage);onUpdateOverride(lesson,{bgImage:""});onNotify?.("info","已清除背景。");}}>清除</button>
                  )}
                </div>
              </div>
              {activeViewWeek>0 && (
                <div className="cc-row">
                  <button type="button" className="btn-ghost sm full" onClick={toggleHideWeek}>
                    {isHiddenThisWeek ? `恢复第 ${activeViewWeek} 周显示` : `隐藏第 ${activeViewWeek} 周`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>

    <div className="inspector-foot">
      {lesson.Room && <button type="button" className="btn-primary full" onClick={()=>onOpenMap(lesson.Room)}>
        <Icon name="nav" size={14}/>在校园地图查看与导航
      </button>}
      {lesson.IsCustom && <button type="button" className="btn-danger full" onClick={()=>onDelete(lesson)}>
        <Icon name="trash" size={14}/>删除自定义日程
      </button>}
    </div>
  </div>;
}

export function AllWeeksView({lessons,calendar,currentWeek,now,nextInfo,colorFor,onOpen,roomInfoFor}) {
  const [dayFilter,setDayFilter]=useState(-1);
  const [query,setQuery]=useState("");

  const q=query.trim().toLowerCase();
  const byDay=useMemo(()=>{
    const buckets=Array.from({length:8},()=>[]);
    for(const l of lessons) {
      if(q) {
        const hay=[l.Name,l.Room,l.Teacher,l.Weeks,l.Period].join(" ").toLowerCase();
        if(!hay.includes(q)) continue;
      }
      const d=weekday(l.Day);
      const ps=periods(l.Period);
      const p0=ps[0]||99;
      const start=lessonStartTime(l,calendar)||"";
      const end=lessonEndTime(l,calendar)||"";
      const part=calendar.Bells?.[p0]?.Part || (p0<=5?"上午":p0<=9?"下午":"晚上");
      const inCurrentWeek=currentWeek>0 && occurs(l.Weeks,currentWeek)===true;
      const isNext=nextInfo && nextInfo.lessons?.some(n=>n.Name===l.Name && weekday(n.Day)===d && periods(n.Period)[0]===p0 && (n.Weeks||"")===(l.Weeks||""));
      buckets[d>=0?d:7].push({lesson:l,p0,start,end,part,inCurrentWeek,isNext});
    }
    for(const b of buckets) b.sort((a,b2)=>a.p0-b2.p0 || (a.lesson.Weeks||"").localeCompare(b2.lesson.Weeks||""));
    return buckets;
  },[lessons,calendar,currentWeek,nextInfo,q]);

  const visibleIndices=(dayFilter>=0 ? [dayFilter] : [0,1,2,3,4,5,6,7]).filter(i=>byDay[i].length>0);

  return <div className="all-weeks">
    <div className="aw-bar">
      <div className="aw-days" role="tablist" aria-label="按星期筛选">
        <button type="button" className={"aw-day-btn"+(dayFilter===-1?" active":"")} onClick={()=>setDayFilter(-1)}>全部<em>{lessons.length}</em></button>
        {days.map((d,i)=>byDay[i].length>0 || dayFilter===i ? (
          <button key={d} type="button" className={"aw-day-btn"+(dayFilter===i?" active":"")} onClick={()=>setDayFilter(i)}>
            {d}<em>{byDay[i].length}</em>
          </button>
        ) : null)}
      </div>
      <div className="aw-search-wrap">
        <Icon name="search" size={14}/>
        <input className="aw-search" type="search" value={query} placeholder="搜索" onChange={e=>setQuery(e.target.value)}/>
      </div>
    </div>

    {visibleIndices.length===0 ? (
      <div className="agenda-empty"><h3>没有匹配的课程</h3></div>
    ) : (
      <div className="aw-grid">
        {visibleIndices.map(i=><div className="aw-group" key={i}>
          <div className="aw-group-head">
            <strong>{i<7?days[i]:"实践与其他"}{i===now.day&&<span className="aw-today-dot">今天</span>}</strong>
            <small>{byDay[i].length} 门</small>
          </div>
          <div className="aw-items">
            {byDay[i].map((item,idx)=><button key={idx} className={"aw-item p-"+colorFor(item.lesson)} onClick={()=>onOpen(item.lesson)}>
              <div className="aw-slot">
                <b>{item.start||item.lesson.Period||"待定"}</b>
                {item.end&&<span>{item.end}</span>}
                <em>{item.lesson.Period}</em>
              </div>
              <div className="aw-info">
                <div className="aw-top-row">
                  <span className={"aw-week-chip"+(item.inCurrentWeek?" in-week":"")}>{item.lesson.Weeks||"周次待定"}</span>
                  {item.isNext&&<span className="aw-now-tag">下节</span>}
                </div>
                <strong>{item.lesson.Name}</strong>
                <div className="aw-meta">
                  <span>{item.lesson.Room||"地点待定"}{roomInfoFor?.(item.lesson)?.badge&&<em className="floor-tag">{roomInfoFor(item.lesson).badge}</em>}</span>
                  {item.lesson.Teacher&&<span>· {item.lesson.Teacher}</span>}
                </div>
              </div>
            </button>)}
          </div>
        </div>)}
      </div>
    )}
  </div>;
}

export function EventBlock({lesson,displayName,cardBg,tone,colorIdx,isSelected,onOpen,style,tall,noteText,floorBadge}) {
  const palette=(tone==="live") ? "" : " p-"+colorIdx;
  const subText=[lesson.Teacher,lesson.Weeks].filter(Boolean).join("，");
  const hasBg=Boolean(cardBg && tone!=="live");
  const isVidBg=hasBg && isIdbMediaRef(cardBg);
  const mergedStyle=(hasBg && !isVidBg) ? {...style,"--card-bg-img":`url(${cardBg})`} : style;
  return <button
    type="button"
    className={"event-block "+tone+palette+(tall?" tall":"")+(isSelected?" selected":"")+(lesson.IsExam?" is-exam":"")+(hasBg?" has-card-bg":"")+(isVidBg?" has-card-video":"")}
    data-tone={tone}
    style={mergedStyle}
    onClick={()=>onOpen(lesson)}
  >
    {isVidBg && <CardBgVideo src={cardBg}/>}
    <div className="ev-head">
      <strong className="ev-title">{displayName || lesson.Name}</strong>
      {tone==="live" && <span className="ev-live-dot" title="正在上课"/>}
      {lesson.IsExam && <span className="exam-pill">考</span>}
      {lesson.IsDeadline && !lesson.IsExam && <span className="exam-pill">截止</span>}
      {noteText && <span className="note-dot" title={"备注："+noteText}>注</span>}
    </div>
    {subText && <div className="ev-sub">{subText}</div>}
    <div className="ev-room">
      <span>{lesson.Room||"地点待定"}</span>
      {tone==="next" ? <em className="ev-next-tag">下节</em> : (floorBadge && <em className="floor-tag">{floorBadge}</em>)}
    </div>
  </button>;
}

export function DayAgenda({
  filtered,dayIndex,onSelectDay,now,dates,activeViewWeek,week,breaks=[],
  calendar,viewArg,nextInfo,colorFor,displayNameFor,cardBgFor,onOpen,getNote,roomInfoFor,selectedLesson,showStrip=true,hideBreaks=false
}) {
  const isToday=dayIndex===now.day && (activeViewWeek===null || activeViewWeek===week);
  const lunchBrk=breaks.find(b=>b.kind==="lunch") || {start:"11:10",end:"14:00"};
  const dinnerBrk=breaks.find(b=>b.kind==="dinner") || {start:"17:10",end:"19:00"};
  const lunchActive=isToday && now.time>=lunchBrk.start && now.time<lunchBrk.end;
  const dinnerActive=isToday && now.time>=dinnerBrk.start && now.time<dinnerBrk.end;

  const dayLessons=useMemo(()=>{
    return filtered
      .filter(l=>weekday(l.Day)===dayIndex)
      .map(l=>{
        const ps=periods(l.Period);
        const start=lessonStartTime(l,calendar)||"";
        const end=lessonEndTime(l,calendar)||"";
        const p0=ps[0]||99;
        let part=calendar.Bells?.[p0]?.Part;
        if(!part) {
          const pTxt=String(l.Period||"");
          if(ps.length) part=p0<=5?"上午":p0<=9?"下午":"晚上";
          else if(/全天/.test(pTxt)) part="全天";
          else if(start) part=start<"08:00"?"早晨":(start<lunchBrk.start?"上午":(start<lunchBrk.end?"中午休息":(start<dinnerBrk.start?"下午":(start<dinnerBrk.end?"下午休息":(start<"22:00"?"晚上":"夜间")))));
          else if(/午休|中午/.test(pTxt)) part="中午休息";
          else if(/下午休|晚餐|傍晚/.test(pTxt)) part="下午休息";
          else if(/早晨|早操|早读/.test(pTxt)) part="早晨";
          else if(/夜间|晚点名|查寝/.test(pTxt)) part="夜间";
          else part="全天";
        }
        return {lesson:l,start,end,p0,part,tone:level(l,calendar,now,viewArg,nextInfo)};
      })
      .sort((a,b)=>(a.part==="全天"?-1:b.part==="全天"?1:0) || (a.start||"99:99").localeCompare(b.start||"99:99") || a.p0-b.p0);
  },[filtered,dayIndex,calendar,now,viewArg,nextInfo,lunchBrk.start,lunchBrk.end,dinnerBrk.start,dinnerBrk.end]);

  const counts=useMemo(()=>{
    const arr=Array(7).fill(0);
    for(const l of filtered){const d=weekday(l.Day);if(d>=0)arr[d]++;}
    return arr;
  },[filtered]);

  const groups=[];
  for(const item of dayLessons) {
    const lastG=groups[groups.length-1];
    if(!lastG || lastG.part!==item.part) groups.push({part:item.part,items:[item]});
    else lastG.items.push(item);
  }

  const lunchFree=lunchBrk.freeByDay?.[dayIndex] || [`${lunchBrk.start}–${lunchBrk.end}`];
  const dinnerFree=dinnerBrk.freeByDay?.[dayIndex] || [`${dinnerBrk.start}–${dinnerBrk.end}`];
  const hasLunchEv=groups.some(g=>g.part==="中午休息");
  const hasDinnerEv=groups.some(g=>g.part==="下午休息");

  return <div className="agenda">
    {showStrip && <div className="ios-day-strip" role="tablist" aria-label="星期选择">
      {days.map((d,i)=>{
        const cellIsToday=i===now.day && (activeViewWeek===null || activeViewWeek===week);
        const isSel=i===dayIndex;
        return <button
          key={d} type="button" role="tab" aria-selected={isSel}
          className={"ids-cell"+(isSel?" active":"")+(cellIsToday?" is-today":"")}
          onClick={()=>onSelectDay(i)}
        >
          <span className="ids-wk">{shortDays[i]}</span>
          <span className="ids-num">{dates[i]?dates[i].short.slice(3):d.slice(1)}</span>
          <i className={"ids-dot"+(counts[i]>0?" has":"")}/>
        </button>;
      })}
    </div>}

    {dayLessons.length===0 ? (
      <div className="agenda-empty">
        <div className="agenda-empty-icon"><Icon name="sun" size={22}/></div>
        <h3>{days[dayIndex]}无课</h3>
        <p>这一天没有安排课程</p>
      </div>
    ) : (
      <div className="agenda-list">
        {groups.map((g,gi)=><React.Fragment key={g.part+"-"+gi}>
          {!hideBreaks && gi>0 && g.part==="下午" && !hasLunchEv && <div className={"agenda-break-row"+(lunchActive?" active":"")}>
            <div className="ar-time"><b>{lunchBrk.start}</b><span>{lunchBrk.end}</span></div>
            <div className="abr-card"><strong>{lunchActive?"正在中午休息":"中午休息"}</strong><span>空闲</span></div>
          </div>}
          {!hideBreaks && gi>0 && g.part==="晚上" && !hasDinnerEv && <div className={"agenda-break-row"+(dinnerActive?" active":"")}>
            <div className="ar-time"><b>{dinnerBrk.start}</b><span>{dinnerBrk.end}</span></div>
            <div className="abr-card"><strong>{dinnerActive?"正在下午休息":"下午休息"}</strong><span>空闲</span></div>
          </div>}
          <div className="agenda-section-label">{g.part}</div>
          {g.items.map((item,idx)=>{
            const palette=item.tone==="live" ? "" : " p-"+colorFor(item.lesson);
            const isSel=selectedLesson && lessonColorKey(selectedLesson)===lessonColorKey(item.lesson);
            const note=getNote?.(item.lesson);
            const floorB=roomInfoFor?.(item.lesson)?.badge;
            const dName=displayNameFor ? displayNameFor(item.lesson) : item.lesson.Name;
            const cBg=item.tone==="live" ? "" : (cardBgFor?.(item.lesson) || "");
            const isVidBg=Boolean(cBg && isIdbMediaRef(cBg));
            return <button key={idx} type="button" className={"agenda-row"+(isSel?" selected":"")} onClick={()=>onOpen(item.lesson)}>
              <div className="ar-time">
                <b>{item.start||"--:--"}</b>
                <span>{item.end||""}</span>
              </div>
              <div className={"ar-card "+item.tone+palette+(cBg?" has-card-bg":"")+(isVidBg?" has-card-video":"")} style={(cBg && !isVidBg)?{"--card-bg-img":`url(${cBg})`}:undefined}>
                {isVidBg && <CardBgVideo src={cBg}/>}
                <div className="ar-head">
                  <strong>{dName}</strong>
                  <div className="ar-tags">
                    {item.tone==="live"&&<span className="ar-badge live">上课中</span>}
                    {item.tone==="next"&&<span className="ar-badge next">下节</span>}
                    {item.lesson.IsExam&&<span className="exam-pill">考试</span>}
                    {item.lesson.IsDeadline&&!item.lesson.IsExam&&<span className="exam-pill">截止</span>}
                  </div>
                </div>
                <div className="ar-meta">
                  <span>{item.lesson.Room||"地点待定"}{floorB&&<em className="floor-tag">{floorB}</em>}</span>
                  {item.lesson.Teacher&&<span>· {item.lesson.Teacher}</span>}
                  {item.lesson.Period&&<span>· {item.lesson.Period}</span>}
                </div>
                {note && <div className="ar-note"><Icon name="note" size={11}/><span>{note}</span></div>}
              </div>
            </button>;
          })}
          {!hideBreaks && g.part==="中午休息" && lunchFree.length>0 && <div className={"agenda-break-row"+(lunchActive?" active":"")}>
            <div className="ar-time"><b>休息</b><span>剩余</span></div>
            <div className="abr-card"><strong>中午休息</strong><span>{lunchFree.join("、")}</span></div>
          </div>}
          {!hideBreaks && g.part==="下午休息" && dinnerFree.length>0 && <div className={"agenda-break-row"+(dinnerActive?" active":"")}>
            <div className="ar-time"><b>休息</b><span>剩余</span></div>
            <div className="abr-card"><strong>下午休息</strong><span>{dinnerFree.join("、")}</span></div>
          </div>}
        </React.Fragment>)}
      </div>
    )}
  </div>;
}

export function MobileWeekGrid({
  filtered,columns,rows,breaks,now,dates,activeViewWeek,week,
  calendar,viewArg,nextInfo,colorFor,displayNameFor,cardBgFor,onOpen,onJumpDay,roomInfoFor,
  visibleDayIndices,layout
}) {
  const visibleDays=Array.isArray(visibleDayIndices) && visibleDayIndices.length ? visibleDayIndices : [0,1,2,3,4,5,6];
  const preset=layout?.preset || "apple";
  const showTime=layout?.showTime!==false;
  const hideBreaks=Boolean(layout?.hideBreaks);
  const rowPx=preset==="compact" ? "38px" : preset==="focus" ? "54px" : (preset==="card"||preset==="journal") ? "50px" : "46px";
  const headPx=preset==="compact" ? "42px" : "48px";
  const periodW=showTime ? "34px" : "24px";

  const rowIndexMap=useMemo(()=>{
    const map=new Map();
    let r=2;
    const trackHeights=[], breakRows=[], secRows=[];
    const breakByGridRow=new Map(breaks.map(b=>[b.gridRow,b]));
    const secByGridRow=new Map(rows.map(s=>[s.gridRow,s]));
    const maxOrig=Math.max(...rows.map(s=>s.gridRow+s.span-1),...breaks.map(b=>b.gridRow),1);
    for(let orig=2;orig<=maxOrig;) {
      if(breakByGridRow.has(orig)) {
        if(!hideBreaks) {
          breakRows.push({...breakByGridRow.get(orig),mRow:r});
          trackHeights.push(preset==="compact"?"minmax(36px, auto)":"minmax(44px, auto)");
          r++;
        }
        orig++;
      } else if(secByGridRow.has(orig)) {
        const s=secByGridRow.get(orig);
        const startR=r;
        for(let k=0;k<s.span;k++) { map.set(orig+k,r); trackHeights.push(rowPx); r++; }
        secRows.push({...s,mRow:startR});
        orig+=s.span;
      } else { orig++; }
    }
    return {map,secRows,breakRows,gridTemplateRows:headPx+" "+(trackHeights.join(" "))};
  },[rows,breaks,rowPx,headPx,preset,hideBreaks]);

  const isCurrentWeekView=activeViewWeek===null || activeViewWeek===week;

  return <div className="mweek-wrap">
    <div className="mweek-grid" style={{gridTemplateColumns:`${periodW} repeat(${visibleDays.length},minmax(0,1fr))`,gridTemplateRows:rowIndexMap.gridTemplateRows}}>
      <div className="mw-corner">节</div>
      {visibleDays.map((d,colIdx)=>{
        const isToday=d===now.day && isCurrentWeekView;
        return <button type="button" key={d} className={"mw-day"+(isToday?" today":"")} style={{gridColumn:colIdx+2,gridRow:1}} onClick={()=>onJumpDay(d)}>
          <span className="mw-wk">周{shortDays[d]}</span>
          <b className="mw-num">{dates[d]?dates[d].short.slice(3):""}</b>
        </button>;
      })}
      {rowIndexMap.secRows.map(sec=><React.Fragment key={sec.start}>
        <div className="mw-period" style={{gridRow:sec.mRow+" / span "+sec.span,gridColumn:1}}>
          <b>{sec.start===sec.end?sec.start:sec.start+"-"+sec.end}</b>
          {sec.startTime&&<span>{sec.startTime}</span>}
        </div>
        {visibleDays.map((d,colIdx)=>{
          const isToday=d===now.day && isCurrentWeekView;
          return <div aria-hidden="true" className={"mw-slot"+(isToday?" today-col":"")} style={{gridRow:sec.mRow+" / span "+sec.span,gridColumn:colIdx+2}} key={d}/>;
        })}
      </React.Fragment>)}
      {rowIndexMap.breakRows.map(brk=>{
        const active=isCurrentWeekView && brk.start && brk.end && now.time>=brk.start && now.time<brk.end;
        const shortLbl=brk.shortLabel || (brk.kind==="lunch" ? "中午休息" : brk.kind==="dinner" ? "下午休息" : "课间休息");
        const compactLbl=brk.kind==="lunch" ? "午休" : (brk.kind==="dinner" ? "下午休" : "休息");
        return <React.Fragment key={brk.kind+"-"+brk.mRow}>
          <div className={"mw-period mw-break-period"+(active?" active":"")} style={{gridRow:brk.mRow,gridColumn:1}}>
            <b>{compactLbl}</b>
            {brk.start&&<span>{brk.start}</span>}
          </div>
          {visibleDays.map((d,colIdx)=>{
            const isToday=d===now.day && isCurrentWeekView;
            const dayEvs=brk.eventsByDay?.[d] || [];
            const freeRanges=brk.freeByDay?.[d] || [];
            return <div key={d} className={"mw-slot mw-break-cell"+(isToday?" today-col":"")+(active && isToday?" is-live":"")} style={{gridRow:brk.mRow,gridColumn:colIdx+2}}>
              {dayEvs.length===0 ? (
                <span className="mw-brk-empty">{compactLbl}</span>
              ) : (
                <>
                  {dayEvs.map((ev,ei)=><button key={ei} type="button" className={"mw-brk-ev p-"+colorFor(ev)} onClick={()=>onOpen(ev)}>
                    <strong>{displayNameFor ? displayNameFor(ev) : ev.Name}</strong>
                    {ev.Starts&&<span>{ev.Starts}</span>}
                  </button>)}
                  {freeRanges.length>0 && <span className="mw-brk-free">{compactLbl}</span>}
                </>
              )}
            </div>;
          })}
        </React.Fragment>;
      })}
      {visibleDays.map((d,colIdx)=>columns[d].map(g=>{
        const mStart=rowIndexMap.map.get(g.gridRow) || 2;
        return <div className="mw-group" key={d+"-"+g.start} style={{gridColumn:colIdx+2,gridRow:mStart+" / span "+g.rowSpan,gridTemplateRows:"repeat("+g.rowSpan+",minmax(0,1fr))",gridTemplateColumns:"repeat("+g.lanes+",minmax(0,1fr))"}}>
          {g.blocks.map((b,i)=>{
            const tone=level(b.lesson,calendar,now,viewArg,nextInfo);
            const pal=tone==="live" ? "" : " p-"+colorFor(b.lesson);
            const isTall=b.relRowSpan>=3;
            const dName=displayNameFor ? displayNameFor(b.lesson) : b.lesson.Name;
            const cBg=tone==="live" ? "" : (cardBgFor?.(b.lesson) || "");
            const isVidBg=Boolean(cBg && isIdbMediaRef(cBg));
            const tileStyle={gridColumn:b.lane+1,gridRow:b.relRowStart+" / span "+b.relRowSpan,...((cBg && !isVidBg)?{"--card-bg-img":`url(${cBg})`}:{})};
            return <button key={i} type="button" className={"mw-tile "+tone+pal+(isTall?" tall":"")+(cBg?" has-card-bg":"")+(isVidBg?" has-card-video":"")} style={tileStyle} onClick={()=>onOpen(b.lesson)}>
              {isVidBg && <CardBgVideo src={cBg}/>}
              <strong>{dName}</strong>
              {b.lesson.Teacher&&<span className="mw-teacher">{b.lesson.Teacher}</span>}
              {b.lesson.Room&&<span className="mw-room">{b.lesson.Room}</span>}
            </button>;
          })}
        </div>;
      }))}
    </div>
  </div>;
}
