import React,{useEffect,useMemo,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {academicCalendar,buildColorMap,campusTime,courseToneIndex,findNextLesson,formatCountdown,lessonColorKey,lessonEndTime,lessonStartTime,lessonsForView,level,occurs,parseRoomInfo,periods,weekDates,weekday,weekNumber} from "./clock.mjs";
import {timetable} from "./timetable.mjs";
import {CampusMapDialog,prefetchAmapSdk} from "./campusMap.jsx";
import {buildIcsCalendar} from "./icsExport.mjs";

const days=["周一","周二","周三","周四","周五","周六","周日"];
const fullDays=["星期一","星期二","星期三","星期四","星期五","星期六","星期日"];
const CACHE_KEY="gz_schedule_offline_cache_v1";
const THEME_KEY="gz_theme_v1";
const CUSTOM_LESSONS_KEY="gz_custom_lessons_v1";
const COURSE_NOTES_KEY="gz_course_notes_v1";
const ROOM_FLOORS_KEY="gz_room_floors_v1";

function safeApi() {
  const raw=window.gzSchedule;
  if(raw) return raw;
  const noop=()=>{};
  return {
    onState:()=>noop, ready:noop, sync:noop, online:noop, checkIntranet:noop,
    login:noop, refreshCaptcha:noop, cancelLogin:noop, logout:noop, clearTimetable:noop,
    startShare:noop, stopShare:noop, subscribeShare:noop, unsubscribeShare:noop, updateNotify:noop, testNotify:noop, openSystemSetting:noop, syncCalendarNow:noop, clearCalendarNow:noop, saveIcsFile:null, checkUpdate:noop, ignoreUpdate:noop, openUpdateUrl:noop, copyText:null, clearToast:noop
  };
}

function copyText(text, api) {
  const val=String(text||"");
  if(!val) return Promise.resolve(false);
  // 1. 优先走桌面端 / 安卓端原生系统剪贴板（file:// 下 100% 即刻生效）
  if(api && typeof api.copyText==="function") {
    try { api.copyText(val); return Promise.resolve(true); } catch {}
  }
  // 2. 同步 DOM 兜底（挂载在当前打开的 modal <dialog> 内，避免 top-layer inert 导致复制失效）
  if(fallbackCopy(val)) return Promise.resolve(true);
  // 3. 标准 Web Clipboard API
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
  return <svg className="spin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>;
}

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state={error:null}; }
  static getDerivedStateFromError(error) { return {error}; }
  componentDidCatch() {}
  render() {
    if(this.state.error) {
      return <div className="crash-screen">
        <div className="crash-card">
          <div className="guang-logo lg">广</div>
          <h2>界面遇到了意外错误</h2>
          <p>{this.state.error?.message||"渲染时出现未知异常，请尝试重新加载界面。"}</p>
          <button type="button" className="btn-primary" onClick={()=>window.location.reload()}>重新加载课表</button>
        </div>
      </div>;
    }
    return this.props.children;
  }
}

function Icon({name,size=17}) {
  const paths={
    grid:<><rect x="3" y="4" width="18" height="17" rx="3.5"/><path d="M3 10h18M9 10v11M15 10v11M7.5 2v4m9-4v4"/></>,
    sync:<><path d="M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5M4 13a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/></>,
    clock:<><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/></>,
    pin:<><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></>,
    user:<><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></>,
    teacher:<><circle cx="12" cy="7.5" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/></>,
    share:<><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5 15.4 17.5M15.4 6.5 8.6 10.5"/></>,
    bell:<><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></>,
    wifi:<><path d="M5 12.55a11 11 0 0 1 14.08 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/></>,
    wifiOff:<><path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 12.55a10.94 10.94 0 0 1 5.17-2.39M16.72 11.06A10.94 10.94 0 0 1 19 12.55M12 20h.01"/></>,
    shield:<><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
    alert:<><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></>,
    copy:<><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></>,
    sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></>,
    moon:<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11Z"/>,
    left:<path d="m15 18-6-6 6-6"/>,
    right:<path d="m9 18 6-6-6-6"/>,
    close:<path d="m6 6 12 12M18 6 6 18"/>,
    chevron:<path d="m8 10 4 4 4-4"/>,
    logout:<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></>,
    trash:<><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></>,
    map:<><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></>,
    plus:<><path d="M12 5v14M5 12h14"/></>,
    download:<><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></>,
    note:<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></>,
    monitor:<><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></>,
    more:<><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Dialog({title,close,children,className=""}) {
  const ref=useRef(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className={className} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}}>
    <div className="dialog-head"><h2>{title}</h2><button type="button" className="icon-close" aria-label="关闭" onClick={close}><Icon name="close" size={18}/></button></div>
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
      <div className="legal-badge"><Icon name="shield" size={15}/>生效日期：2026 年 12 月 4 日 · 本地加密保护 · 未共享不上传</div>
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
  return <Dialog title="关于与开源协议" close={close} className="about-dialog">
    <div className="legal-content">
      <div className="legal-badge"><Icon name="shield" size={15}/>GNU GPL-3.0 · 免费开源 · 无广告</div>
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

function LoginDialog({model,api,close,openShare,openLegal,onRequestLogout,onRequestClear}) {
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

  useEffect(()=>{
    if((auth.nonce||0)!==startNonce.current) close();
  },[auth.nonce]);
  useEffect(()=>{
    if(auth.captcha) setCaptcha("");
  },[auth.captcha]);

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

  return <Dialog title={model.hasCredentials?"个人信息与账号管理":"登录教务系统"} close={handleClose} className="login-dialog">
    <form onSubmit={submit}>
      {student&&student.Name&&!student.IsShared&&<div className="profile-card">
        <div className="profile-avatar">{initial||<Icon name="user" size={19}/>}</div>
        <div className="profile-meta">
          <strong>{student.Name}</strong>
          <span>{[student.Id||model.account,student.ClassName||student.Major].filter(Boolean).join(" · ")}</span>
        </div>
      </div>}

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
        <button id="login-submit" className="btn-primary" disabled={auth.busy}>{auth.busy?<><Spinner size={14}/>正在验证并登录…</>:"登录并同步课表"}</button>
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
  const [pending,setPending]=useState(""); // "start" | "update" | "stop" | "import" | "unsub"
  const inputRef=useRef(null);

  useEffect(()=>{
    if(!share.busy && pending) setPending("");
  },[share.busy]);

  const isBusy=Boolean(share.busy || pending);

  async function handleCopy() {
    if(!share.publishUrl) return;
    if(inputRef.current) { try { inputRef.current.select(); } catch {} }
    const ok=await copyText(share.publishUrl, api);
    if(ok) {
      setCopied(true);
      onNotify?.("ok","已复制共享链接，发给同学即可免装 App 直接查看！");
      setTimeout(()=>setCopied(false),2400);
    } else {
      setLocalError("自动复制受限，请长按上方输入框手动全选复制。");
    }
  }

  function startAction(kind, fn) {
    setLocalError("");
    setPending(kind);
    fn();
  }

  function handleSubscribe(e) {
    e.preventDefault();
    if(!importUrl.trim()){setLocalError("请粘贴同学发给你的公网共享链接。");return;}
    startAction("import", ()=>api.subscribeShare({url:importUrl.trim()}));
  }

  const err=localError||share.error||share.publishError;

  return <Dialog title="公网共享课表" close={close} className="share-dialog">
    <div className="tab-bar" role="tablist">
      <button type="button" role="tab" aria-selected={tab==="publish"} className={tab==="publish"?"active":""} onClick={()=>{setTab("publish");setLocalError("");}}>共享我的课表</button>
      <button type="button" role="tab" aria-selected={tab==="import"} className={tab==="import"?"active":""} onClick={()=>{setTab("import");setLocalError("");}}>导入同学共享链接</button>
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
              <button type="button" className={"btn-primary"+(copied?" copied-ok":"")} onClick={handleCopy}><Icon name="copy" size={14}/>{copied?"已复制":"复制"}</button>
            </div>
            <footer className="share-actions">
              <button type="button" className="btn-danger" disabled={isBusy} onClick={()=>startAction("stop",()=>api.stopShare())}>
                {pending==="stop"?<><Spinner size={13}/>停止中…</>:"停止共享"}
              </button>
              <button type="button" className="btn-ghost" disabled={isBusy} onClick={()=>startAction("update",()=>api.startShare({hideName}))}>
                {(isBusy && pending!=="stop")?<><Spinner size={13}/>推送更新中…</>:"立即更新"}
              </button>
            </footer>
          </div>
        ) : (
          <footer>
            <button type="button" className="btn-primary" disabled={isBusy||!model.snapshot?.Lessons?.length} onClick={()=>startAction("start",()=>api.startShare({hideName}))}>
              {isBusy?<><Spinner size={14}/>正在生成共享链接…</>:"开启共享"}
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
            {(isBusy && pending!=="unsub")?<><Spinner size={14}/>正在拉取课表…</>:"导入同步"}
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
  return <div className="notify-status-list">
    {showNextAlarm && n.nextAlarm && <div className="ns-row">
      <span>下次后台唤醒</span>
      <strong className="ns-val">{n.nextAlarm}</strong>
    </div>}
    <div className="ns-row">
      <span>顶部灵动岛悬浮窗</span>
      {n.overlayOk
        ? <em className="ns-ok">已开启</em>
        : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("overlay")}>去授权</button>}
    </div>
    <div className="ns-row">
      <span>系统通知权限</span>
      {n.notifPermOk
        ? <em className="ns-ok">已开启</em>
        : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("notifPerm")}>去授权</button>}
    </div>
    <div className="ns-row">
      <span>后台防杀（忽略电池优化）</span>
      {n.batteryOk
        ? <em className="ns-ok">已开启</em>
        : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("battery")}>去授权</button>}
    </div>
    <div className="ns-row">
      <span>精确闹钟唤醒</span>
      {n.exactAlarmOk
        ? <em className="ns-ok">已开启</em>
        : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("alarm")}>去授权</button>}
    </div>
    <div className="ns-row">
      <span>系统日历（原子岛/流体云）</span>
      {n.calendarPermOk
        ? <em className="ns-ok">已授权</em>
        : <button type="button" className="diag-btn" onClick={()=>api.syncCalendarNow?.()}>去授权</button>}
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
          ? <button type="button" className="btn-primary" onClick={onSkip}>全部就绪，进入课表</button>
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
  const doCal=(fn)=>{ setCalBusy(true); fn?.(); setTimeout(()=>setCalBusy(false),1800); };
  const doTest=()=>{ setTestBusy(true); api.testNotify(); setTimeout(()=>setTestBusy(false),1000); };
  return <Dialog title="上课提醒与灵动岛" close={close} className="notify-dialog">
    <div className="notify-box">
      <label className="check-row">
        <input type="checkbox" checked={n.enabled!==false} onChange={e=>update({enabled:e.target.checked})}/>
        <span>课前 30 分钟提醒</span>
      </label>
      {isAndroid ? <>
        <label className="check-row">
          <input type="checkbox" checked={n.liveIsland!==false} disabled={n.enabled===false} onChange={e=>update({liveIsland:e.target.checked})}/>
          <span>顶部灵动岛胶囊</span>
        </label>
        <label className="check-row">
          <input type="checkbox" checked={Boolean(n.calendarSync)} onChange={e=>update({calendarSync:e.target.checked})}/>
          <span>同步到系统日历</span>
        </label>
        <div className="notify-card">
          <strong>系统日历联动</strong>
          <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap",marginTop:"2px"}}>
            <button type="button" className="diag-btn" disabled={calBusy} onClick={()=>doCal(()=>api.syncCalendarNow?.())}>
              {calBusy?<><Spinner size={12}/>同步中…</>:`立即同步日历${n.calendarSyncedCount>0?`（已同步 ${n.calendarSyncedCount} 节）`:""}`}
            </button>
            {n.calendarSyncedCount>0 && <button type="button" className="diag-btn" disabled={calBusy} onClick={()=>doCal(()=>api.clearCalendarNow?.())}>清除课表日程</button>}
            <button type="button" className="diag-btn" onClick={()=>api.openSystemSetting?.("notification")}>系统通知设置</button>
          </div>
        </div>
        <AndroidPermissionChecklist n={n} api={api} showNextAlarm={true}/>
      </> : <>
        <label className="check-row">
          <input type="checkbox" checked={n.closeToTray!==false} onChange={e=>update({closeToTray:e.target.checked})}/>
          <span>关闭窗口时最小化至托盘</span>
        </label>
        <label className="check-row">
          <input type="checkbox" checked={Boolean(n.autoStart)} onChange={e=>update({autoStart:e.target.checked})}/>
          <span>开机自启进托盘</span>
        </label>
      </>}
      <div className="notify-card">
        <strong>日历导出与更新</strong>
        <div style={{display:"flex",gap:"8px",alignItems:"center",flexWrap:"wrap",marginTop:"2px"}}>
          <button type="button" className="diag-btn" onClick={onExportIcs}><Icon name="download" size={13}/>一键导出 .ics 日历</button>
          <button type="button" className="diag-btn" disabled={Boolean(model.update?.checking)} onClick={onCheckUpdate}>
            {model.update?.checking?<><Spinner size={12}/>正在检查更新…</>:"检查更新"}
          </button>
        </div>
      </div>
      <footer>
        <button type="button" className="btn-ghost" disabled={testBusy} onClick={doTest}>
          {testBusy?<><Spinner size={14}/>发送中…</>:<><Icon name="bell" size={14}/>{isAndroid?"测试灵动岛与通知":"测试通知"}</>}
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

