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
function start(disk, loadTimetable) {
  let handler;
  const http = { createServer(cb) { handler=cb; return { listen(){} }; } };
  const fakeFs = {
    mkdirSync(){}, readFileSync(file){ if (/bundle\.html|bridge\.js/.test(file)) return ""; return disk.get(file) || "{}"; },
    writeFileSync(file,data){disk.set(file,data);}, renameSync(a,b){disk.set(b,disk.get(a));disk.delete(a);}
  };
  class SchoolClient {
    clearAuth() { this.savedUsername=""; this.hasCredentials=false; }
    async login(id,pw) { return { status:pw==="bad"?"error":"ok" }; }
    saveCredentials(id) { this.savedUsername=id; this.hasCredentials=true; }
    async fetchTimetable() { return structuredClone(await loadTimetable(this.savedUsername)); }
  }
  const requires = new Map([
    ["node:http",http],["node:fs",fakeFs],["node:os",{networkInterfaces:()=>({})}],
    ["./schoolClient.cjs",{SchoolClient,SignInRequired:class extends Error{}}],
    ["./notifier.cjs",require("../electron/notifier.cjs")],["./shareClient.cjs",{}],["./chaoxingClient.cjs",{}]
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
