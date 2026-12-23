import test from "node:test";
import assert from "node:assert/strict";
import {academicCalendar,buildColorMap,guessTermMonday,campusTime,findNextLesson,formatCountdown,GZ_DEFAULT_BELLS,lessonColorKey,lessonsForView,level,weekNumber,occurs,parseRoomInfo,periods} from "./clock.mjs";
import {timetable} from "./timetable.mjs";
import {CAMPUS_GATES,OFFICIAL_BUILDINGS,buildAmapVoicePrompt,planCampusRoute,trackRouteProgress} from "./campusRouter.mjs";
const calendar={Monday:"2026-09-07",Bells:{1:{Start:"08:00",End:"08:45"},2:{Start:"08:55",End:"09:40"}}};
const lesson={Day:"周四",Period:"1–2节",Weeks:"1-16周(双)"};
const now=time=>campusTime(Date.parse("2026-12-10T"+time+":00+08:00"));
test("上课时刻、课间与下课时刻",()=>{
  for(const [t,state] of [["07:59","weekly"],["08:00","live"],["08:44","live"],["08:45","weekly"],["08:54","weekly"],["08:55","live"],["09:40","weekly"]])
    assert.equal(level(lesson,calendar,now(t)),state,t);
});
test("周次、星期、历史周和未知周次",()=>{
  assert.equal(weekNumber(calendar.Monday,now("08:20").date),14);
  assert.equal(level({...lesson,Day:"周一"},calendar,now("08:20")),"weekly");
  for(const w of ["1-16周(单)","另行通知",""])assert.equal(level({...lesson,Weeks:w},calendar,now("08:20")),"quiet");
  assert.equal(level(lesson,calendar,now("08:20"),13),"quiet");
  assert.equal(level(lesson,{},now("08:20")),"quiet");
  assert.deepEqual(periods("1,3-4节"),[1,3,4]);assert.equal(occurs("1–4周、8–16周(双)",10),true);
});
test("北京时间跨周和课程自带时段",()=>{
  const next=campusTime(Date.parse("2026-12-13T16:00:00Z"));
  assert.equal(next.day,0);assert.equal(next.time,"00:00");assert.equal(weekNumber(calendar.Monday,next.date),15);
  assert.equal(level({...lesson,Starts:"08:00",Ends:"09:00"},{Monday:calendar.Monday},now("08:59")),"live");
  assert.equal(level(lesson,{Monday:calendar.Monday},now("08:59")),"weekly");
});
test("学期周一按日期动态推算：当前学期第14周切第15周，其他年份同样可用",()=>{
  const rules=["12-14周(双),15-16周","14周,19周","15-17周","另行通知"].map(Weeks=>({Weeks}));
  const current=academicCalendar("2026-2027 · 1",{},null);
  assert.equal(current.Monday,"2026-08-31");
  for (const [date,w] of [["2026-12-03",14],["2026-12-06",14],["2026-12-07",15]])assert.equal(weekNumber(current.Monday,date),w);
  assert.deepEqual(lessonsForView(rules,"current",14),[rules[0],rules[1]]);
  assert.deepEqual(lessonsForView(rules,"current",15),[rules[0],rules[2]]);
  assert.deepEqual(lessonsForView(rules,"all",14),rules);
  assert.deepEqual(lessonsForView(rules,"current",null),[]);
  assert.equal(academicCalendar("2026-2027 · 2",{},null).Monday,"2027-02-22");
  assert.equal(guessTermMonday("2031-2032 学年 · 第一学期"),"2031-09-01");
  assert.equal(guessTermMonday("2031-2032 学年 · 第二学期"),"2032-02-23");
  assert.equal(academicCalendar("2026-2027 · 1",{Monday:"2026-09-07"},{}).Monday,"2026-09-07");
});
test("两节、四节、晚课与大节行划分",()=>{
  const lesson=Period=>({Day:"周一",Period});
  const {columns,last,rows}=timetable(["1-2节","5-8节","6-9节","10-13节","1,3节"].map(lesson));
  assert.equal(last,13);
  assert.deepEqual(rows.map(r=>[r.start,r.end]),[[1,2],[3,4],[5,6],[7,8],[9,10],[11,12],[13,14]]);
  assert.deepEqual(columns[0].map(g=>[g.start,g.end,g.lanes]),[[1,2,2],[3,3,1],[5,9,2],[10,13,1]]);
  assert.equal(columns[0][3].blocks.length,1);

  const merged=timetable([
    {Day:"周二",Period:"1-2节",Name:"实训项目",Room:"A101",Teacher:"张老师",Weeks:"1-16周"},
    {Day:"周二",Period:"3-4节",Name:"实训项目",Room:"A101",Teacher:"张老师",Weeks:"1-16周"},
    {Day:"周二",Period:"5-6节",Name:"高等数学",Room:"B202",Teacher:"李老师",Weeks:"1-16周"}
  ]);
  assert.deepEqual(merged.rows.map(r=>[r.start,r.end]),[[1,2],[3,4],[5,6]]);
  assert.deepEqual(merged.columns[1].map(g=>[g.start,g.end,g.blocks[0].lesson.Period]),[[1,4,"1–4节"],[5,6,"5-6节"]]);
});

