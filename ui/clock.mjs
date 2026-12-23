const dayMs=86400000;

// 广西职业技术大学官方内网作息表（来自教务系统 xskbcx_cxRjc.html）
export const GZ_DEFAULT_BELLS={
  1:{Start:"08:00",End:"08:40",Group:"1",Part:"上午"},
  2:{Start:"08:45",End:"09:25",Group:"1",Part:"上午"},
  3:{Start:"09:45",End:"10:25",Group:"2",Part:"上午"},
  4:{Start:"10:30",End:"11:10",Group:"2",Part:"上午"},
  5:{Start:"11:20",End:"12:00",Group:"3",Part:"上午"},
  6:{Start:"14:00",End:"14:40",Group:"4",Part:"下午"},
  7:{Start:"14:45",End:"15:25",Group:"4",Part:"下午"},
  8:{Start:"15:45",End:"16:25",Group:"5",Part:"下午"},
  9:{Start:"16:30",End:"17:10",Group:"5",Part:"下午"},
  10:{Start:"19:00",End:"19:40",Group:"6",Part:"晚上"},
  11:{Start:"19:45",End:"20:25",Group:"6",Part:"晚上"},
  12:{Start:"20:35",End:"21:15",Group:"7",Part:"晚上"},
  13:{Start:"21:20",End:"22:00",Group:"7",Part:"晚上"}
};

export function campusTime(ms=Date.now()) {
  const d=new Date(ms+8*3600000);
  return {day:(d.getUTCDay()+6)%7, date:d.toISOString().slice(0,10), time:d.toISOString().slice(11,16)};
}
export function weekNumber(first,date) {
  if (!first) return null;
  const diff=(Date.parse(date+"T00:00:00Z")-Date.parse(first+"T00:00:00Z"))/dayMs;
  return Number.isFinite(diff) ? Math.floor(diff/7)+1 : null;
}
// Snap a configured semester start date to the Monday of that week.
export function mondayOfDate(value) {
  const s=String(value||"").trim();
  const m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if(!m) return "";
  const [y,mo,d]=[Number(m[1]),Number(m[2]),Number(m[3])];
  const dt=new Date(Date.UTC(y,mo-1,d));
  if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d) return "";
  const offset=(dt.getUTCDay()+6)%7;
  return new Date(dt.getTime()-offset*dayMs).toISOString().slice(0,10);
}
function addDays(dateStr,offset) {
  const ms=Date.parse(dateStr+"T00:00:00Z")+offset*dayMs;
  return new Date(ms).toISOString().slice(0,10);
}
export function weekDates(monday,week) {
  if(!monday || !Number.isInteger(week) || week<1) return [];
  const startOffset=(week-1)*7;
  return Array.from({length:7},(_,i)=>{
    const iso=addDays(monday,startOffset+i);
    return {iso,short:iso.slice(5).replace("-","/")};
  });
}
export const PALETTE_COUNT=14;
export function courseToneIndex(name,day=-1) {
  let h=0;
  const s=String(name||"")+(day>=0?"#"+day:"");
  for(let i=0;i<s.length;i++) h=(h*31+s.charCodeAt(i))>>>0;
  return h%PALETTE_COUNT;
}
export function lessonColorKey(lesson) {
  return [weekday(lesson?.Day),periods(lesson?.Period)[0]||0,lesson?.Starts||"",lesson?.Name||"",lesson?.Room||"",lesson?.Weeks||""].join("|");
}
// Zero-repeat 14-hue allocator for visible week: guarantees every lesson in a normal week gets a unique vivid color.
export function buildColorMap(lessons) {
  const map=new Map();
  if(!Array.isArray(lessons) || !lessons.length) return map;
  const items=lessons.map(l=>({
    lesson:l,
    key:lessonColorKey(l),
    day:weekday(l.Day),
    p0:periods(l.Period)[0]||0,
    name:String(l.Name||"").trim()
  })).sort((a,b)=>a.day-b.day || a.p0-b.p0 || a.name.localeCompare(b.name));

  const dayColors=Array.from({length:8},()=>new Set());
  const courseColors=new Map();
  const slotColor=new Map();
  const globalCounts=Array(PALETTE_COUNT).fill(0);

  // Hue families so adjacent blocks avoid even visually close families:
  // 0=blue, 1=red/crimson, 2=gold/amber, 3=violet/purple, 4=cyan/teal, 5=pink/magenta, 6=brown/terracotta, 7=slate
  const family=[0,1,2,3,4,5,6,5,7,1,0,3,6,7];

  for(const item of items) {
    if(map.has(item.key)) continue;
    const dIdx=item.day>=0 && item.day<7 ? item.day : 7;
    const slotGrp=Math.floor((item.p0-1)/2);
    const seed=courseToneIndex(item.name,item.day);
    const usedByCourse=courseColors.get(item.name) || new Set();
    const prevDayColor=dIdx>0 ? slotColor.get(`${dIdx-1}:${slotGrp}`) : -1;
    const nextDayColor=dIdx<6 ? slotColor.get(`${dIdx+1}:${slotGrp}`) : -1;
    const aboveColor=slotGrp>0 ? slotColor.get(`${dIdx}:${slotGrp-1}`) : -1;

    let best=seed, bestScore=Infinity;
    for(let offset=0;offset<PALETTE_COUNT;offset++) {
      const c=(seed+offset)%PALETTE_COUNT;
      let score=globalCounts[c]*2500;
      if(dayColors[dIdx].has(c)) score+=5000;
      if(usedByCourse.has(c)) score+=1200;
      if(c===prevDayColor || c===nextDayColor) score+=800;
      if(c===aboveColor) score+=800;
      if(aboveColor>=0 && family[c]===family[aboveColor]) score+=260;
      if(prevDayColor>=0 && family[c]===family[prevDayColor]) score+=220;
      if(score<bestScore) { bestScore=score; best=c; }
    }
    map.set(item.key,best);
    dayColors[dIdx].add(best);
    if(!courseColors.has(item.name)) courseColors.set(item.name,new Set());
    courseColors.get(item.name).add(best);
    slotColor.set(`${dIdx}:${slotGrp}`,best);
    globalCounts[best]++;
  }
  return map;
}

