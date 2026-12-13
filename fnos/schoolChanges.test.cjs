"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { Readable } = require("node:stream");

const source = fs.readFileSync(require.resolve("./server.cjs"), "utf8");
const timetable = (id, room, term="2026-2027 · 1") => ({
  Student:{Id:id}, Term:term, Saved:"2026-12-12T16:00:00.000Z",
  Lessons:[{ Name:"数据结构", Day:"周一", Period:"1-2", Weeks:"1-18", Room:room }]
});
function start(disk, loadTimetable, opts = {}) {
  let handler;
  const realUpdater = require("../electron/updater.cjs");
  const http = { createServer(cb) { handler=cb; return { listen(){} }; } };
  const fakeFs = {
    mkdirSync(){}, readFileSync(file){
      if (/bundle\.html|bridge\.js/.test(file)) return "";
      if (/version\.json$/.test(file)) return JSON.stringify({ version: opts.appVersion || "0.0.9" });
      if (/manifest$/.test(file)) return `version=${opts.appVersion || "0.0.9"}\n`;
      return disk.get(file) || "{}";
    },
    writeFileSync(file,data){disk.set(file,data);}, renameSync(a,b){disk.set(b,disk.get(a));disk.delete(a);}
  };
  class SchoolClient {
    clearAuth() { this.savedUsername=""; this.hasCredentials=false; }
    async login(id,pw) { return { status:pw==="bad"?"error":"ok" }; }
    saveCredentials(id) { this.savedUsername=id; this.hasCredentials=true; }
    async fetchTimetable() { return structuredClone(await loadTimetable(this.savedUsername)); }
    async probeIntranet() { return { ok: true, latencyMs: 1, message: "ok" }; }
  }
  const updater = {
    ...realUpdater,
    fetchLatestUpdate: opts.fetchLatestUpdate || realUpdater.fetchLatestUpdate
  };
  const requires = new Map([
    ["node:http",http],["node:fs",fakeFs],["node:os",{networkInterfaces:()=>({})}],
    ["./schoolClient.cjs",{SchoolClient,SignInRequired:class extends Error{}}],
    ["./notifier.cjs",require("../electron/notifier.cjs")],["./updater.cjs",updater],["./shareClient.cjs",{}],["./chaoxingClient.cjs",{}]
  ]);
  vm.runInNewContext(source,{require:x=>requires.has(x)?requires.get(x):require(x),process:{env:{SOCKET_PATH:"test",GZ_DATA_DIR:"private"}},__dirname,URL});
  return async (action,payload,uid="1") => {
    const req=Readable.from([JSON.stringify({action,payload})]);
    Object.assign(req,{url:"/api",method:"POST",headers:{"x-trim-userid":uid,"x-gz-request":"1","content-type":"application/json"}});
    let result;
    await handler(req,{writeHead(){},end(body){result=JSON.parse(body);}});
    return result;
  };
}
test("NAS records only verified same-account/term changes, survives restart, and gates public state", async () => {
  const disk=new Map(); let room="A101", term, error;
  const load = id => { if(error) throw Error("offline"); return timetable(id,room,term); };
  let call=start(disk,load);
  assert.equal((await call("state")).state.supportsSchoolChanges,true);
  let r=await call("login",{username:"001",password:"ok"});
  assert.equal(r.state.snapshot.SchoolChanges.compared,false);
  room="B208";
  r=await call("sync");
  assert.equal(r.state.snapshot.SchoolChanges.compared,true);
  assert.match(r.state.snapshot.SchoolChanges.entries[0].line,/A101 → B208/);
  const {answerSchoolChangeQuestion}=await import("../ui/utils/schoolChanges.mjs");
  const ask = snapshot => answerSchoolChangeQuestion("本周有调课吗？",{schoolChanges:snapshot.SchoolChanges,currentWeek:8});
  assert.match(ask(r.state.snapshot), /A101 → B208/);
  error=true;
  assert.equal((await call("sync")).state.snapshot.SchoolChanges.entries.length,1);
  error=false;
  assert.equal((await call("state",{}, "2")).state.snapshot,null);
  call=start(disk,load);
  assert.equal((await call("state")).state.snapshot,null);
  r=await call("login",{username:"001",password:"bad"});
  assert.equal(r.state.snapshot,null);
  r=await call("login",{username:"001",password:"ok"});
  assert.match(ask(r.state.snapshot),/A101 → B208/);
  r=await call("login",{username:"002",password:"ok"});
  assert.equal(r.state.snapshot.SchoolChanges.compared,false);
  assert.equal(r.state.snapshot.SchoolChanges.entries.length,0);
  term="2026-2027 · 2";
  r=await call("sync");
  assert.equal(r.state.snapshot.SchoolChanges.compared,false);
  assert.equal((await call("logout")).state.snapshot,null);
  call=start(disk,load);
  assert.equal((await call("login",{username:"002",password:"ok"})).state.snapshot.SchoolChanges.compared,false);
});

