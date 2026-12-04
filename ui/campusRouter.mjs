// 广西职业技术大学（2026 版官网校园平面图）专属校内路网与零穿模步行导航引擎
// 所有节点均按 2200x1437 官网彩图灰线道路中轴线像素精确换算至 GCJ-02 坐标，确保导航折线严格贴合校内道路不穿楼。

export const OVERLAY_W = 2200;
export const OVERLAY_H = 1437;
export const OFFICIAL_OVERLAY_BOUNDS = [[108.23252, 22.57506], [108.24192, 22.58215]];

export function pxToLngLat(px, py) {
  const [[swLng, swLat], [neLng, neLat]] = OFFICIAL_OVERLAY_BOUNDS;
  const lng = swLng + (px / OVERLAY_W) * (neLng - swLng);
  const lat = neLat - (py / OVERLAY_H) * (neLat - swLat);
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}

export function distMeters(a, b) {
  const R = 6371000;
  const dLat = (b[1] - a[1]) * Math.PI / 180;
  const dLon = (b[0] - a[0]) * Math.PI / 180;
  const lat1 = a[1] * Math.PI / 180;
  const lat2 = b[1] * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function isInsideCampus(lnglat) {
  if (!Array.isArray(lnglat) || lnglat.length < 2) return false;
  const [[swLng, swLat], [neLng, neLat]] = OFFICIAL_OVERLAY_BOUNDS;
  return lnglat[0] >= swLng - 0.0005 && lnglat[0] <= neLng + 0.0005 &&
         lnglat[1] >= swLat - 0.0005 && lnglat[1] <= neLat + 0.0005;
}

// 28 栋官方楼栋：pinPx 为建筑中心点，entryNode 为对应道路入口节点（确保终点从路边进入不穿楼）
const RAW_BUILDINGS = {
  "第一教学楼": { name: "第一教学楼", sub: "芒果路北侧", pinPx: [995, 435], entryPx: [995, 470], aliases: ["1教","一教","1号教学楼","第一教学楼"] },
  "第二教学楼": { name: "第二教学楼", sub: "芒果路与博雅路之间 · 孔子广场东侧", pinPx: [995, 525], entryPx: [995, 470], aliases: ["2教","二教","2号教学楼","第二教学楼","孔子广场"] },
  "第三教学楼": { name: "第三教学楼", sub: "艺术设计学院 · 一教北侧", pinPx: [995, 300], entryPx: [918, 300], aliases: ["3教","三教","3号教学楼","第三教学楼","艺术设计学院"] },
  "第一实训楼": { name: "第一实训楼", sub: "农业工程学院 · 二食堂南侧", pinPx: [810, 315], entryPx: [810, 355], aliases: ["实训1","实训一","1号实训楼","第一实训楼","农业工程学院"] },
  "第二实训楼": { name: "第二实训楼", sub: "商学院 · 二教东侧 / 图书馆西侧", pinPx: [1245, 530], entryPx: [1245, 470], aliases: ["实训2","实训二","2号实训楼","第二实训楼","商学院"] },
  "综合实训楼": { name: "综合实训楼", sub: "三教北侧 · 北苑路北", pinPx: [1005, 175], entryPx: [918, 175], aliases: ["综合实训","综合实训楼"] },
  "思源楼": { name: "思源楼", sub: "人工智能 / 物流 / 传媒 / 康养学院", pinPx: [650, 315], entryPx: [650, 355], aliases: ["思源楼","思源","人工智能学院","物流学院","传媒学院","康养学院"] },
  "综合楼": { name: "综合楼", sub: "思源楼南侧 · 孺子牛广场西侧", pinPx: [650, 415], entryPx: [650, 470], aliases: ["综合楼","孺子牛广场"] },
  "图书信息大楼": { name: "图书信息大楼", sub: "党性教育中心 · 马克思主义学院 · 教材科", pinPx: [1485, 525], entryPx: [1485, 582], aliases: ["图书馆","图信","图信楼","图书信息大楼","党性教育中心","马克思主义学院","教材科"] },
  "博闻楼": { name: "博闻楼", sub: "图书信息大楼东侧", pinPx: [1615, 505], entryPx: [1615, 582], aliases: ["博闻楼","博闻"] },
  "涉农大楼": { name: "涉农大楼（产教融合楼）", sub: "文体馆南侧 · 尚美路与至臻路之间", pinPx: [950, 855], entryPx: [950, 805], aliases: ["涉农大楼","涉农","产教融合楼","产教融合","涉农产教融合楼"] },
  "文体馆": { name: "文体馆", sub: "通识教育学院 · 篮球场南侧", pinPx: [950, 770], entryPx: [950, 805], aliases: ["文体馆","体育馆","通识教育学院","水电科"] },
  "游泳馆": { name: "游泳馆", sub: "文体馆东侧 · 尚美路北", pinPx: [1200, 770], entryPx: [1200, 805], aliases: ["游泳馆"] },
  "智能制造实训中心": { name: "智能制造实训中心", sub: "涉农大楼南侧 · 至臻路南", pinPx: [950, 945], entryPx: [950, 900], aliases: ["智能制造实训中心","智能制造实训"] },
  "自动化技术实训中心": { name: "自动化技术实训中心", sub: "智能制造学院 · 强技路南", pinPx: [950, 1035], entryPx: [950, 992], aliases: ["自动化技术实训中心","自动化实训","智能制造学院"] },
  "物流管理实训基地": { name: "物流管理实训基地", sub: "游泳馆南侧 · 茗馨湖北", pinPx: [1200, 855], entryPx: [1200, 805], aliases: ["物流管理实训基地","物流实训"] },
  "食品智能加工实训中心": { name: "食品智能加工实训中心", sub: "南门东侧 · 金光路南", pinPx: [950, 1210], entryPx: [950, 1150], aliases: ["食品智能加工实训中心","食品实训"] },
  "汽车技术服务实训中心": { name: "汽车 / 花卉实训中心", sub: "金光路南 · 茗馨湖南侧", pinPx: [1200, 1215], entryPx: [1102, 1150], aliases: ["汽车技术服务实训中心","汽车实训","花卉实训中心"] },
  "广西茶叶博物馆": { name: "广西茶叶博物馆", sub: "物流实训基地东侧 · 茗馨湖北", pinPx: [1360, 875], entryPx: [1360, 805], aliases: ["广西茶叶博物馆","茶叶博物馆","茶博"] },
  "茶礼馆": { name: "茶礼馆 / 制茶中心", sub: "陆羽广场南侧", pinPx: [1525, 830], entryPx: [1445, 815], aliases: ["茶礼馆","现代制茶工程中心","陆羽广场"] },
  "八桂书苑": { name: "八桂书苑（卫生所）", sub: "芒果路北 · 一教东侧", pinPx: [1260, 435], entryPx: [1260, 470], aliases: ["八桂书苑","卫生所","校医院","医务室"] },
  "第一食堂": { name: "第一食堂", sub: "芒果路南 · 思茗湖北", pinPx: [280, 520], entryPx: [280, 470], aliases: ["第一食堂","一食堂","一食"] },
  "第二食堂": { name: "第二食堂", sub: "第一实训楼北侧", pinPx: [845, 225], entryPx: [918, 225], aliases: ["第二食堂","二食堂","二食","第二学生食堂"] },
  "体育场": { name: "田径体育场", sub: "思茗湖东侧 · 榕树路西", pinPx: [680, 765], entryPx: [805, 765], aliases: ["体育场","田径场","操场","户外","足球场"] },
  "学生宿舍1区": { name: "学生宿舍1区（100–109栋）", sub: "一食堂北侧", pinPx: [335, 295], entryPx: [192, 300], aliases: ["宿舍1区","1区宿舍","100栋","101栋","103栋","104栋","105栋","106栋","107栋","108栋","109栋"] },
  "学生宿舍2区": { name: "学生宿舍2区（201–212栋）", sub: "三教 / 八桂书苑东侧", pinPx: [1280, 295], entryPx: [1280, 355], aliases: ["宿舍2区","2区宿舍","201栋","202栋","203栋","204栋","205栋","206栋","207栋","208栋","209栋","211栋","212栋"] },
  "西门": { name: "学校西门", sub: "明阳大道主入口", pinPx: [178, 675], entryPx: [178, 675], aliases: ["西门"] },
  "南门": { name: "学校南门", sub: "明阳三路入口", pinPx: [805, 1300], entryPx: [805, 1300], aliases: ["南门"] }
};

export const OFFICIAL_BUILDINGS = Object.fromEntries(
  Object.entries(RAW_BUILDINGS).map(([k, b]) => [
    k,
    {
      ...b,
      lnglat: pxToLngLat(b.pinPx[0], b.pinPx[1]),
      entryLngLat: pxToLngLat(b.entryPx[0], b.entryPx[1])
    }
  ])
);

export const CAMPUS_CENTER = pxToLngLat(960, 680);
export const CAMPUS_GATES = {
  west: { name: "西门", lnglat: OFFICIAL_BUILDINGS["西门"].lnglat },
  south: { name: "南门", lnglat: OFFICIAL_BUILDINGS["南门"].lnglat }
};

// 校内道路关键路口节点（严格位于官网 2026 版灰线道路中心线上）
const ROAD_NODES_PX = {
  // 西门 & 崇德路 & 干校路
  west_gate: [178, 675],
  chongde_w: [292, 675],
  chongde_xj: [308, 610],
  chongde_jx: [308, 805],
  chongde_s1: [352, 920],
  chongde_jg: [352, 1150],
  ganxiao_n: [192, 148],
  ganxiao_m: [192, 300],
  ganxiao_mg: [192, 470],

  // 劳大路 & 思茗路（西侧南北主干道）
  laoda_n: [568, 148],
  laoda_ng: [568, 355],
  laoda_mg: [556, 470],
  siming_xj: [556, 610],
  siming_jx: [556, 805],
  siming_jg: [556, 1150],

  // 芒果路沿线（横贯东西主干道 y=470）
  mg_canteen1: [280, 470],
  mg_zonghe: [650, 470],
  mg_rongshu: [805, 470],
  mg_zhida: [918, 470],
  mg_t1: [995, 470],
  mg_rezuo: [1076, 470],
  mg_lihe: [1135, 470],
  mg_sx2: [1245, 470],
  mg_lib_w: [1358, 470],
  mg_lib_e: [1525, 470],

  // 农工商路 & 北苑路 & 职大路 & 热作路 & 创业路（北部教学/宿舍区）
  ng_sy: [650, 355],
  ng_sx1: [810, 355],
  ng_zhida: [918, 355],
  ng_rezuo: [1076, 355],
  ng_d2: [1280, 355],
  ng_cy: [1676, 355],
  zhida_n: [918, 148],
  zhida_by: [918, 218],
  zhida_t3: [918, 300],
  rezuo_by: [1076, 218],
  cy_n: [1676, 148],

  // 博雅路（二教/实训2/图书馆南侧 y=582）
  by_rongshu: [805, 582],
  by_t2: [995, 582],
  by_lihe: [1102, 582],
  by_sx2: [1245, 582],
  by_hongtu: [1298, 582],
  by_lib_w: [1358, 582],
  by_chayun: [1455, 582],
  by_lib: [1485, 582],
  by_bowen: [1615, 582],

  // 榕树路（南门直通芒果路中轴大道 x=805）
  rs_wx: [805, 735],
  rs_sm: [805, 805],
  rs_zz: [805, 900],
  rs_qj: [805, 992],
  rs_jg: [805, 1150],
  south_gate: [805, 1300],

  // 礼和路（文体馆/涉农与游泳馆/物流实训之间 x=1102）
  lh_wx: [1102, 735],
  lh_sm: [1102, 805],
  lh_zz: [1102, 900],
  lh_qj: [1102, 992],
  lh_jg: [1102, 1150],

  // 宏图路 & 茶韵路（东侧运动/茶博区）
  ht_wx: [1298, 735],
  ht_sm: [1298, 805],
  ht_zz: [1298, 900],
  cy_sm: [1445, 805],
  cy_chali: [1445, 895],

  // 东西向连线中间入口点
  wx_wtg: [950, 735],
  wx_yyg: [1200, 735],
  sm_sn: [950, 805],
  sm_wl: [1200, 805],
  sm_cb: [1360, 805],
  zz_zn: [950, 900],
  zz_wl: [1200, 900],
  qj_zd: [950, 992],
  jg_sp: [950, 1150]
};

const ROAD_NODES = Object.fromEntries(
  Object.entries(ROAD_NODES_PX).map(([id, [px, py]]) => [id, pxToLngLat(px, py)])
);

// 双向道路边：[节点A, 节点B, 路名]
const ROAD_EDGES = [
  // 西门与崇德路
  ["west_gate", "chongde_w", "西门入口"],
  ["chongde_w", "chongde_xj", "崇德路"],
  ["chongde_w", "chongde_jx", "崇德路"],
  ["chongde_jx", "chongde_s1", "崇德路"],
  ["chongde_s1", "chongde_jg", "崇德路"],
  // 干校路 & 宿舍1区北侧
  ["ganxiao_n", "ganxiao_m", "干校路"],
  ["ganxiao_m", "ganxiao_mg", "干校路"],
  ["ganxiao_n", "laoda_n", "北环路"],
  ["laoda_n", "zhida_n", "北环路"],
  ["zhida_n", "cy_n", "北环路"],
  // 劳大路 & 思茗路
  ["laoda_n", "laoda_ng", "劳大路"],
  ["laoda_ng", "laoda_mg", "劳大路"],
  ["laoda_mg", "siming_xj", "思茗路"],
  ["siming_xj", "siming_jx", "思茗路"],
  ["siming_jx", "siming_jg", "思茗路"],
  // 西江路 & 集贤路
  ["chongde_xj", "siming_xj", "西江路"],
  ["chongde_jx", "siming_jx", "集贤路"],
  // 芒果路（贯穿东西）
  ["ganxiao_mg", "mg_canteen1", "芒果路"],
  ["mg_canteen1", "laoda_mg", "芒果路"],
  ["laoda_mg", "mg_zonghe", "芒果路"],
  ["mg_zonghe", "mg_rongshu", "芒果路"],
  ["mg_rongshu", "mg_zhida", "芒果路"],
  ["mg_zhida", "mg_t1", "芒果路"],
  ["mg_t1", "mg_rezuo", "芒果路"],
  ["mg_rezuo", "mg_lihe", "芒果路"],
  ["mg_lihe", "mg_sx2", "芒果路"],
  ["mg_sx2", "mg_lib_w", "芒果路"],
  ["mg_lib_w", "mg_lib_e", "芒果路"],
  // 农工商路 & 职大路 & 热作路 & 北苑路 & 创业路
  ["laoda_ng", "ng_sy", "农工商路"],
  ["ng_sy", "ng_sx1", "农工商路"],
  ["ng_sx1", "ng_zhida", "农工商路"],
  ["ng_zhida", "ng_rezuo", "农工商路"],
  ["ng_rezuo", "ng_d2", "农工商路"],
  ["ng_d2", "ng_cy", "农工商路"],
  ["zhida_n", "zhida_by", "职大路"],
  ["zhida_by", "zhida_t3", "职大路"],
  ["zhida_t3", "ng_zhida", "职大路"],
  ["ng_zhida", "mg_zhida", "职大路"],
  ["zhida_by", "rezuo_by", "北苑路"],
  ["rezuo_by", "ng_rezuo", "热作路"],
  ["ng_rezuo", "mg_rezuo", "热作路"],
  ["cy_n", "ng_cy", "创业路"],
  // 芒果路 <-> 博雅路南北连线（二教/实训2/图书馆之间通道）
  ["mg_lihe", "by_lihe", "礼和路"],
  ["mg_lib_w", "by_lib_w", "图信西路"],
  // 博雅路
  ["by_rongshu", "by_t2", "博雅路"],
  ["by_t2", "by_lihe", "博雅路"],
  ["by_lihe", "by_sx2", "博雅路"],
  ["by_sx2", "by_hongtu", "博雅路"],
  ["by_hongtu", "by_lib_w", "博雅路"],
  ["by_lib_w", "by_chayun", "博雅路"],
  ["by_chayun", "by_lib", "博雅路"],
  ["by_lib", "by_bowen", "博雅路"],
  // 榕树路（中轴南北大道）
  ["mg_rongshu", "by_rongshu", "榕树路"],
  ["by_rongshu", "rs_wx", "榕树路"],
  ["rs_wx", "rs_sm", "榕树路"],
  ["rs_sm", "rs_zz", "榕树路"],
  ["rs_zz", "rs_qj", "榕树路"],
  ["rs_qj", "rs_jg", "榕树路"],
  ["rs_jg", "south_gate", "榕树路"],
  // 礼和路（中东南北主路）
  ["by_lihe", "lh_wx", "礼和路"],
  ["lh_wx", "lh_sm", "礼和路"],
  ["lh_sm", "lh_zz", "礼和路"],
  ["lh_zz", "lh_qj", "礼和路"],
  ["lh_qj", "lh_jg", "礼和路"],
  // 宏图路 & 茶韵路
  ["by_hongtu", "ht_wx", "宏图路"],
  ["ht_wx", "ht_sm", "宏图路"],
  ["ht_sm", "ht_zz", "宏图路"],
  ["by_chayun", "cy_sm", "茶韵路"],
  ["cy_sm", "cy_chali", "茶韵路"],
  // 文兴路 / 尚美路 / 至臻路 / 强技路 / 金光路
  ["rs_wx", "wx_wtg", "文兴路"],
  ["wx_wtg", "lh_wx", "文兴路"],
  ["lh_wx", "wx_yyg", "文兴路"],
  ["wx_yyg", "ht_wx", "文兴路"],
  ["rs_sm", "sm_sn", "尚美路"],
  ["sm_sn", "lh_sm", "尚美路"],
  ["lh_sm", "sm_wl", "尚美路"],
  ["sm_wl", "ht_sm", "尚美路"],
  ["ht_sm", "sm_cb", "尚美路"],
  ["sm_cb", "cy_sm", "尚美路"],
  ["rs_zz", "zz_zn", "至臻路"],
  ["zz_zn", "lh_zz", "至臻路"],
  ["lh_zz", "zz_wl", "至臻路"],
  ["zz_wl", "ht_zz", "至臻路"],
  ["rs_qj", "qj_zd", "强技路"],
  ["qj_zd", "lh_qj", "强技路"],
  ["chongde_jg", "siming_jg", "金光路"],
  ["siming_jg", "rs_jg", "金光路"],
  ["rs_jg", "jg_sp", "金光路"],
  ["jg_sp", "lh_jg", "金光路"]
];

// 将任意坐标投影到最近的一条校内道路线段上（防止起点/终点斜切穿楼）
function projectOntoNearestEdge(pt) {
  let best = null;
  for (let i = 0; i < ROAD_EDGES.length; i++) {
    const [u, v, road] = ROAD_EDGES[i];
    const a = ROAD_NODES[u];
    const b = ROAD_NODES[v];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const proj = [Number((a[0] + t * dx).toFixed(6)), Number((a[1] + t * dy).toFixed(6))];
    const d = distMeters(pt, proj);
    if (!best || d < best.dist) {
      best = { edgeIdx: i, u, v, road, proj, dist: d };
    }
  }
  return best;
}

function cardinalDir(a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "东" : "西";
  return dy >= 0 ? "北" : "南";
}

function turnAction(prevA, prevB, nextB) {
  const v1x = prevB[0] - prevA[0], v1y = prevB[1] - prevA[1];
  const v2x = nextB[0] - prevB[0], v2y = nextB[1] - prevB[1];
  const cross = v1x * v2y - v1y * v2x;
  const dot = v1x * v2x + v1y * v2y;
  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!mag) return { action: "straight", label: "直行", verb: "直行进入" };
  const deg = Math.atan2(cross, dot) * 180 / Math.PI;
  if (Math.abs(deg) <= 22) return { action: "straight", label: "直行", verb: "直行进入" };
  if (deg > 22 && deg < 55) return { action: "slight-left", label: "向左前方", verb: "向左前方进入" };
  if (deg >= 55) return { action: "left", label: "左转", verb: "左转进入" };
  if (deg < -22 && deg > -55) return { action: "slight-right", label: "向右前方", verb: "向右前方进入" };
  return { action: "right", label: "右转", verb: "右转进入" };
}

