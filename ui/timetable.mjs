import {periods,weekday} from "./clock.mjs";

function sameLesson(a,b) {
  return Boolean(a.Name) && a.Name===b.Name && (a.Room||"")===(b.Room||"") &&
    (a.Teacher||"")===(b.Teacher||"") && (a.Weeks||"")===(b.Weeks||"") &&
    (a.CampusId||"")===(b.CampusId||"");
}

function toMinutes(hhmm) {
  const m=String(hhmm||"").match(/^(\d{1,2})[:：](\d{2})$/);
  return m ? Number(m[1])*60+Number(m[2]) : null;
}

function fmtMinutes(min) {
  const h=Math.floor(min/60), m=min%60;
  return String(h).padStart(2,"0")+":"+String(m).padStart(2,"0");
}

export function computeBreakFreeRanges(winStart, winEnd, events) {
  const ws=toMinutes(winStart), we=toMinutes(winEnd);
  if(ws===null || we===null || we<=ws) return [];
  const busy=[];
  for(const ev of (events||[])) {
    const s0=toMinutes(ev.Starts);
    if(s0===null) continue;
    const e0=toMinutes(ev.Ends);
    const s=Math.max(ws,s0);
    const e=Math.min(we, (e0!==null && e0>s0) ? e0 : s0+30);
    if(e>s) busy.push([s,e]);
  }
  if(!busy.length) return [`${winStart}–${winEnd}`];
  busy.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  const merged=[];
  for(const iv of busy) {
    if(!merged.length || iv[0]>merged[merged.length-1][1]) merged.push([...iv]);
    else merged[merged.length-1][1]=Math.max(merged[merged.length-1][1],iv[1]);
  }
  const free=[];
  let cursor=ws;
  for(const [s,e] of merged) {
    if(s-cursor>=10) free.push(`${fmtMinutes(cursor)}–${fmtMinutes(s)}`);
    cursor=Math.max(cursor,e);
  }
  if(we-cursor>=10) free.push(`${fmtMinutes(cursor)}–${fmtMinutes(we)}`);
  return free;
}

function buildSections(last,usedPeriods,bells) {
  if(last<=0) return [];
  const bellMap=bells||{};
  const hasGroups=Object.values(bellMap).some(b=>b && b.Group);
  const sections=[];

  if(hasGroups) {
    // Group periods strictly according to the school's official 大节 (xsdj) and 时段 (rsdmc)
    const byGroup=new Map();
    const maxBell=Math.max(last,...Object.keys(bellMap).map(Number).filter(Number.isFinite));
    for(let p=1;p<=maxBell;p++) {
      const b=bellMap[p];
      if(!b || !b.Group) continue;
      if(p>last && !usedPeriods.has(p)) {
        // Keep trailing period of an active group (e.g., if last===10, still keep 11 to form 10-11节)
        const existing=byGroup.get(String(b.Group));
        if(!existing) continue;
      }
      const key=String(b.Group);
      if(!byGroup.has(key)) byGroup.set(key,{group:key,part:b.Part||"",periods:[]});
      byGroup.get(key).periods.push(p);
    }
    for(const sec of byGroup.values()) {
      const start=sec.periods[0], end=sec.periods[sec.periods.length-1];
      const hasAnyUsed=sec.periods.some(p=>usedPeriods.has(p));
      // Hide empty single-period lunch gap (e.g. period 5, 11:20-12:00) when no class uses it
      if(sec.periods.length===1 && !hasAnyUsed) continue;
      // Don't show evening sections beyond the student's latest class unless occupied
      if(start>last && !hasAnyUsed) continue;
      sections.push({
        start,
        end,
        periods:sec.periods,
        part:sec.part,
        startTime:bellMap[start]?.Start||"",
        endTime:bellMap[end]?.End||""
      });
    }
    const coveredMax=sections.length ? sections[sections.length-1].end : 0;
    if(last>coveredMax) {
      const extraEnd=coveredMax+Math.ceil((last-coveredMax)/2)*2;
      for(let s=coveredMax+1;s<=extraEnd;s+=2) {
        sections.push({
          start:s,end:s+1,periods:[s,s+1],part:"",
          startTime:bellMap[s]?.Start||"",endTime:bellMap[s+1]?.End||""
        });
      }
    }
  } else {
    const total=Math.ceil(last/2)*2;
    for(let start=1;start<=total;start+=2) {
      sections.push({
        start,
        end:start+1,
        periods:[start,start+1],
        part:bellMap[start]?.Part||"",
        startTime:bellMap[start]?.Start||"",
        endTime:bellMap[start+1]?.End||""
      });
    }
  }
  return sections;
}

function breakInfo(prev,next) {
  const prevPart=prev.part||"", nextPart=next.part||"";
  const gap=(prev.endTime && next.startTime) ? (toMinutes(next.startTime)-toMinutes(prev.endTime)) : 0;
  if((prevPart==="上午" && nextPart==="下午") || (prev.endTime && next.startTime && prev.endTime<="12:30" && next.startTime>="13:30")) {
    return {kind:"lunch",label:"中午休息",shortLabel:"中午休息",start:prev.endTime||"11:10",end:next.startTime||"14:00"};
  }
  if((prevPart==="下午" && nextPart==="晚上") || (prev.endTime && next.startTime && prev.endTime>="16:30" && prev.endTime<="18:30" && next.startTime>="18:30")) {
    return {kind:"dinner",label:"下午休息 · 晚餐",shortLabel:"下午休息",start:prev.endTime||"17:10",end:next.startTime||"19:00"};
  }
  if(prevPart && nextPart && prevPart!==nextPart && gap>=45) {
    return {kind:"rest",label:"课间休息",shortLabel:"休息",start:prev.endTime,end:next.startTime};
  }
  return null;
}