function UpdateDialog({update,pending,api,close,onRetry}) {
  const u=update||{};
  const checking=Boolean(u.checking || pending);
  const sizeLabel=formatBytes(u.assetSize);
  const resStatus=u.lastResult?.status || "";
  const curVer=u.currentVersion || "0.0.1";

  if(checking) {
    return <Dialog title="检查更新" close={close} className="update-dialog">
      <div className="update-state-card">
        <div className="update-state-icon spin"><Spinner size={24}/></div>
        <strong className="update-state-title">正在检查更新…</strong>
        <span className="update-ver-pill">当前 v{curVer}</span>
      </div>
    </Dialog>;
  }

  if(u.hasUpdate) {
    return <Dialog title={`发现新版本 v${u.latestVersion||""}`} close={close} className="update-dialog">
      <div className="update-box">
        <div className="update-ver-row">
          <span className="uv-cur">当前 v{curVer}</span>
          <span className="uv-arrow">→</span>
          <span className="uv-new">最新 v{u.latestVersion||"—"}</span>
          {sizeLabel && <span className="uv-size">{sizeLabel}</span>}
        </div>
        <div className="update-notes">{u.notes?.trim() || "性能优化与问题修复。"}</div>
        <footer>
          <button type="button" className="btn-ghost" onClick={()=>{api.ignoreUpdate?.(u.latestVersion);close();}}>忽略此版本</button>
          <button type="button" className="btn-ghost" onClick={close}>稍后再说</button>
          <button type="button" className="btn-primary" onClick={()=>{api.openUpdateUrl?.(u.downloadUrl||u.htmlUrl);close();}}><Icon name="download" size={14}/>立即下载</button>
        </footer>
        {u.htmlUrl && <div className="alt-action">
          <button type="button" className="link-btn" onClick={()=>api.openUpdateUrl?.(u.htmlUrl)}>查看发布说明</button>
        </div>}
      </div>
    </Dialog>;
  }

  if(resStatus==="error") {
    return <Dialog title="检查更新" close={close} className="update-dialog">
      <div className="update-state-card">
        <div className="update-state-icon err"><Icon name="alert" size={24}/></div>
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
    <div className="update-state-card">
      <div className="update-state-icon ok"><Icon name="check" size={24}/></div>
      <strong className="update-state-title">当前已是最新版本</strong>
      <span className="update-ver-pill">v{curVer}</span>
    </div>
    <footer>
      <button type="button" className="btn-primary" onClick={close}>知道了</button>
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
      Name:n,
      Day:fullDays[dayIdx]||"星期一",
      Period:period.trim()||"1-2节",
      Weeks:w,
      Room:room.trim(),
      Teacher:teacher.trim(),
      Note:note.trim(),
      IsCustom:true,
      IsExam:isExam
    });
    close();
  }

  return <Dialog title="添加自定义课程 / 考试日程" close={close} className="custom-dialog">
    <form className="custom-form" onSubmit={submit}>
      <div className="custom-kind-row" role="group" aria-label="类型">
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
        <button type="submit" className="btn-primary">{isExam?"保存考试日程":"添加课程"}</button>
      </footer>
    </form>
  </Dialog>;
}