function roundVoiceMeters(m) {
  const n = Math.max(0, Math.round(Number(m) || 0));
  if (n <= 12) return 10;
  if (n < 50) return Math.max(10, Math.round(n / 5) * 5);
  if (n < 200) return Math.round(n / 10) * 10;
  return Math.round(n / 10) * 10;
}

// 校内 Dijkstra 最短路径规划（全程贴合官网彩图灰线道路，零穿模）
export function planCampusRoute(originLngLat, destLngLat, destEntryLngLat = null) {
  if (!isInsideCampus(originLngLat) || !isInsideCampus(destLngLat)) return null;

  const targetAnchor = destEntryLngLat || destLngLat;
  const snapStart = projectOntoNearestEdge(originLngLat);
  const snapEnd = projectOntoNearestEdge(targetAnchor);
  if (!snapStart || !snapEnd) return null;

  const nodes = { ...ROAD_NODES, __start: snapStart.proj, __end: snapEnd.proj };
  const adj = {};
  const addEdge = (a, b, road) => {
    const w = distMeters(nodes[a], nodes[b]);
    if (!adj[a]) adj[a] = [];
    if (!adj[b]) adj[b] = [];
    adj[a].push({ to: b, w, road });
    adj[b].push({ to: a, w, road });
  };

  for (const [u, v, road] of ROAD_EDGES) addEdge(u, v, road);
  addEdge("__start", snapStart.u, snapStart.road);
  addEdge("__start", snapStart.v, snapStart.road);
  addEdge("__end", snapEnd.u, snapEnd.road);
  addEdge("__end", snapEnd.v, snapEnd.road);
  if (snapStart.edgeIdx === snapEnd.edgeIdx) {
    addEdge("__start", "__end", snapStart.road);
  }

  // Dijkstra
  const dist = { __start: 0 };
  const prev = {};
  const visited = new Set();
  const queue = ["__start"];

  while (queue.length) {
    queue.sort((a, b) => (dist[a] ?? Infinity) - (dist[b] ?? Infinity));
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    if (cur === "__end") break;
    for (const e of (adj[cur] || [])) {
      const nd = (dist[cur] ?? Infinity) + e.w;
      if (nd < (dist[e.to] ?? Infinity)) {
        dist[e.to] = nd;
        prev[e.to] = { from: cur, road: e.road, w: e.w };
        queue.push(e.to);
      }
    }
  }

  if (!Number.isFinite(dist["__end"])) return null;

  // 还原路径与路名段
  const segs = [];
  let cur = "__end";
  while (cur !== "__start" && prev[cur]) {
    const p = prev[cur];
    segs.unshift({ from: nodes[p.from], to: nodes[cur], road: p.road, w: p.w });
    cur = p.from;
  }

  const path = [];
  const pushPt = pt => {
    const last = path[path.length - 1];
    if (!last || distMeters(last, pt) >= 2) path.push(pt);
  };
  const startLead = distMeters(originLngLat, snapStart.proj) >= 4 ? distMeters(originLngLat, snapStart.proj) : 0;
  if (startLead > 0) pushPt(originLngLat);
  pushPt(snapStart.proj);
  for (const s of segs) pushPt(s.to);
  if (distMeters(snapEnd.proj, destLngLat) >= 4) pushPt(destLngLat);

  // 合并同路名生成清晰逐步导航指引与精准路口节点
  const grouped = [];
  let accum = startLead;
  for (const s of segs) {
    if (s.w < 2) { accum += s.w; continue; }
    const last = grouped[grouped.length - 1];
    if (last && last.road === s.road) {
      last.to = s.to;
      last.lastFrom = s.from;
      last.lastTo = s.to;
      last.w += s.w;
    } else {
      grouped.push({
        road: s.road,
        from: s.from,
        to: s.to,
        firstFrom: s.from,
        firstTo: s.to,
        lastFrom: s.from,
        lastTo: s.to,
        distFromStart: Math.round(accum),
        w: s.w
      });
    }
    accum += s.w;
  }

  let totalMeters = 0;
  for (let i = 1; i < path.length; i++) totalMeters += distMeters(path[i - 1], path[i]);
  totalMeters = Math.max(10, Math.round(totalMeters));
  const mins = Math.max(1, Math.round(totalMeters / 75));

  const steps = [];
  const maneuvers = [];
  for (let i = 0; i < grouped.length; i++) {
    const g = grouped[i];
    const m = Math.max(5, Math.round(g.w));
    const dir = cardinalDir(g.firstFrom, g.firstTo);
    if (i === 0) {
      const text = `沿${g.road}向${dir}步行约 ${m} 米`;
      steps.push(text);
      maneuvers.push({
        index: maneuvers.length,
        point: g.from,
        distFromStart: g.distFromStart,
        action: "start",
        label: "直行",
        road: g.road,
        dir,
        segmentMeters: m,
        instruction: text
      });
    } else {
      const prevG = grouped[i - 1];
      const ta = turnAction(prevG.lastFrom, prevG.lastTo, g.firstTo);
      const text = `${ta.verb}${g.road}，向${dir}走约 ${m} 米`;
      steps.push(text);
      maneuvers.push({
        index: maneuvers.length,
        point: g.from,
        distFromStart: g.distFromStart,
        action: ta.action,
        label: ta.label,
        road: g.road,
        dir,
        segmentMeters: m,
        instruction: `${ta.verb}${g.road}`
      });
    }
  }
  if (!steps.length) steps.push("目的地就在附近，步行即达");
  maneuvers.push({
    index: maneuvers.length,
    point: path[path.length - 1],
    distFromStart: totalMeters,
    action: "arrive",
    label: "到达",
    road: "",
    dir: "",
    segmentMeters: 0,
    instruction: "到达目的地"
  });

  return { path, distance: totalMeters, mins, steps, maneuvers };
}

