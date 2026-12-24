const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('mediaSpike', {
  bindMicShortcut: key => ipcRenderer.invoke('voice:shortcut', key),
  onMicShortcut: callback => {
    const listener = (_event, key) => callback(key)
    ipcRenderer.on('voice:toggle-mic', listener)
    return () => ipcRenderer.removeListener('voice:toggle-mic', listener)
  },
  chat: {
    history: (direction, cursor) => ipcRenderer.invoke('chat:history', direction, cursor),
    send: (id, text) => ipcRenderer.invoke('chat:send', id, text),
    subscribe: callback => {
      const listener = () => callback()
      ipcRenderer.on('chat:sync', listener)
      ipcRenderer.send('chat:listen', true)
      return () => {
        ipcRenderer.removeListener('chat:sync', listener)
        ipcRenderer.send('chat:listen', false)
      }
    }
  },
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
  portal: process.argv.includes('--vibecord-wayland'),
  playbackApps: () => ipcRenderer.invoke('capture:apps'),
  prepareCapture: (kind, wholeApp, appKey) => ipcRenderer.invoke('capture:prepare', kind, wholeApp, appKey),
  applicationAudio: () => ipcRenderer.invoke('capture:application-audio'),
  windowsAudio: () => ipcRenderer.invoke('capture:windows-audio'),
  stopCapture: () => ipcRenderer.send('capture:stop'),
  linux: process.platform === 'linux',
  loopback: process.platform === 'win32'
})