// Apple Calendar style course-stable color allocator: same course name keeps a consistent color across the week.
export function buildCourseColorMap(lessons) {
  const map=new Map();
  if(!Array.isArray(lessons) || !lessons.length) return map;
  const byName=new Map();
  for(const l of lessons) {
    const name=String(l?.Name||"").trim();
    if(!name) continue;
    if(!byName.has(name)) byName.set(name,{name,days:new Set(),count:0});
    const entry=byName.get(name);
    const d=weekday(l.Day);
    if(d>=0) entry.days.add(d);
    entry.count++;
  }
  const courses=[...byName.values()].sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name));
  const usedGlobal=Array(PALETTE_COUNT).fill(0);
  const dayUsed=Array.from({length:7},()=>new Set());
  const nameToColor=new Map();
  for(const c of courses) {
    const seed=courseToneIndex(c.name,-1);
    let best=seed, bestScore=Infinity;
    for(let off=0;off<PALETTE_COUNT;off++) {
      const idx=(seed+off)%PALETTE_COUNT;
      let score=usedGlobal[idx]*1000;
      for(const d of c.days) {
        if(dayUsed[d].has(idx)) score+=3000;
      }
      if(score<bestScore) { bestScore=score; best=idx; }
    }
    nameToColor.set(c.name,best);
    usedGlobal[best]++;
    for(const d of c.days) dayUsed[d].add(best);
  }
  for(const l of lessons) {
    const name=String(l?.Name||"").trim();
    if(nameToColor.has(name)) map.set(lessonColorKey(l),nameToColor.get(name));
  }
  return map;
}