// 实时追踪用户在规划路线上的位置、下一转弯路口距离、剩余里程与偏航状态
export function trackRouteProgress(posLngLat, routePlan) {
  if (!posLngLat || !routePlan || !Array.isArray(routePlan.path) || routePlan.path.length < 2) {
    return null;
  }
  const path = routePlan.path;
  const cum = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + distMeters(path[i - 1], path[i]));
  }
  const totalMeters = Math.max(1, cum[cum.length - 1]);

  let best = null;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((posLngLat[0] - a[0]) * dx + (posLngLat[1] - a[1]) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const proj = [Number((a[0] + t * dx).toFixed(6)), Number((a[1] + t * dy).toFixed(6))];
    const off = distMeters(posLngLat, proj);
    if (!best || off < best.off) {
      const segLen = cum[i + 1] - cum[i];
      best = { segIdx: i, t, proj, off, traveled: cum[i] + t * segLen };
    }
  }
  if (!best) return null;

  const traveledMeters = Math.round(best.traveled);
  const remainingMeters = Math.max(0, Math.round(totalMeters - best.traveled));
  const remainingMins = Math.max(1, Math.round(remainingMeters / 75));
  const destPt = path[path.length - 1];
  const directDistToDest = Math.round(distMeters(posLngLat, destPt));
  const arrived = remainingMeters <= 16 || directDistToDest <= 18;
  const offRouteMeters = Math.round(best.off);
  const offRoute = !arrived && offRouteMeters >= 32;

  const traveledPath = path.slice(0, best.segIdx + 1);
  traveledPath.push(best.proj);
  const remainingPath = [best.proj, ...path.slice(best.segIdx + 1)];

  const maneuvers = Array.isArray(routePlan.maneuvers) && routePlan.maneuvers.length
    ? routePlan.maneuvers
    : [{ index: 0, point: destPt, distFromStart: totalMeters, action: "arrive", label: "到达", road: "", dir: "", segmentMeters: 0, instruction: "到达目的地" }];

  let nextIdx = maneuvers.length - 1;
  for (let i = 0; i < maneuvers.length; i++) {
    const m = maneuvers[i];
    if (i === 0 && m.action === "start") continue;
    if (m.distFromStart > traveledMeters + 6) {
      nextIdx = i;
      break;
    }
  }
  const nextManeuver = maneuvers[nextIdx];
  const activeSeg = nextIdx > 0 ? maneuvers[nextIdx - 1] : maneuvers[0];
  const distToNext = arrived ? 0 : Math.max(0, Math.round(nextManeuver.distFromStart - traveledMeters));

  return {
    snapped: best.proj,
    offRouteMeters,
    traveledMeters,
    remainingMeters,
    remainingMins,
    directDistToDest,
    traveledPath,
    remainingPath,
    arrived,
    offRoute,
    nextIndex: nextIdx,
    nextManeuver,
    distToNext,
    currentRoad: activeSeg?.road || ""
  };
}

