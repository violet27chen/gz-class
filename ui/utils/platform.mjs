// 常量、纯 JS SHA-256、头像裁剪、跨端桥接兜底与本地缓存工具

export const days=["周一","周二","周三","周四","周五","周六","周日"];
export const shortDays=["一","二","三","四","五","六","日"];
export const fullDays=["星期一","星期二","星期三","星期四","星期五","星期六","星期日"];
export const CACHE_KEY="gz_schedule_offline_cache_v1";
export const THEME_KEY="gz_theme_v1";
export const PALETTE_KEY="gz_palette_v1";
export const LAYOUT_KEY="gz_layout_v1";
export const DEFAULT_LAYOUT={
  preset:"apple",
  cardStyle:"stripe",
  weekendMode:"all",
  sidebarPos:"left",
  textAlign:"left",
  radius:"normal",
  fontScale:"md",
  gridLines:"solid",
  showTeacher:false,
  showTime:true,
  hideBreaks:false,
  liquidGlass:false,
  cardMotion:"none",
  splashAnim:false,
  reduceMotion:false,
  motionSpeed:1,
  motionSmoothness:65,
  motionIntensity:100,
  motionTrail:35
};
export const LAYOUT_PRESETS=[
  {id:"apple",name:"极简苹果",desc:"经典侧栏 + 均衡网格"},
  {id:"card",name:"立体卡片",desc:"悬浮大圆角，层次饱满"},
  {id:"bento",name:"便当盒浮岛",desc:"独立圆角面板，现代模块化"},
  {id:"topbar",name:"顶栏极简",desc:"隐藏侧栏，顶部快捷条 + 满宽表"},
  {id:"split",name:"双栏览课",desc:"左侧周表 + 右侧今日日程同屏"},
  {id:"journal",name:"手帐网格",desc:"居中便签风 + 温柔虚线格"},
  {id:"compact",name:"极速紧凑",desc:"高密度压缩，一屏尽收全天"},
  {id:"focus",name:"沉浸宽幕",desc:"收起侧栏 + 大字无框阅读"}
];
export const CARD_STYLES=[
  {id:"stripe",name:"左色条",desc:"经典竖条柔底"},
  {id:"filled",name:"糖果满色",desc:"高饱和白字"},
  {id:"gradient",name:"渐变炫彩",desc:"柔美斜向渐变"},
  {id:"topband",name:"顶条便签",desc:"手帐顶色封条"},
  {id:"outline",name:"极简线框",desc:"通透留白描边"},
  {id:"glass",name:"通透毛玻璃",desc:"磨砂透光质感"}
];
export const WEEKEND_MODES=[
  {id:"all",name:"完整 7 天"},
  {id:"auto",name:"无课隐周末"},
  {id:"workdays",name:"仅周一至五"}
];
export const TEXT_ALIGNS=[
  {id:"left",name:"左对齐"},
  {id:"center",name:"居中对齐"}
];
export const RADIUS_MODES=[
  {id:"sharp",name:"方角"},
  {id:"normal",name:"标准"},
  {id:"pill",name:"超圆润"}
];
export const FONT_SCALES=[
  {id:"sm",name:"精简小字"},
  {id:"md",name:"标准字号"},
  {id:"lg",name:"大字护眼"}
];
export const GRID_LINES=[
  {id:"solid",name:"经典细线"},
  {id:"dashed",name:"手帐虚线"},
  {id:"none",name:"极简无框"}
];
export const BG_MOTIONS=[
  {id:"none",name:"静止"},
  {id:"aurora",name:"极光流光"},
  {id:"mesh",name:"液态流体"},
  {id:"starfield",name:"微光星尘"},
  {id:"waves",name:"潮汐波纹"},
  {id:"kenburns",name:"壁纸呼吸"}
];
export const CARD_MOTIONS=[
  {id:"none",name:"静止"},
  {id:"shimmer",name:"流光扫掠"},
  {id:"breathe",name:"柔光呼吸"},
  {id:"float",name:"轻盈浮游"},
  {id:"gradient",name:"色彩流动"}
];
export const THEME_PALETTES=[
  {id:"starry",group:"motif",name:"星空甜梦",desc:"弯月星轨",motif:"弯月星辰",swatch:"#4B5CE8",swatch2:"#FACC15",bg:"#0E1535",darkPreview:true},
  {id:"ocean",group:"motif",name:"深海鲸梦",desc:"浪花气泡",motif:"海浪气泡",swatch:"#0D8ABC",swatch2:"#2DD4BF",bg:"#E9F6FB"},
  {id:"forest",group:"motif",name:"森林物语",desc:"松枝晨雾",motif:"蕨叶晨光",swatch:"#2B7A54",swatch2:"#84CC16",bg:"#ECF5EF"},
  {id:"pixel",group:"motif",name:"复古像素",desc:"8-bit 街机",motif:"像素方格",swatch:"#7C3AED",swatch2:"#34D399",bg:"#150F2A",darkPreview:true},
  {id:"ink",group:"motif",name:"水墨青瓷",desc:"国风山水",motif:"远山印章",swatch:"#2E5E6E",swatch2:"#C84B31",bg:"#F2F4F2"},
  {id:"sunset",group:"motif",name:"落日橘海",desc:"晚霞余晖",motif:"落日归鸟",swatch:"#D9533F",swatch2:"#F59E0B",bg:"#FFF3EA"},
  {id:"snow",group:"motif",name:"初雪冰晶",desc:"冬日霜蓝",motif:"飘落雪花",swatch:"#2E78BE",swatch2:"#93C5FD",bg:"#EFF6FC"},
  {id:"maple",group:"motif",name:"枫林晚秋",desc:"暖秋红叶",motif:"飘落红枫",swatch:"#C84724",swatch2:"#F59E0B",bg:"#FDF3EC"},
  {id:"cyber",group:"cool",name:"赛博霓虹青",desc:"电光机能",motif:"HUD 网格",swatch:"#00C8E0",swatch2:"#38BDF8",bg:"#0A1322",darkPreview:true},
  {id:"obsidian",group:"cool",name:"暗夜黑金",desc:"流金奢雅",motif:"流金棱镜",swatch:"#D99B26",swatch2:"#F6D365",bg:"#111115",darkPreview:true},
  {id:"crimson",group:"cool",name:"绯红机甲",desc:"电竞红黑",motif:"警示斜纹",swatch:"#E62952",swatch2:"#FF5C7C",bg:"#160C10",darkPreview:true},
  {id:"aurora",group:"cool",name:"极光星夜",desc:"星云蓝紫",motif:"流动极光",swatch:"#6D5EF8",swatch2:"#22D3EE",bg:"#0D1026",darkPreview:true},
  {id:"matrix",group:"cool",name:"黑客终端",desc:"极客代码",motif:"数字雨流",swatch:"#16A34A",swatch2:"#4ADE80",bg:"#061109",darkPreview:true},
  {id:"vapor",group:"cool",name:"蒸汽波浪",desc:"复古霓虹",motif:"透视夕阳",swatch:"#D946EF",swatch2:"#22D3EE",bg:"#150924",darkPreview:true},
  {id:"sakura",group:"soft",name:"樱花少女粉",desc:"柔粉奶油",motif:"飘落樱瓣",swatch:"#FF5C8D",swatch2:"#FFA8C5",bg:"#FFF0F5"},
  {id:"strawberry",group:"soft",name:"草莓甜心",desc:"元气果酱",motif:"草莓爱心",swatch:"#E11D48",swatch2:"#FB7185",bg:"#FFF0F3"},
  {id:"peach",group:"soft",name:"蜜桃奶油橘",desc:"元气暖甜",motif:"蜜桃气泡",swatch:"#FF785A",swatch2:"#FFBA8C",bg:"#FFF3EC"},
  {id:"cream",group:"soft",name:"奶油芝士",desc:"韩系温柔",motif:"暖阳奶油",swatch:"#B87314",swatch2:"#FCD34D",bg:"#FFFBEB"},
  {id:"lavender",group:"soft",name:"梦幻香芋紫",desc:"温柔淡紫",motif:"微光星芒",swatch:"#8B6CFF",swatch2:"#C4B5FD",bg:"#F4F0FF"},
  {id:"matcha",group:"soft",name:"清新抹茶绿",desc:"护眼日系",motif:"竹叶清风",swatch:"#2EA875",swatch2:"#86EFAC",bg:"#EEF7F2"},
  {id:"sky",group:"soft",name:"海盐奶蓝",desc:"马卡龙学院",motif:"晴空浮云",swatch:"#3898EC",swatch2:"#93C5FD",bg:"#EEF6FD"},
  {id:"apple",group:"soft",name:"校样墨纸",desc:"Hallmark 冷白纸 · 墨色 · 单一橙",motif:"无装饰",swatch:"#1E2B3A",swatch2:"#E0682A",bg:"#F7F8F9"}
];
export const CUSTOM_LESSONS_KEY="gz_custom_lessons_v1";
export const COURSE_NOTES_KEY="gz_course_notes_v1";
export const ROOM_FLOORS_KEY="gz_room_floors_v1";
export const WALLPAPER_KEY="gz_wallpaper_v1";
export const COURSE_OVERRIDES_KEY="gz_course_overrides_v1";
export const COMPARE_FRIEND_KEY="gz_compare_friend_v1";
export const COMPARE_FRIENDS_KEY="gz_compare_friends_v1";
export const DEFAULT_WALLPAPER={
  image:"",
  blur:0,
  dim:20,
  cardOpacity:92,
  cardBgImage:"",
  cardBgDim:45,
  bgMotion:"none"
};
export const USER_AVATAR_KEY="gz_user_avatar_v1";
export const USER_AVATAR_ETAG_KEY="gz_user_avatar_etag_v1";
export const AVATAR_API_BASE="https://class.violet27chen.com/api/avatar";
export const AI_CHAT_API_URL="https://class.violet27chen.com/api/ai/chat";

