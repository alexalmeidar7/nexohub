'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('locutorDesktop',Object.freeze({
 getStartWithWindows:()=>ipcRenderer.invoke('locutor:startup-get'),
 setStartWithWindows:enabled=>ipcRenderer.invoke('locutor:startup-set',enabled),
 update:operation=>ipcRenderer.invoke('locutor:update',operation),
 onUpdate:callback=>{
  const listener=(_event,state)=>callback(state);
  ipcRenderer.on('locutor:update-state',listener);
  return ()=>ipcRenderer.removeListener('locutor:update-state',listener);
 },
 local:(operation,value)=>ipcRenderer.invoke('locutor:local',operation,value),
 onAccess:callback=>{
  const listener=(_event,state)=>callback(state);
  ipcRenderer.on('locutor:access',listener);
  return ()=>ipcRenderer.removeListener('locutor:access',listener);
 },
 onLocalUpdate:callback=>{
  const listener=(_event,state)=>callback(state);
  ipcRenderer.on('locutor:local-update',listener);
  return ()=>ipcRenderer.removeListener('locutor:local-update',listener);
 }
}));