test("广西职大真实大节排布：午休与下午休息分隔带，自动跳过空第5节",()=>{
  const lessons=[
    {Day:"星期一",Period:"1-2节",Name:"高等数学",Room:"A101",Weeks:"1-16周"},
    {Day:"星期二",Period:"1-4节",Name:"综合实训",Room:"B202",Weeks:"1-16周"},
    {Day:"星期三",Period:"6-7节",Name:"大学英语",Room:"C303",Weeks:"1-16周"},
    {Day:"星期四",Period:"6-9节",Name:"数据结构",Room:"D404",Weeks:"1-16周"},
    {Day:"星期五",Period:"10-13节",Name:"计算机网络",Room:"E505",Weeks:"1-16周"}
  ];
  const {rows,breaks,columns}=timetable(lessons,GZ_DEFAULT_BELLS);
  assert.deepEqual(rows.map(r=>[r.part,r.start,r.end,r.startTime,r.endTime]),[
    ["上午",1,2,"08:00","09:25"],
    ["上午",3,4,"09:45","11:10"],
    ["下午",6,7,"14:00","15:25"],
    ["下午",8,9,"15:45","17:10"],
    ["晚上",10,11,"19:00","20:25"],
    ["晚上",12,13,"20:35","22:00"]
  ]);
  assert.deepEqual(breaks.map(b=>[b.kind,b.start,b.end]),[
    ["lunch","11:10","14:00"],
    ["dinner","17:10","19:00"]
  ]);
  // 6-9节（下午四节）与 10-13节（晚上四节）各完整占 4 个子轨道（2大节），不跨休息带
  assert.equal(columns[3][0].rowSpan,4);
  assert.equal(columns[4][0].rowSpan,4);
});