// 纯 JS 同步 SHA-256（兼容 Electron file:// 与 Android WebView，不依赖 crypto.subtle）
export function sha256HexSync(input) {
  const bytes=new TextEncoder().encode(String(input||""));
  const K=[
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  const bitLen=bytes.length*8;
  const totalLen=Math.ceil((bytes.length+9)/64)*64;
  const buf=new Uint8Array(totalLen);
  buf.set(bytes);
  buf[bytes.length]=0x80;
  const view=new DataView(buf.buffer);
  view.setUint32(totalLen-8,Math.floor(bitLen/0x100000000),false);
  view.setUint32(totalLen-4,bitLen>>>0,false);
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
  const w=new Uint32Array(64);
  for(let off=0;off<totalLen;off+=64) {
    for(let i=0;i<16;i++) w[i]=view.getUint32(off+i*4,false);
    for(let i=16;i<64;i++) {
      const s0=((w[i-15]>>>7)|(w[i-15]<<25))^((w[i-15]>>>18)|(w[i-15]<<14))^(w[i-15]>>>3);
      const s1=((w[i-2]>>>17)|(w[i-2]<<15))^((w[i-2]>>>19)|(w[i-2]<<13))^(w[i-2]>>>10);
      w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
    for(let i=0;i<64;i++) {
      const S1=((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7));
      const ch=(e&f)^((~e)&g);
      const t1=(h+S1+ch+K[i]+w[i])>>>0;
      const S0=((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10));
      const maj=(a&b)^(a&c)^(b&c);
      const t2=(S0+maj)>>>0;
      h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
    }
    h0=(h0+a)>>>0;h1=(h1+b)>>>0;h2=(h2+c)>>>0;h3=(h3+d)>>>0;
    h4=(h4+e)>>>0;h5=(h5+f)>>>0;h6=(h6+g)>>>0;h7=(h7+h)>>>0;
  }
  return [h0,h1,h2,h3,h4,h5,h6,h7].map(v=>v.toString(16).padStart(8,"0")).join("");
}

export function compressImageFile(file,{maxSide=1280,maxBytes=420000,quality=0.82,maxGifBytes=2600000}={}) {
  return new Promise((resolve,reject)=>{
    if(!file || !/^image\//i.test(file.type||"")) {
      reject(new Error("请选择有效的图片文件（PNG / JPG / WebP / GIF）。"));
      return;
    }
    const isGif=/^image\/gif$/i.test(file.type||"") || /\.gif$/i.test(file.name||"");
    if(isGif) {
      if(file.size > maxGifBytes) {
        reject(new Error("GIF 动态图体积超过 2.5MB，请压缩后再试。"));
        return;
      }
      const reader=new FileReader();
      reader.onerror=()=>reject(new Error("读取 GIF 动态图失败。"));
      reader.onload=()=>resolve(String(reader.result||""));
      reader.readAsDataURL(file);
      return;
    }
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("读取图片文件失败。"));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error("无法解析该图片文件。"));
      img.onload=()=>{
        try {
          const encode=(limit,q)=>{
            const scale=Math.min(1,limit/Math.max(img.width||1,img.height||1));
            const w=Math.max(1,Math.round((img.width||1)*scale));
            const h=Math.max(1,Math.round((img.height||1)*scale));
            const canvas=document.createElement("canvas");
            canvas.width=w; canvas.height=h;
            const ctx=canvas.getContext("2d");
            ctx.drawImage(img,0,0,w,h);
            let out=canvas.toDataURL("image/webp",q);
            if(!out.startsWith("data:image/webp")) out=canvas.toDataURL("image/jpeg",q);
            return out;
          };
          let out=encode(maxSide,quality);
          if(out.length>maxBytes) out=encode(Math.round(maxSide*0.75),0.72);
          if(out.length>maxBytes) out=encode(Math.round(maxSide*0.55),0.62);
          if(out.length>maxBytes) out=encode(Math.round(maxSide*0.42),0.52);
          resolve(out);
        } catch {
          reject(new Error("处理图片失败，请换一张图片重试。"));
        }
      };
      img.src=String(reader.result||"");
    };
    reader.readAsDataURL(file);
  });
}

