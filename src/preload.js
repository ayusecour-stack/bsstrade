// Pont entre l'interface et la fenêtre principale (rien d'autre n'est accessible à la page)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nt', {
  getValues: () => ipcRenderer.invoke('values:get'),
  refresh: () => ipcRenderer.invoke('values:refresh'),
  copy: (text) => ipcRenderer.invoke('clip:write', text),
  openSite: (p) => ipcRenderer.invoke('open:site', p),
  info: () => ipcRenderer.invoke('app:info'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updateDismissNews: () => ipcRenderer.invoke('update:dismissNews'),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, s) => cb(s)),
  onData: (cb) => ipcRenderer.on('values:data', (_e, s) => cb(s)),
  onState: (cb) => ipcRenderer.on('values:state', (_e, s) => cb(s)),
});