test("下节课智能预测与特别高亮（凌晨、课中、午休、跨周末）",()=>{
  const cal={Monday:"2026-08-31",Bells:GZ_DEFAULT_BELLS};
  const lessons=[
    {Day:"星期一",Period:"1-2节",Name:"高等数学",Room:"明德楼 201",Weeks:"1-16周"},
    {Day:"星期五",Period:"1-2节",Name:"操作系统",Room:"实训楼 101",Weeks:"1-16周"},
    {Day:"星期五",Period:"3-4节",Name:"软件工程",Room:"实训楼 102",Weeks:"1-16周"},
    {Day:"星期五",Period:"6-7节",Name:"数据库",Room:"实训楼 203",Weeks:"1-16周"}
  ];
  // 1) 周五凌晨 01:30 -> 高亮今天早上的 1-2节（操作系统）
  const dawn=campusTime(Date.parse("2026-12-04T01:30:00+08:00"));
  const nextDawn=findNextLesson(lessons,cal,dawn);
  assert.equal(nextDawn.lesson.Name,"操作系统");
  assert.equal(nextDawn.dayLabel,"今天");
  assert.equal(nextDawn.start,"08:00");
  assert.equal(level(lessons[1],cal,dawn,0,nextDawn),"next");
  assert.equal(level(lessons[2],cal,dawn,0,nextDawn),"weekly");

  // 2) 周四深夜 23:30 -> 高亮明天早上的 1-2节（操作系统）
  const lateNight=campusTime(Date.parse("2026-12-03T23:30:00+08:00"));
  const nextTomorrow=findNextLesson(lessons,cal,lateNight);
  assert.equal(nextTomorrow.lesson.Name,"操作系统");
  assert.equal(nextTomorrow.dayLabel,"明天");
  assert.equal(level(lessons[1],cal,lateNight,0,nextTomorrow),"next");

  // 3) 周五 08:15（正在上 1-2节）-> 1-2节 live，3-4节 next
  const inClass=campusTime(Date.parse("2026-12-04T08:15:00+08:00"));
  const nextAfter=findNextLesson(lessons,cal,inClass);
  assert.equal(nextAfter.lesson.Name,"软件工程");
  assert.equal(level(lessons[1],cal,inClass,0,nextAfter),"live");
  assert.equal(level(lessons[2],cal,inClass,0,nextAfter),"next");

  // 4) 周五晚 22:10（本周课已上完，周末无课）-> 预测下周一 1-2节（第15周）
  const friNight=campusTime(Date.parse("2026-12-04T22:10:00+08:00"));
  const nextMon=findNextLesson(lessons,cal,friNight);
  assert.equal(nextMon.lesson.Name,"高等数学");
  assert.equal(nextMon.week,15);
  assert.equal(nextMon.dayLabel,"下周一");
  assert.equal(formatCountdown(90),"1 小时 30 分钟后");
});

test("12 色防撞色分配器：同天不同课、跨天同课及相邻时段均分配不同颜色",()=>{
  const lessons=[
    {Day:"星期一",Period:"1-2节",Name:"高等数学",Room:"A101",Weeks:"1-16周"},
    {Day:"星期一",Period:"3-4节",Name:"大学英语",Room:"A202",Weeks:"1-16周"},
    {Day:"星期一",Period:"6-7节",Name:"数据结构",Room:"B301",Weeks:"1-16周"},
    {Day:"星期一",Period:"8-9节",Name:"计算机网络",Room:"B302",Weeks:"1-16周"},
    {Day:"星期二",Period:"1-2节",Name:"高等数学",Room:"A101",Weeks:"1-16周"},
    {Day:"星期三",Period:"1-2节",Name:"高等数学",Room:"A101",Weeks:"1-16周"}
  ];
  const map=buildColorMap(lessons);
  const monColors=new Set(lessons.slice(0,4).map(l=>map.get(lessonColorKey(l))));
  assert.equal(monColors.size,4);
  const mathColors=new Set([lessons[0],lessons[4],lessons[5]].map(l=>map.get(lessonColorKey(l))));
  assert.equal(mathColors.size,3);
});

test("广职校内路网零穿模导航：西门/南门至实训2与产教融合楼沿校内道路生成步数与路名",()=>{
  const sx2=OFFICIAL_BUILDINGS["第二实训楼"];
  const r1=planCampusRoute(CAMPUS_GATES.west.lnglat,sx2.lnglat,sx2.entryLngLat);
  assert.ok(r1 && r1.path.length>=4);
  assert.ok(r1.distance>250 && r1.distance<1000);
  assert.ok(r1.steps.some(s=>s.includes("芒果路")));

  const sn=OFFICIAL_BUILDINGS["涉农大楼"];
  const r2=planCampusRoute(CAMPUS_GATES.south.lnglat,sn.lnglat,sn.entryLngLat);
  assert.ok(r2 && r2.path.length>=3);
  assert.ok(r2.steps.some(s=>s.includes("榕树路")));
});