export function nowRowPosition(nowTime, rows, breaks) {
  const nowMin=toMinutes(nowTime);
  if(nowMin===null || !Array.isArray(rows) || !rows.length) return null;
  for(const r of rows) {
    const s=toMinutes(r.startTime), e=toMinutes(r.endTime);
    if(s!==null && e!==null && nowMin>=s && nowMin<=e) {
      const ratio=e>s ? (nowMin-s)/(e-s) : 0;
      return {gridRow:r.gridRow, span:r.span, ratio:Math.max(0,Math.min(1,ratio))};
    }
  }
  for(const b of (breaks||[])) {
    const s=toMinutes(b.start), e=toMinutes(b.end);
    if(s!==null && e!==null && nowMin>=s && nowMin<=e) {
      const ratio=e>s ? (nowMin-s)/(e-s) : 0.5;
      return {gridRow:b.gridRow, span:1, ratio:Math.max(0.08,Math.min(0.92,ratio))};
    }
  }
  return null;
}
function toMinutes(hhmm) {
  const m=String(hhmm||"").match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1])*60+Number(m[2]) : null;
}

// 校历兜底：仅当教务未返回 Clock.Monday 且用户未配置日期时，按学期名称动态推算第 1 周周一。
export function guessTermMonday(term) {
  const s=String(term||"").trim();
  const m=s.match(/(\d{4})\s*[-–—]\s*(\d{4})/);
  if(!m) return null;
  const y=Number(m[1]);
  const second=/(?:第二学期|第2学期|·\s*2$|\|\s*2$)/.test(s);
  return mondayOfDate(second?`${y+1}-02-23`:`${y}-09-01`) || null;
}

