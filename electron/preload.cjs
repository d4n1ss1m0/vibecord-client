const { contextBridge, ipcRenderer } = require('electron')
function listenerFor(name,callback) {
  const listener=(_event,...args)=>callback(...args)
  ipcRenderer.on(name,listener)
  return ()=>ipcRenderer.removeListener(name,listener)
}
// Blank PiP windows inherit the opener's web preferences. Keep the bridge on the app page.
if (location.protocol === 'file:') contextBridge.exposeInMainWorld('mediaSpike', {
  updates: {
    command: command=>ipcRenderer.invoke('updates:command',command),
    onState: cb=>listenerFor('updates:state',cb)
  },
  overlay:{
    kind:()=>ipcRenderer.invoke('overlay:kind'),
    update:state=>ipcRenderer.send('overlay:state',state),
    onError:cb=>listenerFor('overlay:error',cb)
  },
  autostart: enabled => ipcRenderer.invoke('app:autostart', enabled),
  pipFullscreen: action => ipcRenderer.invoke('pip:fullscreen', action),
  bindVoiceShortcut: (key,action) => ipcRenderer.invoke('voice:shortcut', key, action),
  onVoiceShortcut: callback => listenerFor('voice:toggle',callback),
  developer: {
    overview: () => ipcRenderer.invoke("developer:overview"),
    action: input => ipcRenderer.invoke("developer:action",input)
  },
  servers: {
    create: name=>ipcRenderer.invoke('servers:create',name),
    join: code=>ipcRenderer.invoke('servers:join',code),
    invite: id=>ipcRenderer.invoke('servers:invite',id),
    art: id=>ipcRenderer.invoke('servers:art',id),
    admin: (id,user,admin)=>ipcRenderer.invoke('servers:admin',id,user,admin),
    update: (id,data)=>ipcRenderer.invoke('servers:update',id,data)
  },
  chat: {
    videoPreview: links=>ipcRenderer.invoke('chat:video-preview',links),
    openLink: href=>ipcRenderer.invoke('chat:open-link',href),
    emojis: server=>ipcRenderer.invoke('chat:emojis',server),
    addEmoji: (name,image,server,delays)=>ipcRenderer.invoke('chat:add-emoji',name,image,server,delays),
    react: (channel,id,emoji,active)=>ipcRenderer.invoke('chat:react',channel,id,emoji,active),
    reactions: (channel,ids)=>ipcRenderer.invoke('chat:reactions',channel,ids),
    inviteVoice: (peer,room,join,id)=>ipcRenderer.invoke('chat:voice-invite',peer,room,join,id),
    direct: peer=>ipcRenderer.invoke('chat:direct',peer),
    channels: ()=>ipcRenderer.invoke('chat:channels'),
    create: (kind,name,server,category)=>ipcRenderer.invoke('chat:create',kind,name,server,category),
    read: (channel,id)=>ipcRenderer.invoke('chat:read',channel,id),
    notify: (channel,mention,preview)=>ipcRenderer.invoke('chat:notify',channel,mention,preview),
    onOpen: cb=>listenerFor('chat:open',cb),
    onProgress: cb=>listenerFor('chat:progress',cb),
    playFile: (id,type)=>ipcRenderer.invoke('chat:play',id,type),
    stopPlayer: url=>ipcRenderer.send('chat:stop-player',url),
    file: (id,save)=>ipcRenderer.invoke('chat:file',id,save),
    favorites: (owner,action,value,bytes)=>ipcRenderer.invoke('chat:favorites',owner,action,value,bytes),
    reuseGif: (channel,id,source,reply)=>ipcRenderer.invoke('chat:reuse-gif',channel,id,source,reply),
    forward: (source,original,destination,id)=>ipcRenderer.invoke('chat:forward',source,original,destination,id),
    upload: (channel,id,text,files,reply)=>ipcRenderer.invoke('chat:upload',channel,id,text,files,reply),
    edit: (channel,id,text)=>ipcRenderer.invoke('chat:edit',channel,id,text),
    remove: (channel,id)=>ipcRenderer.invoke('chat:delete',channel,id),
    messages: (channel,ids)=>ipcRenderer.invoke('chat:messages-list',channel,ids),
    typing: (channel,active)=>ipcRenderer.invoke('chat:typing',channel,active),
    pad: (room,join,action,id,upload)=>ipcRenderer.invoke('chat:pad',room,join,action,id,upload),
    onSound: cb=>listenerFor('chat:sound',cb),
    onTyping: cb=>listenerFor('chat:typing',cb),
    search: input=>ipcRenderer.invoke('chat:search',input),
    history: (direction,cursor,channel)=>ipcRenderer.invoke('chat:history',direction,cursor,channel),
    send: (id,text,channel,reply)=>ipcRenderer.invoke('chat:send',id,text,channel,reply),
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
    persist: () => ipcRenderer.invoke('auth:persist'),
    restore: () => ipcRenderer.invoke('auth:restore'),
    logout: () => ipcRenderer.invoke('auth:logout'),
    invite: () => ipcRenderer.invoke('auth:invite')
  },
  profile: {
    get: id=>ipcRenderer.invoke('profile:get',id),
    save: data=>ipcRenderer.invoke('profile:save',data)
  },
  presence: {
    move: (user, from, to) => ipcRenderer.invoke('presence:move',user,from,to),
    status: mode=>ipcRenderer.invoke('presence:status',mode),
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