// Group timetable into school-aligned 大节 rows (两节一大节, 四节占两行) with 午休 & 下午休息 dividers.
export function timetable(lessons,bells={}) {
  const days=Array.from({length:7},()=>[]), extra=[];
  const usedPeriods=new Set();
  let last=0;
  for (const lesson of lessons) {
    const day=weekday(lesson.Day);
    const slots=[...new Set(periods(lesson.Period))].sort((a,b)=>a-b);
    if(day<0 || !slots.length){extra.push(lesson);continue;}
    let block;
    for(const p of slots) {
      usedPeriods.add(p);
      if(block && p===block.end+1) block.end=p;
      else {block={lesson,start:p,end:p};days[day].push(block);}
      last=Math.max(last,p);
    }
  }

  const sections=buildSections(last,usedPeriods,bells);
  const periodToRow=new Map();
  const trackHeights=[];
  const rows=[];
  const breaks=[];
  let gridRow=2; // Row 1 is the sticky weekday header (46px)

  for(let i=0;i<sections.length;i++) {
    const sec=sections[i];
    if(i>0) {
      const brk=breakInfo(sections[i-1],sec);
      if(brk) {
        breaks.push({...brk,gridRow});
        trackHeights.push("32px");
        gridRow++;
      }
    }
    const rowStart=gridRow;
    for(const p of sec.periods) {
      periodToRow.set(p,gridRow);
      trackHeights.push("50px");
      gridRow++;
    }
    rows.push({
      index:i+1,
      start:sec.start,
      end:sec.end,
      periods:sec.periods,
      part:sec.part,
      startTime:sec.startTime,
      endTime:sec.endTime,
      gridRow:rowStart,
      span:sec.periods.length
    });
  }

  const columns=days.map(rawBlocks=>{
    rawBlocks.sort((a,b)=>a.start-b.start || b.end-a.end);
    const merged=[];
    for(const block of rawBlocks) {
      const prev=merged.find(m=>m.end+1===block.start && sameLesson(m.lesson,block.lesson) && (block.end-m.start+1)<=4);
      if(prev) {
        prev.end=block.end;
        prev.lesson={...prev.lesson,Period:prev.start+"–"+prev.end+"节",Ends:block.lesson.Ends||prev.lesson.Ends};
      } else {
        merged.push({...block});
      }
    }
    const groups=[];
    let group=null,ends=[];
    for(const block of merged.sort((a,b)=>a.start-b.start || b.end-a.end)) {
      if(!group || block.start>group.end) {
        group={start:block.start,end:block.end,lanes:0,blocks:[]};groups.push(group);ends=[];
      }
      let lane=ends.findIndex(end=>end<block.start);
      if(lane<0)lane=ends.length;
      ends[lane]=block.end;
      group.blocks.push({...block,lane});group.end=Math.max(group.end,block.end);group.lanes=ends.length;
    }
    return groups.map(g=>{
      const gRowStart=periodToRow.get(g.start) ?? (g.start+1);
      const gRowEnd=(periodToRow.get(g.end) ?? (g.end+1))+1;
      const gSpan=Math.max(1,gRowEnd-gRowStart);
      return {
        ...g,
        gridRow:gRowStart,
        rowSpan:gSpan,
        blocks:g.blocks.map(b=>{
          const bStart=periodToRow.get(b.start) ?? (b.start+1);
          const bEnd=(periodToRow.get(b.end) ?? (b.end+1))+1;
          return {...b,relRowStart:bStart-gRowStart+1,relRowSpan:Math.max(1,bEnd-bStart)};
        })
      };
    });
  });

  // Place non-period break-window events (e.g. 12:30 班会, 17:30 交材料) into matching 午休 / 下午休息 cells
  for(const brk of breaks) {
    brk.eventsByDay=Array.from({length:7},()=>[]);
    brk.freeByDay=Array.from({length:7},()=>[`${brk.start}–${brk.end}`]);
  }
  const remainingExtra=[];
  for(const item of extra) {
    const day=weekday(item.Day);
    if(day<0 || !breaks.length) { remainingExtra.push(item); continue; }
    const sMin=toMinutes(item.Starts);
    const pText=String(item.Period||"");
    let targetBrk=null;
    if(sMin!==null) {
      targetBrk=breaks.find(b=>{
        const bs=toMinutes(b.start), be=toMinutes(b.end);
        return bs!==null && be!==null && sMin>=bs && sMin<be;
      });
    }
    if(!targetBrk && /午休|中午/.test(pText)) targetBrk=breaks.find(b=>b.kind==="lunch");
    if(!targetBrk && /下午休|晚餐|傍晚/.test(pText)) targetBrk=breaks.find(b=>b.kind==="dinner");
    if(targetBrk) {
      targetBrk.eventsByDay[day].push(item);
    } else {
      remainingExtra.push(item);
    }
  }
  for(const brk of breaks) {
    for(let d=0;d<7;d++) {
      brk.eventsByDay[d].sort((a,b)=>(toMinutes(a.Starts)??9999)-(toMinutes(b.Starts)??9999));
      brk.freeByDay[d]=computeBreakFreeRanges(brk.start,brk.end,brk.eventsByDay[d]);
    }
  }

  const gridTemplateRows="46px"+(trackHeights.length ? " "+trackHeights.join(" ") : "");
  return {columns,extra:remainingExtra,last,rows,breaks,gridTemplateRows};
}