test("广职教室楼层解析：2-1T/2T/3T 实地核验3/4/5楼、未收录阶梯不乱猜、常规房号与自定义校准",()=>{
  assert.equal(parseRoomInfo("2-1T").badge,"3楼阶梯");
  assert.equal(parseRoomInfo("2-2T").badge,"4楼阶梯");
  const t3=parseRoomInfo("2-3T");
  assert.equal(t3.building,"第二教学楼");
  assert.equal(t3.floor,"5楼");
  assert.equal(t3.badge,"5楼阶梯");
  assert.equal(t3.source,"verified");

  // 未收录的带 T 阶梯教室不瞎猜楼层
  const tUnknown=parseRoomInfo("1-2T");
  assert.equal(tUnknown.floor,"");
  assert.equal(tUnknown.badge,"阶梯");

  assert.equal(parseRoomInfo("实训2-412").badge,"4楼");
  assert.equal(parseRoomInfo("第一教学楼 305").badge,"3楼");
  assert.equal(parseRoomInfo("思源楼 1102").badge,"11楼");
  assert.equal(parseRoomInfo("体育场").badge,"");

  const off=parseRoomInfo({Room:"1-2T",Building:"第一教学楼",Floor:"3",RoomType:"阶梯教室"});
  assert.equal(off.floor,"3楼");
  assert.equal(off.source,"official");

  const cus=parseRoomInfo({Room:"2-3T",Floor:"5"},{"2-3T":"5楼西阶梯"});
  assert.equal(cus.badge,"5楼西阶梯");
  assert.equal(cus.source,"custom");
});

test("实时步行导航追踪与高德式语音播报文案（转向、偏航、到达含楼层提示）",()=>{
  const t2=OFFICIAL_BUILDINGS["第二教学楼"];
  const plan=planCampusRoute(CAMPUS_GATES.west.lnglat,t2.lnglat,t2.entryLngLat);
  assert.ok(plan && plan.maneuvers.length>=3);
  assert.equal(plan.maneuvers[0].action,"start");
  assert.equal(plan.maneuvers[plan.maneuvers.length-1].action,"arrive");

  const pStart=trackRouteProgress(plan.path[0],plan);
  assert.equal(pStart.arrived,false);
  assert.equal(pStart.offRoute,false);
  assert.ok(pStart.remainingMeters>=plan.distance-10);
  assert.ok(pStart.nextManeuver && pStart.distToNext>0);

  // 偏离路线约 60 米 -> 触发偏航
  const offPt=[plan.path[1][0],plan.path[1][1]+0.0006];
  const pOff=trackRouteProgress(offPt,plan);
  assert.equal(pOff.offRoute,true);
  assert.ok(pOff.offRouteMeters>=32);

  // 接近终点 -> 触发到达
  const pEnd=trackRouteProgress(plan.path[plan.path.length-1],plan);
  assert.equal(pEnd.arrived,true);
  assert.equal(pEnd.remainingMeters,0);

  // 语音文案验证
  const vStart=buildAmapVoicePrompt("start",{destName:"第二教学楼",distance:plan.distance,mins:plan.mins,firstRoad:plan.maneuvers[0].road,firstDir:plan.maneuvers[0].dir});
  assert.ok(vStart.includes("开始步行导航") && vStart.includes("第二教学楼"));
  const vTurn=buildAmapVoicePrompt("preview",{destName:"第二教学楼",maneuver:{action:"right",label:"右转",road:"博雅路"},dist:38});
  assert.equal(vTurn,"前方 40 米准备右转，进入博雅路。");
  const vArrive=buildAmapVoicePrompt("arrive",{destName:"第二教学楼",floor:"5楼阶梯教室"});
  assert.ok(vArrive.includes("已到达目的地第二教学楼") && vArrive.includes("5楼阶梯教室"));
});

