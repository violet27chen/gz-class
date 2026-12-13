import test from "node:test";
import assert from "node:assert/strict";
import { canUseTimetable, resolveAccessView } from "./access.mjs";

test("first use and logout cannot be unlocked by cached courses",()=>{
  const snapshot={Student:{Id:"101"},Lessons:[{Name:"模拟课"}]};
  assert.equal(canUseTimetable({snapshot,hasCredentials:true}),false);
  assert.equal(canUseTimetable({snapshot,schoolAuthenticated:false}),false);
});
test("the verified personal session unlocks the app; sharing does not",()=>{
  assert.equal(canUseTimetable({schoolAuthenticated:true,share:{mode:"account"}}),true);
  assert.equal(canUseTimetable({schoolAuthenticated:true,share:{mode:"shared"}}),false);
  assert.equal(canUseTimetable({schoolAuthenticated:true,snapshot:{Student:{IsShared:true}}}),false);
});
test("booting host waits for initial state before showing login screen",()=>{
  assert.equal(resolveAccessView({schoolAuthenticated:false,hasCredentials:true},false),"boot");
  assert.equal(resolveAccessView({schoolAuthenticated:true,share:{mode:"account"}},false),"timetable");
  assert.equal(resolveAccessView({schoolAuthenticated:false},true),"login");
  assert.equal(resolveAccessView({schoolAuthenticated:true,share:{mode:"shared"}},true),"login");
});
