"use strict";
const { contextBridge, ipcRenderer } = require("electron");
const on = channel => callback => { if (typeof callback !== "function") return () => {}; const listener = (_event, value) => callback(value); ipcRenderer.on(channel, listener); return () => ipcRenderer.removeListener(channel, listener); };
const nothing = async () => null, never = () => () => {};
// The part of the House Mix Desktop that these screens use, answered by the station's principal.
contextBridge.exposeInMainWorld("houseMixDesktop", Object.freeze({
  isDesktop: true, platform: process.platform, version: "module", serverSchedulesVmix: false, separate: true,
  localPrograms: (operation, value) => ipcRenderer.invoke("modulo:programs", operation, value),
  localMusic: (operation, value) => ipcRenderer.invoke("modulo:music", operation, value),
  onLocalPrograms: on("modulo:programs-changed"), onLocalCommercial: on("modulo:commercial"), onLocalScripts: never, onLocalMusic: on("modulo:song"), onLocalMusicStatus: never, onLocalMusicXmlStatus: never, onLocalMusicChanged: never,
  fetchVmixApi: (base, path) => ipcRenderer.invoke("modulo:vmix", base, path), runVmixBatch: (base, paths) => ipcRenderer.invoke("modulo:vmix", base, null, paths),
  // The schedule and the keyboard of the Locutor run in the station: here only who presses the button commands.
  vmixClaim: async () => false, vmixExecutorReady: async () => false,
  localAccount: async operation => operation === "sign-out" ? ipcRenderer.invoke("modulo:station", "logout") : { available: true, signedIn: true, email: (await ipcRenderer.invoke("modulo:station", "status")).email ?? null, local: true },
  onLocalAccountChanged: never, onLocalActivity: never, onPlayerOAuthCallback: never, onUpdateStatus: never, getUpdateStatus: async () => ({ status: "idle" }), downloadUpdate: async () => false, installUpdate: async () => false,
  getAppVersion: async () => (await ipcRenderer.invoke("modulo:update", "status")).version, openExternal: url => ipcRenderer.invoke("modulo:external", url),
  getStartWithWindows: () => ipcRenderer.invoke("modulo:startup"), setStartWithWindows: enabled => ipcRenderer.invoke("modulo:startup", enabled === true),
  getWindowState: () => ipcRenderer.invoke("modulo:window", "state"), toggleFullscreen: () => ipcRenderer.invoke("modulo:window", "fullscreen"),
  initializeLocalAssets: async () => "", getXmlPath: async () => "", saveXml: async () => "", readXml: nothing, cacheImage: nothing, cacheImageFileUrl: nothing, getCachedImageFileUrl: nothing, saveLocalImage: async () => "",
}));
contextBridge.exposeInMainWorld("houseMixModule", Object.freeze({
  station: (operation, value) => ipcRenderer.invoke("modulo:station", operation, value), onAccess: on("modulo:access"), onEnded: on("modulo:ended"),
  update: operation => ipcRenderer.invoke("modulo:update", operation), onUpdate: on("modulo:update-state"),
}));
