// 常量、纯 JS SHA-256、头像裁剪、跨端桥接兜底与本地缓存工具

export const days=["周一","周二","周三","周四","周五","周六","周日"];
export const shortDays=["一","二","三","四","五","六","日"];
export const fullDays=["星期一","星期二","星期三","星期四","星期五","星期六","星期日"];
export const CACHE_KEY="gz_schedule_offline_cache_v1";
export const THEME_KEY="gz_theme_v1";
export const CUSTOM_LESSONS_KEY="gz_custom_lessons_v1";
export const COURSE_NOTES_KEY="gz_course_notes_v1";
export const ROOM_FLOORS_KEY="gz_room_floors_v1";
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
    onState:()=>noop, ready:noop, sync:noop, online:noop, checkIntranet:noop,
    login:noop, refreshCaptcha:noop, cancelLogin:noop, logout:noop, clearTimetable:noop,
    startShare:noop, stopShare:noop, subscribeShare:noop, unsubscribeShare:noop,
    updateNotify:noop, testNotify:noop, openSystemSetting:noop, syncCalendarNow:noop,
    clearCalendarNow:noop, saveIcsFile:null, checkUpdate:noop, installUpdate:noop, ignoreUpdate:noop,
    openUpdateUrl:noop, copyText:null, clearToast:noop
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
