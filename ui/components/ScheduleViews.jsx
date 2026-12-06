import React, { useMemo, useState } from "react";
import {
  courseToneIndex, lessonColorKey, lessonEndTime, lessonStartTime,
  level, occurs, periods, weekDates, weekday, weekNumber
} from "../clock.mjs";
import { days, fullDays, shortDays } from "../utils/platform.mjs";
import { Icon } from "./Primitives.jsx";

// macOS Calendar 风格迷你月历（显示当前查看周所在月份，支持直接点选跳转周与天）
export function MiniMonthCalendar({monday,activeWeek,currentWeek,nowDate,selectedDay,onPickDate}) {
  const anchorIso=useMemo(()=>{
    const targetW=activeWeek || currentWeek || 1;
    const ds=weekDates(monday,targetW);
    return ds[3]?.iso || ds[0]?.iso || nowDate;
  },[monday,activeWeek,currentWeek,nowDate]);

  const {year,month,cells}=useMemo(()=>{
    const parts=String(anchorIso||"2026-12-01").split("-").map(Number);
    const y=parts[0]||2026, m=parts[1]||12;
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

  return <div className="mini-cal">
    <div className="mini-cal-head">
      <strong>{year} 年 {month} 月</strong>
      {currentWeek>0 && <span>第 {currentWeek} 周</span>}
    </div>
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
  </div>;
}

// 课程详情面板内容（桌面端右侧 Inspector 抽屉 & 移动端底部 Bottom Sheet 共用）
export function LessonInspectorBody({
  lesson,colorIdx,calendar,roomInfo,noteText,
  noteDraft,setNoteDraft,saveNote,
  floorEditOpen,setFloorEditOpen,floorDraft,setFloorDraft,saveFloor,
  onOpenMap,onDelete,onClose,isSheet=false
}) {
  if(!lesson) return null;
  const start=lessonStartTime(lesson,calendar);
  const end=lessonEndTime(lesson,calendar);
  const timeText=[lesson.Day,lesson.Period,start?`${start}–${end||""}`:""].filter(Boolean).join(" · ");

  return <div className={"inspector-inner"+(isSheet?" is-sheet":"")}>
    {isSheet && <div className="sheet-grabber" aria-hidden="true"/>}
    <div className="inspector-head">
      <div className="inspector-title-wrap">
        <span className={"inspector-swatch p-"+colorIdx}/>
        <div className="inspector-title-col">
          <div className="inspector-tags">
            {lesson.IsExam && <span className="exam-pill">考试</span>}
            {lesson.IsCustom && !lesson.IsExam && <span className="custom-pill">自定义</span>}
          </div>
          <h3>{lesson.Name}</h3>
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
            <input type="text" value={floorDraft} onChange={e=>setFloorDraft(e.target.value)} placeholder="如：2楼阶梯 / 负1楼"/>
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
            placeholder="添加备注（如：带实验报告、闭卷考…）"
          />
          <button type="button" className="btn-ghost sm" onClick={()=>{if(noteDraft.trim()){saveNote(lesson,noteDraft);setNoteDraft("");}}}>保存</button>
        </div>
      </div>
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
        <input className="aw-search" type="search" value={query} placeholder="搜索课程、教室或教师" onChange={e=>setQuery(e.target.value)}/>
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

export function EventBlock({lesson,tone,colorIdx,isSelected,onOpen,style,tall,noteText,floorBadge}) {
  const palette=(tone==="live") ? "" : " p-"+colorIdx;
  const subText=[lesson.Teacher,lesson.Weeks].filter(Boolean).join(" · ");
  return <button
    type="button"
    className={"event-block "+tone+palette+(tall?" tall":"")+(isSelected?" selected":"")+(lesson.IsExam?" is-exam":"")}
    data-tone={tone}
    style={style}
    onClick={()=>onOpen(lesson)}
  >
    <div className="ev-head">
      <strong className="ev-title">{lesson.Name}</strong>
      {tone==="live" && <span className="ev-live-dot" title="正在上课"/>}
      {lesson.IsExam && <span className="exam-pill">考</span>}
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
  calendar,viewArg,nextInfo,colorFor,onOpen,getNote,roomInfoFor,selectedLesson,showStrip=true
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
        const part=calendar.Bells?.[p0]?.Part || (p0<=5?"上午":p0<=9?"下午":"晚上");
        return {lesson:l,start,end,p0,part,tone:level(l,calendar,now,viewArg,nextInfo)};
      })
      .sort((a,b)=>a.p0-b.p0 || a.start.localeCompare(b.start));
  },[filtered,dayIndex,calendar,now,viewArg,nextInfo]);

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
          {gi>0 && g.part==="下午" && <div className={"agenda-divider"+(lunchActive?" active":"")}>
            <span/><em>{lunchActive?"正在午休":"午休"} {lunchBrk.start}–{lunchBrk.end}</em><span/>
          </div>}
          {gi>0 && g.part==="晚上" && <div className={"agenda-divider"+(dinnerActive?" active":"")}>
            <span/><em>{dinnerActive?"正在休息 · 晚餐":"晚餐休息"} {dinnerBrk.start}–{dinnerBrk.end}</em><span/>
          </div>}
          <div className="agenda-section-label">{g.part}</div>
          {g.items.map((item,idx)=>{
            const palette=item.tone==="live" ? "" : " p-"+colorFor(item.lesson);
            const isSel=selectedLesson && lessonColorKey(selectedLesson)===lessonColorKey(item.lesson);
            const note=getNote?.(item.lesson);
            const floorB=roomInfoFor?.(item.lesson)?.badge;
            return <button key={idx} type="button" className={"agenda-row"+(isSel?" selected":"")} onClick={()=>onOpen(item.lesson)}>
              <div className="ar-time">
                <b>{item.start||"--:--"}</b>
                <span>{item.end||""}</span>
              </div>
              <div className={"ar-card "+item.tone+palette}>
                <div className="ar-head">
                  <strong>{item.lesson.Name}</strong>
                  <div className="ar-tags">
                    {item.tone==="live"&&<span className="ar-badge live">上课中</span>}
                    {item.tone==="next"&&<span className="ar-badge next">下节</span>}
                    {item.lesson.IsExam&&<span className="exam-pill">考试</span>}
                  </div>
                </div>
                <div className="ar-meta">
                  <span>{item.lesson.Room||"地点待定"}{floorB&&<em className="floor-tag">{floorB}</em>}</span>
                  {item.lesson.Teacher&&<span>· {item.lesson.Teacher}</span>}
                  <span>· {item.lesson.Period}</span>
                </div>
                {note && <div className="ar-note"><Icon name="note" size={11}/><span>{note}</span></div>}
              </div>
            </button>;
          })}
        </React.Fragment>)}
      </div>
    )}
  </div>;
}

