const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("central",input=>ipcRenderer.invoke("central",input));