export function readSavedWallpaper() {
  const o=readLocalJson(WALLPAPER_KEY,null);
  if(!o || typeof o!=="object") return {...DEFAULT_WALLPAPER};
  const clamp=(v,min,max,def)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):def;};
  const validMedia=v=>typeof v==="string" && (v.startsWith("data:image/") || v.startsWith("idb:"));
  return {
    image:validMedia(o.image) ? o.image : "",
    blur:clamp(o.blur,0,20,DEFAULT_WALLPAPER.blur),
    dim:clamp(o.dim,0,80,DEFAULT_WALLPAPER.dim),
    cardOpacity:clamp(o.cardOpacity,40,100,DEFAULT_WALLPAPER.cardOpacity),
    cardBgImage:validMedia(o.cardBgImage) ? o.cardBgImage : "",
    cardBgDim:clamp(o.cardBgDim,10,85,DEFAULT_WALLPAPER.cardBgDim),
    bgMotion:BG_MOTIONS.some(x=>x.id===o.bgMotion) ? o.bgMotion : DEFAULT_WALLPAPER.bgMotion
  };
}

export function cropAvatarFile(file) {
  return new Promise((resolve,reject)=>{
    if(!file || !/^image\//i.test(file.type||"")) {
      reject(new Error("请选择有效的图片文件（PNG / JPG / WebP）。"));
      return;
    }
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("读取图片文件失败。"));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error("无法解析该图片文件。"));
      img.onload=()=>{
        try {
          const encode=(size,q)=>{
            const canvas=document.createElement("canvas");
            canvas.width=size;
            canvas.height=size;
            const ctx=canvas.getContext("2d");
            const side=Math.min(img.width,img.height);
            const sx=(img.width-side)/2;
            const sy=(img.height-side)/2;
            ctx.drawImage(img,sx,sy,side,side,0,0,size,size);
            let out=canvas.toDataURL("image/webp",q);
            if(!out.startsWith("data:image/webp")) out=canvas.toDataURL("image/jpeg",q);
            return out;
          };
          let dataUrl=encode(256,0.85);
          if(dataUrl.length>52000) dataUrl=encode(224,0.75);
          if(dataUrl.length>52000) dataUrl=encode(180,0.68);
          resolve(dataUrl);
        } catch {
          reject(new Error("处理头像图片失败。"));
        }
      };
      img.src=String(reader.result||"");
    };
    reader.readAsDataURL(file);
  });
}

