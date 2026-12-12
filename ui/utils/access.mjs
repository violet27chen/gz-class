// Only the native school session can unlock the app, never localStorage or a shared timetable.
export function canUseTimetable(state) {
  return state?.schoolAuthenticated === true && state?.share?.mode !== "shared" && state?.snapshot?.Student?.IsShared !== true;
}
