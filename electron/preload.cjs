"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("gzSchedule", {
  onState(listener) {
    const handler = (_, state) => listener(state);
    ipcRenderer.on("gz:state", handler);
    return () => ipcRenderer.removeListener("gz:state", handler);
  },
  onClosePrompt(listener) {
    const handler = () => listener();
    ipcRenderer.on("gz:closePrompt", handler);
    return () => ipcRenderer.removeListener("gz:closePrompt", handler);
  },
  resolveClose(payload) { ipcRenderer.send("gz:resolveClose", payload); },
  ready() { ipcRenderer.send("gz:ready"); },
  sync() { ipcRenderer.send("gz:sync"); },
  online() { ipcRenderer.send("gz:online"); },
  checkIntranet() { ipcRenderer.send("gz:checkIntranet"); },
  login(payload) { ipcRenderer.send("gz:login", payload); },
  refreshCaptcha() { ipcRenderer.send("gz:refreshCaptcha"); },
  cancelLogin() { ipcRenderer.send("gz:cancelLogin"); },
  logout() { ipcRenderer.send("gz:logout"); },
  clearTimetable() { ipcRenderer.send("gz:clearTimetable"); },
  updateTermConfig(payload) { ipcRenderer.send("gz:updateTermConfig", payload); },
  startShare(payload) { ipcRenderer.send("gz:startShare", payload); },
  stopShare() { ipcRenderer.send("gz:stopShare"); },
  subscribeShare(payload) { ipcRenderer.send("gz:subscribeShare", payload); },
  unsubscribeShare() { ipcRenderer.send("gz:unsubscribeShare"); },
  updateNotify(payload) { ipcRenderer.send("gz:updateNotify", payload); },
  testNotify() { ipcRenderer.send("gz:testNotify"); },
  checkUpdate() { ipcRenderer.send("gz:checkUpdate"); },
  installUpdate() { ipcRenderer.send("gz:installUpdate"); },
  ignoreUpdate(version) { ipcRenderer.send("gz:ignoreUpdate", String(version || "")); },
  openUpdateUrl(url) { ipcRenderer.send("gz:openUpdateUrl", String(url || "")); },
  openCampusHelp() { ipcRenderer.send("gz:openCampusHelp"); },
  copyText(text) { ipcRenderer.send("gz:copyText", String(text || "")); },
  clearToast() { ipcRenderer.send("gz:clearToast"); },
  setAppIcon(presetId, dataUrl) { ipcRenderer.send("gz:setAppIcon", { presetId: String(presetId || "default"), dataUrl: String(dataUrl || "") }); },
  toggleDesktopWidget(on) { ipcRenderer.send("gz:toggleDesktopWidget", Boolean(on)); },
  cxGetState() { return ipcRenderer.invoke("gz:cxGetState"); },
  cxLogin(payload) { return ipcRenderer.invoke("gz:cxLogin", payload); },
  cxLogout() { return ipcRenderer.invoke("gz:cxLogout"); },
  cxSyncCourses() { return ipcRenderer.invoke("gz:cxSyncCourses"); },
  cxCourseDetail(payload) { return ipcRenderer.invoke("gz:cxCourseDetail", payload); },
  cxCourseMaterials(payload) { return ipcRenderer.invoke("gz:cxCourseMaterials", payload); },
  cxTaskDetail(payload) { return ipcRenderer.invoke("gz:cxTaskDetail", payload); },
  cxReadFile(payload) { return ipcRenderer.invoke("gz:cxReadFile", payload); },
  cxDownloadFile(payload) { return ipcRenderer.invoke("gz:cxDownloadFile", payload); },
  saveBinaryFile(payload) { return ipcRenderer.invoke("gz:saveBinaryFile", payload); }
});
