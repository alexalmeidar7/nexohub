'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('locutorDesktop',Object.freeze({
 getStartWithWindows:()=>ipcRenderer.invoke('locutor:startup-get'),
 setStartWithWindows:enabled=>ipcRenderer.invoke('locutor:startup-set',enabled)
}));
