// Dodatki dostępne tylko w aplikacji na komputer (window.desktop)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  contact: (opts) => ipcRenderer.invoke('contact', opts),
  open: (url) => ipcRenderer.invoke('open', url),
  login: (src) => ipcRenderer.invoke('login', src),
  inbox: () => ipcRenderer.invoke('inbox'),
  sessionStatus: () => ipcRenderer.invoke('session-status'),
  logout: () => ipcRenderer.invoke('logout'),
  onSession: (fn) => ipcRenderer.on('session', (_e, d) => fn(d)),
});