test("fnOS update check resolves .fpk releases, persists ignore state, and avoids busy 409", async () => {
  const disk = new Map();
  let mode = "new";
  let releaseSlowSync;
  const fetchLatestUpdate = async () => {
    if (mode === "error") throw new Error("更新源暂时不可达");
    if (mode === "same") {
      return {
        ok: true,
        version: "0.0.9",
        tag: "v0.0.9",
        notes: "当前版本说明",
        htmlUrl: "https://github.com/violet27chen/gz-class/releases/tag/v0.0.9",
        fnos: { name: "guangzhi-schedule-v0.0.9-fnos-all.fpk", size: 123456, url: "https://class.violet27chen.com/api/download/fnos?v=0.0.9", directUrl: "https://github.com/violet27chen/gz-class/releases/download/v0.0.9/guangzhi-schedule-v0.0.9-fnos-all.fpk" }
      };
    }
    return {
      ok: true,
      version: "0.0.10",
      tag: "v0.0.10",
      notes: "新增 fnOS 更新提醒",
      htmlUrl: "https://github.com/violet27chen/gz-class/releases/tag/v0.0.10",
      fnos: { name: "guangzhi-schedule-v0.0.10-fnos-all.fpk", size: 42000000, url: "https://cnb.cool/comfyui27/gz-class/-/releases/download/v0.0.10/guangzhi-schedule-v0.0.10-fnos-all.fpk", directUrl: "https://github.com/violet27chen/gz-class/releases/download/v0.0.10/guangzhi-schedule-v0.0.10-fnos-all.fpk" }
    };
  };
  let slowMode = false;
  const load = async (id) => {
    if (slowMode) await new Promise((r) => { releaseSlowSync = r; });
    return timetable(id, "A101");
  };
  let call = start(disk, load, { appVersion: "0.0.9", fetchLatestUpdate });

  const init = await call("state");
  assert.equal(init.state.update.platform, "fnos");
  assert.equal(init.state.update.currentVersion, "0.0.9");
  assert.equal(init.state.update.hasUpdate, false);

  const avail = await call("checkUpdate");
  assert.equal(avail.ok, true);
  assert.equal(avail.state.update.hasUpdate, true);
  assert.equal(avail.state.update.showBadge, true);
  assert.equal(avail.state.update.latestVersion, "0.0.10");
  assert.equal(avail.state.update.lastResult.status, "available");
  assert.equal(avail.state.update.dialogNonce, 1);
  assert.match(avail.state.update.downloadUrl, /guangzhi-schedule-v0\.0\.10-fnos-all\.fpk$/);

  const ignored = await call("ignoreUpdate", { version: "0.0.10" });
  assert.equal(ignored.state.update.showBadge, false);

  // Restart preserves cached remote & ignored version
  call = start(disk, load, { appVersion: "0.0.9", fetchLatestUpdate });
  const afterRestart = await call("state");
  assert.equal(afterRestart.state.update.hasUpdate, true);
  assert.equal(afterRestart.state.update.showBadge, false);

  mode = "same";
  const upToDate = await call("checkUpdate");
  assert.equal(upToDate.state.update.hasUpdate, false);
  assert.equal(upToDate.state.update.lastResult.status, "up_to_date");

  mode = "error";
  const errRes = await call("checkUpdate");
  assert.equal(errRes.state.update.lastResult.status, "error");
  assert.match(errRes.state.update.lastResult.message, /更新源暂时不可达/);

  // checkUpdate must not return 409 even while sync holds s.busy
  await call("login", { username: "001", password: "ok" });
  slowMode = true;
  const syncPromise = call("sync");
  await new Promise((r) => setTimeout(r, 15));
  mode = "new";
  const concurrentCheck = await call("checkUpdate");
  assert.equal(concurrentCheck.ok, true);
  assert.equal(concurrentCheck.state.update.lastResult.status, "available");
  releaseSlowSync();
  await syncPromise;
});
