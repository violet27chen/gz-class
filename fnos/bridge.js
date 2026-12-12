(function(){
  const listeners=new Set();let last;
  async function call(action,payload){try{const response=await fetch("/app/gzschedule/api",{method:"POST",headers:{"Content-Type":"application/json","X-Gz-Request":"1"},body:JSON.stringify({action,payload})});const r=await response.json();if(r.state){last=r.state;for(const f of listeners)f(last);}return r.result||r;}catch(e){return {ok:false,error:"NAS 服务连接失败"};}}
  const api={onState(fn){listeners.add(fn);if(last)fn(last);return()=>listeners.delete(fn);},onClosePrompt(){return()=>{};},async ready(){await call("state");await call("ready");},openUpdateUrl(u){window.open(u,"_blank","noopener");},openCampusHelp(){window.open("http://172.20.1.12/jwglxt/","_blank","noopener,noreferrer");}};
  for(const a of ["sync","online","checkIntranet","setNetworkInterface","login","refreshCaptcha","cancelLogin","logout","clearTimetable","startShare","stopShare","subscribeShare","unsubscribeShare","clearToast","cxGetState","cxLogin","cxLogout","cxSyncCourses","cxCourseDetail","cxCourseMaterials","cxTaskDetail","cxReadFile","cxDownloadFile"])api[a]=p=>call(a,p);
  for(const a of ["resolveClose","updateNotify","testNotify","checkUpdate","installUpdate","ignoreUpdate","toggleDesktopWidget","setAppIcon"])api[a]=()=>{};
  window.gzSchedule=api;
})();