// 高德风格自然中文步行导航语音文案生成器
export function buildAmapVoicePrompt(event, ctx = {}) {
  const dest = String(ctx.destName || "目的地").trim();
  const floor = String(ctx.floor || "").trim();
  const m = ctx.maneuver || {};
  const dist = roundVoiceMeters(ctx.dist || 0);
  const totalDist = roundVoiceMeters(ctx.distance || 0);
  const mins = Math.max(1, Math.round(Number(ctx.mins) || 1));

  if (event === "start") {
    const first = ctx.firstRoad
      ? `请沿${ctx.firstRoad}${ctx.firstDir ? "向" + ctx.firstDir : ""}出发。`
      : "请沿规划路线出发。";
    return `开始步行导航，前往${dest}，全程约 ${totalDist} 米，预计 ${mins} 分钟。${first}`;
  }
  if (event === "preview") {
    if (m.action === "arrive") {
      return `前方 ${dist} 米即将到达${dest}，请留意建筑入口。`;
    }
    const roadPart = m.road ? `，进入${m.road}` : "";
    return `前方 ${dist} 米准备${m.label || "转向"}${roadPart}。`;
  }
  if (event === "imminent") {
    if (m.action === "arrive") {
      return `即将到达${dest}。`;
    }
    const roadPart = m.road ? `，进入${m.road}` : "";
    return `前方${m.label || "转向"}${roadPart}。`;
  }
  if (event === "continue") {
    const road = String(ctx.road || "").trim();
    const segM = roundVoiceMeters(ctx.segmentMeters || 0);
    if (road && segM >= 50) return `沿${road}继续直行约 ${segM} 米。`;
    return "";
  }
  if (event === "reroute") {
    return "您已偏离路线，已为您重新规划。";
  }
  if (event === "arrive") {
    const floorPart = floor ? `，教室在${floor}` : "";
    return `已到达目的地${dest}${floorPart}，本次导航结束，祝你上课顺利。`;
  }
  return "";
}
