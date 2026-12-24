const { contextBridge, ipcRenderer } = require('electron')
function listenerFor(name,callback) {
  const listener=(_event,...args)=>callback(...args)
  ipcRenderer.on(name,listener)
  return ()=>ipcRenderer.removeListener(name,listener)
}
contextBridge.exposeInMainWorld('mediaSpike', {
  bindMicShortcut: key => ipcRenderer.invoke('voice:shortcut', key),
  onMicShortcut: callback => {
    const listener = (_event, key) => callback(key)
    ipcRenderer.on('voice:toggle-mic', listener)
    return () => ipcRenderer.removeListener('voice:toggle-mic', listener)
  },
  chat: {
    openLink: href=>ipcRenderer.invoke('chat:open-link',href),
    channels: ()=>ipcRenderer.invoke('chat:channels'),
    create: (kind,name)=>ipcRenderer.invoke('chat:create',kind,name),
    read: (channel,id)=>ipcRenderer.invoke('chat:read',channel,id),
    notify: (channel,mention)=>ipcRenderer.invoke('chat:notify',channel,mention),
    onOpen: cb=>listenerFor('chat:open',cb),
    onProgress: cb=>listenerFor('chat:progress',cb),
    file: (id,save)=>ipcRenderer.invoke('chat:file',id,save),
    upload: (channel,id,text,name,bytes)=>ipcRenderer.invoke('chat:upload',channel,id,text,name,bytes),
    history: (direction,cursor,channel)=>ipcRenderer.invoke('chat:history',direction,cursor,channel),
    send: (id,text,channel)=>ipcRenderer.invoke('chat:send',id,text,channel),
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
