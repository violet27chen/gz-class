"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("gzSchedule", {
  onState(listener) {
    const handler = (_, state) => listener(state);
    ipcRenderer.on("gz:state", handler);
    return () => ipcRenderer.removeListener("gz:state", handler);
  },
  ready() { ipcRenderer.send("gz:ready"); },
  sync() { ipcRenderer.send("gz:sync"); },
  online() { ipcRenderer.send("gz:online"); },
  checkIntranet() { ipcRenderer.send("gz:checkIntranet"); },
  login(payload) { ipcRenderer.send("gz:login", payload); },
  refreshCaptcha() { ipcRenderer.send("gz:refreshCaptcha"); },
  cancelLogin() { ipcRenderer.send("gz:cancelLogin"); },
  logout() { ipcRenderer.send("gz:logout"); },
  clearTimetable() { ipcRenderer.send("gz:clearTimetable"); },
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
  copyText(text) { ipcRenderer.send("gz:copyText", String(text || "")); },
  clearToast() { ipcRenderer.send("gz:clearToast"); }
});
