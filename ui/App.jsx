import React,{useEffect,useMemo,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {
  academicCalendar,buildCourseColorMap,campusTime,courseToneIndex,findNextLesson,
  formatCountdown,lessonColorKey,lessonEndTime,lessonStartTime,lessonsForView,
  level,occurs,parseRoomInfo,periods,weekDates,weekday,weekNumber
} from "./clock.mjs";
import {timetable} from "./timetable.mjs";
import {CampusMapDialog,prefetchAmapSdk} from "./campusMap.jsx";
import {buildIcsCalendar} from "./icsExport.mjs";

const days=["周一","周二","周三","周四","周五","周六","周日"];
const shortDays=["一","二","三","四","五","六","日"];
const fullDays=["星期一","星期二","星期三","星期四","星期五","星期六","星期日"];
const CACHE_KEY="gz_schedule_offline_cache_v1";
const THEME_KEY="gz_theme_v1";
const CUSTOM_LESSONS_KEY="gz_custom_lessons_v1";
const COURSE_NOTES_KEY="gz_course_notes_v1";
const ROOM_FLOORS_KEY="gz_room_floors_v1";
const USER_AVATAR_KEY="gz_user_avatar_v1";
const USER_AVATAR_ETAG_KEY="gz_user_avatar_etag_v1";
const AVATAR_API_BASE="https://class.violet27chen.com/api/avatar";

// 纯 JS 同步 SHA-256（兼容 Electron file:// 与 Android WebView，不依赖 crypto.subtle）
function sha256HexSync(input) {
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

function cropAvatarFile(file) {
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

function safeApi() {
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

function copyText(text, api) {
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

function fallbackCopy(text) {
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

function Spinner({size=14}) {
  return <svg className="spin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>;
}

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state={error:null}; }
  static getDerivedStateFromError(error) { return {error}; }
  componentDidCatch() {}
  render() {
    if(this.state.error) {
      return <div className="crash-screen">
        <div className="crash-card">
          <div className="app-mark lg">广</div>
          <h2>界面遇到了意外错误</h2>
          <p>{this.state.error?.message||"渲染时出现未知异常，请尝试重新加载。"}</p>
          <button type="button" className="btn-primary" onClick={()=>window.location.reload()}>重新加载</button>
        </div>
      </div>;
    }
    return this.props.children;
  }
}

function Icon({name,size=16}) {
  const paths={
    grid:<><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M9 9.5V20M15 9.5V20"/></>,
    calendar:<><rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></>,
    sidebar:<><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/></>,
    sync:<><path d="M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5M4 13a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/></>,
    clock:<><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v4.5l3 1.8"/></>,
    pin:<><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></>,
    user:<><circle cx="12" cy="8" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></>,
    teacher:<><circle cx="12" cy="7.5" r="3.2"/><path d="M5.5 19.5a6.5 6.5 0 0 1 13 0"/></>,
    share:<><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></>,
    bell:<><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></>,
    wifi:<><path d="M5 12.55a11 11 0 0 1 14.08 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/></>,
    wifiOff:<><path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 12.55a10.94 10.94 0 0 1 5.17-2.39M16.72 11.06A10.94 10.94 0 0 1 19 12.55M12 20h.01"/></>,
    shield:<><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
    check:<path d="m5 12.5 4.5 4.5L19 7.5"/>,
    alert:<><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></>,
    copy:<><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></>,
    sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2m0 15v2M5.28 5.28l1.42 1.42m10.6 10.6 1.42 1.42M2.5 12h2m15 0h2M5.28 18.72l1.42-1.42m10.6-10.6 1.42-1.42"/></>,
    moon:<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11Z"/>,
    left:<path d="m15 18-6-6 6-6"/>,
    right:<path d="m9 18 6-6-6-6"/>,
    close:<path d="m6 6 12 12M18 6 6 18"/>,
    chevron:<path d="m7.5 10 4.5 4.5 4.5-4.5"/>,
    logout:<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></>,
    trash:<><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></>,
    map:<><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></>,
    nav:<polygon points="3 11 22 2 13 21 11 13 3 11"/>,
    plus:<><path d="M12 5v14M5 12h14"/></>,
    download:<><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></>,
    note:<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></>,
    monitor:<><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></>,
    search:<><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></>,
    camera:<><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></>,
    more:<><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Dialog({title,close,children,className=""}) {
  const ref=useRef(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className={className} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}}>
    <div className="dialog-head"><h2>{title}</h2><button type="button" className="icon-close" aria-label="关闭" onClick={close}><Icon name="close" size={16}/></button></div>
    {children}
  </dialog>;
}

function ConfirmDialog({title,message,confirmText,onConfirm,close}) {
  return <Dialog title={title} close={close} className="confirm-dialog">
    <p className="confirm-msg">{message}</p>
    <footer>
      <button type="button" className="btn-ghost" onClick={close}>取消</button>
      <button type="button" id="confirm-danger-btn" className="btn-danger-solid" onClick={()=>{onConfirm();close();}}>{confirmText}</button>
    </footer>
  </Dialog>;
}

function LegalDialog({close}) {
  return <Dialog title="隐私政策与免责声明" close={close} className="legal-dialog">
    <div className="legal-content">
      <div className="legal-badge"><Icon name="shield" size={14}/>生效日期：2026 年 12 月 4 日 · 本地加密保护 · 未共享不上传</div>
      <div className="legal-section">
        <h3>一、服务性质</h3>
        <p>「广职课表」系独立开发的第三方校园课程查询辅助工具，非学校或教务管理平台运营方的官方产品，与相关机构不存在隶属、授权或代理关系。</p>
      </div>
      <div className="legal-section">
        <h3>二、隐私保护与本地数据存储</h3>
        <ul>
          <li><strong>凭据本地加密保存</strong>：您输入的账号、密码及登录状态仅通过系统安全加密机制保存于本机设备中，不明文存储，亦不向开发者或任何第三方传输、披露。</li>
          <li><strong>非共享不上传</strong>：在您未主动启用课表共享功能时，您的课程信息及离线缓存仅留存于个人设备本地，本应用不会向任何外部服务器上传上述数据。</li>
          <li><strong>自主清除权</strong>：您可随时在应用内退出登录并一键彻底清除本机保存的全部账号凭据与课表缓存。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>三、课表共享服务说明</h3>
        <ul>
          <li><strong>主动开启与脱敏</strong>：共享功能默认关闭。仅经您主动开启后，方将脱敏后的课程安排生成共享链接供同班同学免登录同步；共享内容不含学号、密码及身份凭据，且默认隐藏个人姓名。</li>
          <li><strong>随时终止与责任自负</strong>：您可随时停止共享并清除已发布的共享内容；请妥善控制共享链接的分发范围，因自行对外传播导致的风险由发起方自行承担。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>四、免责声明与使用规范</h3>
        <ul>
          <li><strong>以学校官方通知为准</strong>：全部课程安排、临时调停课、地点变更及考务信息均以学校教务部门及官方平台发布为准。因网络异常、系统变更、缓存延迟或共享未更新导致的漏课、误课等损失，本应用及开发者不承担法律责任。</li>
          <li><strong>按现状提供与合法使用</strong>：本应用按「现状」提供服务。请勿在公共设备长期留存登录状态，亦不得将本应用用于干扰校园网络正常运行或侵害他人合法权益的用途。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>五、开源协议（GNU GPL-3.0）</h3>
        <p>本软件基于 <strong>GNU General Public License v3.0 (GPL-3.0)</strong> 开源发布（Copyright © 2026 violet27chen），无广告、无商业追踪。任何修改或衍生版本对外分发时必须同样以 GPL-3.0 协议开放源代码并保留原始版权与协议声明。</p>
      </div>
    </div>
    <footer><button type="button" className="btn-primary" onClick={close}>已阅读并同意</button></footer>
  </Dialog>;
}

const REPO_URL = "https://github.com/violet27chen/gz-class/";
const LICENSE_URL = "https://github.com/violet27chen/gz-class/blob/main/LICENSE";

function AboutDialog({api,close,openLegal,onNotify}) {
  const [copied,setCopied]=useState(false);
  async function handleCopyRepo() {
    const ok=await copyText("https://github.com/violet27chen/gz-class", api);
    if(ok) {
      setCopied(true);
      onNotify?.("ok","已复制仓库地址。");
      setTimeout(()=>setCopied(false),2200);
    }
  }
  return <Dialog title="关于广职课表" close={close} className="about-dialog">
    <div className="legal-content">
      <div className="legal-badge"><Icon name="shield" size={14}/>GNU GPL-3.0 · 免费开源 · 零广告</div>
      <div className="about-repo-row">
        <code className="about-repo-url">github.com/violet27chen/gz-class</code>
        <button type="button" className="btn-ghost" onClick={handleCopyRepo}>
          <Icon name={copied?"check":"copy"} size={14}/>{copied?"已复制":"复制"}
        </button>
      </div>
    </div>
    <footer>
      <button type="button" className="btn-ghost" onClick={()=>api.openUpdateUrl?.(LICENSE_URL)}>GPL-3.0 全文</button>
      <button type="button" className="btn-primary" onClick={()=>api.openUpdateUrl?.(REPO_URL)}>开源仓库</button>
    </footer>
    <div className="alt-action">
      <button type="button" className="link-btn" onClick={openLegal}>隐私与免责</button>
    </div>
  </Dialog>;
}

function LoginDialog({model,api,close,openShare,openLegal,onRequestLogout,onRequestClear,avatarUrl,onPickAvatar,onClearAvatar}) {
  const [username,setUsername]=useState("");
  const [password,setPassword]=useState("");
  const [captcha,setCaptcha]=useState("");
  const [showPwd,setShowPwd]=useState(false);
  const [localError,setLocalError]=useState("");
  const startNonce=useRef(model.auth?.nonce||0);
  const auth=model.auth||{};
  const student=model.student||model.snapshot?.Student||null;
  const net=model.intranet||{state:"checking",message:"正在检测校园内网…"};
  const cred=model.credState||{state:"none",message:"尚未登录"};

  useEffect(()=>{ if((auth.nonce||0)!==startNonce.current) close(); },[auth.nonce]);
  useEffect(()=>{ if(auth.captcha) setCaptcha(""); },[auth.captcha]);

  function handleClose() {
    if(auth.busy) return;
    api.cancelLogin();
    close();
  }
  function submit(e) {
    e.preventDefault();
    if(!username.trim()){setLocalError("请输入学号或教工号。");return;}
    if(!password){setLocalError("请输入教务系统密码。");return;}
    if(auth.captcha && !captcha.trim()){setLocalError("请输入验证码。");return;}
    setLocalError("");
    api.login({username:username.trim(),password,captcha:captcha.trim()});
  }

  const err=localError||auth.error;
  const initial=student?.Name && !student.IsShared ? student.Name.slice(0,1) : "";

  return <Dialog title={model.hasCredentials?"账号与教务连接":"登录教务系统"} close={handleClose} className="login-dialog">
    <form onSubmit={submit}>
      <div className="profile-card">
        <button type="button" className="profile-avatar editable" title="点击更换个人头像（登录后自动云端同步，不修改教务系统）" onClick={onPickAvatar}>
          {avatarUrl ? <img src={avatarUrl} alt="个人头像"/> : (initial||<Icon name="user" size={18}/>)}
          <span className="avatar-edit-mask"><Icon name="camera" size={13}/></span>
        </button>
        <div className="profile-meta">
          <strong>{(student&&student.Name&&!student.IsShared)?student.Name:"自定义头像"}</strong>
          <span>{(student&&student.Name&&!student.IsShared)?[student.Id||model.account,student.ClassName||student.Major,"头像云端同步"].filter(Boolean).join(" · "):"登录教务账号后自动云端保留（不修改教务系统）"}</span>
        </div>
        <div className="profile-avatar-acts">
          <button type="button" className="diag-btn" onClick={onPickAvatar}>更换头像</button>
          {avatarUrl && <button type="button" className="inline-link" onClick={onClearAvatar}>恢复默认</button>}
        </div>
      </div>

      <div className="diag-box">
        <div className={"diag-row "+net.state}>
          <span className="diag-left"><Icon name={net.state==="offline"?"wifiOff":"wifi"} size={14}/><span>{net.message||"检测内网…"}</span></span>
          <button type="button" className="diag-btn" disabled={net.state==="checking"} onClick={()=>api.checkIntranet()}>检测</button>
        </div>
        <div className={"diag-row cred-"+cred.state}>
          <span className="diag-left"><Icon name={cred.state==="invalid"||cred.state==="captcha"?"alert":"shield"} size={14}/><span>{cred.message||"未登录"}</span></span>
        </div>
      </div>

      <label>学号 / 教工号
        <input id="login-user" type="text" autoComplete="username" value={username} placeholder="请输入学号或教工号" disabled={auth.busy} autoFocus={!username} onChange={e=>setUsername(e.target.value)}/>
      </label>
      <label>教务密码
        <div className="pwd-wrap">
          <input id="login-pass" type={showPwd?"text":"password"} autoComplete="current-password" value={password} placeholder="请输入教务系统密码" disabled={auth.busy} autoFocus={!!username} onChange={e=>setPassword(e.target.value)}/>
          <button type="button" className="pwd-toggle" onClick={()=>setShowPwd(v=>!v)} disabled={auth.busy}>{showPwd?"隐藏":"显示"}</button>
        </div>
      </label>
      {auth.captcha&&<label>验证码
        <div className="captcha-row">
          <input id="login-captcha" type="text" value={captcha} placeholder="请输入验证码" disabled={auth.busy} onChange={e=>setCaptcha(e.target.value)}/>
          <button type="button" className="captcha-btn" title="点击刷新验证码" disabled={auth.busy} onClick={()=>api.refreshCaptcha()}>
            <img src={auth.captcha} alt="验证码"/>
          </button>
        </div>
      </label>}
      {err&&<p role="alert">{err}</p>}
      <footer className="login-footer">
        {model.snapshot?.Lessons?.length>0&&<button type="button" id="dialog-clear-btn" className="btn-ghost" disabled={auth.busy} onClick={onRequestClear}><Icon name="trash" size={14}/>清空课表</button>}
        {model.hasCredentials&&<button type="button" id="logout-btn" className="btn-danger" disabled={auth.busy} onClick={onRequestLogout}><Icon name="logout" size={14}/>退出登录</button>}
        <button id="login-submit" className="btn-primary" disabled={auth.busy}>{auth.busy?<><Spinner size={14}/>登录中…</>:"登录并同步"}</button>
      </footer>
      <div className="alt-action">
        <button type="button" className="link-btn" onClick={()=>{handleClose();openShare("import");}}>导入共享短链</button>
        <span>·</span>
        <button type="button" className="link-btn" onClick={openLegal}>隐私与免责</button>
      </div>
    </form>
  </Dialog>;
}

function ShareDialog({model,api,initialTab="publish",close,openLegal,onNotify}) {
  const share=model.share||{};
  const [tab,setTab]=useState(share.mode==="shared"?"import":initialTab);
  const [hideName,setHideName]=useState(share.hideName!==false);
  const [importUrl,setImportUrl]=useState("");
  const [copied,setCopied]=useState(false);
  const [localError,setLocalError]=useState("");
  const [pending,setPending]=useState("");
  const inputRef=useRef(null);

  useEffect(()=>{ if(!share.busy && pending) setPending(""); },[share.busy]);
  const isBusy=Boolean(share.busy || pending);

  async function handleCopy() {
    if(!share.publishUrl) return;
    if(inputRef.current) { try { inputRef.current.select(); } catch {} }
    const ok=await copyText(share.publishUrl, api);
    if(ok) {
      setCopied(true);
      onNotify?.("ok","已复制共享链接，发给同学即可免装直接查看。");
      setTimeout(()=>setCopied(false),2400);
    } else {
      setLocalError("自动复制受限，请手动选中上方链接复制。");
    }
  }

  function startAction(kind, fn) {
    setLocalError("");
    setPending(kind);
    fn();
  }

  function handleSubscribe(e) {
    e.preventDefault();
    if(!importUrl.trim()){setLocalError("请粘贴同学发给你的公网共享链接或短码。");return;}
    startAction("import", ()=>api.subscribeShare({url:importUrl.trim()}));
  }

  const err=localError||share.error||share.publishError;

  return <Dialog title="公网共享课表" close={close} className="share-dialog">
    <div className="seg-control full" role="tablist">
      <button type="button" role="tab" aria-selected={tab==="publish"} className={tab==="publish"?"active":""} onClick={()=>{setTab("publish");setLocalError("");}}>共享我的课表</button>
      <button type="button" role="tab" aria-selected={tab==="import"} className={tab==="import"?"active":""} onClick={()=>{setTab("import");setLocalError("");}}>导入同学共享</button>
    </div>

    {tab==="publish" ? (
      <div className="share-pane">
        <label className="check-row">
          <input type="checkbox" checked={hideName} disabled={isBusy} onChange={e=>setHideName(e.target.checked)}/>
          <span>隐藏真实姓名</span>
        </label>

        {share.publishEnabled && share.publishUrl ? (
          <div className="share-box">
            <div className="share-status-tag"><i/>共享中{share.publishUpdatedAt?" · "+share.publishUpdatedAt:""}</div>
            <div className="copy-row">
              <input ref={inputRef} type="text" readOnly value={share.publishUrl} onFocus={e=>e.target.select()} onClick={e=>e.target.select()}/>
              <button type="button" className={"btn-primary"+(copied?" copied-ok":"")} onClick={handleCopy}><Icon name={copied?"check":"copy"} size={14}/>{copied?"已复制":"复制"}</button>
            </div>
            <footer className="share-actions">
              <button type="button" className="btn-danger" disabled={isBusy} onClick={()=>startAction("stop",()=>api.stopShare())}>
                {pending==="stop"?<><Spinner size={13}/>停止中…</>:"停止共享"}
              </button>
              <button type="button" className="btn-ghost" disabled={isBusy} onClick={()=>startAction("update",()=>api.startShare({hideName}))}>
                {(isBusy && pending!=="stop")?<><Spinner size={13}/>更新中…</>:"立即更新"}
              </button>
            </footer>
          </div>
        ) : (
          <footer>
            <button type="button" className="btn-primary" disabled={isBusy||!model.snapshot?.Lessons?.length} onClick={()=>startAction("start",()=>api.startShare({hideName}))}>
              {isBusy?<><Spinner size={14}/>生成中…</>:"开启共享"}
            </button>
          </footer>
        )}
      </div>
    ) : (
      <form className="share-pane" onSubmit={handleSubscribe}>
        {share.mode==="shared" && share.subscribeUrl && (
          <div className="share-box active-sub">
            <div className="share-status-tag"><i/>已订阅：{share.sharedBy||share.className||"共享课表"}{share.subscribeUpdatedAt?" · "+share.subscribeUpdatedAt:""}</div>
            <div className="sub-url">{share.subscribeUrl}</div>
          </div>
        )}
        <label>共享链接或 6 位短码
          <input id="share-url-input" type="text" value={importUrl} placeholder="https://class.violet27chen.com/xxxxxx" disabled={isBusy} onChange={e=>setImportUrl(e.target.value)}/>
        </label>
        <footer>
          {share.mode==="shared" && <button type="button" className="btn-danger" disabled={isBusy} onClick={()=>startAction("unsub",()=>api.unsubscribeShare())}>
            {pending==="unsub"?<><Spinner size={13}/>退出中…</>:"退出订阅"}
          </button>}
          <button id="share-import-btn" className="btn-primary" disabled={isBusy}>
            {(isBusy && pending!=="unsub")?<><Spinner size={14}/>拉取中…</>:"导入同步"}
          </button>
        </footer>
      </form>
    )}
    {err && <p role="alert">{err}</p>}
    <div className="alt-action">
      <button type="button" className="link-btn" onClick={openLegal}>隐私与免责</button>
    </div>
  </Dialog>;
}

const PERM_GUIDE_KEY="gz_perm_guide_done_v1";

function AndroidPermissionChecklist({n,api,showNextAlarm=false}) {
  return <div className="pref-group">
    {showNextAlarm && n.nextAlarm && <div className="pref-row">
      <div className="pref-copy"><strong>下次后台唤醒</strong></div>
      <span className="perm-val">{n.nextAlarm}</span>
    </div>}
    <div className="pref-row">
      <div className="pref-copy"><strong>顶部灵动岛悬浮窗</strong></div>
      {n.overlayOk ? <span className="perm-ok">已开启</span> : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("overlay")}>去授权</button>}
    </div>
    <div className="pref-row">
      <div className="pref-copy"><strong>系统通知权限</strong></div>
      {n.notifPermOk ? <span className="perm-ok">已开启</span> : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("notifPerm")}>去授权</button>}
    </div>
    <div className="pref-row">
      <div className="pref-copy"><strong>后台防杀（忽略电池优化）</strong></div>
      {n.batteryOk ? <span className="perm-ok">已开启</span> : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("battery")}>去授权</button>}
    </div>
    <div className="pref-row">
      <div className="pref-copy"><strong>精确闹钟唤醒</strong></div>
      {n.exactAlarmOk ? <span className="perm-ok">已开启</span> : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("alarm")}>去授权</button>}
    </div>
    <div className="pref-row">
      <div className="pref-copy"><strong>系统日历（原子岛 / 流体云）</strong></div>
      {n.calendarPermOk ? <span className="perm-ok">已授权</span> : <button type="button" className="diag-btn" onClick={()=>api.syncCalendarNow?.()}>去授权</button>}
    </div>
  </div>;
}

function PermissionGuideDialog({model,api,onSkip}) {
  const n=model.notify||{};
  const allCoreOk=Boolean(n.overlayOk && n.notifPermOk && n.batteryOk && n.exactAlarmOk);
  return <Dialog title="开启提醒与灵动岛权限" close={onSkip} className="notify-dialog">
    <div className="notify-box">
      <AndroidPermissionChecklist n={n} api={api} showNextAlarm={false}/>
      <footer>
        <button type="button" className="btn-ghost" onClick={onSkip}>跳过</button>
        {allCoreOk
          ? <button type="button" className="btn-primary" onClick={onSkip}>进入课表</button>
          : <button type="button" className="btn-primary" onClick={()=>api.testNotify()}>测试灵动岛</button>}
      </footer>
    </div>
  </Dialog>;
}

function ReminderDialog({model,api,close,onExportIcs,onCheckUpdate}) {
  const n=model.notify||{enabled:true,liveIsland:true,calendarSync:false,closeToTray:true,autoStart:false,platform:"desktop"};
  const isAndroid=n.platform==="android";
  const [calBusy,setCalBusy]=useState(false);
  const [testBusy,setTestBusy]=useState(false);
  const update=(patch)=>api.updateNotify({
    enabled:n.enabled!==false,
    liveIsland:n.liveIsland!==false,
    closeToTray:n.closeToTray!==false,
    autoStart:Boolean(n.autoStart),
    ...patch
  });
  const doCal=fn=>{ setCalBusy(true); fn?.(); setTimeout(()=>setCalBusy(false),1800); };
  const doTest=()=>{ setTestBusy(true); api.testNotify(); setTimeout(()=>setTestBusy(false),1000); };
  return <Dialog title={isAndroid?"上课提醒与灵动岛":"提醒与偏好设置"} close={close} className="notify-dialog">
    <div className="notify-box">
      <div className="pref-group">
        <label className="pref-row">
          <div className="pref-copy">
            <strong>课前 30 分钟提醒</strong>
            <span>开课前通过系统通知提醒教室与时间</span>
          </div>
          <input type="checkbox" className="ios-switch" checked={n.enabled!==false} onChange={e=>update({enabled:e.target.checked})}/>
        </label>
        {isAndroid ? <>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>顶部灵动岛胶囊</strong>
              <span>课前 30 分钟在顶部挖孔处显示实时倒计时</span>
            </div>
            <input type="checkbox" className="ios-switch" checked={n.liveIsland!==false} disabled={n.enabled===false} onChange={e=>update({liveIsland:e.target.checked})}/>
          </label>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>同步到系统日历</strong>
              <span>联动手机原生原子岛 / 流体云 / 实况窗</span>
            </div>
            <input type="checkbox" className="ios-switch" checked={Boolean(n.calendarSync)} onChange={e=>update({calendarSync:e.target.checked})}/>
          </label>
        </> : <>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>关闭窗口时最小化至托盘</strong>
              <span>保持后台运行以准时推送上课通知</span>
            </div>
            <input type="checkbox" className="ios-switch" checked={n.closeToTray!==false} onChange={e=>update({closeToTray:e.target.checked})}/>
          </label>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>开机静默自启进托盘</strong>
              <span>系统启动后自动驻留托盘并按时同步</span>
            </div>
            <input type="checkbox" className="ios-switch" checked={Boolean(n.autoStart)} onChange={e=>update({autoStart:e.target.checked})}/>
          </label>
        </>}
      </div>

      {isAndroid && <>
        <div className="pref-group">
          <button type="button" className="pref-action" disabled={calBusy} onClick={()=>doCal(()=>api.syncCalendarNow?.())}>
            <span>{calBusy?<Spinner size={14}/>:<Icon name="calendar" size={15}/>}{calBusy?"同步日历中…":`立即同步系统日历${n.calendarSyncedCount>0?`（已同步 ${n.calendarSyncedCount} 节）`:""}`}</span>
            <Icon name="right" size={14}/>
          </button>
          {n.calendarSyncedCount>0 && <button type="button" className="pref-action danger" disabled={calBusy} onClick={()=>doCal(()=>api.clearCalendarNow?.())}>
            <span><Icon name="trash" size={15}/>清除已同步的课表日程</span>
          </button>}
          <button type="button" className="pref-action" onClick={()=>api.openSystemSetting?.("notification")}>
            <span><Icon name="bell" size={15}/>打开系统通知设置</span>
            <Icon name="right" size={14}/>
          </button>
        </div>
        <AndroidPermissionChecklist n={n} api={api} showNextAlarm={true}/>
      </>}

      <div className="pref-group">
        <button type="button" className="pref-action" onClick={onExportIcs}>
          <span><Icon name="download" size={15}/>导出标准 .ics 日历文件</span>
          <Icon name="right" size={14}/>
        </button>
        <button type="button" className="pref-action" disabled={Boolean(model.update?.checking)} onClick={onCheckUpdate}>
          <span>{model.update?.checking?<Spinner size={14}/>:<Icon name="sync" size={15}/>}{model.update?.checking?"正在检查更新…":"检查软件更新"}</span>
          <Icon name="right" size={14}/>
        </button>
      </div>

      <footer>
        <button type="button" className="btn-ghost" disabled={testBusy} onClick={doTest}>
          {testBusy?<><Spinner size={14}/>发送中…</>:<><Icon name="bell" size={14}/>{isAndroid?"测试灵动岛与通知":"测试系统通知"}</>}
        </button>
        <button type="button" className="btn-primary" onClick={close}>完成</button>
      </footer>
    </div>
  </Dialog>;
}

function formatBytes(n) {
  const num=Number(n||0);
  if(!num || num<=0) return "";
  if(num>=1024*1024) return (num/1024/1024).toFixed(1)+" MB";
  return Math.max(1,Math.round(num/1024))+" KB";
}

function renderInlineMd(text, onOpenUrl) {
  const src=String(text||"");
  const tokenRe=/`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)]+)/g;
  const out=[];
  let last=0, idx=0, m;
  while((m=tokenRe.exec(src))!==null) {
    if(m.index>last) out.push(src.slice(last,m.index));
    const key="t"+(idx++);
    if(m[1]!==undefined) {
      out.push(<code key={key} className="un-code">{m[1]}</code>);
    } else if(m[2]!==undefined) {
      out.push(<strong key={key}>{m[2]}</strong>);
    } else if(m[3]!==undefined && m[4]!==undefined) {
      const url=m[4];
      out.push(onOpenUrl
        ? <button key={key} type="button" className="un-link" onClick={()=>onOpenUrl(url)}>{m[3]}</button>
        : <span key={key} className="un-link">{m[3]}</span>);
    } else if(m[5]!==undefined) {
      const url=m[5];
      const cmp=url.match(/\/compare\/([^/?#]+)/);
      const label=cmp ? cmp[1] : url.replace(/^https?:\/\//,"");
      out.push(onOpenUrl
        ? <button key={key} type="button" className="un-link" onClick={()=>onOpenUrl(url)}>{label}</button>
        : <span key={key} className="un-link">{label}</span>);
    }
    last=tokenRe.lastIndex;
  }
  if(last<src.length) out.push(src.slice(last));
  return out;
}

function UpdateNotesView({text,onOpenUrl}) {
  const raw=String(text||"").trim() || "性能优化与问题修复。";
  const lines=raw.split(/\r?\n/);
  const blocks=[];
  let listItems=[];
  let paraLines=[];
  const flushPara=()=>{
    if(!paraLines.length) return;
    blocks.push(<p key={"p"+blocks.length} className="un-p">{renderInlineMd(paraLines.join(" "),onOpenUrl)}</p>);
    paraLines=[];
  };
  const flushList=()=>{
    if(!listItems.length) return;
    blocks.push(<ul key={"ul"+blocks.length} className="un-list">{listItems}</ul>);
    listItems=[];
  };
  for(let i=0;i<lines.length;i++) {
    const line=lines[i];
    const trimmed=line.trim();
    if(!trimmed) { flushPara(); flushList(); continue; }
    if(/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushPara(); flushList();
      blocks.push(<hr key={"hr"+blocks.length} className="un-hr"/>);
      continue;
    }
    const hMatch=trimmed.match(/^#{1,4}\s+(.+)$/);
    if(hMatch) {
      flushPara(); flushList();
      blocks.push(<h4 key={"h"+blocks.length} className="un-h">{renderInlineMd(hMatch[1],onOpenUrl)}</h4>);
      continue;
    }
    const liMatch=line.match(/^(\s*)[-*•]\s+(.+)$/);
    if(liMatch) {
      flushPara();
      const nested=liMatch[1].length>=2;
      listItems.push(<li key={"li"+i} className={nested?"un-li sub":"un-li"}>{renderInlineMd(liMatch[2],onOpenUrl)}</li>);
      continue;
    }
    flushList();
    paraLines.push(trimmed);
  }
  flushPara();
  flushList();
  return <div className="update-notes">{blocks}</div>;
}

function UpdateDialog({update,pending,platform="desktop",api,close,onRetry}) {
  const u=update||{};
  const checking=Boolean(u.checking || pending);
  const sizeLabel=formatBytes(u.assetSize);
  const resStatus=u.lastResult?.status || "";
  const curVer=u.currentVersion || "0.0.2";
  const plat=u.platform || platform;
  const isAndroid=plat==="android";
  const isWindows=plat==="windows" || plat==="desktop";
  const installState=u.installState || "idle";
  const isBusy=installState==="downloading" || installState==="restarting";
  const pct=Number.isFinite(u.installProgress) ? u.installProgress : -1;
  const needUnknownPerm=isAndroid && (u.canInstallUnknownApps===false || installState==="need_permission");
  const canAutoInstall=Boolean(u.downloadUrl && typeof api?.installUpdate==="function");
  const openAllowedUrl=typeof api?.openUpdateUrl==="function" ? (url)=>api.openUpdateUrl(url) : null;

  if(checking) {
    return <Dialog title="检查更新" close={close} className="update-dialog">
      <div className="update-state-card">
        <div className="update-state-icon spin"><Spinner size={22}/></div>
        <strong className="update-state-title">正在检查更新…</strong>
        <span className="update-ver-pill">当前 v{curVer}</span>
      </div>
    </Dialog>;
  }

  if(u.hasUpdate) {
    const dlText=formatBytes(u.downloadedBytes);
    const totText=formatBytes(u.totalBytes || u.assetSize);
    const primaryLabel=installState==="downloading"
      ? (pct>=0 ? `正在下载 ${pct}%` : "正在下载…")
      : installState==="restarting"
        ? (u.installMode==="nsis" ? "正在启动安装向导…" : "正在重启并替换…")
        : isAndroid
          ? (needUnknownPerm ? "去允许安装未知软件" : "下载并打开安装程序")
          : !isWindows
            ? "下载新版本安装包"
            : (u.installMode==="nsis" ? "下载并运行安装程序" : "自动重启并更新");

    return <Dialog title={`发现新版本 v${u.latestVersion||""}`} close={()=>{if(!isBusy)close();}} className="update-dialog">
      <div className="update-box">
        <div className="update-ver-row">
          <span className="uv-cur">当前 v{curVer}</span>
          <span className="uv-arrow">→</span>
          <span className="uv-new">最新 v{u.latestVersion||"—"}</span>
          {sizeLabel && <span className="uv-size">{sizeLabel}</span>}
        </div>
        <UpdateNotesView text={u.notes} onOpenUrl={openAllowedUrl}/>

        {isAndroid && (
          <div className={"update-perm-tip"+(needUnknownPerm?" warn":"")}>
            <Icon name={needUnknownPerm?"alert":"shield"} size={15}/>
            <div className="upt-copy">
              <strong>{needUnknownPerm?"需允许安装未知软件":"应用内直接拉起安装程序"}</strong>
              <span>
                {needUnknownPerm
                  ? "请允许「广职课表」安装未知应用，开启后返回本页面将自动下载并打开系统安装程序替换旧版本。"
                  : "已具备安装权限，点击下方按钮将自动下载新版本 APK 并打开系统安装程序。"}
              </span>
            </div>
            {needUnknownPerm && <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("installApk")}>去开启</button>}
          </div>
        )}

        {(installState==="downloading" || installState==="restarting" || installState==="installing") && (
          <div className="update-prog-box">
            <div className="update-prog-track">
              <div className={"update-prog-fill"+(pct<0?" indet":"")} style={pct>=0?{width:`${Math.min(100,Math.max(4,pct))}%`}:undefined}/>
            </div>
            <div className="update-prog-meta">
              <span>{u.installMessage || "正在处理更新…"}</span>
              {dlText && <em>{totText ? `${dlText} / ${totText}` : dlText}</em>}
            </div>
          </div>
        )}

        {installState==="error" && u.installMessage && (
          <p role="alert">{u.installMessage}</p>
        )}

        <footer>
          <button type="button" className="btn-ghost" disabled={isBusy} onClick={()=>{api.ignoreUpdate?.(u.latestVersion);close();}}>忽略</button>
          <button type="button" className="btn-ghost" disabled={isBusy} onClick={close}>稍后</button>
          {canAutoInstall ? (
            <button type="button" id="install-update-btn" className="btn-primary" disabled={isBusy} onClick={()=>api.installUpdate()}>
              {isBusy ? <Spinner size={14}/> : <Icon name="download" size={14}/>}
              <span>{primaryLabel}</span>
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={()=>{api.openUpdateUrl?.(u.downloadUrl||u.htmlUrl);close();}}>
              <Icon name="download" size={14}/>立即下载
            </button>
          )}
        </footer>

        <div className="alt-action">
          {(u.downloadUrl || u.htmlUrl) && <button type="button" className="link-btn" onClick={()=>api.openUpdateUrl?.(u.downloadUrl||u.htmlUrl)}>浏览器下载</button>}
          {u.htmlUrl && <><span>·</span><button type="button" className="link-btn" onClick={()=>api.openUpdateUrl?.(u.htmlUrl)}>查看发布说明</button></>}
        </div>
      </div>
    </Dialog>;
  }

  if(resStatus==="error") {
    return <Dialog title="检查更新" close={close} className="update-dialog">
      <div className="update-state-card">
        <div className="update-state-icon err"><Icon name="alert" size={22}/></div>
        <strong className="update-state-title">检查更新失败</strong>
        <span className="update-state-msg">{u.lastResult?.message || "请检查网络连接"}</span>
      </div>
      <footer>
        <button type="button" className="btn-ghost" onClick={close}>关闭</button>
        <button type="button" className="btn-primary" onClick={onRetry}>重试</button>
      </footer>
    </Dialog>;
  }

  return <Dialog title="检查更新" close={close} className="update-dialog">
    <div className="update-box">
      <div className="update-state-card">
        <div className="update-state-icon ok"><Icon name="check" size={22}/></div>
        <strong className="update-state-title">当前已是最新版本</strong>
        <span className="update-ver-pill">v{curVer}</span>
      </div>
      {u.notes?.trim() && <UpdateNotesView text={u.notes} onOpenUrl={openAllowedUrl}/>}
    </div>
    <footer>
      {u.htmlUrl && <button type="button" className="btn-ghost" onClick={()=>api.openUpdateUrl?.(u.htmlUrl)}>发布说明</button>}
      <button type="button" className="btn-primary" onClick={close}>好</button>
    </footer>
  </Dialog>;
}

function AddCustomDialog({defaultWeek,defaultDay,onAdd,close}) {
  const [isExam,setIsExam]=useState(false);
  const [name,setName]=useState("");
  const [dayIdx,setDayIdx]=useState(defaultDay>=0&&defaultDay<7?defaultDay:0);
  const [period,setPeriod]=useState("1-2节");
  const [weeks,setWeeks]=useState("");
  const [room,setRoom]=useState("");
  const [teacher,setTeacher]=useState("");
  const [note,setNote]=useState("");
  const [err,setErr]=useState("");

  function submit(e) {
    e.preventDefault();
    const n=name.trim();
    if(!n) { setErr("请输入课程或考试名称"); return; }
    const w=weeks.trim() || (defaultWeek>0?`${defaultWeek}周`:"1-16周");
    onAdd({
      id:"c_"+Date.now()+"_"+Math.random().toString(36).slice(2,6),
      Name:n, Day:fullDays[dayIdx]||"星期一", Period:period.trim()||"1-2节",
      Weeks:w, Room:room.trim(), Teacher:teacher.trim(), Note:note.trim(),
      IsCustom:true, IsExam:isExam
    });
    close();
  }

  return <Dialog title="添加课程 / 考试日程" close={close} className="custom-dialog">
    <form className="custom-form" onSubmit={submit}>
      <div className="seg-control full" role="group" aria-label="类型">
        <button type="button" className={!isExam?"active":""} onClick={()=>setIsExam(false)}>自定义课程</button>
        <button type="button" className={isExam?"active exam":""} onClick={()=>setIsExam(true)}>考试日程</button>
      </div>
      <label className="field"><span>{isExam?"考试科目":"课程 / 活动名称"}</span><input autoFocus value={name} onChange={e=>{setName(e.target.value);setErr("");}} placeholder={isExam?"例如：高等数学期末考":"例如：选修课 / 社团例会"}/></label>
      <div className="custom-grid-2">
        <label className="field"><span>星期</span>
          <select value={dayIdx} onChange={e=>setDayIdx(Number(e.target.value))}>
            {days.map((d,i)=><option key={d} value={i}>{d}</option>)}
          </select>
        </label>
        <label className="field"><span>节次</span>
          <select value={period} onChange={e=>setPeriod(e.target.value)}>
            {["1-2节","3-4节","6-7节","8-9节","10-11节","12-13节","1-4节","6-9节"].map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      </div>
      <div className="custom-grid-2">
        <label className="field"><span>周次</span><input value={weeks} onChange={e=>setWeeks(e.target.value)} placeholder="如 16周 或 1-16周"/></label>
        <label className="field"><span>教室 / 考场</span><input value={room} onChange={e=>setRoom(e.target.value)} placeholder="如 第一教学楼 305"/></label>
      </div>
      <label className="field"><span>教师 / 监考（选填）</span><input value={teacher} onChange={e=>setTeacher(e.target.value)} placeholder="选填"/></label>
      <label className="field"><span>备注（选填）</span><input value={note} onChange={e=>setNote(e.target.value)} placeholder="例如：闭卷考试、带计算器与学生证"/></label>
      {err && <p className="err-msg">{err}</p>}
      <footer>
        <button type="button" className="btn-ghost" onClick={close}>取消</button>
        <button type="submit" className="btn-primary">{isExam?"保存考试":"添加课程"}</button>
      </footer>
    </form>
  </Dialog>;
}

// macOS Calendar 风格迷你月历（显示当前查看周所在月份，支持直接点选跳转周与天）
function MiniMonthCalendar({monday,activeWeek,currentWeek,nowDate,selectedDay,onPickDate}) {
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
function LessonInspectorBody({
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

function AllWeeksView({lessons,calendar,currentWeek,now,nextInfo,colorFor,onOpen,roomInfoFor}) {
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

function EventBlock({lesson,tone,colorIdx,isSelected,onOpen,style,tall,noteText,floorBadge}) {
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

function DayAgenda({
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

function MobileWeekGrid({
  filtered,columns,rows,breaks,now,dates,activeViewWeek,week,
  calendar,viewArg,nextInfo,colorFor,onOpen,onJumpDay,roomInfoFor
}) {
  const visibleDays=[0,1,2,3,4,5,6];

  const rowIndexMap=useMemo(()=>{
    const map=new Map();
    let r=2;
    const trackHeights=[], breakRows=[], secRows=[];
    const breakByGridRow=new Map(breaks.map(b=>[b.gridRow,b]));
    const secByGridRow=new Map(rows.map(s=>[s.gridRow,s]));
    const maxOrig=Math.max(...rows.map(s=>s.gridRow+s.span-1),...breaks.map(b=>b.gridRow),1);
    for(let orig=2;orig<=maxOrig;) {
      if(breakByGridRow.has(orig)) {
        breakRows.push({...breakByGridRow.get(orig),mRow:r});
        trackHeights.push("24px");
        r++; orig++;
      } else if(secByGridRow.has(orig)) {
        const s=secByGridRow.get(orig);
        const startR=r;
        for(let k=0;k<s.span;k++) { map.set(orig+k,r); trackHeights.push("46px"); r++; }
        secRows.push({...s,mRow:startR});
        orig+=s.span;
      } else { orig++; }
    }
    return {map,secRows,breakRows,gridTemplateRows:"48px "+(trackHeights.join(" "))};
  },[rows,breaks]);

  const isCurrentWeekView=activeViewWeek===null || activeViewWeek===week;

  return <div className="mweek-wrap">
    <div className="mweek-grid" style={{gridTemplateColumns:"34px repeat(7,minmax(0,1fr))",gridTemplateRows:rowIndexMap.gridTemplateRows}}>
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
              {b.lesson.Room&&<span className="mw-room">{b.lesson.Room}</span>}
            </button>;
          })}
        </div>;
      }))}
    </div>
  </div>;
}

function readLocalJson(key,fallback) {
  try {
    const raw=localStorage.getItem(key);
    if(!raw) return fallback;
    const obj=JSON.parse(raw);
    return obj!==null && obj!==undefined ? obj : fallback;
  } catch { return fallback; }
}

function readOfflineSnapshot() {
  const obj=readLocalJson(CACHE_KEY,null);
  return obj && Array.isArray(obj.Lessons) ? obj : null;
}

function readSavedTheme() {
  try {
    const t=localStorage.getItem(THEME_KEY);
    return (t==="light" || t==="dark" || t==="auto") ? t : "auto";
  } catch { return "auto"; }
}

function App() {
  const [model,setModel]=useState(()=>({
    snapshot:readOfflineSnapshot(),
    loading:true,
    login:false,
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
  }));
  const [uiToast,setUiToast]=useState(null);
  const [now,setNow]=useState(()=>campusTime());
  const [view,setView]=useState("current"); // "current" | "all" | "1".."30"
  const [viewportW,setViewportW]=useState(()=>window.innerWidth);
  const [desktopMode,setDesktopMode]=useState("week"); // "week" | "day"
  const [mobileTab,setMobileTab]=useState("day"); // "day" | "week" | "all" | "me"
  const [sidebarOpen,setSidebarOpen]=useState(true);
  const [selectedDay,setSelectedDay]=useState(()=>campusTime().day);
  const [themeMode,setThemeMode]=useState(()=>readSavedTheme());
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
  const [shareTab,setShareTab]=useState(null);
  const [legalOpen,setLegalOpen]=useState(false);
  const [aboutOpen,setAboutOpen]=useState(false);
  const [notifyOpen,setNotifyOpen]=useState(false);
  const [permGuideOpen,setPermGuideOpen]=useState(false);
  const [mapState,setMapState]=useState(null);
  const [confirmAction,setConfirmAction]=useState(null);
  const permCheckedRef=useRef(false);
  const lastUpdateNonceRef=useRef(0);
  const moreRef=useRef(null);
  const api=useMemo(()=>safeApi(),[]);

  const isMobile=viewportW<=768;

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
    const t=setTimeout(()=>setUpdatePending(false), 10000);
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

  const cycleTheme=()=>setThemeMode(m=>m==="auto"?"dark":m==="dark"?"light":"auto");
  const themeLabel=themeMode==="auto"?"跟随系统":themeMode==="dark"?"深色模式":"浅色模式";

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
    setCustomLessons(prev=>{
      const next=[...prev,item];
      try { localStorage.setItem(CUSTOM_LESSONS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setUiToast({id:Date.now(),kind:"ok",message:`已添加${item.IsExam?"考试":"课程"}「${item.Name}」。`});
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
    const n=model.notify;
    if(permCheckedRef.current || !n || n.platform!=="android") return;
    permCheckedRef.current=true;
    let skipped=false;
    try { skipped=localStorage.getItem(PERM_GUIDE_KEY)==="1"; } catch {}
    const missing=!(n.overlayOk && n.notifPermOk && n.batteryOk && n.exactAlarmOk);
    if(!skipped && missing) setPermGuideOpen(true);
  },[model.notify?.platform,model.notify?.overlayOk,model.notify?.notifPermOk,model.notify?.batteryOk,model.notify?.exactAlarmOk]);

  const dismissPermGuide=()=>{
    try { localStorage.setItem(PERM_GUIDE_KEY,"1"); } catch {}
    setPermGuideOpen(false);
  };

  useEffect(()=>{
    const unsub=api.onState(next=>{
      if(!next || typeof next!=="object") return;
      if(next.snapshot && Array.isArray(next.snapshot.Lessons)) {
        try { localStorage.setItem(CACHE_KEY,JSON.stringify(next.snapshot)); } catch {}
      } else if(next.snapshot===null) {
        try { localStorage.removeItem(CACHE_KEY); } catch {}
      }
      setModel(prev=>({
        ...prev,
        ...next,
        snapshot:next.snapshot!==undefined ? next.snapshot : prev.snapshot
      }));
    });
    api.ready();
    const tick=()=>{const next=campusTime();setNow(old=>old.date===next.date&&old.time===next.time?old:next);};
    const onOnline=()=>api.online();
    const onResize=()=>setViewportW(window.innerWidth);
    const onErr=e=>setUiToast({id:Date.now(),kind:"error",message:"页面异常："+(e.message||"未知错误")});
    const onRej=e=>setUiToast({id:Date.now(),kind:"error",message:"异步操作失败："+(e.reason?.message||String(e.reason||"未知错误"))});
    const id=setInterval(tick,1000);
    const prefetchTimer=setTimeout(()=>prefetchAmapSdk(),1500);
    window.addEventListener("focus",tick);
    window.addEventListener("online",onOnline);
    window.addEventListener("resize",onResize);
    window.addEventListener("error",onErr);
    window.addEventListener("unhandledrejection",onRej);
    return ()=>{
      clearInterval(id); clearTimeout(prefetchTimer);
      window.removeEventListener("focus",tick);
      window.removeEventListener("online",onOnline);
      window.removeEventListener("resize",onResize);
      window.removeEventListener("error",onErr);
      window.removeEventListener("unhandledrejection",onRej);
      unsub();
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

  const snap=model.snapshot;
  const lessons=useMemo(()=>[...(snap?.Lessons||[]),...customLessons],[snap?.Lessons,customLessons]);
  const share=model.share||{mode:"account"};
  const isSharedMode=share.mode==="shared";
  const student=model.student||snap?.Student||null;
  const displayUser=isSharedMode ? (share.sharedBy||"共享课表") : (student?.Name || model.account || "登录账号");
  const userInitial=(!isSharedMode && student?.Name && !student.IsShared) ? student.Name.slice(0,1) : "";

  const net=model.intranet||{state:"checking",message:"检测内网中…"};
  const cred=model.credState||{state:"none",message:"尚未登录"};
  const calendar=useMemo(()=>academicCalendar(snap?.Term,snap?.Clock,null),[snap?.Term,snap?.Clock]);
  const week=weekNumber(calendar.Monday,now.date);
  const filtered=useMemo(()=>lessonsForView(lessons,view,week),[lessons,view,week]);
  const waitingForWeek=!!snap && view==="current" && week===null;
  const nextInfo=useMemo(()=>findNextLesson(lessons,calendar,now),[lessons,calendar,now.date,now.time]);
  const liveLesson=useMemo(()=>lessons.find(l=>level(l,calendar,now,0)==="live")||null,[lessons,calendar,now.date,now.time]);

  // Apple Calendar 风格：同一门课保持同色
  const colorMap=useMemo(()=>buildCourseColorMap(lessons),[lessons]);
  const colorFor=l=>{
    const hit=colorMap.get(lessonColorKey(l));
    return hit!==undefined ? hit : courseToneIndex(l?.Name,-1);
  };

  const {columns,extra,rows,breaks,gridTemplateRows}=useMemo(()=>timetable(filtered,calendar.Bells),[filtered,calendar.Bells]);
  const desktopGridRows=useMemo(
    ()=>gridTemplateRows.replace(/^46px/,"56px").replace(/\b50px\b/g,"minmax(52px, 1fr)"),
    [gridTemplateRows]
  );
  const activeBreak=useMemo(()=>breaks.find(b=>b.start && b.end && now.time>=b.start && now.time<b.end)||null,[breaks,now.time]);
  const viewArg=view==="all"?-1:(view==="current"?0:Number(view));
  const activeViewWeek=view==="current"?week:(view==="all"?null:Number(view));
  const isCurrentWeekView=activeViewWeek===null || activeViewWeek===week;
  const dates=useMemo(()=>weekDates(calendar.Monday,activeViewWeek),[calendar.Monday,activeViewWeek]);

  const monthHeading=useMemo(()=>{
    const iso=dates[3]?.iso || dates[0]?.iso || now.date;
    const p=String(iso||"").split("-");
    return p.length>=2 ? `${p[0]} 年 ${Number(p[1])} 月` : "";
  },[dates,now.date]);

  const avatarIdentity=useMemo(()=>{
    if(isSharedMode) return null;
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
  },[isSharedMode,model.account,model.login,model.hasCredentials,snap?.Student?.Id,snap?.Student?.Name,snap?.Student?.IsShared]);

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
  };
  const triggerCheckUpdate=()=>{
    setUpdatePending(true);
    setUpdateOpen(true);
    api.checkUpdate?.();
  };
  const triggerCheckIntranet=()=>{
    if(isSharedMode) { setShareTab("import"); return; }
    notifyUi("loading","正在检测校园内网…");
    api.checkIntranet();
  };
  const isGlobalBusy=Boolean(model.loading || share.busy || model.update?.checking || model.auth?.busy || net.state==="checking" || uiToast?.kind==="loading");

  const handleExportIcs=()=>{
    if(!lessons.length) {
      notifyUi("warn","当前暂无课程可导出，请先同步或添加课程。");
      return;
    }
    const {filename,content,eventCount}=buildIcsCalendar(lessons,calendar,{term:snap?.Term||"2026-2027",noteLookup:getNote});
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
      setDetail(null); setLoginOpen(false); setShareTab(null); api.logout();
    }
  });

  const stepWeek=delta=>{
    const base=activeViewWeek||week||1;
    const target=Math.min(30,Math.max(1,base+delta));
    setView(target===week ? "current" : String(target));
  };
  const goToday=()=>{
    setView("current");
    setSelectedDay(now.day);
  };

  // 桌面快捷键：Esc 关闭 Inspector，左右键切周，T 回本周今天
  useEffect(()=>{
    const onKey=e=>{
      const tag=(e.target?.tagName||"").toLowerCase();
      if(tag==="input" || tag==="textarea" || tag==="select" || document.querySelector("dialog[open]")) return;
      if(e.key==="Escape" && detail) { setDetail(null); return; }
      if(e.key==="ArrowLeft" && view!=="all") { e.preventDefault(); stepWeek(-1); }
      if(e.key==="ArrowRight" && view!=="all") { e.preventDefault(); stepWeek(1); }
      if((e.key==="t" || e.key==="T") && !e.ctrlKey && !e.metaKey && !e.altKey) { goToday(); }
    };
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[detail,view,activeViewWeek,week,now.day]);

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

  const weekTitleText=view==="all"
    ? "全部周次"
    : (activeViewWeek>0 ? `第 ${activeViewWeek} 周` : "本周");

  return <div className={"app-shell"+(isMobile?" is-mobile":"")+(sidebarOpen?"":" sidebar-collapsed")}>
    <input ref={avatarInputRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleAvatarFile}/>
    {activeToast && <div className={"toast-bar "+activeToast.kind} role="alert">
      {activeToast.kind==="loading" ? <Spinner size={14}/> : <Icon name={activeToast.kind==="error"?"alert":"check"} size={14}/>}
      <span>{activeToast.message}</span>
      <button type="button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={13}/></button>
    </div>}

    {/* ==================== 桌面端左侧边栏（macOS Calendar / 飞书风格） ==================== */}
    {!isMobile && <aside className="sidebar" aria-label="侧边导航">
      <div className="sb-brand">
        <div className="sb-brand-copy">
          <strong>广职课表</strong>
          <span>{student?.ClassName || snap?.Term || "广西职业技术大学"}</span>
        </div>
      </div>

      <MiniMonthCalendar
        monday={calendar.Monday}
        activeWeek={activeViewWeek}
        currentWeek={week}
        nowDate={now.date}
        selectedDay={selectedDay}
        onPickDate={(w,dow)=>{
          setView(w===week ? "current" : String(w));
          setSelectedDay(dow);
        }}
      />

      {focusLesson && <div className={"sb-focus"+(liveLesson?" is-live":"")}>
        <div className="sbf-head">
          <span className="sbf-kicker">
            <i/>
            {liveLesson ? "正在上课" : (activeBreak ? `${activeBreak.kind==="lunch"?"午休中":"休息中"} · 下节课` : "即将开始")}
          </span>
          {!liveLesson && nextInfo && <span className="sbf-count">{formatCountdown(nextInfo.minutesUntil)}</span>}
        </div>
        <button type="button" className="sbf-body" onClick={()=>setDetail(focusLesson)}>
          <strong>{focusLesson.Name}</strong>
          <div className="sbf-meta">
            <span>{liveLesson ? `${lessonStartTime(liveLesson,calendar)}–${lessonEndTime(liveLesson,calendar)}` : `${nextInfo.dayLabel} ${nextInfo.start}`}</span>
            {focusLesson.Room && <span>· {focusLesson.Room}</span>}
          </div>
        </button>
        {focusLesson.Room && <button type="button" className="sbf-nav-btn" onClick={()=>setMapState({room:focusLesson.Room})}>
          <Icon name="nav" size={12}/><span>地图导航</span>
        </button>}
      </div>}

      <nav className="sb-nav" aria-label="常用工具">
        <div className="sb-sec-title">工具</div>
        <button type="button" id="map-btn" className="sb-item" onClick={()=>setMapState({room:""})}>
          <Icon name="map" size={15}/><span>校园地图与导航</span>
        </button>
        <button type="button" id="share-btn" className={"sb-item"+((share.publishEnabled||isSharedMode)?" active-accent":"")} onClick={()=>setShareTab(isSharedMode?"import":"publish")}>
          <Icon name="share" size={15}/>
          <span>公网共享课表</span>
          {(share.publishEnabled||isSharedMode) && <i className="sb-dot"/>}
        </button>
        <button type="button" id="notify-btn" className="sb-item" onClick={()=>setNotifyOpen(true)}>
          <Icon name="bell" size={15}/>
          <span>提醒与偏好</span>
          {model.notify?.enabled!==false && <em className="sb-tag">开</em>}
        </button>
        <button type="button" id="add-custom-btn" className="sb-item" onClick={()=>setAddCustomOpen(true)}>
          <Icon name="plus" size={15}/><span>添加课程 / 考试</span>
        </button>
        {lessons.length>0 && <button type="button" className="sb-item" onClick={handleExportIcs}>
          <Icon name="download" size={15}/><span>导出 .ics 日历</span>
        </button>}
        <button type="button" className="sb-item" onClick={cycleTheme}>
          <Icon name={themeMode==="dark"?"moon":themeMode==="light"?"sun":"monitor"} size={15}/>
          <span>外观：{themeLabel}</span>
        </button>
      </nav>

      <div className="sb-foot">
        <div className="sb-account-row">
          <button type="button" className="sb-avatar editable" title={avatarIdentity?"点击更换个人头像（已开启云端同步）":"点击更换个人头像"} onClick={triggerPickAvatar}>
            {avatarUrl ? <img src={avatarUrl} alt="个人头像"/> : (userInitial || <Icon name={isSharedMode?"share":"user"} size={14}/>)}
            <span className="avatar-edit-mask"><Icon name="camera" size={11}/></span>
          </button>
          <button type="button" id="account-btn" className="sb-account-info" onClick={()=>isSharedMode?setShareTab("import"):setLoginOpen(true)}>
            <div className="sb-acc-meta">
              <strong>{displayUser}</strong>
              <span className="sb-net-line"><i className={"net-dot "+netDotClass}/>{netShortText}</span>
            </div>
          </button>
        </div>
      </div>
    </aside>}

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
              <button type="button" aria-label="上一周" onClick={()=>stepWeek(-1)}><Icon name="left" size={14}/></button>
              <button type="button" className="step-today" onClick={goToday}>今天</button>
              <button type="button" aria-label="下一周" onClick={()=>stepWeek(1)}><Icon name="right" size={14}/></button>
            </div>}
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
            {mobileTab!=="me" && view!=="current" && (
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

      {alertBanner && (!isMobile || mobileTab!=="me") && <div className={"alert-strip "+alertBanner.kind}>
        <span>{alertBanner.text}</span>
        <button type="button" onClick={alertBanner.onAction}>{alertBanner.actionLabel}</button>
      </div>}

      {/* 移动端仅在查看非今日或非按日视图时显示极简一行焦点条，避免与今日列表重复 */}
      {isMobile && mobileTab!=="me" && focusLesson && !(mobileTab==="day" && isCurrentWeekView && selectedDay===now.day) && <button type="button" className={"m-focus-line"+(liveLesson?" live":"")} onClick={()=>setDetail(focusLesson)}>
        <span className="mfl-badge">{liveLesson?"上课中":"下节课"}</span>
        <strong className="mfl-title">{focusLesson.Name}</strong>
        <span className="mfl-meta">{focusLesson.Room||""}{!liveLesson && nextInfo ? ` · ${formatCountdown(nextInfo.minutesUntil)}` : ""}</span>
      </button>}

      <div className="stage">
        <div className="canvas-pane">
          {isMobile && mobileTab==="me" ? (
            <div className="ios-settings">
              <div className="ios-profile">
                <button type="button" className="sb-avatar lg editable" title="点击更换个人头像" onClick={triggerPickAvatar}>
                  {avatarUrl ? <img src={avatarUrl} alt="个人头像"/> : (userInitial || <Icon name={isSharedMode?"share":"user"} size={18}/>)}
                  <span className="avatar-edit-mask"><Icon name="camera" size={14}/></span>
                </button>
                <button type="button" className="ios-prof-main" onClick={()=>isSharedMode?setShareTab("import"):setLoginOpen(true)}>
                  <div className="ios-prof-copy">
                    <strong>{displayUser}</strong>
                    <span>{[student?.ClassName || snap?.Term || "点击登录教务账号", netShortText].filter(Boolean).join(" · ")}</span>
                  </div>
                  <Icon name="right" size={15}/>
                </button>
              </div>

              <div className="pref-group">
                <button type="button" className="pref-action" onClick={triggerPickAvatar}>
                  <span><Icon name="camera" size={16}/>更换个人头像</span>
                  <em>{avatarIdentity?"云端同步":"仅本地生效"}<Icon name="right" size={14}/></em>
                </button>
                {avatarUrl && <button type="button" className="pref-action" onClick={clearAvatar}>
                  <span><Icon name="user" size={16}/>恢复默认文字头像</span>
                  <Icon name="right" size={14}/>
                </button>}
              </div>

              <div className="pref-group">
                <button type="button" className="pref-action" onClick={()=>setShareTab(isSharedMode?"import":"publish")}>
                  <span><Icon name="share" size={16}/>公网共享课表</span>
                  <em>{isSharedMode?"已订阅":share.publishEnabled?"共享中":""}<Icon name="right" size={14}/></em>
                </button>
                <button type="button" className="pref-action" onClick={()=>setNotifyOpen(true)}>
                  <span><Icon name="bell" size={16}/>提醒与偏好</span>
                  <em>{model.notify?.enabled!==false?"已开启":"已关闭"}<Icon name="right" size={14}/></em>
                </button>
                <button type="button" className="pref-action" onClick={cycleTheme}>
                  <span><Icon name={themeMode==="dark"?"moon":themeMode==="light"?"sun":"monitor"} size={16}/>外观模式</span>
                  <em>{themeLabel}<Icon name="right" size={14}/></em>
                </button>
              </div>

              <div className="pref-group">
                <button type="button" className="pref-action" onClick={triggerCheckIntranet}>
                  <span><Icon name="wifi" size={16}/>检测校园内网</span>
                  <em>{netShortText}<Icon name="right" size={14}/></em>
                </button>
                {lessons.length>0 && <button type="button" className="pref-action" onClick={handleExportIcs}>
                  <span><Icon name="download" size={16}/>导出 .ics 日历</span>
                  <Icon name="right" size={14}/>
                </button>}
                <button type="button" className="pref-action" onClick={triggerCheckUpdate}>
                  <span><Icon name="sync" size={16}/>检查软件更新</span>
                  <Icon name="right" size={14}/>
                </button>
                <button type="button" className="pref-action" onClick={()=>setAboutOpen(true)}>
                  <span><Icon name="shield" size={16}/>关于与隐私协议</span>
                  <Icon name="right" size={14}/>
                </button>
              </div>

              {(lessons.length>0 || model.hasCredentials || isSharedMode) && <div className="pref-group">
                {lessons.length>0 && <button type="button" className="pref-action danger" onClick={askClearTimetable}>
                  <span><Icon name="trash" size={16}/>清空本地课表</span>
                </button>}
                {(model.hasCredentials || isSharedMode) && <button type="button" className="pref-action danger" onClick={askLogout}>
                  <span><Icon name="logout" size={16}/>退出登录</span>
                </button>}
              </div>}

              {model.updated && <p className="ios-foot-note">上次同步：{model.updated}</p>}
            </div>
          ) : !filtered.length ? (
            <div className="empty">
              <span className="app-mark lg">广</span>
              <h2>{waitingForWeek?"待校准校历":snap?"本周无课":net.state==="offline"?"未连接校园网":"广职课表"}</h2>
              <p>{snap ? "切换教学周或添加自定义日程即可查看。" : "连接校园网登录教务账号，或导入同学的公网共享链接。"}</p>
              {!snap && <div className="empty-actions">
                <button type="button" className="btn-primary" onClick={()=>setLoginOpen(true)}>登录教务</button>
                <button type="button" className="btn-ghost" onClick={()=>setShareTab("import")}><Icon name="share" size={14}/>导入共享短链</button>
              </div>}
            </div>
          ) : (view==="all" || (isMobile && mobileTab==="all")) ? (
            <AllWeeksView lessons={lessons} calendar={calendar} currentWeek={week} now={now} nextInfo={nextInfo} colorFor={colorFor} onOpen={setDetail} roomInfoFor={roomInfoFor}/>
          ) : (!isMobile && desktopMode==="day") || (isMobile && mobileTab==="day") ? (
            <DayAgenda
              filtered={filtered} dayIndex={selectedDay} onSelectDay={setSelectedDay}
              now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
              breaks={breaks} calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
              colorFor={colorFor} onOpen={setDetail} getNote={getNote} roomInfoFor={roomInfoFor}
              selectedLesson={detail} showStrip={true}
            />
          ) : isMobile ? (
            <MobileWeekGrid
              filtered={filtered} columns={columns} rows={rows} breaks={breaks}
              now={now} dates={dates} activeViewWeek={activeViewWeek} week={week}
              calendar={calendar} viewArg={viewArg} nextInfo={nextInfo}
              colorFor={colorFor} onOpen={setDetail}
              onJumpDay={d=>{setSelectedDay(d);setMobileTab("day");}}
              roomInfoFor={roomInfoFor}
            />
          ) : (
            <div className="week-scroll">
              <div
                className="matrix"
                style={{
                  gridTemplateColumns:"clamp(66px, 5vw, 84px) repeat(7, minmax(92px, 1fr))",
                  gridTemplateRows:desktopGridRows
                }}
              >
                <div className="corner">{model.updated ? <span title={"同步于 "+model.updated}>节次</span> : "节次"}</div>
                {days.map((d,i)=>{
                  const isToday=i===now.day && isCurrentWeekView;
                  const dayNum=dates[i] ? dates[i].short.slice(3) : "";
                  return <button
                    type="button"
                    className={"day-head"+(isToday?" today":"")}
                    key={d}
                    title="点击查看当日详情"
                    onClick={()=>{setSelectedDay(i);setDesktopMode("day");}}
                  >
                    <span className="dh-wk">{d}</span>
                    <span className="dh-num">{dayNum || (i+1)}</span>
                  </button>;
                })}

                {rows.map(sec=><React.Fragment key={sec.start}>
                  <div className="period-cell" style={{gridRow:sec.gridRow+" / span "+sec.span,gridColumn:1}}>
                    <b>{sec.start===sec.end?sec.start+"节":sec.start+"–"+sec.end+"节"}</b>
                    {sec.startTime&&<small>{sec.startTime}</small>}
                    {sec.endTime&&<small className="p-end">{sec.endTime}</small>}
                  </div>
                  {days.map((_,d)=>{
                    const isToday=d===now.day && isCurrentWeekView;
                    return <div aria-hidden="true" className={"grid-slot"+(isToday?" today-col":"")} style={{gridRow:sec.gridRow+" / span "+sec.span,gridColumn:d+2}} key={d}/>;
                  })}
                </React.Fragment>)}

                {breaks.map(brk=>{
                  const active=isCurrentWeekView && brk.start && brk.end && now.time>=brk.start && now.time<brk.end;
                  return <div key={brk.kind+"-"+brk.gridRow} className={"rest-band"+(active?" active":"")} style={{gridRow:brk.gridRow,gridColumn:"1 / -1"}}>
                    <span>{active?"正在"+brk.label:brk.label} · {brk.start}–{brk.end}</span>
                  </div>;
                })}

                {columns.map((groups,d)=>groups.map(g=><div
                  className="course-group"
                  key={d+"-"+g.start}
                  style={{
                    gridColumn:d+2,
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
                      tone={tone}
                      colorIdx={colorFor(b.lesson)}
                      isSelected={isSel}
                      tall={b.relRowSpan>=3}
                      noteText={getNote(b.lesson)}
                      floorBadge={roomInfoFor(b.lesson).badge}
                      style={{gridColumn:b.lane+1,gridRow:b.relRowStart+" / span "+b.relRowSpan}}
                      onOpen={setDetail}
                    />;
                  })}
                </div>))}
              </div>

              {extra.length>0 && <div className="extra">
                <h3>其他实践与安排</h3>
                <div className="extra-grid">
                  {extra.map((l,i)=><EventBlock key={i} lesson={l} tone={level(l,calendar,now,viewArg,nextInfo)} colorIdx={colorFor(l)} isSelected={detail && lessonColorKey(detail)===lessonColorKey(l)} noteText={getNote(l)} floorBadge={roomInfoFor(l).badge} onOpen={setDetail}/>)}
                </div>
              </div>}
            </div>
          )}
        </div>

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
            onOpenMap={r=>setMapState({room:r})}
            onDelete={removeCustomLesson}
            onClose={()=>setDetail(null)}
          />
        </aside>}
      </div>

      {/* 移动端原生毛玻璃底部 Tab Bar */}
      {isMobile && <nav className="ios-tabbar" aria-label="主导航">
        <button type="button" className={mobileTab==="day"?"active":""} onClick={()=>{if(view==="all")setView("current");setMobileTab("day");}}>
          <Icon name="calendar" size={20}/><span>按日</span>
        </button>
        <button type="button" className={mobileTab==="week"?"active":""} onClick={()=>{if(view==="all")setView("current");setMobileTab("week");}}>
          <Icon name="grid" size={20}/><span>周表</span>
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
          onOpenMap={r=>{setDetail(null);setMapState({room:r});}}
          onDelete={removeCustomLesson}
          onClose={()=>setDetail(null)}
          isSheet={true}
        />
      </div>
    </div>}

    {loginOpen&&<LoginDialog model={model} api={api} close={()=>setLoginOpen(false)} openShare={t=>setShareTab(t)} openLegal={()=>setLegalOpen(true)} onRequestLogout={askLogout} onRequestClear={askClearTimetable} avatarUrl={avatarUrl} onPickAvatar={triggerPickAvatar} onClearAvatar={clearAvatar}/>}
    {shareTab&&<ShareDialog model={model} api={api} initialTab={shareTab} close={()=>setShareTab(null)} openLegal={()=>setLegalOpen(true)} onNotify={notifyUi}/>}
    {notifyOpen&&<ReminderDialog model={model} api={api} close={()=>setNotifyOpen(false)} onExportIcs={handleExportIcs} onCheckUpdate={triggerCheckUpdate}/>}
    {updateOpen&&<UpdateDialog update={model.update} pending={updatePending} platform={model.notify?.platform||"desktop"} api={api} close={()=>{setUpdateOpen(false);setUpdatePending(false);}} onRetry={triggerCheckUpdate}/>}
    {addCustomOpen&&<AddCustomDialog defaultWeek={activeViewWeek||week||1} defaultDay={selectedDay} onAdd={addCustomLesson} close={()=>setAddCustomOpen(false)}/>}
    {permGuideOpen&&!notifyOpen&&!loginOpen&&<PermissionGuideDialog model={model} api={api} onSkip={dismissPermGuide}/>}
    {mapState&&<CampusMapDialog focusRoom={mapState.room} nextInfo={nextInfo} lessons={lessons} api={api} close={()=>setMapState(null)} DialogComponent={Dialog} IconComponent={Icon}/>}
    {legalOpen&&<LegalDialog close={()=>setLegalOpen(false)}/>}
    {aboutOpen&&<AboutDialog api={api} close={()=>setAboutOpen(false)} openLegal={()=>{setAboutOpen(false);setLegalOpen(true);}} onNotify={notifyUi}/>}
    {confirmAction&&<ConfirmDialog title={confirmAction.title} message={confirmAction.message} confirmText={confirmAction.confirmText} onConfirm={confirmAction.run} close={()=>setConfirmAction(null)}/>}
  </div>;
}

createRoot(document.getElementById("root")).render(<ErrorBoundary><App/></ErrorBoundary>);