function AllWeeksView({lessons,calendar,currentWeek,now,nextInfo,colorFor,onOpen,roomInfoFor}) {
  const [dayFilter,setDayFilter]=useState(-1);
  const [query,setQuery]=useState("");

  const q=query.trim().toLowerCase();
  const byDay=useMemo(()=>{
    const buckets=Array.from({length:8},()=>[]); // 0..6 = Mon..Sun, 7 = extra/practice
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
      <input className="aw-search" type="search" value={query} placeholder="筛选课程名、教室或教师…" onChange={e=>setQuery(e.target.value)}/>
    </div>

    {visibleIndices.length===0 ? (
      <div className="agenda-empty">
        <h3>无匹配课程</h3>
      </div>
    ) : (
      <div className="aw-grid">
        {visibleIndices.map(i=><div className="aw-group" key={i}>
          <div className="aw-group-head">
            <strong>{i<7?days[i]:"实践与其他"}{i===now.day&&<span className="aw-today-tag">今天</span>}</strong>
            <small>{byDay[i].length} 门安排</small>
          </div>
          <div className="aw-items">
            {byDay[i].map((item,idx)=><button key={idx} className={"aw-item p-"+colorFor(item.lesson)} onClick={()=>onOpen(item.lesson)}>
              <div className="aw-slot">
                <em>{i<7?item.part:"安排"}</em>
                <b>{item.lesson.Period||"待定"}</b>
                {item.start&&<span>{item.start}–{item.end||""}</span>}
              </div>
              <div className="aw-info">
                <div className="aw-top-row">
                  <span className={"aw-week-chip"+(item.inCurrentWeek?" in-week":"")}>{item.lesson.Weeks||"周次待定"}</span>
                  {item.inCurrentWeek&&<span className="aw-week-chip in-week">本周有课</span>}
                  {item.isNext&&<span className="aw-now-tag">下节课</span>}
                </div>
                <strong>{item.lesson.Name}</strong>
                <div className="aw-meta">
                  <span className="aw-room"><Icon name="pin" size={12}/>{item.lesson.Room||"地点待定"}{roomInfoFor?.(item.lesson)?.badge&&<em className="floor-tag">{roomInfoFor(item.lesson).badge}</em>}</span>
                  {item.lesson.Teacher&&<span className="aw-teacher"><Icon name="teacher" size={12}/>{item.lesson.Teacher}</span>}
                </div>
              </div>
            </button>)}
          </div>
        </div>)}
      </div>
    )}
  </div>;
}

function Card({lesson,tone,colorIdx,onOpen,style,range,nextMeta,tall,noteText,floorBadge}) {
  const palette=(tone==="weekly" || tone==="quiet") ? " p-"+colorIdx : "";
  return <button className={"course "+tone+palette+(tall?" tall":"")+(lesson.IsExam?" is-exam":"")} data-tone={tone} style={style} onClick={()=>onOpen(lesson)}>
    <span className="card-top">
      {tone==="live"&&<><i/>正在上课 · </>}
      {tone==="next"&&<><i/>下节课{nextMeta?" · "+nextMeta:""}</>}
      {lesson.IsExam&&<span className="exam-pill">考试</span>}
      {tone!=="next"&&(range||lesson.Period||lesson.Day||"时间待定")}
      {noteText&&<span className="note-dot" title={"备注："+noteText}>注</span>}
    </span>
    <strong>{lesson.Name}</strong>
    <span className="room"><Icon name="pin" size={12}/><span>{lesson.Room||"地点待定"}</span>{floorBadge&&<em className="floor-tag">{floorBadge}</em>}</span>
  </button>;
}

function MobileWeekView({filtered,columns,rows,breaks,now,dates,activeViewWeek,week,calendar,viewArg,nextInfo,colorFor,onOpen,onJumpDay,onStepWeek,roomInfoFor}) {
  const [subMode,setSubMode]=useState("list"); // "list" (thumb-friendly full-week timeline) | "grid" (matrix)
  const hasWeekend=columns[5].length>0 || columns[6].length>0;
  const [showWeekend,setShowWeekend]=useState(false);
  const visibleDays=(hasWeekend || showWeekend) ? [0,1,2,3,4,5,6] : [0,1,2,3,4];
  const shortDays=["一","二","三","四","五","六","日"];

  const byDay=useMemo(()=>{
    const arr=Array.from({length:7},()=>[]);
    for(const l of filtered) {
      const d=weekday(l.Day);
      if(d<0 || d>6) continue;
      const ps=periods(l.Period);
      const p0=ps[0]||99;
      const start=lessonStartTime(l,calendar)||"";
      const end=lessonEndTime(l,calendar)||"";
      const part=calendar.Bells?.[p0]?.Part || (p0<=5?"上午":p0<=9?"下午":"晚上");
      arr[d].push({lesson:l,p0,start,end,part,tone:level(l,calendar,now,viewArg,nextInfo)});
    }
    for(const list of arr) list.sort((a,b)=>a.p0-b.p0 || a.start.localeCompare(b.start));
    return arr;
  },[filtered,calendar,now,viewArg,nextInfo]);

  const rowIndexMap=useMemo(()=>{
    const map=new Map();
    let r=2;
    const trackHeights=[];
    const breakRows=[];
    const secRows=[];
    const breakByGridRow=new Map(breaks.map(b=>[b.gridRow,b]));
    const secByGridRow=new Map(rows.map(s=>[s.gridRow,s]));
    const maxOrig=Math.max(...rows.map(s=>s.gridRow+s.span-1),...breaks.map(b=>b.gridRow),1);
    let orig=2;
    while(orig<=maxOrig) {
      if(breakByGridRow.has(orig)) {
        breakRows.push({...breakByGridRow.get(orig),mRow:r});
        trackHeights.push("22px");
        r++; orig++;
      } else if(secByGridRow.has(orig)) {
        const s=secByGridRow.get(orig);
        const startR=r;
        for(let k=0;k<s.span;k++) {
          map.set(orig+k,r);
          trackHeights.push("46px");
          r++;
        }
        secRows.push({...s,mRow:startR});
        orig+=s.span;
      } else {
        orig++;
      }
    }
    return {map,secRows,breakRows,gridTemplateRows:"40px "+(trackHeights.join(" "))};
  },[rows,breaks]);

  function jumpToSection(d) {
    if(subMode==="grid") { onJumpDay(d); return; }
    const el=document.getElementById("mw-sec-"+d);
    if(el) el.scrollIntoView({behavior:"smooth",block:"start"});
  }

  const listDays=visibleDays.filter(d=>byDay[d].length>0);
  const isCurrentWeekView=activeViewWeek===null || activeViewWeek===week;
  const lunchBrk=breaks.find(b=>b.kind==="lunch") || {start:"11:10",end:"14:00"};
  const dinnerBrk=breaks.find(b=>b.kind==="dinner") || {start:"17:10",end:"19:00"};
  const inLunchNow=now.time>=lunchBrk.start && now.time<lunchBrk.end;
  const inDinnerNow=now.time>=dinnerBrk.start && now.time<dinnerBrk.end;

  return <div className="mweek">
    <div className="mweek-sticky-bar">
      {subMode==="list" ? (
        <div className="mw-jump-pills" role="navigation" aria-label="快速定位星期">
          {visibleDays.map(d=>{
            const isToday=d===now.day && (activeViewWeek===null || activeViewWeek===week);
            const cnt=byDay[d].length;
            return <button key={d} type="button" className={"mw-jp day-"+d+(isToday?" today":"")+(cnt===0?" empty-d":"")} onClick={()=>jumpToSection(d)}>
              <span>周{shortDays[d]}</span>
              {cnt>0 && <em>{cnt}</em>}
            </button>;
          })}
        </div>
      ) : (
        <span className="mw-grid-title">{showWeekend||hasWeekend?"周一至周日网格":"周一至周五网格"}</span>
      )}
      <div className="mw-sub-actions">
        {subMode==="grid" && !hasWeekend && <button type="button" className={"mweek-toggle"+(showWeekend?" active":"")} onClick={()=>setShowWeekend(v=>!v)}>
          {showWeekend?"5天":"7天"}
        </button>}
        <button type="button" className={"mweek-toggle"+(subMode==="grid"?" active":"")} onClick={()=>setSubMode(m=>m==="list"?"grid":"list")}>
          {subMode==="list"?"网格":"清单"}
        </button>
      </div>
    </div>

    {subMode==="list" ? (
      <div className="mw-timeline">
        {listDays.map(d=>{
          const isToday=d===now.day && (activeViewWeek===null || activeViewWeek===week);
          const list=byDay[d];
          return <section key={d} id={"mw-sec-"+d} className={"mw-day-sec day-"+d+(isToday?" is-today":"")}>
            <header className="mw-sec-head" onClick={()=>onJumpDay(d)}>
              <div className="mw-sec-left">
                <i className={"mw-dot day-"+d}/>
                <strong>{days[d]}</strong>
                {dates[d]&&<span className="mw-sec-date">{dates[d].short}</span>}
                {isToday&&<span className="mw-today-chip">今天</span>}
              </div>
              <span className="mw-sec-cnt">{list.length} 节课</span>
            </header>
            <div className="mw-sec-cards">
              {list.map((item,idx)=>{
                const prev=idx>0 ? list[idx-1] : null;
                const showLunch=prev && prev.part==="上午" && item.part==="下午";
                const showDinner=prev && prev.part!=="晚上" && item.part==="晚上";
                const lunchOn=isToday && inLunchNow;
                const dinnerOn=isToday && inDinnerNow;
                const pal=(item.tone==="weekly" || item.tone==="quiet") ? " p-"+colorFor(item.lesson) : "";
                return <React.Fragment key={idx}>
                  {showLunch && <div className={"mw-mini-rest lunch"+(lunchOn?" active":"")}>{lunchOn&&<i className="rest-dot"/>}<Icon name="sun" size={12}/>{lunchOn?"正在午休":"午休"} {lunchBrk.start}–{lunchBrk.end}</div>}
                  {showDinner && <div className={"mw-mini-rest dinner"+(dinnerOn?" active":"")}>{dinnerOn&&<i className="rest-dot"/>}<Icon name="moon" size={12}/>{dinnerOn?"正在休息 · 晚餐":"晚餐"} {dinnerBrk.start}–{dinnerBrk.end}</div>}
                  <button type="button" className={"agenda-card compact "+item.tone+pal} onClick={()=>onOpen(item.lesson)}>
                    <div className="ac-time">
                      <b>{item.start||"--:--"}</b>
                      <span>{item.end||""}</span>
                      <small>{item.lesson.Period}</small>
                    </div>
                    <div className="ac-body">
                      {(item.tone==="live" || item.tone==="next") && <div className="ac-badges">
                        {item.tone==="live"&&<span className="ac-tag live"><i/>正在上课</span>}
                        {item.tone==="next"&&<span className="ac-tag next"><i/>下节课 · {nextInfo?.dayLabel}</span>}
                      </div>}
                      <strong>{item.lesson.Name}</strong>
                      <div className="ac-meta">
                        <span><Icon name="pin" size={12}/>{item.lesson.Room||"地点待定"}{roomInfoFor?.(item.lesson)?.badge&&<em className="floor-tag">{roomInfoFor(item.lesson).badge}</em>}</span>
                        {item.lesson.Teacher&&<span><Icon name="teacher" size={12}/>{item.lesson.Teacher}</span>}
                      </div>
                    </div>
                  </button>
                </React.Fragment>;
              })}
            </div>
          </section>;
        })}
      </div>
    ) : (
      <div className="mweek-grid" style={{gridTemplateColumns:"36px repeat("+visibleDays.length+",minmax(0,1fr))",gridTemplateRows:rowIndexMap.gridTemplateRows}}>
        <div className="mw-corner">节</div>
        {visibleDays.map((d,colIdx)=>{
          const isToday=d===now.day && (activeViewWeek===null || activeViewWeek===week);
          return <button type="button" key={d} className={"mw-day day-"+d+(isToday?" today":"")} style={{gridColumn:colIdx+2,gridRow:1}} onClick={()=>onJumpDay(d)}>
            <b>周{shortDays[d]}</b>
            {dates[d]&&<span>{dates[d].short.slice(3)}</span>}
          </button>;
        })}
        {rowIndexMap.secRows.map(sec=><React.Fragment key={sec.start}>
          <div className="mw-period" style={{gridRow:sec.mRow+" / span "+sec.span,gridColumn:1}}>
            <b>{sec.start===sec.end?sec.start:sec.start+"-"+sec.end}</b>
            {sec.startTime&&<span>{sec.startTime}</span>}
          </div>
          {visibleDays.map((d,colIdx)=>{
            const isToday=d===now.day && (activeViewWeek===null || activeViewWeek===week);
            return <div aria-hidden="true" className={"mw-slot"+(isToday?" today-col":"")} style={{gridRow:sec.mRow+" / span "+sec.span,gridColumn:colIdx+2}} key={d}/>;
          })}
        </React.Fragment>)}
        {rowIndexMap.breakRows.map(brk=>{
          const active=isCurrentWeekView && brk.start && brk.end && now.time>=brk.start && now.time<brk.end;
          return <div key={brk.kind+"-"+brk.mRow} className={"mw-rest "+brk.kind+(active?" active":"")} style={{gridRow:brk.mRow,gridColumn:"1 / -1"}}>
            <span>{active&&<i className="rest-dot"/>}{active?"正在"+brk.label:brk.label} {brk.start}–{brk.end}</span>
          </div>;
        })}
        {visibleDays.map((d,colIdx)=>columns[d].map(g=>{
          const mStart=rowIndexMap.map.get(g.gridRow) || 2;
          return <div className="mw-group" key={d+"-"+g.start} style={{gridColumn:colIdx+2,gridRow:mStart+" / span "+g.rowSpan,gridTemplateRows:"repeat("+g.rowSpan+",minmax(0,1fr))",gridTemplateColumns:"repeat("+g.lanes+",minmax(0,1fr))"}}>
            {g.blocks.map((b,i)=>{
              const tone=level(b.lesson,calendar,now,viewArg,nextInfo);
              const pal=(tone==="weekly" || tone==="quiet") ? " p-"+colorFor(b.lesson) : "";
              const isTall=b.relRowSpan>=3;
              return <button key={i} type="button" className={"mw-tile "+tone+pal+(isTall?" tall":"")} style={{gridColumn:b.lane+1,gridRow:b.relRowStart+" / span "+b.relRowSpan}} onClick={()=>onOpen(b.lesson)}>
                {tone==="next"&&<span className="mw-badge next">下节课</span>}
                {tone==="live"&&<span className="mw-badge live">上课中</span>}
                <strong>{b.lesson.Name}</strong>
                {b.lesson.Room&&<span className="mw-room">{b.lesson.Room}</span>}
              </button>;
            })}
          </div>;
        }))}
      </div>
    )}
  </div>;
}

function DayAgenda({filtered,dayIndex,onSelectDay,now,dates,activeViewWeek,week,breaks=[],calendar,viewArg,nextInfo,colorFor,onOpen,getNote,roomInfoFor}) {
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
    <div className="day-strip" role="tablist" aria-label="星期选择">
      {days.map((d,i)=><button key={d} type="button" role="tab" aria-selected={i===dayIndex}
        className={"day-pill day-"+i+(i===dayIndex?" active":"")+(i===now.day?" is-today":"")}
        onClick={()=>onSelectDay(i)}>
        <span className="dp-week">{d}</span>
        {dates[i]&&<span className="dp-date">{dates[i].short.slice(3)}</span>}
        <i className={"dp-dot"+(counts[i]>0?" has":"")}/>
      </button>)}
    </div>
    {dayLessons.length===0 ? (
      <div className="agenda-empty">
        <div className="agenda-empty-icon"><Icon name="sun" size={24}/></div>
        <h3>{days[dayIndex]}无课</h3>
      </div>
    ) : (
      <div className="agenda-list">
        {groups.map((g,gi)=><React.Fragment key={g.part+"-"+gi}>
          {gi>0 && g.part==="下午" && <div className={"agenda-rest lunch"+(lunchActive?" active":"")}>{lunchActive&&<i className="rest-dot"/>}<Icon name="sun" size={14}/><b>{lunchActive?"当前正在午休":"午休时间"}</b><span>{lunchBrk.start} – {lunchBrk.end}</span></div>}
          {gi>0 && g.part==="晚上" && <div className={"agenda-rest dinner"+(dinnerActive?" active":"")}>{dinnerActive&&<i className="rest-dot"/>}<Icon name="moon" size={14}/><b>{dinnerActive?"当前正在休息 · 晚餐":"下午休息 · 晚餐"}</b><span>{dinnerBrk.start} – {dinnerBrk.end}</span></div>}
          <div className="agenda-group-label">{g.part}</div>
          {g.items.map((item,idx)=>{
            const palette=(item.tone==="weekly" || item.tone==="quiet") ? " p-"+colorFor(item.lesson) : "";
            return <button key={idx} className={"agenda-card "+item.tone+palette} onClick={()=>onOpen(item.lesson)}>
              <div className="ac-time">
                <b>{item.start||"--:--"}</b>
                <span>{item.end||""}</span>
                <small>{item.lesson.Period}</small>
              </div>
              <div className="ac-body">
                <div className="ac-badges">
                  {item.tone==="live"&&<span className="ac-tag live"><i/>正在上课</span>}
                  {item.tone==="next"&&<span className="ac-tag next"><i/>下节课 · {nextInfo?.dayLabel}</span>}
                  {item.lesson.IsExam&&<span className="ac-tag exam">考试</span>}
                  {getNote && getNote(item.lesson)&&<span className="ac-tag memo">备注</span>}
                </div>
                <strong>{item.lesson.Name}</strong>
                <div className="ac-meta">
                  <span><Icon name="pin" size={13}/>{item.lesson.Room||"地点待定"}{roomInfoFor?.(item.lesson)?.badge&&<em className="floor-tag">{roomInfoFor(item.lesson).badge}</em>}</span>
                  {item.lesson.Teacher&&<span><Icon name="teacher" size={13}/>{item.lesson.Teacher}</span>}
                </div>
                {getNote && getNote(item.lesson) && <div className="ac-note-line"><Icon name="note" size={12}/>{getNote(item.lesson)}</div>}
              </div>
            </button>;
          })}
        </React.Fragment>)}
      </div>
    )}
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

function App(){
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
    notify:{enabled:true,closeToTray:true,platform:"desktop"},
    auth:{busy:false,error:"",captcha:"",nonce:0}
  }));
  const [uiToast,setUiToast]=useState(null);
  const [now,setNow]=useState(()=>campusTime());
  const [view,setView]=useState("current");
  const [viewportW,setViewportW]=useState(()=>window.innerWidth);
  const [pickedMode,setPickedMode]=useState(null);
  const [selectedDay,setSelectedDay]=useState(()=>campusTime().day);
  const [themeMode,setThemeMode]=useState(()=>readSavedTheme());
  const [customLessons,setCustomLessons]=useState(()=>{const a=readLocalJson(CUSTOM_LESSONS_KEY,[]);return Array.isArray(a)?a:[];});
  const [courseNotes,setCourseNotes]=useState(()=>{const o=readLocalJson(COURSE_NOTES_KEY,{});return o&&typeof o==="object"&&!Array.isArray(o)?o:{};});
  const [roomFloors,setRoomFloors]=useState(()=>{const o=readLocalJson(ROOM_FLOORS_KEY,{});return o&&typeof o==="object"&&!Array.isArray(o)?o:{};});
  const [noteDraft,setNoteDraft]=useState("");
  const [floorEditOpen,setFloorEditOpen]=useState(false);
  const [floorDraft,setFloorDraft]=useState("");
  const [detail,setDetail]=useState(null),[addCustomOpen,setAddCustomOpen]=useState(false),[moreOpen,setMoreOpen]=useState(false),[updateOpen,setUpdateOpen]=useState(false),[updatePending,setUpdatePending]=useState(false),[loginOpen,setLoginOpen]=useState(false),[shareTab,setShareTab]=useState(null),[legalOpen,setLegalOpen]=useState(false),[aboutOpen,setAboutOpen]=useState(false),[notifyOpen,setNotifyOpen]=useState(false),[permGuideOpen,setPermGuideOpen]=useState(false),[mapState,setMapState]=useState(null),[confirmAction,setConfirmAction]=useState(null);
  const permCheckedRef=useRef(false);
  const lastUpdateNonceRef=useRef(0);
  const moreRef=useRef(null);
  const api=useMemo(()=>safeApi(),[]);

  useEffect(()=>{
    if(!moreOpen) return;
    const onDoc=e=>{ if(moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false); };
    const onEsc=e=>{ if(e.key==="Escape") setMoreOpen(false); };
    document.addEventListener("mousedown",onDoc);
    document.addEventListener("keydown",onEsc);
    return ()=>{ document.removeEventListener("mousedown",onDoc); document.removeEventListener("keydown",onEsc); };
  },[moreOpen]);

  // 手动检查更新完成时结束 pending 状态（后台自动检查绝不主动弹窗打扰）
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

  const cycleTheme=()=>{
    setThemeMode(m=>m==="auto"?"dark":m==="dark"?"light":"auto");
  };

  const getNote=(l)=>{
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
      if(val) next[k]=val;
      else delete next[k];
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
    setUiToast({id:Date.now(),kind:"ok",message:val?"课程备注已保存。":"已清除该课程备注。"});
  };

  const addCustomLesson=(item)=>{
    setCustomLessons(prev=>{
      const next=[...prev,item];
      try { localStorage.setItem(CUSTOM_LESSONS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setUiToast({id:Date.now(),kind:"ok",message:`已添加${item.IsExam?"考试日程":"自定义课程"}「${item.Name}」。`});
  };

  const removeCustomLesson=(item)=>{
    if(!item?.id) return;
    setCustomLessons(prev=>{
      const next=prev.filter(x=>x.id!==item.id);
      try { localStorage.setItem(CUSTOM_LESSONS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setDetail(null);
    setUiToast({id:Date.now(),kind:"info",message:`已删除自定义日程「${item.Name}」。`});
  };

  const roomInfoFor=(l)=>parseRoomInfo(l, roomFloors);

  const saveRoomFloor=(room, val)=>{
    const key=String(room||"").trim().replace(/\s+/g,"");
    if(!key) return;
    const clean=String(val||"").trim();
    setRoomFloors(prev=>{
      const next={...prev};
      if(clean) next[key]=clean;
      else delete next[key];
      try { localStorage.setItem(ROOM_FLOORS_KEY,JSON.stringify(next)); } catch {}
      return next;
    });
    setFloorEditOpen(false);
    setUiToast({id:Date.now(),kind:"ok",message:clean?`已将「${room}」楼层校准为 ${clean}（同教室自动生效）。`:`已恢复「${room}」默认楼层识别。`});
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
      clearInterval(id);
      clearTimeout(prefetchTimer);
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
    },4500);
    return ()=>clearTimeout(t);
  },[activeToast?.id]);

  // 当后台任务完成或服务端返回新 toast 时，自动清除前端临时 loading 提示
  useEffect(()=>{
    if(uiToast?.kind==="loading" && !model.loading && !model.update?.checking && !model.share?.busy && model.intranet?.state!=="checking") {
      const t=setTimeout(()=>setUiToast(prev=>prev?.kind==="loading"?null:prev),300);
      return ()=>clearTimeout(t);
    }
  },[model.loading,model.update?.checking,model.share?.busy,model.intranet?.state,model.toast?.id,uiToast?.kind]);

  useEffect(()=>{
    if(model.toast && uiToast?.kind==="loading") setUiToast(null);
  },[model.toast?.id]);

  const dismissToast=()=>{
    if(uiToast) setUiToast(null);
    if(model.toast) api.clearToast();
  };

  const isPhone=viewportW<=640;
  const activeMode=pickedMode || (isPhone?"day":"week");

  const snap=model.snapshot;
  const lessons=useMemo(()=>[...(snap?.Lessons||[]),...customLessons],[snap?.Lessons,customLessons]);
  const share=model.share||{mode:"account"};
  const isSharedMode=share.mode==="shared";
  const student=model.student||snap?.Student||null;
  const displayUser=isSharedMode ? (share.sharedBy||"共享课表") : (student?.Name || model.account || "登录账号");
  const userInitial=(!isSharedMode && student?.Name && !student.IsShared) ? student.Name.slice(0,1) : "";
  const userTooltip=isSharedMode
    ? `公网共享订阅：${share.sharedBy||share.className||"共享课表"}`
    : (student?.Name ? [student.Name,student.Id||model.account,student.ClassName||student.Major].filter(Boolean).join(" · ") : (model.account||"登录教务账号"));

  const net=model.intranet||{state:"checking",message:"检测内网中…"};
  const cred=model.credState||{state:"none",message:"尚未登录"};
  const calendar=useMemo(()=>academicCalendar(snap?.Term,snap?.Clock,null),[snap?.Term,snap?.Clock]);
  const week=weekNumber(calendar.Monday,now.date);
  const filtered=useMemo(()=>lessonsForView(lessons,view,week),[lessons,view,week]);
  const waitingForWeek=!!snap && view==="current" && week===null;
  const nextInfo=useMemo(()=>findNextLesson(lessons,calendar,now),[lessons,calendar,now.date,now.time]);
  const liveLesson=useMemo(()=>lessons.find(l=>level(l,calendar,now,0)==="live")||null,[lessons,calendar,now.date,now.time]);

  const colorSource=view==="all" ? lessons : filtered;
  const colorMap=useMemo(()=>buildColorMap(colorSource),[colorSource]);
  const colorFor=l=>{
    const hit=colorMap.get(lessonColorKey(l));
    return hit!==undefined ? hit : courseToneIndex(l?.Name,weekday(l?.Day));
  };

  const {columns,extra,rows,breaks,gridTemplateRows}=useMemo(()=>timetable(filtered,calendar.Bells),[filtered,calendar.Bells]);
  const activeBreak=useMemo(()=>breaks.find(b=>b.start && b.end && now.time>=b.start && now.time<b.end)||null,[breaks,now.time]);
  const viewArg=view==="all"?-1:(view==="current"?0:Number(view));
  const activeViewWeek=view==="current"?week:(view==="all"?null:Number(view));
  const dates=useMemo(()=>weekDates(calendar.Monday,activeViewWeek),[calendar.Monday,activeViewWeek]);
  const nextMeta=nextInfo ? `${nextInfo.dayLabel} ${nextInfo.start}` : "";

  const displayCard=(l,i,style,range,tall=false)=><Card key={i} lesson={l} style={style} range={range} nextMeta={nextMeta} tall={tall} colorIdx={colorFor(l)} tone={level(l,calendar,now,viewArg,nextInfo)} noteText={getNote(l)} floorBadge={roomInfoFor(l).badge} onOpen={setDetail}/>;
  const notifyUi=(kind,message)=>setUiToast({id:Date.now()+Math.random(),kind,message});
  const onSyncClick=()=>{
    if(model.login && !isSharedMode) { setLoginOpen(true); return; }
    notifyUi("loading",isSharedMode?"正在从公网共享链接同步最新课表…":"正在连接校园内网同步最新课表…");
    api.sync();
  };
  const triggerCheckUpdate=()=>{
    setUpdatePending(true);
    setUpdateOpen(true);
    api.checkUpdate?.();
  };
  const triggerCheckIntranet=()=>{
    if(isSharedMode) { setShareTab("import"); return; }
    notifyUi("loading","正在检测校园内网连通性…");
    api.checkIntranet();
  };
  const isGlobalBusy=Boolean(model.loading || share.busy || model.update?.checking || model.auth?.busy || net.state==="checking" || uiToast?.kind==="loading");

  const handleExportIcs=()=>{
    if(!lessons.length) {
      setUiToast({id:Date.now(),kind:"warn",message:"当前暂无课程可导出，请先同步课表或手动添加课程。"});
      return;
    }
    const {filename,content,eventCount}=buildIcsCalendar(lessons,calendar,{term:snap?.Term||"2026-2027",noteLookup:getNote});
    if(!eventCount || !content) {
      setUiToast({id:Date.now(),kind:"warn",message:"未解析到带日期的有效课程，请先同步完整校历。"});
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
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      setUiToast({id:Date.now(),kind:"ok",message:`已导出 ${eventCount} 节日程至 ${filename}（含课前 30 分钟提醒）`});
    } catch {
      setUiToast({id:Date.now(),kind:"error",message:"导出 .ics 文件失败，请稍后重试。"});
    }
  };

  const askClearTimetable=()=>setConfirmAction({
    title:"清空本地课表",
    message:isSharedMode
      ? "将清空本机缓存的课程表并退出当前共享课表订阅，是否继续？"
      : model.hasCredentials
        ? "将清空本机缓存的课程表数据，但保留已保存的登录账号（点击右上角「同步」可随时重新拉取），是否继续？"
        : "将清空本机缓存的全部课程表数据，是否继续？",
    confirmText:"确认清空",
    run:()=>{
      try { localStorage.removeItem(CACHE_KEY); } catch {}
      setDetail(null);
      setLoginOpen(false);
      api.clearTimetable();
    }
  });

  const askLogout=()=>setConfirmAction({
    title:"退出登录",
    message:share.publishEnabled
      ? "退出后将彻底清除本机保存的加密账号密码、登录状态及本地课表缓存，并同步停止公网课表共享、删除远端共享数据。是否确认退出？"
      : isSharedMode
        ? "将退出当前共享课表订阅并清除本地课表缓存，是否确认退出？"
        : "退出后将彻底清除本机保存的加密账号密码、登录状态及本地课表缓存，是否确认退出？",
    confirmText:"确认退出登录",
    run:()=>{
      try { localStorage.removeItem(CACHE_KEY); } catch {}
      setDetail(null);
      setLoginOpen(false);
      setShareTab(null);
      api.logout();
    }
  });

  const stepWeek=delta=>{
    const base=activeViewWeek||week||1;
    const target=Math.min(30,Math.max(1,base+delta));
    setView(target===week ? "current" : String(target));
  };

  const netPillLabel=net.state==="shared" ? "公网共享模式"
    : net.state==="ok" ? (net.latencyMs>1 ? `内网已连通 ${net.latencyMs}ms` : "内网已连通")
    : net.state==="offline" ? "未连校园网" : "检测内网…";

  const credPillLabel=cred.state==="shared" ? "免登录订阅中"
    : cred.state==="verified" ? "账号密码正确"
    : cred.state==="invalid" ? "账号或密码错误"
    : cred.state==="captcha" ? "需输入验证码" : "未登录教务";

  return <div className="shell">
    <header className="top">
      <div className="top-left">
        <div className="brand">
          <span className="guang-logo" aria-hidden="true">广</span>
          <div className="brand-text">
            <strong>广职课表</strong>
            <span className="brand-sub">{snap?.Term||"智能课表"}{student?.ClassName?" · "+student.ClassName:""}</span>
          </div>
        </div>
      </div>
      <div className="top-right">
        <span className="stamp" title="北京时间"><Icon name="clock" size={14}/><span className="stamp-date">{now.date.slice(5).replace("-",".")} {days[now.day]}</span><b>{now.time}</b></span>
        <button id="map-btn" className="chip-btn" title="广西职业技术大学校园地图" onClick={()=>setMapState({room:""})}>
          <Icon name="map" size={15}/>
          <span className="btn-label hide-xs">地图</span>
        </button>
        <button id="notify-btn" className={"chip-btn"+(model.notify?.enabled!==false?" notify-on":"")} title="课前 30 分钟提醒与灵动岛" onClick={()=>setNotifyOpen(true)}>
          <Icon name="bell" size={15}/>
          <span className="btn-label hide-xs">提醒</span>
        </button>
        <button id="share-btn" className={"chip-btn"+((share.publishEnabled||isSharedMode)?" share-active":"")} title="公网共享课表 / 导入共享链接" onClick={()=>setShareTab(isSharedMode?"import":"publish")}>
          <Icon name="share" size={15}/>
          <span className="btn-label hide-xs">{isSharedMode?"共享中":share.publishEnabled?"已共享":"共享"}</span>
        </button>
        <button id="account-btn" className={"chip-btn"+(student?.Name||isSharedMode?" user-chip":"")} title={userTooltip} onClick={()=>isSharedMode?setShareTab("import"):setLoginOpen(true)}>
          {userInitial ? <span className="mini-avatar">{userInitial}</span> : <Icon name={isSharedMode?"share":"user"} size={15}/>}
          <span className="btn-label">{displayUser}</span>
        </button>
        <button id="sync" className="btn-primary top-sync" disabled={model.loading} onClick={onSyncClick}>
          {model.loading ? <Spinner size={15}/> : <Icon name="sync" size={15}/>}
          <span>{model.loading?"同步中…":(model.login&&!isSharedMode)?"登录":"同步"}</span>
        </button>
      </div>
      {isGlobalBusy && <div className="top-progress" aria-hidden="true"/>}
    </header>

    <main>
      {activeToast && <div className={"toast-bar "+activeToast.kind} role="alert">
        {activeToast.kind==="loading" ? <Spinner size={15}/> : <Icon name={activeToast.kind==="error"?"alert":"shield"} size={16}/>}
        <span>{activeToast.message}</span>
        <button type="button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={14}/></button>
      </div>}

      {/* Clear Connection + Credential Status Strip */}
      <div className="health-strip" role="region" aria-label="连接与账号状态">
        <button type="button" className={"health-pill net-"+net.state} title={net.message} onClick={triggerCheckIntranet}>
          {net.state==="checking" ? <Spinner size={12}/> : <i/>}
          <Icon name={net.state==="offline"?"wifiOff":"wifi"} size={13}/>
          <span>{netPillLabel}</span>
        </button>
        <button type="button" className={"health-pill cred-"+cred.state} title={cred.message} onClick={()=>isSharedMode?setShareTab("import"):setLoginOpen(true)}>
          <i/>
          <Icon name={cred.state==="invalid"||cred.state==="captcha"?"alert":"shield"} size={13}/>
          <span>{credPillLabel}</span>
        </button>
        {net.state==="offline" && snap && <span className="offline-note">离线缓存</span>}
        {cred.state==="invalid" && <button type="button" className="health-fix" onClick={()=>setLoginOpen(true)}>修改密码</button>}
        {model.update?.showBadge && <button type="button" id="update-badge-btn" className="health-pill update-pill" title={`发现新版本 v${model.update.latestVersion}，点击查看更新`} onClick={()=>setUpdateOpen(true)}>
          <i/>
          <Icon name="download" size={12}/>
          <span>新版本 v{model.update.latestVersion}</span>
        </button>}
      </div>

      {(liveLesson || nextInfo) && <section className={"spotlight "+(liveLesson?"is-live":"is-next")} aria-label="课程焦点提醒">
        {liveLesson ? (
          <button type="button" className="spot-main" onClick={()=>setDetail(liveLesson)}>
            <span className="spot-badge live"><i/>正在上课</span>
            <strong className="spot-title">{liveLesson.Name}</strong>
            <span className="spot-meta"><Icon name="pin" size={13}/>{liveLesson.Room||"地点待定"}{roomInfoFor(liveLesson).badge&&<em className="floor-tag spot">{roomInfoFor(liveLesson).badge}</em>}</span>
            <span className="spot-time">{lessonStartTime(liveLesson,calendar)}–{lessonEndTime(liveLesson,calendar)}</span>
            {nextInfo&&<span className="spot-sub">下节：{nextInfo.dayLabel} {nextInfo.start} {nextInfo.lesson.Name}</span>}
          </button>
        ) : (
          <>
            <button type="button" className="spot-main" onClick={()=>setDetail(nextInfo.lesson)}>
              {activeBreak && <span className={"spot-badge rest "+activeBreak.kind}><i/>{activeBreak.kind==="lunch"?"午休中":"休息中"}</span>}
              <span className="spot-badge next"><i/>下节课</span>
              <span className="spot-when">{nextInfo.dayLabel} {nextInfo.start}{nextInfo.end?"–"+nextInfo.end:""}</span>
              <strong className="spot-title">{nextInfo.lesson.Name}</strong>
              <span className="spot-meta"><Icon name="pin" size={13}/>{nextInfo.lesson.Room||"地点待定"}{roomInfoFor(nextInfo.lesson).badge&&<em className="floor-tag spot">{roomInfoFor(nextInfo.lesson).badge}</em>}</span>
              <span className="spot-count">{formatCountdown(nextInfo.minutesUntil)}</span>
            </button>
            {activeViewWeek!==null && nextInfo.week!==activeViewWeek && (
              <button type="button" className="spot-jump" onClick={()=>setView(String(nextInfo.week))}>看第 {nextInfo.week} 周</button>
            )}
          </>
        )}
      </section>}

      <section className="board">
        <div className="tools">
          <div className="week-nav">
            <button type="button" className="nav-step" aria-label="上一周" onClick={()=>stepWeek(-1)}><Icon name="left" size={15}/></button>
            <div className="select-wrap">
              <select aria-label="教学周" value={view} onChange={e=>setView(e.target.value)}>
                <option value="current">{week>0?"本周 · 第 "+week+" 周":"本周"}</option>
                <option value="all">全部周次</option>
                {Array.from({length:30},(_,i)=><option key={i} value={i+1}>第 {i+1} 周</option>)}
              </select>
              <Icon name="chevron" size={15}/>
            </div>
            <button type="button" className="nav-step" aria-label="下一周" onClick={()=>stepWeek(1)}><Icon name="right" size={15}/></button>
            {view!=="current"&&<button type="button" className="pill-toggle" onClick={()=>setView("current")}>回本周</button>}
            <button type="button" className={"pill-toggle"+(view==="all"?" active":"")} onClick={()=>setView(v=>v==="all"?"current":"all")}>全部周</button>
          </div>

          <div className="tools-right">
            {view!=="all" && <div className="mode-switch" role="group" aria-label="视图切换">
              <button type="button" className={activeMode==="day"?"active":""} onClick={()=>setPickedMode("day")}>按日</button>
              <button type="button" className={activeMode==="week"?"active":""} onClick={()=>setPickedMode("week")}>周表</button>
            </div>}
            <button type="button" id="add-custom-btn" className="pill-toggle add-pill" title="手动添加自定义课程或考试日程" onClick={()=>setAddCustomOpen(true)}>
              <Icon name="plus" size={14}/><span>加课</span>
            </button>
            <div className="more-wrap" ref={moreRef}>
              <button type="button" id="more-tools-btn" className={"pill-toggle more-pill"+(moreOpen?" active":"")} aria-haspopup="menu" aria-expanded={moreOpen} title="更多功能（主题、导出日历、检查更新、清理）" onClick={()=>setMoreOpen(v=>!v)}>
                <Icon name="more" size={16}/>
              </button>
              {moreOpen && <div className="more-menu" role="menu">
                <button type="button" role="menuitem" onClick={()=>{cycleTheme();}}>
                  <Icon name={themeMode==="dark"?"moon":themeMode==="light"?"sun":"monitor"} size={15}/>
                  <span>外观：{themeMode==="auto"?"跟随系统":themeMode==="dark"?"深色模式":"浅色模式"}</span>
                </button>
                <button type="button" role="menuitem" onClick={()=>{setMoreOpen(false);setAddCustomOpen(true);}}>
                  <Icon name="plus" size={15}/>
                  <span>添加课程 / 考试日程</span>
                </button>
                {lessons.length>0 && <button type="button" role="menuitem" onClick={()=>{setMoreOpen(false);handleExportIcs();}}>
                  <Icon name="download" size={15}/>
                  <span>导出 .ics 标准日历</span>
                </button>}
                <button type="button" role="menuitem" disabled={Boolean(model.update?.checking)} onClick={()=>{setMoreOpen(false);triggerCheckUpdate();}}>
                  {model.update?.checking?<Spinner size={15}/>:<Icon name="sync" size={15}/>}
                  <span>{model.update?.checking?"正在检查更新…":"检查软件更新"}</span>
                </button>
                <button type="button" role="menuitem" onClick={()=>{setMoreOpen(false);setAboutOpen(true);}}>
                  <Icon name="shield" size={15}/>
                  <span>关于与开源协议</span>
                </button>
                {lessons.length>0 && <div className="more-sep"/>}
                {lessons.length>0 && <button type="button" role="menuitem" className="danger" onClick={()=>{setMoreOpen(false);askClearTimetable();}}>
                  <Icon name="trash" size={15}/>
                  <span>清空本地课表</span>
                </button>}
                {(model.hasCredentials || isSharedMode) && <button type="button" role="menuitem" className="danger" onClick={()=>{setMoreOpen(false);askLogout();}}>
                  <Icon name="logout" size={15}/>
                  <span>退出登录</span>
                </button>}
              </div>}
            </div>
          </div>
        </div>

        {!filtered.length ? (
          <div className="empty">
            <span className="guang-logo lg">广</span>
            <h2>{waitingForWeek?"待校准校历":snap?"本周无课":net.state==="offline"?"未连接校园网":"广职课表"}</h2>
            {!snap && <div className="empty-actions">
              <button className="btn-primary" onClick={()=>setLoginOpen(true)}>登录教务</button>
              <button className="btn-ghost" onClick={()=>setShareTab("import")}><Icon name="share" size={14}/>导入共享短链</button>
            </div>}
          </div>
        ) : view==="all" ? (
          <AllWeeksView lessons={lessons} calendar={calendar} currentWeek={week} now={now} nextInfo={nextInfo} colorFor={colorFor} onOpen={setDetail} roomInfoFor={roomInfoFor}/>
        ) : activeMode==="day" ? (
          <div className="view-day active-view">
            <DayAgenda filtered={filtered} dayIndex={selectedDay} onSelectDay={setSelectedDay} now={now} dates={dates} activeViewWeek={activeViewWeek} week={week} breaks={breaks} calendar={calendar} viewArg={viewArg} nextInfo={nextInfo} colorFor={colorFor} onOpen={setDetail} getNote={getNote} roomInfoFor={roomInfoFor}/>
          </div>
        ) : isPhone ? (
          <MobileWeekView filtered={filtered} columns={columns} rows={rows} breaks={breaks} now={now} dates={dates} activeViewWeek={activeViewWeek} week={week} calendar={calendar} viewArg={viewArg} nextInfo={nextInfo} colorFor={colorFor} onOpen={setDetail} onJumpDay={d=>{setSelectedDay(d);setPickedMode("day");}} onStepWeek={stepWeek} roomInfoFor={roomInfoFor}/>
        ) : (
          <div className="scroll view-week active-view">
            <div className="matrix" style={{gridTemplateColumns:"78px "+columns.map((groups,d)=>{
              const maxLanes=Math.max(1,...groups.map(g=>g.lanes));
              if(d>=5 && groups.length===0) return "minmax(74px,0.52fr)";
              return maxLanes>1 ? `minmax(${maxLanes*108}px,${maxLanes*0.95}fr)` : "minmax(124px,1fr)";
            }).join(" "),gridTemplateRows}}>
              <div className="corner">节次</div>
              {days.map((d,i)=>{
                const isToday=i===now.day && (activeViewWeek===null || activeViewWeek===week);
                return <div className={"day day-"+i+(isToday?" today":"")} key={d}>
                  <span>{d}</span>
                  {dates[i]&&<em className="day-date">{dates[i].short}</em>}
                  {isToday&&<small>今</small>}
                </div>;
              })}
              {rows.map(sec=><React.Fragment key={sec.start}>
                <div className="period" style={{gridRow:sec.gridRow+" / span "+sec.span,gridColumn:1}}>
                  {sec.part&&<span className="part-tag">{sec.part}</span>}
                  <b>{sec.start===sec.end?sec.start+"节":sec.start+"–"+sec.end+"节"}</b>
                  {sec.startTime&&<small>{sec.startTime}{sec.endTime?"–"+sec.endTime:""}</small>}
                </div>
                {days.map((_,d)=>{
                  const isToday=d===now.day && (activeViewWeek===null || activeViewWeek===week);
                  return <div aria-hidden="true" className={"slot"+(isToday?" today-col":"")} style={{gridRow:sec.gridRow+" / span "+sec.span,gridColumn:d+2}} key={d}/>;
                })}
              </React.Fragment>)}
              {breaks.map(brk=>{
                const active=(activeViewWeek===null || activeViewWeek===week) && brk.start && brk.end && now.time>=brk.start && now.time<brk.end;
                return <div key={brk.kind+"-"+brk.gridRow} className={"rest-band "+brk.kind+(active?" active":"")} style={{gridRow:brk.gridRow,gridColumn:"1 / -1"}}>
                  <span className="rest-pill">
                    {active && <i className="rest-dot"/>}
                    <Icon name={brk.kind==="lunch"?"sun":"moon"} size={13}/>
                    <b>{active?"正在"+brk.label:brk.label}</b>
                    <em>{brk.start} – {brk.end}</em>
                  </span>
                </div>;
              })}
              {columns.map((groups,d)=>groups.map(g=><div className="course-group" key={d+"-"+g.start} style={{gridColumn:d+2,gridRow:g.gridRow+" / span "+g.rowSpan,gridTemplateRows:"repeat("+g.rowSpan+",minmax(0,1fr))",gridTemplateColumns:"repeat("+g.lanes+",minmax(0,1fr))"}}>
                {g.blocks.map((b,i)=>displayCard(b.lesson,i,{gridColumn:b.lane+1,gridRow:b.relRowStart+" / span "+b.relRowSpan},b.start===b.end?b.start+"节":b.start+"–"+b.end+"节",b.relRowSpan>=3))}
              </div>))}
            </div>
          </div>
        )}

        {extra.length>0&&<div className="extra"><h3>其他实践与安排</h3><div>{extra.map((l,i)=>displayCard(l,i))}</div></div>}
      </section>

      <div className="status">
        <span role="status">{model.updated ? `同步于 ${model.updated}` : ""}</span>
        <div className="status-right">
          <button type="button" className="legal-trigger" disabled={Boolean(model.update?.checking)} onClick={triggerCheckUpdate}>
            {model.update?.checking?"检查更新中…":"检查更新"}
          </button>
          <button type="button" className="legal-trigger" onClick={()=>setLegalOpen(true)}>隐私与免责</button>
        </div>
      </div>
    </main>

    {loginOpen&&<LoginDialog model={model} api={api} close={()=>setLoginOpen(false)} openShare={t=>setShareTab(t)} openLegal={()=>setLegalOpen(true)} onRequestLogout={askLogout} onRequestClear={askClearTimetable}/>}
    {shareTab&&<ShareDialog model={model} api={api} initialTab={shareTab} close={()=>setShareTab(null)} openLegal={()=>setLegalOpen(true)} onNotify={notifyUi}/>}
    {notifyOpen&&<ReminderDialog model={model} api={api} close={()=>setNotifyOpen(false)} onExportIcs={handleExportIcs} onCheckUpdate={triggerCheckUpdate}/>}
    {updateOpen&&<UpdateDialog update={model.update} pending={updatePending} api={api} close={()=>{setUpdateOpen(false);setUpdatePending(false);}} onRetry={triggerCheckUpdate}/>}
    {addCustomOpen&&<AddCustomDialog defaultWeek={activeViewWeek||week||1} defaultDay={selectedDay} onAdd={addCustomLesson} close={()=>setAddCustomOpen(false)}/>}
    {permGuideOpen&&!notifyOpen&&!loginOpen&&<PermissionGuideDialog model={model} api={api} onSkip={dismissPermGuide}/>}
    {mapState&&<CampusMapDialog focusRoom={mapState.room} nextInfo={nextInfo} lessons={lessons} api={api} close={()=>setMapState(null)} DialogComponent={Dialog} IconComponent={Icon}/>}
    {legalOpen&&<LegalDialog close={()=>setLegalOpen(false)}/>}
    {aboutOpen&&<AboutDialog api={api} close={()=>setAboutOpen(false)} openLegal={()=>{setAboutOpen(false);setLegalOpen(true);}} onNotify={notifyUi}/>}
    {confirmAction&&<ConfirmDialog title={confirmAction.title} message={confirmAction.message} confirmText={confirmAction.confirmText} onConfirm={confirmAction.run} close={()=>setConfirmAction(null)}/>}
    {detail&&(()=>{const ri=roomInfoFor(detail); return <Dialog title={(detail.IsExam?"[考试] ":"")+detail.Name} close={()=>setDetail(null)} className="detail-dialog">
      <dl>
        {[
          ["上课时间",[detail.Day,detail.Period,lessonStartTime(detail,calendar)?`${lessonStartTime(detail,calendar)}–${lessonEndTime(detail,calendar)||""}`:""].filter(Boolean).join(" · ")],
          ["上课周次",detail.Weeks],
          ["上课地点",detail.Room],
          ...(detail.Room ? [["楼栋楼层", ri.fullHint || ri.floor || "待校准"]] : []),
          ["任课教师",detail.Teacher]
        ].map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>
          {v||"待定"}
          {k==="楼栋楼层" && detail.Room && <button type="button" className="floor-edit-link" onClick={()=>setFloorEditOpen(x=>!x)}>{floorEditOpen?"收起":"校准楼层"}</button>}
        </dd></React.Fragment>)}
      </dl>
      {floorEditOpen && detail.Room && <div className="floor-cal-box">
        <div className="floor-quick-row">
          {["1楼","2楼","3楼","4楼","5楼","6楼"].map(f=><button key={f} type="button" className={"floor-qbtn"+(ri.floor===f?" active":"")} onClick={()=>saveRoomFloor(detail.Room,f)}>{f}</button>)}
        </div>
        <div className="detail-note-row">
          <input type="text" value={floorDraft} onChange={e=>setFloorDraft(e.target.value)} placeholder="如：2楼阶梯 / 负1楼"/>
          <button type="button" className="btn-primary" onClick={()=>saveRoomFloor(detail.Room,floorDraft)}>保存</button>
          {ri.source==="custom" && <button type="button" className="btn-ghost" onClick={()=>saveRoomFloor(detail.Room,"")}>恢复默认</button>}
        </div>
      </div>}
      <div className="detail-note-box">
        <label className="detail-note-label"><Icon name="note" size={13}/>个人备注</label>
        {getNote(detail) && <div className="saved-note-bar">
          <span>当前备注：{getNote(detail)}</span>
          <button type="button" className="floor-edit-link" onClick={()=>saveNoteForLesson(detail,"")}>清除</button>
        </div>}
        <div className="detail-note-row">
          <input type="text" value={noteDraft} onChange={e=>setNoteDraft(e.target.value)} placeholder="输入新备注（如：带实验报告、闭卷考…）"/>
          <button type="button" className="btn-primary" onClick={()=>{if(noteDraft.trim()){saveNoteForLesson(detail,noteDraft);setNoteDraft("");}}}>保存备注</button>
        </div>
      </div>
      <footer>
        {detail.IsCustom && <button type="button" className="btn-danger" onClick={()=>removeCustomLesson(detail)}><Icon name="trash" size={14}/>删除日程</button>}
        {detail.Room && <button type="button" className="btn-ghost" onClick={()=>{const r=detail.Room;setDetail(null);setMapState({room:r});}}><Icon name="map" size={14}/>在校园地图查看</button>}
      </footer>
    </Dialog>;})()}
  </div>;
}

createRoot(document.getElementById("root")).render(<ErrorBoundary><App/></ErrorBoundary>);