export function MobileWeekGrid({
  filtered,columns,rows,breaks,now,dates,activeViewWeek,week,
  calendar,viewArg,nextInfo,colorFor,onOpen,onJumpDay,roomInfoFor,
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
          trackHeights.push(preset==="compact"?"20px":"24px");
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
        return <div key={brk.kind+"-"+brk.mRow} className={"mw-rest"+(active?" active":"")} style={{gridRow:brk.mRow,gridColumn:"1 / -1"}}>
          <span>{active?"正在"+brk.label:brk.label} {brk.start}–{brk.end}</span>
        </div>;
      })}
      {visibleDays.map((d,colIdx)=>columns[d].map(g=>{
        const mStart=rowIndexMap.map.get(g.gridRow) || 2;
        return <div className="mw-group" key={d+"-"+g.start} style={{gridColumn:colIdx+2,gridRow:mStart+" / span "+g.rowSpan,gridTemplateRows:"repeat("+g.rowSpan+",minmax(0,1fr))",gridTemplateColumns:"repeat("+g.lanes+",minmax(0,1fr))"}}>
          {g.blocks.map((b,i)=>{
            const tone=level(b.lesson,calendar,now,viewArg,nextInfo);
            const pal=tone==="live" ? "" : " p-"+colorFor(b.lesson);
            const isTall=b.relRowSpan>=3;
            return <button key={i} type="button" className={"mw-tile "+tone+pal+(isTall?" tall":"")} style={{gridColumn:b.lane+1,gridRow:b.relRowStart+" / span "+b.relRowSpan}} onClick={()=>onOpen(b.lesson)}>
              <strong>{b.lesson.Name}</strong>
              {b.lesson.Teacher&&<span className="mw-teacher">{b.lesson.Teacher}</span>}
              {b.lesson.Room&&<span className="mw-room">{b.lesson.Room}</span>}
            </button>;
          })}
        </div>;
      }))}
    </div>
  </div>;
}
