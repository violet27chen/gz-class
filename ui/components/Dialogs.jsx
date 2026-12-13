import React, { useEffect, useRef, useState } from "react";
import { copyText, days, formatBytes, fullDays } from "../utils/platform.mjs";
import { Dialog, Icon, Spinner } from "./Primitives.jsx";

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
      <div className="legal-badge"><Icon name="shield" size={14}/>更新日期：2026 年 12 月 7 日 · 本地加密保护 · 无广告零追踪</div>
      <div className="legal-section">
        <h3>一、服务性质</h3>
        <p>「广职课表」系独立开发的开源校园课表与学习辅助工具，非学校、教务管理平台或超星学习通的官方产品，与上述机构及运营方不存在隶属、授权或代理关系。</p>
      </div>
      <div className="legal-section">
        <h3>二、账号凭据与本地数据存储</h3>
        <ul>
          <li><strong>凭据本地加密保存</strong>：您输入的教务系统与学习通账号、密码及登录会话仅通过本机系统安全机制加密存储（桌面端系统加密 / 移动端安全存储），不明文保存，亦不向开发者或任何第三方传输、披露。</li>
          <li><strong>离线缓存与自主清除</strong>：课表快照、学习通课程/目录/文件预览缓存、自定义课程与备注均保存在您的设备本地。您可随时在应用内退出登录、解绑学习通，或一键彻底清除本机全部账号凭据与本地缓存。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>三、课表共享与云端头像同步</h3>
        <ul>
          <li><strong>课表共享（默认关闭）</strong>：仅经您主动开启后，方将脱敏后的课程安排发布为共享链接供同学免登录同步；共享数据不含学号、密码及身份凭据，且默认隐藏个人姓名。您可随时停止共享并删除云端内容，因自行对外传播链接产生的风险由发起方自行承担。</li>
          <li><strong>云端头像同步</strong>：若您主动上传个人头像，应用仅上传压缩后的头像图片以实现多端同步展示，您可随时在账号弹窗中清除。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>四、AI 课表助手、学习通与文档处理</h3>
        <ul>
          <li><strong>官方托管模式</strong>：仅在您主动向 AI 助手提问时，将当前对话内容、必要课表上下文以及 AI 按需调用的学习通任务/资料摘要发送至服务端大模型接口用于生成回复，绝不传输您的登录密码。</li>
          <li><strong>自定义直连模式</strong>：请求由您的设备直接发往您自行填写的第三方大模型 API，相关数据处理遵循对应服务商的隐私政策。</li>
          <li><strong>本地文档读写</strong>：您上传或从学习通拉取的 Word（.docx）、PDF、PPT 等文档均在设备本地解析与编辑，生成的文档直接保存至本机。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>五、校园导航、后台提醒与版本更新</h3>
        <ul>
          <li><strong>位置权限</strong>：校园地图导航仅在您主动开启定位时读取位置，且仅用于本机实时路线规划与语音提示，不上传、不记录行踪轨迹。</li>
          <li><strong>通知使用权（Android 选配）</strong>：仅在您手动开启系统「设备和应用通知」授权及应用内开关后，才会在本机私有目录中归档 QQ / TIM / 微信 / 企业微信班级群通知（默认屏蔽验证码、支付与红包，支持按群名关键词白名单过滤），绝不接触账号密码，您可随时关闭或一键清空。</li>
          <li><strong>通知与更新</strong>：课前提醒与桌面端托盘后台运行完全由您在设置中自主控制；应用仅向公开代码仓库检查版本更新，不收集设备识别码或行为画像。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>六、免责声明与使用规范</h3>
        <ul>
          <li><strong>以官方发布为准</strong>：全部课程安排、临时调停课、教室变更、考务信息及学习通作业要求与截止时间，均以学校教务部门及学习通官方页面为准。</li>
          <li><strong>AI 内容仅供参考</strong>：AI 助手生成的答复、摘要与 Word 文档仅供参考，请务必自行核对后再使用或提交。因网络异常、第三方平台接口变动、缓存延迟、共享未更新或 AI 偏差导致的漏课、误交等损失，本应用及开发者不承担法律责任。</li>
          <li><strong>合法合规使用</strong>：本应用按「现状」提供服务，请勿在公共设备长期留存登录态，亦不得用于干扰校园网络或第三方平台正常运行。</li>
        </ul>
      </div>
      <div className="legal-section">
        <h3>七、开源协议（GNU GPL-3.0）</h3>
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