export function academicCalendar(term,school,manual) {
  const confirmed=guessTermMonday(term);
  const schoolBells=school?.Bells||{};
  const manualBells=manual?.Bells||{};
  // A partial response must not blank out the rest of the school day.
  // Keep school data (including the same-term cache from the sync layer) ahead of defaults.
  const merged={};
  const periods=new Set([...Object.keys(GZ_DEFAULT_BELLS),...Object.keys(schoolBells),...Object.keys(manualBells)]);
  const time=value=>typeof value==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)?value:null;
  for(const k of periods) {
    const manual=manualBells[k], official=schoolBells[k], fallback=GZ_DEFAULT_BELLS[k];
    if(!manual&&!official&&!fallback) continue;
    const times=[manual,official,fallback];
    let Start=times.map(it=>time(it?.Start)).find(Boolean);
    let End=times.map(it=>time(it?.End)).find(Boolean);
    if(Start&&End&&End<=Start){
      const valid=times.find(it=>time(it?.Start)&&time(it?.End)&&it.Start<it.End);
      Start=valid?.Start; End=valid?.End;
    }
    merged[k]={Start,End,Group:manual?.Group||official?.Group||fallback?.Group,Part:manual?.Part||official?.Part||fallback?.Part};
  }
  return {
    Monday:manual?.Monday || school?.Monday || confirmed,
    Bells:merged
  };
}
export function lessonsForView(lessons,view,week) {
  if(view==="all") return lessons;
  const selected=view==="current"?week:Number(view);
  return lessons.filter(lesson=>occurs(lesson.Weeks,selected)===true);
}
export function weekday(day) {
  const d=String(day||"").trim().replace(/^(星期|礼拜|周)/,"").replace("天","日");
  if (/^[1-7]$/.test(d)) return Number(d)-1;
  return d.length===1 ? "一二三四五六日".indexOf(d) : -1;
}
export function occurs(rule,week) {
  if (!Number.isInteger(week)) return null;
  if (week<1) return false;
  let unknown=false;
  for (const part of String(rule||"").replace(/\s/g,"").split(/[,，、;；]/)) {
    if (part==="每周" || part==="全周") return true;
    const m=part.match(/^第?(\d+)(?:[-~～—–至](\d+))?周?(?:[（(]?([单双])周?[）)]?)?$/);
    if (!m) {unknown=true;continue;}
    const [,a,b,parity]=m;
    if (week>=+a && week<=+(b||a) && (!parity || (parity==="单")===(week%2===1))) return true;
  }
  return unknown ? null : false;
}
export function periods(text) {
  const result=[];
  const prefix=String(text||"").replace(/[（(]\s*\d{1,2}[:：].*$/,"");
  for (const part of prefix.replace(/第|节|\s/g,"").split(/[,，、]/)) {
    const m=part.match(/^(\d+)(?:[-~～—–至](\d+))?$/);
    if(!m) continue;
    const start=+m[1],end=+(m[2]||m[1]);
    if(start<1 || end>40) continue;
    for(let p=start;p<=end;p++) result.push(p);
  }
  return result;
}
export function lessonKey(lesson) {
  return [weekday(lesson?.Day),periods(lesson?.Period).join(","),lesson?.Starts||"",lesson?.Name||"",lesson?.Room||"",lesson?.Weeks||""].join("|");
}
export function lessonStartTime(lesson,calendar) {
  const ps=periods(lesson?.Period);
  for(const p of ps) {
    if(calendar?.Bells?.[p]?.Start) return calendar.Bells[p].Start;
  }
  return lesson?.Starts || null;
}
export function lessonEndTime(lesson,calendar) {
  const ps=periods(lesson?.Period);
  for(let i=ps.length-1;i>=0;i--) {
    if(calendar?.Bells?.[ps[i]]?.End) return calendar.Bells[ps[i]].End;
  }
  return lesson?.Ends || null;
}
export function findNextLesson(lessons,calendar,now) {
  if(!calendar?.Monday || !Array.isArray(lessons) || !lessons.length || !now?.date || !now?.time) return null;
  const currentWeek=weekNumber(calendar.Monday,now.date);
  const nowMin=toMinutes(now.time);
  if(nowMin===null) return null;
  for(let offset=0;offset<=28;offset++) {
    const date=addDays(now.date,offset);
    const day=(now.day+offset)%7;
    const week=weekNumber(calendar.Monday,date);
    if(!Number.isInteger(week) || week<1) continue;
    const hits=[];
    for(const lesson of lessons) {
      if(weekday(lesson.Day)!==day) continue;
      if(occurs(lesson.Weeks,week)!==true) continue;
      const start=lessonStartTime(lesson,calendar);
      if(!start) continue;
      if(offset===0 && start<=now.time) continue;
      const ps=periods(lesson.Period);
      hits.push({lesson,start,end:lessonEndTime(lesson,calendar),firstPeriod:ps[0]||99});
    }
    if(hits.length) {
      hits.sort((a,b)=>a.start.localeCompare(b.start) || a.firstPeriod-b.firstPeriod);
      const firstStart=hits[0].start;
      const earliest=hits.filter(h=>h.start===firstStart);
      const startMin=toMinutes(firstStart);
      const minutesUntil=offset*1440+(startMin-nowMin);
      const dayNames="一二三四五六日";
      let dayLabel="";
      if(offset===0) dayLabel="今天";
      else if(offset===1) dayLabel="明天";
      else if(offset===2) dayLabel="后天";
      else if(currentWeek!==null && week===currentWeek) dayLabel="本周"+dayNames[day];
      else if(currentWeek!==null && week===currentWeek+1) dayLabel="下周"+dayNames[day];
      else dayLabel=`第 ${week} 周 周${dayNames[day]}`;
      return {
        lesson:earliest[0].lesson,
        lessons:earliest.map(h=>h.lesson),
        keys:new Set(earliest.map(h=>lessonKey(h.lesson))),
        date,
        day,
        week,
        start:firstStart,
        end:earliest[0].end,
        offset,
        minutesUntil,
        dayLabel
      };
    }
  }
  return null;
}
export function formatCountdown(minutesUntil) {
  if(!Number.isFinite(minutesUntil) || minutesUntil<=0) return "即将开始";
  if(minutesUntil<60) return `${minutesUntil} 分钟后`;
  const hours=Math.floor(minutesUntil/60);
  const mins=minutesUntil%60;
  if(hours<24) return mins ? `${hours} 小时 ${mins} 分钟后` : `${hours} 小时后`;
  const days=Math.floor(hours/24);
  const remH=hours%24;
  return remH ? `${days} 天 ${remH} 小时后` : `${days} 天后`;
}
function matchesNext(lesson,nextInfo) {
  if(!nextInfo) return false;
  if(nextInfo.keys?.has(lessonKey(lesson))) return true;
  const d=weekday(lesson?.Day), p0=periods(lesson?.Period)[0];
  return (nextInfo.lessons||[]).some(n=>
    weekday(n.Day)===d && periods(n.Period)[0]===p0 &&
    (n.Name||"")===(lesson?.Name||"") && (n.Room||"")===(lesson?.Room||"") && (n.Weeks||"")===(lesson?.Weeks||"")
  );
}
export function level(lesson,calendar,now,view=0,nextInfo=null) {
  const week=weekNumber(calendar.Monday,now.date);
  let base="weekly";
  if ((view && view!==week) || occurs(lesson.Weeks,week)!==true) {
    base="quiet";
  } else if (weekday(lesson.Day)===now.day) {
    const slots=periods(lesson.Period).map(p=>calendar.Bells?.[p]);
    if(slots.length && slots.every(s=>s?.Start && s.End)) {
      base=slots.some(s=>s.Start<=now.time && now.time<s.End) ? "live" : "weekly";
    } else if(slots.some(s=>s?.Start && s.End && s.Start<=now.time && now.time<s.End)) {
      base="live";
    } else if(lesson.Starts && lesson.Ends && lesson.Starts<=now.time && now.time<lesson.Ends) {
      base="live";
    }
  }
  if(base==="live") return "live";
  if(matchesNext(lesson,nextInfo)) {
    const targetWeek=view===0 ? week : view;
    if(targetWeek===-1 || targetWeek===nextInfo.week) return "next";
  }
  return base;
}

const CN_NUM={一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
const OUTDOOR_RE=/体育场|田径场|操场|足球场|篮球场|排球场|网球场|室外|户外|跑道/;

function normalizeFloorLabel(raw) {
  const s=String(raw||"").trim();
  if(!s) return "";
  if(/^负?\d+楼$/.test(s)) return s;
  let m=s.match(/^(?:B|负|地下)([1-5])(?:楼|层|F)?$/i);
  if(m) return `负${m[1]}楼`;
  m=s.match(/^0?(\d{1,2})(?:楼|层|F)?$/i);
  if(m) {
    const n=Number(m[1]);
    return (n>=1 && n<=25) ? `${n}楼` : "";
  }
  m=s.match(/^([一二三四五六七八九十])(?:楼|层)?$/);
  if(m && CN_NUM[m[1]]) return `${CN_NUM[m[1]]}楼`;
  return s.length<=8 ? s : "";
}

function guessBuildingShort(room, explicitBuilding) {
  const src=String(explicitBuilding||room||"").trim();
  if(!src) return "";
  if(/第一教学楼|1号教学楼|1教|一教|^1\s*[-－—_]/.test(src)) return "第一教学楼";
  if(/第二教学楼|2号教学楼|2教|二教|^2\s*[-－—_]/.test(src)) return "第二教学楼";
  if(/第三教学楼|3号教学楼|3教|三教|^3\s*[-－—_]/.test(src)) return "第三教学楼";
  if(/综合实训/.test(src)) return "综合实训楼";
  if(/第一实训|1号实训|实训[1一]/.test(src)) return "第一实训楼";
  if(/第二实训|2号实训|实训[2二]/.test(src)) return "第二实训楼";
  if(/涉农|产教融合/.test(src)) return "涉农大楼";
  if(/思源/.test(src)) return "思源楼";
  if(/综合楼/.test(src)) return "综合楼";
  if(/图书信息|图书馆|图信/.test(src)) return "图书信息大楼";
  if(/博闻/.test(src)) return "博闻楼";
  if(/文体馆|体育馆/.test(src)) return "文体馆";
  if(/游泳馆/.test(src)) return "游泳馆";
  return String(explicitBuilding||"").trim();
}

// 广西职大已实地核验的特殊阶梯教室楼层对照表（绝不瞎猜未核验的 x-yT 楼层）
const KNOWN_SPECIAL_FLOORS={
  "2-1T": { building: "第二教学楼", floor: "3楼", badge: "3楼阶梯", roomType: "阶梯教室" },
  "二教1T": { building: "第二教学楼", floor: "3楼", badge: "3楼阶梯", roomType: "阶梯教室" },
  "2教1T": { building: "第二教学楼", floor: "3楼", badge: "3楼阶梯", roomType: "阶梯教室" },
  "第二教学楼1T": { building: "第二教学楼", floor: "3楼", badge: "3楼阶梯", roomType: "阶梯教室" },
  "2-2T": { building: "第二教学楼", floor: "4楼", badge: "4楼阶梯", roomType: "阶梯教室" },
  "二教2T": { building: "第二教学楼", floor: "4楼", badge: "4楼阶梯", roomType: "阶梯教室" },
  "2教2T": { building: "第二教学楼", floor: "4楼", badge: "4楼阶梯", roomType: "阶梯教室" },
  "第二教学楼2T": { building: "第二教学楼", floor: "4楼", badge: "4楼阶梯", roomType: "阶梯教室" },
  "2-3T": { building: "第二教学楼", floor: "5楼", badge: "5楼阶梯", roomType: "阶梯教室" },
  "二教3T": { building: "第二教学楼", floor: "5楼", badge: "5楼阶梯", roomType: "阶梯教室" },
  "2教3T": { building: "第二教学楼", floor: "5楼", badge: "5楼阶梯", roomType: "阶梯教室" },
  "第二教学楼3T": { building: "第二教学楼", floor: "5楼", badge: "5楼阶梯", roomType: "阶梯教室" }
};

// 解析广职教室楼层与楼栋信息（优先级：用户手动校准 > 教务官方 Floor 字段 > 已核验特殊教室表 > 明确楼层词 > 3/4位房号）
export function parseRoomInfo(lessonOrRoom, customFloors={}) {
  const isObj=lessonOrRoom && typeof lessonOrRoom==="object";
  const room=String(isObj ? (lessonOrRoom.Room||"") : (lessonOrRoom||"")).trim();
  const explicitBuilding=isObj ? String(lessonOrRoom.Building||"").trim() : "";
  const explicitFloor=isObj ? String(lessonOrRoom.Floor||"").trim() : "";
  const roomType=isObj ? String(lessonOrRoom.RoomType||"").trim() : "";
  const building=guessBuildingShort(room, explicitBuilding);

  if(!room) return { room:"", building, floor:"", badge:"", roomType, source:"none", fullHint:"" };

  const customKey=room.replace(/\s+/g,"");
  const normKey=customKey.replace(/[－—_]/g,"-").toUpperCase();
  if(customFloors && (customFloors[customKey] || customFloors[normKey])) {
    const f=String(customFloors[customKey] || customFloors[normKey]).trim();
    return {
      room, building, floor:f, badge:f, roomType, source:"custom",
      fullHint:[building, f, roomType].filter(Boolean).join(" · ")
    };
  }

  // 1. 教务系统官方下发的楼层字段（lc / lch / cdlc）
  const officialFloor=normalizeFloorLabel(explicitFloor);
  if(officialFloor) {
    const isTiered=/阶梯|梯形/.test(roomType) || /T$/i.test(room);
    return {
      room, building, floor:officialFloor, badge:officialFloor,
      roomType:roomType || (isTiered ? "阶梯教室" : ""), source:"official",
      fullHint:[building, officialFloor, roomType || (isTiered ? "阶梯教室" : "")].filter(Boolean).join(" · ")
    };
  }

  // 2. 广西职大已核验特殊教室对照表（如 2-3T -> 二教 5楼阶梯）
  const known=KNOWN_SPECIAL_FLOORS[normKey];
  if(known) {
    return {
      room,
      building: building || known.building,
      floor: known.floor,
      badge: known.badge,
      roomType: roomType || known.roomType,
      source: "verified",
      fullHint: [building || known.building, known.floor, roomType || known.roomType].filter(Boolean).join(" · ")
    };
  }

  // 3. 室外场地不标楼层
  if(OUTDOOR_RE.test(room)) {
    return { room, building, floor:"", badge:"", roomType, source:"outdoor", fullHint:building||room };
  }

  // 4. 教室名本身明确写出楼层（如 3楼 / 三层 / 4F / B1）
  const explicitMatch=room.match(/(?:B|负|地下)([1-5])(?:楼|层|F)?/i) || room.match(/(?:^|[^\d])([1-9]|1\d)\s*(?:楼|层|F)(?![\da-z])/i) || room.match(/([一二三四五六七八九十])[楼层]/);
  if(explicitMatch) {
    const f=normalizeFloorLabel(explicitMatch[0].replace(/^[^\d一二三四五六七八九十B负地下]+/i,""));
    if(f) {
      return {
        room, building, floor:f, badge:f, roomType, source:"explicit",
        fullHint:[building, f, roomType].filter(Boolean).join(" · ")
      };
    }
  }

  // 5. 未收录楼层的带 T 阶梯教室（数字是序号而非楼层，绝不误猜，标明「阶梯教室」并支持详情页校准）
  const tieredMatch=room.match(/(?:^|[-－—_\s教楼训])([1-9])\s*[Tt](?:[^\da-z]|$)/);
  if(tieredMatch) {
    const typeLabel=roomType || "阶梯教室";
    return {
      room, building, floor:"", badge:"阶梯", roomType:typeLabel, source:"tiered_unknown",
      fullHint:[building, `${typeLabel}（楼层未收录，可点右侧校准）`].filter(Boolean).join(" · ")
    };
  }

  // 5. 常规 3 位或 4 位教室门牌号（如 实训2-412 -> 4楼，第一教学楼 305 -> 3楼，思源楼 1102 -> 11楼；排除 101栋 宿舍号）
  const stripped=room
    .replace(/第?[一二三四五六七八九十\d]+(?:号)?(?:教学楼|实训楼|食堂|区)/g," ")
    .replace(/(?:实训|教学楼|教|楼)[一二三四五六七八九十\d]+\s*[-－—_]?/g," ")
    .replace(/^\d\s*[-－—_]\s*/," ");
  const numMatch=stripped.match(/(?<!\d)([1-9]\d{2,3})(?!\s*栋|\d)/);
  if(numMatch) {
    const code=numMatch[1];
    const floorNum=code.length===4 ? Number(code.slice(0,2)) : Number(code.slice(0,1));
    if(floorNum>=1 && floorNum<=20) {
      const f=`${floorNum}楼`;
      return {
        room, building, floor:f, badge:f, roomType, source:"roomNumber",
        fullHint:[building, f, roomType].filter(Boolean).join(" · ")
      };
    }
  }

  return { room, building, floor:"", badge:"", roomType, source:"unknown", fullHint:[building, roomType].filter(Boolean).join(" · ") };
}
