import React, { useEffect, useRef, useState } from "react";
import {
  CARD_STYLES, DEFAULT_LAYOUT, FONT_SCALES, GRID_LINES, LAYOUT_PRESETS,
  RADIUS_MODES, TEXT_ALIGNS, THEME_PALETTES, WEEKEND_MODES,
  copyText, days, formatBytes, fullDays
} from "../utils/platform.mjs";
import { Dialog, Icon, Spinner } from "./Primitives.jsx";
import { ThemeEmblem } from "./ThemeDecor.jsx";

export function ConfirmDialog({title,message,confirmText,onConfirm,close}) {
  return <Dialog title={title} close={close} className="confirm-dialog">
    <p className="confirm-msg">{message}</p>
    <footer>
      <button type="button" className="btn-ghost" onClick={close}>取消</button>
      <button type="button" id="confirm-danger-btn" className="btn-danger-solid" onClick={()=>{onConfirm();close();}}>{confirmText}</button>
    </footer>
  </Dialog>;
}

export function LegalDialog({close}) {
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

export function AboutDialog({api,close,openLegal,onNotify}) {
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

export function LoginDialog({model,api,close,openShare,openLegal,onRequestLogout,onRequestClear,avatarUrl,onPickAvatar,onClearAvatar}) {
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

export function ShareDialog({model,api,initialTab="publish",close,openLegal,onNotify}) {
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

export function AndroidPermissionChecklist({n,api,showNextAlarm=false}) {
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

export function PermissionGuideDialog({model,api,onSkip}) {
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

export function ReminderDialog({model,api,close,onExportIcs,onCheckUpdate}) {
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
          <input type="checkbox" className="ios-switch" checked={n.enabled!==false} onChange={e=>{
            const on=e.target.checked;
            update({enabled:on});
            if(isAndroid && on && n.notifPermOk===false) api.openSystemSetting?.("notifPerm");
          }}/>
        </label>
        {isAndroid ? <>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>顶部灵动岛胶囊</strong>
              <span>课前 30 分钟在顶部挖孔处显示实时倒计时</span>
            </div>
            <input type="checkbox" className="ios-switch" checked={n.liveIsland!==false} disabled={n.enabled===false} onChange={e=>{
              const on=e.target.checked;
              update({liveIsland:on});
              if(on && n.overlayOk===false) api.openSystemSetting?.("overlay");
            }}/>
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

export function renderInlineMd(text, onOpenUrl) {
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

export function UpdateNotesView({text,onOpenUrl}) {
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

export function UpdateDialog({update,pending,platform="desktop",api,close,onRetry}) {
  const u=update||{};
  const checking=Boolean(u.checking || pending);
  const sizeLabel=formatBytes(u.assetSize);
  const resStatus=u.lastResult?.status || "";
  const curVer=u.currentVersion || "0.0.4";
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

export function AddCustomDialog({defaultWeek,defaultDay,onAdd,close}) {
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
      <label className="field"><span>{isExam?"考试科目":"课程 / 活动名称"}</span><input type="text" autoFocus value={name} onChange={e=>{setName(e.target.value);setErr("");}} placeholder={isExam?"例如：高等数学期末考":"例如：选修课 / 社团例会"}/></label>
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
        <label className="field"><span>周次</span><input type="text" value={weeks} onChange={e=>setWeeks(e.target.value)} placeholder="如 16周 或 1-16周"/></label>
        <label className="field"><span>教室 / 考场</span><input type="text" value={room} onChange={e=>setRoom(e.target.value)} placeholder="如 第一教学楼 305"/></label>
      </div>
      <label className="field"><span>教师 / 监考（选填）</span><input type="text" value={teacher} onChange={e=>setTeacher(e.target.value)} placeholder="选填"/></label>
      <label className="field"><span>备注（选填）</span><input type="text" value={note} onChange={e=>setNote(e.target.value)} placeholder="例如：闭卷考试、带计算器与学生证"/></label>
      {err && <p className="err-msg">{err}</p>}
      <footer>
        <button type="button" className="btn-ghost" onClick={close}>取消</button>
        <button type="submit" className="btn-primary">{isExam?"保存考试":"添加课程"}</button>
      </footer>
    </form>
  </Dialog>;
}

function LayoutWireframe({ id }) {
  if (id === "topbar") {
    return (
      <div className="lw-box lw-topbar" aria-hidden="true">
        <span className="lw-top-strip"/>
        <div className="lw-grid">
          <span className="lw-c c1"/><span className="lw-c c2"/><span className="lw-c c3"/>
          <span className="lw-c c4"/><span className="lw-c c5"/><span className="lw-c c6"/>
        </div>
      </div>
    );
  }
  if (id === "split") {
    return (
      <div className="lw-box lw-split" aria-hidden="true">
        <div className="lw-grid">
          <span className="lw-c c1"/><span className="lw-c c2"/><span className="lw-c c3"/>
          <span className="lw-c c4"/><span className="lw-c c5"/><span className="lw-c c6"/>
        </div>
        <div className="lw-agenda">
          <span/><span/><span/>
        </div>
      </div>
    );
  }
  return (
    <div className={"lw-box lw-"+id} aria-hidden="true">
      {id !== "focus" && <span className="lw-sb"/>}
      <div className="lw-grid">
        <span className="lw-c c1"/><span className="lw-c c2"/><span className="lw-c c3"/>
        <span className="lw-c c4"/><span className="lw-c c5"/><span className="lw-c c6"/>
      </div>
    </div>
  );
}

export function ThemeDialog({themeMode,setThemeMode,palette,setPalette,layout,updateLayout,isMobile=false,close}) {
  const [tab,setTab]=useState("theme"); // "theme" | "layout"
  const [cat,setCat]=useState("all");
  const curLayout=layout || DEFAULT_LAYOUT;
  const modes=[
    {id:"light",label:"浅色",icon:"sun"},
    {id:"auto",label:"跟随系统",icon:"monitor"},
    {id:"dark",label:"深色",icon:"moon"}
  ];
  const motifPalettes=THEME_PALETTES.filter(p=>p.group==="motif");
  const coolPalettes=THEME_PALETTES.filter(p=>p.group==="cool");
  const softPalettes=THEME_PALETTES.filter(p=>p.group==="soft");
  const cats=[
    {id:"all",label:`全部 (${THEME_PALETTES.length})`},
    {id:"motif",label:`意境元素 (${motifPalettes.length})`},
    {id:"cool",label:`酷炫机能 (${coolPalettes.length})`},
    {id:"soft",label:`少女清新 (${softPalettes.length})`}
  ];

  const renderCard=p=>{
    const active=palette===p.id;
    const pillBg=p.swatch2 ? `linear-gradient(90deg, ${p.swatch}, ${p.swatch2})` : p.swatch;
    return (
      <button
        key={p.id}
        type="button"
        role="radio"
        aria-checked={active}
        className={"theme-card"+(active?" active":"")+(p.darkPreview?" is-cool":"")}
        onClick={()=>setPalette(p.id)}
      >
        <div className="tc-preview" style={{background:p.bg}}>
          <span className="tc-side" style={{background:p.swatch,opacity:p.darkPreview?0.26:0.18}}/>
          <div className="tc-lines">
            <span className="tc-pill" style={{background:pillBg}}/>
            <span className="tc-bar" style={{background:p.swatch2||p.swatch,opacity:p.darkPreview?0.36:0.28}}/>
          </div>
          {p.id!=="apple" && (
            <span className="tc-emblem" style={{color:p.swatch2||p.swatch}}>
              <ThemeEmblem palette={p.id} size={17}/>
            </span>
          )}
        </div>
        <div className="tc-meta">
          <div className="tc-title-row">
            <span className="tc-dot" style={{background:pillBg}}/>
            <strong>{p.name}</strong>
          </div>
          <div className="tc-sub-row">
            <small>{p.desc}</small>
            {p.motif && <span className="tc-motif-tag">{p.motif}</span>}
          </div>
        </div>
        {active && <span className="tc-check" aria-hidden="true"><Icon name="check" size={12}/></span>}
      </button>
    );
  };

  return <Dialog title="主题与排版布局" close={close} className="theme-dialog">
    <div className="theme-box">
      <div className="theme-top-tabs" role="tablist" aria-label="外观分类">
        <button type="button" role="tab" aria-selected={tab==="theme"} className={tab==="theme"?"active":""} onClick={()=>setTab("theme")}>
          <Icon name="palette" size={14}/><span>配色主题 ({THEME_PALETTES.length})</span>
        </button>
        <button type="button" role="tab" aria-selected={tab==="layout"} className={tab==="layout"?"active":""} onClick={()=>setTab("layout")}>
          <Icon name="grid" size={14}/><span>排版布局</span>
        </button>
      </div>

      {tab==="theme" ? (
        <>
          <div className="theme-sec">
            <span className="theme-sec-label">明暗外观</span>
            <div className="theme-mode-seg" role="radiogroup" aria-label="明暗模式">
              {modes.map(m=>(
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={themeMode===m.id}
                  className={themeMode===m.id?"active":""}
                  onClick={()=>setThemeMode(m.id)}
                >
                  <Icon name={m.icon} size={14}/>
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="theme-cat-bar" role="tablist" aria-label="主题分类">
            {cats.map(c=>(
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={cat===c.id}
                className={"theme-cat-pill"+(cat===c.id?" active":"")}
                onClick={()=>setCat(c.id)}
              >
                {c.label}
              </button>
            ))}
            {themeMode!=="dark" && (
              <button type="button" className="theme-dark-tip" onClick={()=>setThemeMode("dark")}>
                <Icon name="moon" size={11}/><span>切至深色</span>
              </button>
            )}
          </div>

          {(cat==="all" || cat==="motif") && <div className="theme-sec">
            <span className="theme-sec-label">意境与特色元素</span>
            <div className="theme-grid" role="radiogroup" aria-label="意境元素主题">
              {motifPalettes.map(renderCard)}
            </div>
          </div>}

          {(cat==="all" || cat==="cool") && <div className="theme-sec">
            <span className="theme-sec-label">酷炫与机能风</span>
            <div className="theme-grid" role="radiogroup" aria-label="酷炫配色主题">
              {coolPalettes.map(renderCard)}
            </div>
          </div>}

          {(cat==="all" || cat==="soft") && <div className="theme-sec">
            <span className="theme-sec-label">少女与清新经典</span>
            <div className="theme-grid" role="radiogroup" aria-label="少女与经典配色主题">
              {softPalettes.map(renderCard)}
            </div>
          </div>}
        </>
      ) : (
        <>
          <div className="theme-sec">
            <span className="theme-sec-label">整体排版架构（8 套风格）</span>
            <div className="theme-grid" role="radiogroup" aria-label="排版风格">
              {LAYOUT_PRESETS.map(lp=>{
                const active=curLayout.preset===lp.id;
                return (
                  <button
                    key={lp.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"theme-card layout-card"+(active?" active":"")}
                    onClick={()=>updateLayout?.({preset:lp.id})}
                  >
                    <LayoutWireframe id={lp.id}/>
                    <div className="tc-meta">
                      <strong>{lp.name}</strong>
                      <small className="lc-desc">{lp.desc}</small>
                    </div>
                    {active && <span className="tc-check" aria-hidden="true"><Icon name="check" size={12}/></span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">课程卡片样式（6 种风格）</span>
            <div className="card-style-grid six-cols" role="radiogroup" aria-label="课程卡片样式">
              {CARD_STYLES.map(cs=>{
                const active=curLayout.cardStyle===cs.id;
                return (
                  <button
                    key={cs.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"cs-card"+(active?" active":"")}
                    onClick={()=>updateLayout?.({cardStyle:cs.id})}
                  >
                    <span className={"cs-sample cs-"+cs.id}>高数</span>
                    <strong>{cs.name}</strong>
                    <small>{cs.desc}</small>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">周表列显示</span>
            <div className="theme-mode-seg" role="radiogroup" aria-label="周表列模式">
              {WEEKEND_MODES.map(wm=>(
                <button
                  key={wm.id}
                  type="button"
                  role="radio"
                  aria-checked={curLayout.weekendMode===wm.id}
                  className={curLayout.weekendMode===wm.id?"active":""}
                  onClick={()=>updateLayout?.({weekendMode:wm.id})}
                >
                  <span>{wm.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="layout-pair-row">
            <div className="theme-sec">
              <span className="theme-sec-label">文字对齐</span>
              <div className="theme-mode-seg two-col" role="radiogroup" aria-label="文字对齐">
                {TEXT_ALIGNS.map(ta=>(
                  <button
                    key={ta.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.textAlign===ta.id}
                    className={curLayout.textAlign===ta.id?"active":""}
                    onClick={()=>updateLayout?.({textAlign:ta.id})}
                  >
                    <span>{ta.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="theme-sec">
              <span className="theme-sec-label">卡片圆角</span>
              <div className="theme-mode-seg" role="radiogroup" aria-label="卡片圆角">
                {RADIUS_MODES.map(rm=>(
                  <button
                    key={rm.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.radius===rm.id}
                    className={curLayout.radius===rm.id?"active":""}
                    onClick={()=>updateLayout?.({radius:rm.id})}
                  >
                    <span>{rm.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="layout-pair-row">
            <div className="theme-sec">
              <span className="theme-sec-label">课表字号</span>
              <div className="theme-mode-seg" role="radiogroup" aria-label="课表字号">
                {FONT_SCALES.map(fs=>(
                  <button
                    key={fs.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.fontScale===fs.id}
                    className={curLayout.fontScale===fs.id?"active":""}
                    onClick={()=>updateLayout?.({fontScale:fs.id})}
                  >
                    <span>{fs.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="theme-sec">
              <span className="theme-sec-label">网格线风格</span>
              <div className="theme-mode-seg" role="radiogroup" aria-label="网格线风格">
                {GRID_LINES.map(gl=>(
                  <button
                    key={gl.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.gridLines===gl.id}
                    className={curLayout.gridLines===gl.id?"active":""}
                    onClick={()=>updateLayout?.({gridLines:gl.id})}
                  >
                    <span>{gl.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!isMobile && curLayout.preset!=="topbar" && <div className="theme-sec">
            <span className="theme-sec-label">桌面侧边栏位置</span>
            <div className="theme-mode-seg two-col" role="radiogroup" aria-label="侧边栏位置">
              <button
                type="button"
                role="radio"
                aria-checked={curLayout.sidebarPos!=="right"}
                className={curLayout.sidebarPos!=="right"?"active":""}
                onClick={()=>updateLayout?.({sidebarPos:"left"})}
              >
                <span>经典左侧</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={curLayout.sidebarPos==="right"}
                className={curLayout.sidebarPos==="right"?"active":""}
                onClick={()=>updateLayout?.({sidebarPos:"right"})}
              >
                <span>反转右侧</span>
              </button>
            </div>
          </div>}

          <div className="theme-sec">
            <span className="theme-sec-label">周表细节开关</span>
            <div className="layout-toggles">
              <label className="layout-toggle-row">
                <div>
                  <strong>周表卡片显示教师姓名</strong>
                  <small>关闭时仅保留课程名与教室，视野更清爽</small>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(curLayout.showTeacher)}
                  onChange={e=>updateLayout?.({showTeacher:e.target.checked})}
                />
              </label>
              <label className="layout-toggle-row">
                <div>
                  <strong>节次栏显示上下课时间</strong>
                  <small>关闭可收窄左侧节次列，为课程腾出更宽空间</small>
                </div>
                <input
                  type="checkbox"
                  checked={curLayout.showTime!==false}
                  onChange={e=>updateLayout?.({showTime:e.target.checked})}
                />
              </label>
              <label className="layout-toggle-row">
                <div>
                  <strong>隐藏午休 / 晚休横条</strong>
                  <small>开启后上午、下午、晚课紧密相连，一屏显示更多节次</small>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(curLayout.hideBreaks)}
                  onChange={e=>updateLayout?.({hideBreaks:e.target.checked})}
                />
              </label>
            </div>
          </div>
        </>
      )}
    </div>
    <footer>
      {tab==="layout" && (
        <button type="button" className="btn-ghost" style={{marginRight:"auto"}} onClick={()=>updateLayout?.({...DEFAULT_LAYOUT})}>恢复默认排版</button>
      )}
      <button type="button" className="btn-primary" onClick={close}>完成</button>
    </footer>
  </Dialog>;
}
