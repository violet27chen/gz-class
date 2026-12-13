// Only the native school session can unlock the app, never localStorage or a shared timetable.
export function canUseTimetable(state) {
  return state?.schoolAuthenticated === true && state?.share?.mode !== "shared" && state?.snapshot?.Student?.IsShared !== true;
}

// Wait for the host bridge's initial state before rendering the full-screen login gate so returning users don't see a flash.
export function resolveAccessView(state, hydrated) {
  if (canUseTimetable(state)) return "timetable";
  if (hydrated === false) return "boot";
  return "login";
}