test("Word (.docx) 零依赖文本提取器：支持段落、表格与未压缩 ZIP 流解析", async () => {
  const { extractTextFromDocxXml, extractDocxArrayBuffer } = await import("./utils/docReader.mjs");
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>广职课表实验报告</w:t></w:r></w:p>
        <w:p><w:r><w:t>重点内容：A &amp; B</w:t></w:r></w:p>
      </w:body>
    </w:document>`;
  const txt = extractTextFromDocxXml(sampleXml);
  assert.ok(txt.includes("广职课表实验报告"));
  assert.ok(txt.includes("重点内容：A & B"));

  // Build a minimal valid ZIP (store method=0) containing word/document.xml
  const nameBytes = new TextEncoder().encode("word/document.xml");
  const dataBytes = new TextEncoder().encode(sampleXml);
  const localSize = 30 + nameBytes.length + dataBytes.length;
  const cdSize = 46 + nameBytes.length;
  const total = localSize + cdSize + 22;
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  // Local file header
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(4, 20, true);
  v.setUint16(8, 0, true); // method 0 (store)
  v.setUint32(18, dataBytes.length, true);
  v.setUint32(22, dataBytes.length, true);
  v.setUint16(26, nameBytes.length, true);
  u8.set(nameBytes, 30);
  u8.set(dataBytes, 30 + nameBytes.length);
  // Central directory header
  const cdOff = localSize;
  v.setUint32(cdOff, 0x02014b50, true);
  v.setUint16(cdOff + 4, 20, true);
  v.setUint16(cdOff + 6, 20, true);
  v.setUint16(cdOff + 10, 0, true);
  v.setUint32(cdOff + 20, dataBytes.length, true);
  v.setUint32(cdOff + 24, dataBytes.length, true);
  v.setUint16(cdOff + 28, nameBytes.length, true);
  v.setUint32(cdOff + 42, 0, true);
  u8.set(nameBytes, cdOff + 46);
  // EOCD
  const eocdOff = cdOff + cdSize;
  v.setUint32(eocdOff, 0x06054b50, true);
  v.setUint16(eocdOff + 8, 1, true);
  v.setUint16(eocdOff + 10, 1, true);
  v.setUint32(eocdOff + 12, cdSize, true);
  v.setUint32(eocdOff + 16, cdOff, true);

  const extracted = await extractDocxArrayBuffer(buf);
  assert.ok(extracted.includes("广职课表实验报告"));
  assert.ok(extracted.includes("A & B"));

  const { buildDocxBytes, editDocxInPlace } = await import("./utils/docxBuilder.mjs");
  const built = buildDocxBytes({
    title: "平陆运河调研报告",
    content: "# 一、背景\n平陆运河是西部陆海新通道骨干工程。\n- 缩短航程 **560 公里**\n\n| 项目 | 状态 |\n| --- | --- |\n| 航道 | 建设中 |"
  });
  const builtText = await extractDocxArrayBuffer(built.buffer);
  assert.ok(builtText.includes("平陆运河调研报告"));
  assert.ok(builtText.includes("560 公里"));
  assert.ok(builtText.includes("建设中"));

  const edited = await editDocxInPlace(built.buffer, [{ find: "建设中", replace: "已通航" }]);
  assert.equal(edited.appliedCount, 1);
  const editedText = await extractDocxArrayBuffer(edited.bytes.buffer);
  assert.ok(editedText.includes("已通航"));
  assert.ok(!editedText.includes("建设中"));
});

test("部分学校作息逐节兜底：校方时刻、手动覆盖、缺失节次和晚课",()=>{
  const school={Monday:"2026-09-07",Bells:{1:{Start:"08:20",End:"09:00",Group:"A"},3:{Start:"09:50"},14:{Start:"22:05",End:"22:40",Part:"夜间"}}};
  const cal=academicCalendar("2026-2027 · 1",school,{Bells:{1:{End:"09:05"},5:null}});
  assert.deepEqual(cal.Bells[1],{Start:"08:20",End:"09:05",Group:"A",Part:"上午"});
  assert.deepEqual(cal.Bells[2],GZ_DEFAULT_BELLS[2]);
  assert.equal(cal.Bells[3].Start,"09:50");
  assert.equal(cal.Bells[3].End,GZ_DEFAULT_BELLS[3].End);
  assert.deepEqual(cal.Bells[5],GZ_DEFAULT_BELLS[5]);
  assert.deepEqual(cal.Bells[10],GZ_DEFAULT_BELLS[10]);
  assert.equal(cal.Bells[14].End,"22:40");
  assert.equal(cal.Monday,"2026-09-07");
  assert.equal(school.Bells[2],undefined);
});

test("非法或倒序的内网作息不会污染可用的默认时段",()=>{
  const cal=academicCalendar("2026-2027 · 1",{Bells:{1:{Start:"09:10",End:"99:99"}}},null);
  assert.deepEqual(cal.Bells[1],GZ_DEFAULT_BELLS[1]);
});
