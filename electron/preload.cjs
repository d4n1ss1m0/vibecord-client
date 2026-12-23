const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('mediaSpike', {
  auth: {
    register: input => ipcRenderer.invoke('auth:register', input),
    login: input => ipcRenderer.invoke('auth:login', input),
    restore: () => ipcRenderer.invoke('auth:restore'),
    logout: () => ipcRenderer.invoke('auth:logout'),
    invite: () => ipcRenderer.invoke('auth:invite')
  },
  presence: {
    heartbeat: input => ipcRenderer.invoke('presence:heartbeat', input),
    list: () => ipcRenderer.invoke('presence:list')
  },
  token: room => ipcRenderer.invoke('media:token', room),
  prepareCapture: kind => ipcRenderer.invoke('capture:prepare', kind),
  windowAudio: mode => ipcRenderer.invoke('capture:window-audio', mode),
  applicationAudio: () => ipcRenderer.invoke('capture:application-audio'),
  windowsAudio: () => ipcRenderer.invoke('capture:windows-audio'),
  verifyWindowAudio: () => ipcRenderer.invoke('capture:verify'),
  stopCapture: () => ipcRenderer.send('capture:stop'),
  linux: process.platform === 'linux',
  loopback: process.platform === 'win32'
})