const CAMPUS_HELP_URL = "http://172.20.1.12/jwglxt/";

export function LoginDialog({model,api,close,openLegal,onRequestLogout,onRequestClear,avatarUrl,onPickAvatar,onClearAvatar,required=false}) {
  const [username,setUsername]=useState("");
  const [password,setPassword]=useState("");
  const [captcha,setCaptcha]=useState("");
  const [showPwd,setShowPwd]=useState(false);
  const [localError,setLocalError]=useState("");
  const [copyStatus,setCopyStatus]=useState("");
  const startNonce=useRef(model.auth?.nonce||0);
  const auth=model.auth||{};
  const student=model.student||model.snapshot?.Student||null;
  const net=model.intranet||{state:"checking",message:"正在检测校园内网…"};
  const cred=model.credState||{state:"none",message:"尚未登录"};

  useEffect(()=>{ if(!required && (auth.nonce||0)!==startNonce.current) close?.(); },[auth.nonce,required,close]);
  useEffect(()=>{ if(auth.captcha) setCaptcha(""); },[auth.captcha]);

  function handleClose() {
    if(required || auth.busy) return;
    api.cancelLogin?.();
    close?.();
  }
  function openCampusHelp(e) {
    if(typeof api.openCampusHelp==="function") {
      e.preventDefault();
      api.openCampusHelp();
    }
  }
  async function copyCampusHelp() {
    setCopyStatus(await copyText(CAMPUS_HELP_URL,api)?"内网地址已复制":"请长按或手动复制内网地址");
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

  const form=<form onSubmit={submit} aria-label="教务账号登录" className={required?"campus-login-form":undefined}>
      {required&&<div className="campus-login-heading"><h1 id="campus-login-title">登录教务系统</h1><p>使用广西职业技术大学教务账号登录后查看课表。</p></div>}
      {!required&&<div className="profile-card">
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
      </div>}

      <div className="diag-box">
        <div className={"diag-row "+net.state}>
          <span className="diag-left"><Icon name={net.state==="offline"?"wifiOff":"wifi"} size={14}/><span>{net.message||"检测内网…"}</span></span>
          <button type="button" className="diag-btn" disabled={net.state==="checking" || auth.busy} onClick={()=>api.checkIntranet?.()}>检测</button>
        </div>
        {(!required || cred.state==="invalid" || cred.state==="captcha")&&<div className={"diag-row cred-"+cred.state}>
          <span className="diag-left"><Icon name={cred.state==="invalid"||cred.state==="captcha"?"alert":"shield"} size={14}/><span>{cred.message||"未登录"}</span></span>
        </div>}
      </div>
      {model.notify?.platform==="fnos"&&model.network&&<label>NAS 校园网接口
        <select className="pref-select" value={model.network.selected||""} disabled={auth.busy} onChange={e=>api.setNetworkInterface?.({address:e.target.value})}>
          <option value="">自动选择网络接口</option>
          {(model.network.interfaces||[]).map(i=><option key={i.address} value={i.address}>{i.name} · {i.address}</option>)}
        </select>
        <small>当前出口：{model.network.active||"系统默认路由"}。登录需要 NAS 能访问校园网。</small>
      </label>}

      <label>学号 / 教工号
        <input id="login-user" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="学生填学号，教职工填教工号" value={username} disabled={auth.busy} autoFocus={!required} onChange={e=>setUsername(e.target.value)}/>
      </label>
      <label>教务密码
        <div className="pwd-wrap">
          <input id="login-pass" type={showPwd?"text":"password"} autoComplete="current-password" placeholder="与学校教务系统的密码相同" value={password} disabled={auth.busy} onChange={e=>setPassword(e.target.value)}/>
          <button type="button" className="pwd-toggle" onClick={()=>setShowPwd(v=>!v)} aria-label={showPwd?"隐藏密码":"显示密码"} aria-pressed={showPwd} disabled={auth.busy}>{showPwd?"隐藏":"显示"}</button>
        </div>
      </label>
      {auth.captcha&&<label>验证码
        <div className="captcha-row">
          <input id="login-captcha" type="text" autoComplete="off" value={captcha} disabled={auth.busy} onChange={e=>setCaptcha(e.target.value)}/>
          <button type="button" className="captcha-btn" title="点击刷新验证码" disabled={auth.busy} onClick={()=>api.refreshCaptcha()}>
            <img src={auth.captcha} alt="验证码"/>
          </button>
        </div>
      </label>}
      {err&&<p role="alert">{err}</p>}
      <footer className="login-footer">
        {!required&&model.snapshot?.Lessons?.length>0&&<button type="button" id="dialog-clear-btn" className="btn-ghost" disabled={auth.busy} onClick={onRequestClear}><Icon name="trash" size={14}/>清空课表</button>}
        {!required&&model.hasCredentials&&<button type="button" id="logout-btn" className="btn-danger" disabled={auth.busy} onClick={onRequestLogout}><Icon name="logout" size={14}/>退出登录</button>}
        <button id="login-submit" className="btn-primary" disabled={auth.busy}>{auth.busy?<><Spinner size={14}/>登录中…</>:required?"登录并进入课表":"登录并同步"}</button>
      </footer>
      <aside className="campus-login-help" aria-label="教务账号帮助">
        <strong>忘记账号或密码？</strong>
        <p>连接校园网，打开学校教务系统查看账号帮助；仍无法登录时，联系学校教务部门。</p>
        <div className="campus-login-help-actions">
          <a href={CAMPUS_HELP_URL} target="_blank" rel="noopener noreferrer" onClick={openCampusHelp}>{CAMPUS_HELP_URL}</a>
          <button type="button" className="diag-btn" onClick={copyCampusHelp} aria-label="复制教务内网地址"><Icon name="copy" size={13}/>复制</button>
        </div>
        {copyStatus&&<span className="campus-copy-status" role="status">{copyStatus}</span>}
      </aside>
      {openLegal&&<div className="alt-action campus-login-legal"><button type="button" className="link-btn" onClick={openLegal}>隐私与免责</button></div>}
    </form>;

  if(!required) return <Dialog title={model.hasCredentials?"账号与教务连接":"登录教务系统"} close={handleClose} className="login-dialog">{form}</Dialog>;
  return <main className="campus-login-screen" aria-labelledby="campus-login-title">
    <div className="campus-login-shell">
      <section className="campus-login-brand">
        <div className="campus-login-brandline"><span className="campus-login-mark"><Icon name="calendar" size={22}/></span><strong>广职课表</strong></div>
        <div className="campus-login-brand-copy">
          <p className="campus-login-kicker">广西职业技术大学</p>
          <h2>上课安排，<br/>一眼就懂。</h2>
        </div>
        <div className="campus-login-sketch" aria-hidden="true">
          <div className="campus-login-sketch-top"><span>本周课表</span><Icon name="calendar" size={15}/></div>
          <div className="campus-login-sketch-grid">
            {["一","二","三","四","五"].map(day=><span key={day}>{day}</span>)}
            {[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(n=><i key={n} className={n===7?"major":[1,3,4,6,9,11,13,15].includes(n)?"filled":undefined}/>)}
          </div>
        </div>
      </section>
      <section className="campus-login-content">{form}</section>
    </div>
  </main>;
}

export function ShareDialog({model,api,appearance,initialTab="publish",close,openLegal,onNotify}) {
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
              <button type="button" className="btn-ghost" disabled={isBusy} onClick={()=>startAction("update",()=>api.startShare({hideName,appearance}))}>
                {(isBusy && pending!=="stop")?<><Spinner size={13}/>更新中…</>:"立即更新"}
              </button>
            </footer>
          </div>
        ) : (
          <footer>
            <button type="button" className="btn-primary" disabled={isBusy||!model.snapshot?.Lessons?.length} onClick={()=>startAction("start",()=>api.startShare({hideName,appearance}))}>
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
          <input id="share-url-input" type="text" value={importUrl} disabled={isBusy} onChange={e=>setImportUrl(e.target.value)}/>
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
  const notifListenerOk=Boolean(n.notifListenerOk || n.qqNotice?.permissionOk);
  return <div className="pref-group">
    {showNextAlarm && n.nextAlarm && <div className="pref-row">
      <div className="pref-copy"><strong>下次后台唤醒</strong></div>
      <span className="perm-val">{n.nextAlarm}</span>
    </div>}
    <div className="pref-row">
      <div className="pref-copy">
        <strong>通知使用权（QQ / 微信）</strong>
      </div>
      {notifListenerOk ? <span className="perm-ok">已开启</span> : <button type="button" className="diag-btn warn" onClick={()=>api.openSystemSetting?.("notifListener")}>去开启</button>}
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
      <div className="pref-copy"><strong>自启动与后台运行权限</strong></div>
      <button type="button" className="diag-btn" onClick={()=>api.openSystemSetting?.("autostart")}>去设置</button>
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
  const allCoreOk=Boolean(n.notifPermOk && n.batteryOk && n.exactAlarmOk);
  return <Dialog title="开启提醒与通知权限" close={onSkip} className="notify-dialog">
    <div className="notify-box">
      <AndroidPermissionChecklist n={n} api={api} showNextAlarm={false}/>
      <footer>
        <button type="button" className="btn-ghost" onClick={onSkip}>跳过</button>
        {allCoreOk
          ? <button type="button" className="btn-primary" onClick={onSkip}>进入课表</button>
          : <button type="button" className="btn-primary" onClick={()=>api.testNotify()}>测试系统通知</button>}
      </footer>
    </div>
  </Dialog>;
}

export function ReminderDialog({model,api,close,onExportIcs,onCheckUpdate}) {
  const n=model.notify||{enabled:true,calendarSync:false,closeToTray:true,autoStart:false,platform:"desktop"};
  const isAndroid=n.platform==="android";
  const qq=n.qqNotice||{};
  const qqPermOk=Boolean(n.notifListenerOk || qq.permissionOk);
  const qqEnabled=Boolean(qq.enabled);
  const qqCount=Number(qq.count||0);
  const qqRecent=Array.isArray(qq.recent)?qq.recent:[];
  const [calBusy,setCalBusy]=useState(false);
  const [testBusy,setTestBusy]=useState(false);
  const [qqKw,setQqKw]=useState(String(qq.keywords||""));
  const [qqSavedTip,setQqSavedTip]=useState(false);
  const [qqPreviewOpen,setQqPreviewOpen]=useState(false);
  useEffect(()=>{ setQqKw(String(qq.keywords||"")); },[qq.keywords]);
  const update=(patch)=>api.updateNotify({
    enabled:n.enabled!==false,
    closeToTray:n.closeToTray!==false,
    closeAction:n.closeAction||"ask",
    autoStart:Boolean(n.autoStart),
    ...patch
  });
  const doCal=fn=>{ setCalBusy(true); fn?.(); setTimeout(()=>setCalBusy(false),1800); };
  const doTest=()=>{ setTestBusy(true); api.testNotify(); setTimeout(()=>setTestBusy(false),1000); };
  const toggleQq=async(on)=>{
    await api.qqUpdateConfig?.({enabled:on,keywords:qqKw});
    if(on && !qqPermOk) api.openSystemSetting?.("notifListener");
  };
  const saveQqKw=async()=>{
    await api.qqUpdateConfig?.({enabled:qqEnabled,keywords:qqKw});
    setQqSavedTip(true);
    setTimeout(()=>setQqSavedTip(false),1600);
  };
  if(n.platform==="fnos") return <Dialog title="飞牛 fnOS 设置" close={close} className="notify-dialog">
    <div className="notify-box"><p>此版本在 NAS 上运行。启动、停止及升级由飞牛应用中心管理，系统课前通知与桌面小组件请在手机客户端使用。</p>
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
    </div>
  </Dialog>;
  return <Dialog title={isAndroid?"上课提醒与通知使用权":"提醒与偏好设置"} close={close} className="notify-dialog">
    <div className="notify-box">
      <div className="pref-group">
        <label className="pref-row">
          <div className="pref-copy">
            <strong>课前 30 分钟提醒</strong>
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
              <strong>常驻后台保护（通知栏课表）</strong>
              <span>通知栏静默显示课表，防止退出后被系统杀后台</span>
            </div>
            <input type="checkbox" className="ios-switch" checked={n.keepAlive!==false} onChange={e=>{
              const on=e.target.checked;
              update({keepAlive:on});
              if(on && n.notifPermOk===false) api.openSystemSetting?.("notifPerm");
            }}/>
          </label>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>每日早报与睡前预览</strong>
            </div>
            <input type="checkbox" className="ios-switch" checked={Boolean(n.dailyBriefing)} disabled={n.enabled===false} onChange={e=>update({dailyBriefing:e.target.checked})}/>
          </label>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>同步到系统日历</strong>
            </div>
            <input type="checkbox" className="ios-switch" checked={Boolean(n.calendarSync)} onChange={e=>update({calendarSync:e.target.checked})}/>
          </label>
        </> : <>
          <div className="pref-row">
            <div className="pref-copy">
              <strong>关闭窗口时</strong>
            </div>
            <select
              className="pref-select"
              aria-label="关闭窗口行为"
              value={n.closeAction || "ask"}
              onChange={e=>update({closeAction:e.target.value,closeToTray:e.target.value==="tray"})}
            >
              <option value="ask">每次询问</option>
              <option value="tray">保留后台运行</option>
              <option value="quit">直接退出软件</option>
            </select>
          </div>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>开机静默自启进托盘</strong>
            </div>
            <input type="checkbox" className="ios-switch" checked={Boolean(n.autoStart)} onChange={e=>update({autoStart:e.target.checked})}/>
          </label>
          <label className="pref-row">
            <div className="pref-copy">
              <strong>桌面悬浮透明小课表</strong>
            </div>
            <input type="checkbox" className="ios-switch" checked={Boolean(n.desktopWidget)} onChange={e=>api.toggleDesktopWidget?.(e.target.checked)}/>
          </label>
        </>}
      </div>

      {isAndroid && <>
        <div className="pref-group">
          <label className="pref-row">
            <div className="pref-copy">
              <strong>QQ / 微信群通知监听</strong>
            </div>
            <input type="checkbox" className="ios-switch" checked={qqEnabled} onChange={e=>toggleQq(e.target.checked)}/>
          </label>
          <div className="qq-kw-row">
            <input
              type="text"
              className="qq-kw-input"
              placeholder="群名或关键词，逗号隔开"
              value={qqKw}
              onChange={e=>setQqKw(e.target.value)}
            />
            <button type="button" className="diag-btn" onClick={saveQqKw}>{qqSavedTip?"已保存":"保存"}</button>
          </div>
          <div className="pref-row" style={{cursor:"default"}}>
            <div className="pref-copy">
              <strong>本地归档：{qqCount} 条</strong>
              <span>{qqPermOk ? (qqEnabled ? "监听中" : "已授权") : "未开启通知使用权"}</span>
            </div>
            <div className="qq-row-actions">
              {qqCount>0 && <button type="button" className="diag-btn" onClick={()=>setQqPreviewOpen(v=>!v)}>{qqPreviewOpen?"收起":"查看"}</button>}
              {qqCount>0 && <button type="button" className="diag-btn warn" onClick={()=>api.qqClearMessages?.()}>清空</button>}
            </div>
          </div>
          {qqPreviewOpen && qqRecent.length>0 && <div className="qq-recent-list">
            {qqRecent.slice(0,10).map((m,idx)=><div key={m.id||idx} className="qq-recent-item">
              <div className="qq-recent-head">
                <strong>[{m.app||"QQ"}] {m.title||"群通知"}</strong>
                <span>{m.time||""}</span>
              </div>
              <p>{m.text||""}</p>
            </div>)}
          </div>}
        </div>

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
          {testBusy?<><Spinner size={14}/>发送中…</>:<><Icon name="bell" size={14}/>测试系统通知</>}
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
  const curVer=u.currentVersion || "0.1.0";
  const plat=u.platform || platform;
  const isAndroid=plat==="android";
  const isFnos=plat==="fnos";
  const isWindows=plat==="windows" || plat==="desktop";
  const installState=u.installState || "idle";
  const isBusy=installState==="downloading" || installState==="restarting";
  const pct=Number.isFinite(u.installProgress) ? u.installProgress : -1;
  const needUnknownPerm=isAndroid && (u.canInstallUnknownApps===false || installState==="need_permission");
  const canAutoInstall=Boolean(!isFnos && u.downloadUrl && typeof api?.installUpdate==="function");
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

        {isFnos && (
          <div className="update-perm-tip">
            <Icon name="shield" size={15}/>
            <div className="upt-copy">
              <strong>飞牛 NAS 手动升级</strong>
              <span>下载 .fpk 安装包后，请在飞牛应用中心「手动安装」上传覆盖升级。</span>
            </div>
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
              <Icon name="download" size={14}/>{isFnos ? "下载新版 .fpk" : "立即下载"}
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
  const [starts,setStarts]=useState("");
  const [ends,setEnds]=useState("");
  const [err,setErr]=useState("");
  const isBreakPeriod=period==="中午休息" || period==="午休" || period==="下午休息";

  function submit(e) {
    e.preventDefault();
    const n=name.trim();
    if(!n) { setErr("请输入课程或考试名称"); return; }
    const w=weeks.trim() || (defaultWeek>0?`${defaultWeek}周`:"1-16周");
    const st=starts.trim() || (period==="中午休息" || period==="午休" ? "12:30" : period==="下午休息" ? "17:30" : "");
    const en=ends.trim() || (period==="中午休息" || period==="午休" ? "13:10" : period==="下午休息" ? "18:10" : "");
    onAdd({
      id:"c_"+Date.now()+"_"+Math.random().toString(36).slice(2,6),
      Name:n, Day:fullDays[dayIdx]||"星期一", Period:period.trim()||"1-2节",
      Starts:st, Ends:en,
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
      <label className="field"><span>{isExam?"考试科目":"课程 / 活动名称"}</span><input type="text" autoFocus value={name} onChange={e=>{setName(e.target.value);setErr("");}}/></label>
      <div className="custom-grid-2">
        <label className="field"><span>星期</span>
          <select value={dayIdx} onChange={e=>setDayIdx(Number(e.target.value))}>
            {days.map((d,i)=><option key={d} value={i}>{d}</option>)}
          </select>
        </label>
        <label className="field"><span>时段 / 节次</span>
          <select value={period} onChange={e=>{
            const v=e.target.value;
            setPeriod(v);
            if(v==="中午休息" && !starts) { setStarts("12:30"); setEnds("13:10"); }
            else if(v==="下午休息" && !starts) { setStarts("17:30"); setEnds("18:10"); }
          }}>
            {["1-2节","3-4节","中午休息","6-7节","8-9节","下午休息","10-11节","12-13节","1-4节","6-9节"].map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      </div>
      {isBreakPeriod && <div className="custom-grid-2">
        <label className="field"><span>开始时间</span><input type="time" value={starts} onChange={e=>setStarts(e.target.value)}/></label>
        <label className="field"><span>结束时间</span><input type="time" value={ends} onChange={e=>setEnds(e.target.value)}/></label>
      </div>}
      <div className="custom-grid-2">
        <label className="field"><span>周次</span><input type="text" value={weeks} onChange={e=>setWeeks(e.target.value)}/></label>
        <label className="field"><span>教室 / 考场</span><input type="text" value={room} onChange={e=>setRoom(e.target.value)}/></label>
      </div>
      <label className="field"><span>教师 / 监考</span><input type="text" value={teacher} onChange={e=>setTeacher(e.target.value)}/></label>
      <label className="field"><span>备注</span><input type="text" value={note} onChange={e=>setNote(e.target.value)}/></label>
      {err && <p className="err-msg">{err}</p>}
      <footer>
        <button type="button" className="btn-ghost" onClick={close}>取消</button>
        <button type="submit" className="btn-primary">{isExam?"保存考试":"添加课程"}</button>
      </footer>
    </form>
  </Dialog>;
}

export function ClosePromptDialog({onResolve,close}) {
  const [remember,setRemember]=useState(false);
  return <Dialog title="关闭窗口" close={close} className="close-prompt-dialog">
    <p className="confirm-text">选择退出软件或最小化至系统托盘保留后台运行（可继续接收课前提醒）。</p>
    <label className="close-remember-row">
      <input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>
      <span>下次不再询问</span>
    </label>
    <footer>
      <button type="button" className="btn-ghost" onClick={close}>取消</button>
      <button type="button" className="btn-danger" onClick={()=>{ close(); onResolve({action:"quit",remember}); }}>退出软件</button>
      <button type="button" className="btn-primary" onClick={()=>{ close(); onResolve({action:"tray",remember}); }}>保留后台运行</button>
    </footer>
  </Dialog>;
}