export function safeApi() {
  const raw=window.gzSchedule;
  if(raw) return raw;
  const noop=()=>{};
  return {
    onState:()=>noop, onClosePrompt:()=>noop, resolveClose:noop, ready:noop, sync:noop, online:noop, checkIntranet:noop,
    login:noop, refreshCaptcha:noop, cancelLogin:noop, logout:noop, clearTimetable:noop, updateTermConfig:noop,
    startShare:noop, stopShare:noop, subscribeShare:noop, unsubscribeShare:noop,
    updateNotify:noop, testNotify:noop, openSystemSetting:noop, syncCalendarNow:noop,
    clearCalendarNow:noop, saveIcsFile:null, savePngFile:null, checkUpdate:noop, installUpdate:noop, ignoreUpdate:noop,
    openUpdateUrl:noop, copyText:null, speakNav:null, stopNavVoice:null, setKeepScreenOn:noop, clearToast:noop,
    cxGetState:()=>Promise.resolve({ok:true,state:{loggedIn:false,phone:"",uid:"",courses:[],updatedAt:0}}),
    cxLogin:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    cxLogout:()=>Promise.resolve({ok:true,state:{loggedIn:false,phone:"",uid:"",courses:[],updatedAt:0}}),
    cxSyncCourses:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    cxCourseDetail:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    cxCourseMaterials:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    cxTaskDetail:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    cxReadFile:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    cxDownloadFile:()=>Promise.resolve({ok:false,error:"当前环境不支持学习通直连"}),
    qqGetState:()=>Promise.resolve({ok:false,supported:false,permissionOk:false,enabled:false,keywords:"",count:0,recent:[]}),
    qqUpdateConfig:()=>Promise.resolve({ok:false,supported:false}),
    qqGetMessages:()=>Promise.resolve({ok:false,supported:false,messages:[],error:"当前设备非 Android 端，无法读取系统 QQ 通知"}),
    qqClearMessages:()=>Promise.resolve({ok:false,supported:false}),
    setAppIcon:noop,
    pinCustomShortcut:noop,
    toggleDesktopWidget:noop,
    saveBinaryFile:null
  };
}

