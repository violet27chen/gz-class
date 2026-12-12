import test from "node:test";
import assert from "node:assert/strict";
import notifier from "../../electron/notifier.cjs";
import { answerSchoolChangeQuestion, isSchoolChangeQuestion } from "./schoolChanges.mjs";

const lesson = { Name:"计算机网络", Day:"星期一", Period:"1-2节", Weeks:"14-16周", Room:"101", Teacher:"任课教师" };
const first = { Term:"2026-2027 · 1", Student:{ Id:"fixture-1" }, Saved:"2026-12-03T08:00:00Z", Lessons:[lesson] };
const next = { ...first, Saved:"2026-12-08T08:00:00Z", Lessons:[{ ...lesson, Day:"星期四", Period:"10-11节", Weeks:"16周", Room:"202" }] };

test("AI can read locally recorded intranet rescheduling after repeat sync and cache reload",()=>{
  const updated=notifier.recordSchoolChanges(first,next);
  const stable=notifier.recordSchoolChanges({ ...next, SchoolChanges:updated },{ ...next, Saved:"2026-12-09T08:00:00Z" });
  const reloaded=JSON.parse(JSON.stringify(stable));
  assert.equal(reloaded.entries.length,1);
  const reply=answerSchoolChangeQuestion("教务系统第16周有调课吗？",{schoolChanges:reloaded,currentWeek:15});
  assert.match(reply,/计算机网络.*星期一.*星期四.*202/);
  assert.match(reply,/14-16周.*16周/);
  assert.match(reply,/不代表学校没有另发调课通知/);
  assert.match(answerSchoolChangeQuestion("第17周有调课吗？",{schoolChanges:reloaded}),/没有匹配第 17 周/);
});

test("first sync, shared mode, different user, and term switch never claim no school changes",()=>{
  const updated=notifier.recordSchoolChanges(first,next);
  assert.equal(notifier.recordSchoolChanges(null,next).compared,false);
  assert.equal(notifier.recordSchoolChanges({ ...first, Student:{ Id:"fixture-2" } },next).entries.length,0);
  assert.equal(notifier.recordSchoolChanges({ ...first, Student:{ Id:"fixture-1", IsShared:true } },next).compared,false);
  assert.equal(notifier.recordSchoolChanges({ ...first, Term:"previous", SchoolChanges:updated },next).entries.length,0);
  assert.match(answerSchoolChangeQuestion("有调课吗？",{schoolChanges:notifier.recordSchoolChanges(null,next)}),/没有同一账号/);
  assert.match(answerSchoolChangeQuestion("有调课吗？",{shared:true}),/共享课表/);
});

test("ordinary schedule, QQ WeChat notices, and editing requests stay on the configured agent path",()=>{
  for (const q of ["今天有什么课","看看班级群有没有调课通知","微信有没有停课消息","帮我把高数调到明天"]) {
    assert.equal(isSchoolChangeQuestion(q),false);
  }
});
