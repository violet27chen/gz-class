"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { SchoolClient, SignInRequired } = require("./schoolClient.cjs");
const { recordSchoolChanges } = require("./notifier.cjs");
const { fetchShared, createShareKey, createShareToken, buildSharedPayload, publishShared, deleteShared } = require("./shareClient.cjs");
const { createChaoxingClient } = require("./chaoxingClient.cjs");
const { shouldRunAutoCheck, evaluateUpdateState, fetchLatestUpdate } = require("./updater.cjs");
function readAppVersion(){
  try{const v=JSON.parse(fs.readFileSync(path.join(__dirname,"version.json"),"utf8"))?.version;if(v)return String(v).trim();}catch{}
  try{const m=String(fs.readFileSync(path.join(__dirname,"..","manifest"),"utf8")||"").match(/^version=(.+)$/m);if(m&&m[1])return m[1].trim();}catch{}
  try{const v=JSON.parse(fs.readFileSync(path.join(__dirname,"..","package.json"),"utf8"))?.version;if(v)return String(v).trim();}catch{}
  return "0.1.1";
}
const appVersion = readAppVersion();
const prefix = "/app/gzschedule";
const socket = process.env.SOCKET_PATH;
if (!socket) throw new Error("SOCKET_PATH required");
const dataDir = process.env.GZ_DATA_DIR;
if(!dataDir)throw Error("GZ_DATA_DIR required");
fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
const users = new Map();
function interfaces(){return Object.entries(os.networkInterfaces()).flatMap(([name,arr])=>(arr||[]).filter(i=>!i.internal&&(i.family==="IPv4"||i.family===4)).map(i=>({name,address:i.address})));}
function makeClient(address=""){return new SchoolClient(null,{localAddress:address});}
function networkState(s){return {selected:s.interface||"",active:s.activeInterface||"",interfaces:interfaces(),target:"172.20.1.12"};}
async function probe(s, generation = s.authGeneration){
 const m=s.state, entries=interfaces();
 const addr=s.interface||"";
 if(addr&&!entries.some(i=>i.address===addr)){m.intranet={state:"offline",message:"所选网络接口已不可用，请重新选择"};m.network=networkState(s);return;}
 const candidates=addr?[addr]:[s.activeInterface||"", "",...entries.map(i=>i.address)];
 const unique=[...new Set(candidates)];
 const attempts=await Promise.all(unique.map(async address=>{const client=address===(s.activeInterface||"")?s.client:makeClient(address);return {address,client,result:await client.probeIntranet(3500)};}));
  if (generation !== s.authGeneration) return;
 const hit=attempts.find(x=>x.result.ok);let result=attempts[0]?.result;
 if(hit){const {address,client,result}=hit;if(client!==s.client){const old=s.client;if(old.hasCredentials)client.saveCredentials(old.savedCredentials.username,old.savedCredentials.password);s.client=client;}s.activeInterface=address;m.intranet={state:"ok",...result,message:result.message+" · "+(address||"系统默认路由")};m.network=networkState(s);return;}
 m.intranet={state:"offline",latencyMs:result?.latencyMs||0,message:"NAS 无法访问教务系统 172.20.1.12，请检查校园网接口、VPN 或静态路由"};m.network=networkState(s);
}
// NAS requests must not become a proxy to arbitrary LAN hosts.
async function cxFetch(input,opts={}) {
 let url=new URL(input);let config={...opts,redirect:"manual"};
 for(let i=0;i<5;i++){
  if(url.protocol!=="https:"||!/(^|\.)chaoxing\.com$|(^|\.)chaoxing\.cn$|(^|\.)xuexitong\.com$|(^|\.)chaoxing\.net$/i.test(url.hostname)||url.username||url.password||url.port)throw Error("学习通地址不受信任");
  const r=await fetch(url,config);if(![301,302,303,307,308].includes(r.status)||!r.headers.get("location"))return r;
  url=new URL(r.headers.get("location"),url);await r.body?.cancel();if(r.status===303||([301,302].includes(r.status)&&config.method==="POST"))config={...config,method:"GET",body:undefined};
 }
 throw Error("学习通重定向过多");
}
const html = fs.readFileSync(path.join(__dirname,"bundle.html"),"utf8").replace("connect-src data:", "connect-src 'self' data:").replace("<head>","<head>").replace('<div id="root"></div>', '<div id="root"></div><script>'+fs.readFileSync(path.join(__dirname,"bridge.js"),"utf8")+'</script>');
function session(uid) {
  if (!users.has(uid)) {
    let cached={};try{cached=JSON.parse(fs.readFileSync(path.join(dataDir,uid+".json"),"utf8"));}catch{}
    const selected=typeof cached.networkInterface==="string"?cached.networkInterface:"";
    const client = makeClient(selected);
    users.set(uid,{uid,client,cx:null,authGeneration:0,loginRejected:false,schoolAccount:typeof cached.schoolAccount==="string" ? cached.schoolAccount : "",schoolBaseline:cached.share?.mode !== "shared" && !cached.snapshot?.Student?.IsShared ? cached.snapshot || null : null,key:cached.key,token:cached.token,updateConfig:{lastAutoCheckAt:Number(cached.update?.lastAutoCheckAt||0),ignoredVersion:String(cached.update?.ignoredVersion||""),cachedRemote:cached.update?.cachedRemote&&typeof cached.update.cachedRemote==="object"?cached.update.cachedRemote:null},updateChecking:false,updatePromise:null,updateDialogNonce:0,updateLastResult:null,state:{snapshot:null,supportsSchoolChanges:true,loading:false,login:true,status:cached.snapshot?"已读取离线课表，请重新登录或同步":"请登录教务或订阅共享课表",account:"",hasCredentials:false,schoolAuthenticated:false,intranet:{state:"checking",message:"尚未检测"},credState:{state:"none",message:"尚未登录"},auth:{busy:false,error:"",captcha:"",nonce:0},share:{mode:"account",publishEnabled:false,subscribeUrl:"",busy:false,error:"",...cached.share},notify:{enabled:false,platform:"fnos"},toast:null}});
  }
  const s=users.get(uid);if(s.interface===undefined){let cached={};try{cached=JSON.parse(fs.readFileSync(path.join(dataDir,uid+".json"),"utf8"));}catch{}s.interface=typeof cached.networkInterface==="string"?cached.networkInterface:"";s.activeInterface=s.interface;}s.state.network=networkState(s);return s;
}
function saveSession(uid, s){
  const file=path.join(dataDir,uid+".json");
  fs.writeFileSync(file+".tmp",JSON.stringify({snapshot:s.state.share.mode==="shared" ? s.state.snapshot : s.schoolBaseline,share:s.state.share,key:s.key,token:s.token,networkInterface:s.interface,schoolAccount:s.schoolAccount,update:s.updateConfig}),{mode:0o600});
  fs.renameSync(file+".tmp",file);
}
function buildUpdateState(s){
  const ev=evaluateUpdateState(appVersion,s.updateConfig?.cachedRemote||null,s.updateConfig?.ignoredVersion||"");
  const pkgAsset=ev.fnos||null;
  return {
    ...ev,
    platform:"fnos",
    installMode:"fnos",
    checking:Boolean(s.updateChecking),
    dialogNonce:Number(s.updateDialogNonce||0),
    lastResult:s.updateLastResult||null,
    downloadUrl:(pkgAsset&&(pkgAsset.url||pkgAsset.directUrl))||ev.htmlUrl||"",
    directDownloadUrl:(pkgAsset&&pkgAsset.directUrl)||"",
    assetSize:pkgAsset?Number(pkgAsset.size||0):0,
    installState:"idle",
    installProgress:0,
    downloadedBytes:0,
    totalBytes:0,
    installMessage:""
  };
}
function publicState(s){
  const m=s.state, update=buildUpdateState(s);
  return m.schoolAuthenticated ? {...m,update} : {...m,update,snapshot:null,student:null};
}
async function runUpdateCheck(uid, s, manual = false){
  if(!manual && !shouldRunAutoCheck(s.updateConfig.lastAutoCheckAt)) return;
  if(s.updatePromise){
    if(manual) s.updateLastResult=null;
    await s.updatePromise;
    if(manual && s.updateLastResult==null){
      s.updateDialogNonce++;
      const ev=buildUpdateState(s);
      s.updateLastResult={status:ev.hasUpdate?"available":"up_to_date",message:"",nonce:s.updateDialogNonce};
    }
    return;
  }
  s.updateChecking=true;
  if(manual) s.updateLastResult=null;
  s.updatePromise=(async()=>{
    try{
      const remote=await fetchLatestUpdate({timeoutMs:12000});
      s.updateConfig.cachedRemote=remote;
      s.updateConfig.lastAutoCheckAt=Date.now();
      try{saveSession(uid,s);}catch{}
      if(manual){
        s.updateDialogNonce++;
        const ev=buildUpdateState(s);
        s.updateLastResult={status:ev.hasUpdate?"available":"up_to_date",message:"",nonce:s.updateDialogNonce};
      }
    }catch(err){
      if(manual){
        s.updateDialogNonce++;
        s.updateLastResult={status:"error",message:err?.message||"无法连接更新服务",nonce:s.updateDialogNonce};
      }
    }finally{
      s.updateChecking=false;
      s.updatePromise=null;
    }
  })();
  await s.updatePromise;
}
const reply=(res,n,obj)=>{res.writeHead(n,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(obj));};
async function read(req){let data="";for await(const b of req){data+=b;if(data.length>65536)throw Error("请求过大");}return JSON.parse(data||"{}");}
async function sync(s, generation = s.authGeneration) {
  const m = s.state, c = s.client;
  if (generation !== s.authGeneration) return;
  let snapshot;
  if (m.share.mode === "shared") {
    m.schoolAuthenticated = false;
    const r = await fetchShared(m.share.subscribeUrl);
    if (generation !== s.authGeneration) return;
    snapshot = r.snapshot;
    m.share.sharedBy = r.sharedBy;
  } else {
    if (s.loginRejected) throw new SignInRequired("请先登录教务账号。");
    try { snapshot = await c.fetchTimetable(); }
    catch (e) {
      if (generation !== s.authGeneration) return;
      if (!(e instanceof SignInRequired)) throw e;
      m.schoolAuthenticated = false;
      m.login = true;
      m.credState = {state:"invalid",message:"教务登录状态已失效，请重新登录"};
      if (!c.hasCredentials) throw e;
      const r = await c.relogin();
      if (generation !== s.authGeneration) return;
      if (r.status !== "ok") throw e;
      snapshot = await c.fetchTimetable();
    }
    if (generation !== s.authGeneration) return;
    m.schoolAuthenticated = Boolean(c.hasCredentials);
    if (m.schoolAuthenticated) {
      const previous = s.schoolBaseline;
      snapshot.SchoolChanges = recordSchoolChanges(previous, snapshot);
      if (snapshot.Lessons?.length && snapshot.Student?.Id && !snapshot.Student.IsShared) s.schoolBaseline = snapshot;
      m.credState = {state:"verified",message:"账号已验证"};
    }
  }
  m.snapshot = snapshot;
  m.student = snapshot?.Student;
  m.login = m.share.mode !== "shared" && !m.schoolAuthenticated;
  m.updated = new Date().toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"});
  m.status = "课表已同步";
}
async function act(s,a,p,generation=s.authGeneration){const m=s.state,c=s.client;
  switch(a){
    case "ready":case "checkIntranet":{await probe(s,generation);if(a==="ready"&&generation===s.authGeneration){runUpdateCheck(s.uid,s,false).catch(()=>{});if(m.share.mode==="shared"||s.client.hasCredentials&&m.intranet.state==="ok")await sync(s,generation);}break;}
    case "setNetworkInterface":{const address=String(p.address||"");if(address&&!interfaces().some(i=>i.address===address))throw Error("该网络接口不存在");s.interface=address;const next=makeClient(address);if(c.hasCredentials)next.saveCredentials(c.savedCredentials.username,c.savedCredentials.password);s.client=next;s.activeInterface=address;m.network=networkState(s);await probe(s,generation);break;}
    case "sync":case "online":await sync(s,generation);break;
    case "login": {
      const username = String(p.username||"").trim();
      const previous = m.account;
      m.schoolAuthenticated = false;
      m.auth = {...m.auth,busy:true,error:""};
      try {
        const r = await c.login(username,String(p.password||""),String(p.captcha||""),true);
        if (generation !== s.authGeneration) return {ok:false,error:"登录已取消"};
        if (r.status !== "ok") {
          s.loginRejected = true;
          m.login = true;
          m.auth.error = r.message || "登录失败";
          m.auth.captcha = r.captchaImage || "";
          m.credState = {state:r.status==="needCaptcha"?"captcha":"invalid",message:m.auth.error};
          return {ok:false,error:m.auth.error};
        }
        if (m.share.mode === "shared" || previous !== username) { m.snapshot = null; m.student = null; }
        if (s.schoolAccount && s.schoolAccount !== username) s.schoolBaseline = null;
        s.schoolAccount = username;
        c.saveCredentials(username,p.password);
        s.loginRejected = false;
        m.account = c.savedUsername;
        m.hasCredentials = true;
        m.login = false;
        m.credState = {state:"verified",message:"账号已验证"};
        m.auth = {busy:false,error:"",captcha:"",nonce:m.auth.nonce+1};
        m.share.mode = "account";
        m.schoolAuthenticated = true;
        await sync(s,generation);
      } finally { if (generation === s.authGeneration) m.auth.busy = false; }
      break;
    }
    case "refreshCaptcha":m.auth.captcha=await c.refreshCaptcha();break;
    case "cancelLogin":c.clearPendingLogin();m.auth.error="";m.auth.captcha="";break;
    case "logout":s.schoolBaseline=null;s.schoolAccount="";c.clearAuth();s.loginRejected=false;s.client=makeClient(s.activeInterface||s.interface||"");s.cx=null;m.account="";m.hasCredentials=false;m.schoolAuthenticated=false;m.login=true;m.auth={busy:false,error:"",captcha:"",nonce:m.auth.nonce+1};m.credState={state:"none",message:"尚未登录"};m.snapshot=null;m.student=null;m.chaoxing=null;break;
    case "clearTimetable":s.schoolBaseline=null;m.snapshot=null;m.student=null;break;
    case "subscribeShare":{const u=String(p.url||p.subscribeUrl||"").trim();const code=u.match(/^(?:https:\/\/class\.violet27chen\.com\/)?([a-zA-Z0-9_-]{4,32})$/)?.[1];if(!code)throw Error("请输入官方共享短链接");m.share.subscribeUrl="https://class.violet27chen.com/"+code;m.share.mode="shared";m.schoolAuthenticated=false;await sync(s,generation);break;}
    case "unsubscribeShare":m.share.mode="account";m.share.subscribeUrl="";m.schoolAuthenticated=false;m.login=true;m.snapshot=null;m.student=null;break;
    case "startShare":{if(!m.schoolAuthenticated || !m.snapshot)throw Error("请先登录教务并同步个人课表");s.key ||= createShareKey();s.token ||= createShareToken();const r=await publishShared(s.key,buildSharedPayload(m.snapshot,p),{token:s.token});m.share.publishEnabled=true;m.share.publishUrl=r.url;m.share.hideName=p.hideName!==false;m.share.appearance=p.appearance||m.share.appearance||null;break;}
    case "stopShare":if(s.key)await deleteShared(s.key,{token:s.token});m.share.publishEnabled=false;m.share.publishUrl="";break;
    case "clearToast":m.toast=null;break;
    case "cxGetState":return {ok:true,state:m.chaoxing||{loggedIn:false,courses:[]}};
    case "cxLogin":{const cx=createChaoxingClient({fetchImpl:cxFetch});const r=await cx.login(p);s.cx=cx;m.chaoxing={loggedIn:true,phone:p.phone,uid:r.uid,courses:await cx.getCourses(),updatedAt:Date.now()};return {ok:true,state:m.chaoxing};}
    case "cxLogout":s.cx=null;m.chaoxing={loggedIn:false,courses:[]};return {ok:true,state:m.chaoxing};
    case "cxSyncCourses":if(!s.cx)throw Error("请先登录学习通");m.chaoxing.courses=await s.cx.getCourses();return {ok:true,state:m.chaoxing};
    default: {const methods={cxCourseDetail:"getCourseDetail",cxCourseMaterials:"getCourseMaterials",cxTaskDetail:"getTaskDetail",cxReadFile:"readFileText",cxDownloadFile:"downloadFileBase64"};if(Object.hasOwn(methods,a)&&s.cx)return s.cx[methods[a]](p);throw Error("fnOS 暂不支持此操作");}
  }
  return {ok:true};
}
http.createServer(async(req,res)=>{
 const uid=String(req.headers["x-trim-userid"]||"");if(!/^\d+$/.test(uid))return reply(res,401,{ok:false,error:"请通过飞牛桌面登录"});
 const url=new URL(req.url,"http://localhost");const s=session(uid);
 if(req.method==="GET"&&(url.pathname===prefix||url.pathname===prefix+"/"||url.pathname==="/")){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});const ns=JSON.stringify("gz_fnos_"+uid+":");return res.end(html.replace("<head>",`<head><script>(function(){const prefix=${ns};for(const name of ['getItem','setItem','removeItem']){const orig=Storage.prototype[name];Storage.prototype[name]=function(key,...args){return orig.call(this,this===localStorage?prefix+key:key,...args);};}})();</script>`));}
 if(req.method!=="POST"||![prefix+"/api","/api"].includes(url.pathname)||req.headers["x-gz-request"]!=="1"||!String(req.headers["content-type"]).startsWith("application/json"))return reply(res,404,{ok:false});
  try {
    const {action,payload} = await read(req);
    if (action === "state") return reply(res,200,{ok:true,state:publicState(s)});
    if (action === "checkUpdate") { await runUpdateCheck(uid, s, true); return reply(res,200,{ok:true,state:publicState(s)}); }
    if (action === "ignoreUpdate") {
      const v=String(payload?.version??payload??"").trim().replace(/^[vV]/,"");
      if(v){s.updateConfig.ignoredVersion=v;saveSession(uid,s);s.state.toast={id:Date.now(),kind:"info",message:"已忽略 v"+v+" 版本提醒，下次发布更高版本时再通知你。"};}
      return reply(res,200,{ok:true,state:publicState(s)});
    }
    const logout = action === "logout";
    const cancel = action === "cancelLogin" && s.state.auth.busy;
    if (s.busy && !logout && !cancel) return reply(res,409,{ok:false,error:"正在处理请求",state:publicState(s)});
    if (logout || cancel) s.authGeneration++;
    const generation = s.authGeneration;
    const operation = {};
    s.busy = operation;
    try {
      if (cancel) {
        const previous = s.client;
        s.client = makeClient(s.activeInterface||s.interface||"");
        if (previous.hasCredentials) s.client.saveCredentials(previous.savedCredentials.username,previous.savedCredentials.password);
        s.state.schoolAuthenticated = false;
        s.loginRejected = true;
        s.state.auth.busy = false;
      }
      const result = await act(s,action,payload||{},generation);
      if (generation !== s.authGeneration) return reply(res,409,{ok:false,error:"登录状态已更新",state:publicState(s)});
      saveSession(uid, s);
      return reply(res,200,{...result,state:publicState(s),result});
    } catch (error) {
      if (generation !== s.authGeneration) return reply(res,409,{ok:false,error:"登录状态已更新",state:publicState(s)});
      if (action === "login") s.state.auth.error = String(error?.message || "登录失败");
      throw error;
    } finally { if (s.busy === operation) s.busy = false; }
  }
 catch(e){s.state.status=String(e.message||"操作失败");s.state.toast={id:Date.now(),kind:"error",message:s.state.status};return reply(res,200,{ok:false,error:s.state.status,state:publicState(s)});}
}).listen(socket,()=>fs.chmodSync(socket,0o660));
