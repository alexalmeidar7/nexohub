const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nexoPreview", {
  sendKey: (key) => ipcRenderer.send("preview:key", key),
  openLab: () => ipcRenderer.invoke("lab:open"),
  labAction: (name, arg) => ipcRenderer.invoke("lab:action", name, arg),
  labLog: fn => ipcRenderer.on("lab:log", (_e, s) => fn(s))
});