export function copyText(text, api) {
  const val=String(text||"");
  if(!val) return Promise.resolve(false);
  if(api && typeof api.copyText==="function") {
    try { api.copyText(val); return Promise.resolve(true); } catch {}
  }
  if(fallbackCopy(val)) return Promise.resolve(true);
  if(navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(val).then(()=>true).catch(()=>false);
  }
  return Promise.resolve(false);
}

export function fallbackCopy(text) {
  try {
    const host=document.querySelector("dialog[open]") || document.body;
    const ta=document.createElement("textarea");
    ta.value=text;
    ta.setAttribute("readonly","");
    ta.style.cssText="position:fixed;left:-9999px;top:0;opacity:0;";
    host.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok=document.execCommand("copy");
    host.removeChild(ta);
    return ok;
  } catch { return false; }
}

export function formatBytes(n) {
  const num=Number(n||0);
  if(!num || num<=0) return "";
  if(num>=1024*1024) return (num/1024/1024).toFixed(1)+" MB";
  return Math.max(1,Math.round(num/1024))+" KB";
}

export function readLocalJson(key,fallback) {
  try {
    const raw=localStorage.getItem(key);
    if(!raw) return fallback;
    const obj=JSON.parse(raw);
    return obj!==null && obj!==undefined ? obj : fallback;
  } catch { return fallback; }
}

