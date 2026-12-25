const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ctrlApi', {
  send: (cmd) => ipcRenderer.invoke('ctrl:cmd', cmd),
  status: () => ipcRenderer.invoke('ctrl:status'),
  setHeight: (h, opts) => ipcRenderer.invoke('ctrl:setHeight', h, opts),
  getBounds: () => ipcRenderer.invoke('ctrl:getBounds'),
  setBounds: (bounds, opts) => ipcRenderer.invoke('ctrl:setBounds', bounds, opts),
  setPinned: (on) => ipcRenderer.invoke('ctrl:setPinned', on),
  toggleSidebar: (force) => ipcRenderer.invoke('ctrl:sidebarToggle', force),
  closeSidebar: () => ipcRenderer.invoke('ctrl:sidebarClose'),
  escape: () => ipcRenderer.invoke('ctrl:escape'),
  copyFiles: (paths) => ipcRenderer.invoke('ctrl:copyFiles', paths),
  openMain: () => ipcRenderer.invoke('ctrl:openMain'),
  hide: () => ipcRenderer.send('ctrl:hide'),
  onState: (cb) => ipcRenderer.on('ctrl:state', (e, state) => cb(state)),
  onConn: (cb) => ipcRenderer.on('ctrl:conn', (e, payload) => cb(payload)),
  onToast: (cb) => ipcRenderer.on('ctrl:toast', (e, payload) => cb(payload)),
});
