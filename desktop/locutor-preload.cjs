'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('locutorDesktop',Object.freeze({
 getStartWithWindows:()=>ipcRenderer.invoke('locutor:startup-get'),
 setStartWithWindows:enabled=>ipcRenderer.invoke('locutor:startup-set',enabled),
 local:(operation,value)=>ipcRenderer.invoke('locutor:local',operation,value),
 onLocalUpdate:callback=>{
  const listener=(_event,state)=>callback(state);
  ipcRenderer.on('locutor:local-update',listener);
  return ()=>ipcRenderer.removeListener('locutor:local-update',listener);
 }
}));