export function readOfflineSnapshot() {
  const obj=readLocalJson(CACHE_KEY,null);
  return obj && Array.isArray(obj.Lessons) ? obj : null;
}

export function readSavedTheme() {
  try {
    const t=localStorage.getItem(THEME_KEY);
    return (t==="light" || t==="dark" || t==="auto") ? t : "auto";
  } catch { return "auto"; }
}

export function readSavedPalette() {
  try {
    const p=localStorage.getItem(PALETTE_KEY);
    return THEME_PALETTES.some(x=>x.id===p) ? p : "apple";
  } catch { return "apple"; }
}

export function readSavedLayout() {
  try {
    const raw=localStorage.getItem(LAYOUT_KEY);
    if(!raw) return {...DEFAULT_LAYOUT};
    const o=JSON.parse(raw);
    if(!o || typeof o!=="object") return {...DEFAULT_LAYOUT};
    return {
      preset:LAYOUT_PRESETS.some(x=>x.id===o.preset) ? o.preset : DEFAULT_LAYOUT.preset,
      cardStyle:CARD_STYLES.some(x=>x.id===o.cardStyle) ? o.cardStyle : DEFAULT_LAYOUT.cardStyle,
      weekendMode:WEEKEND_MODES.some(x=>x.id===o.weekendMode) ? o.weekendMode : DEFAULT_LAYOUT.weekendMode,
      sidebarPos:o.sidebarPos==="right" ? "right" : "left",
      textAlign:o.textAlign==="center" ? "center" : "left",
      radius:RADIUS_MODES.some(x=>x.id===o.radius) ? o.radius : DEFAULT_LAYOUT.radius,
      fontScale:FONT_SCALES.some(x=>x.id===o.fontScale) ? o.fontScale : DEFAULT_LAYOUT.fontScale,
      gridLines:GRID_LINES.some(x=>x.id===o.gridLines) ? o.gridLines : DEFAULT_LAYOUT.gridLines,
      showTeacher:Boolean(o.showTeacher),
      showTime:o.showTime!==false,
      hideBreaks:Boolean(o.hideBreaks),
      liquidGlass:Boolean(o.liquidGlass),
      cardMotion:CARD_MOTIONS.some(x=>x.id===o.cardMotion) ? o.cardMotion : DEFAULT_LAYOUT.cardMotion,
      splashAnim:o.splashAnim===true,
      reduceMotion:Boolean(o.reduceMotion),
      motionSpeed:Math.max(0.5,Math.min(2,Number(o.motionSpeed)||1)),
      motionSmoothness:Math.max(0,Math.min(100,Number.isFinite(Number(o.motionSmoothness)) ? Number(o.motionSmoothness) : 65)),
      motionIntensity:Math.max(20,Math.min(150,Number.isFinite(Number(o.motionIntensity)) ? Number(o.motionIntensity) : 100)),
      motionTrail:Math.max(0,Math.min(100,Number.isFinite(Number(o.motionTrail)) ? Number(o.motionTrail) : 35))
    };
  } catch { return {...DEFAULT_LAYOUT}; }
}
