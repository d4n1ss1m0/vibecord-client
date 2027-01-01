interface UpdateState {
  phase:'idle'|'unsupported'|'checking'|'downloading'|'unpublished'|'current'|'failed'|'invalid'|'ready'|'installing'|'installFailed'
  current:string
  version?:string
  percent?:number
}
interface Window {
  mediaSpike: {
    updates: {
      command(action:'status'|'check'|'install'):Promise<UpdateState>
      onState(callback:(state:UpdateState)=>void):()=>void
    }
    overlay:{
      kind():Promise<'manual'|'windows'|'x11'|'hyprland'>
      update(state:null|{mode:'preview'|'always'|'auto'|'games',games?:string[],corner:string,room:string,mic:boolean,deaf:boolean,names:string[]}):void
      onError(cb:(failed:boolean)=>void):()=>void
    }
    autostart(enabled?:boolean):Promise<boolean>
    pipFullscreen(action:'toggle'|'escape'):Promise<boolean>
    bindVoiceShortcut(key: string, action: 'mic'|'headphones'): Promise<boolean>
    onVoiceShortcut(callback: (key: string) => void): () => void
    developer: {
      overview():Promise<import('./developer').Dashboard>
      action(input:import('./developer').Command):Promise<void>
    }
    servers: {
      create(name:string):Promise<{id:string}>
      join(code:string):Promise<{id:string}>
      invite(id:string):Promise<{code:string}>
      art(id:string):Promise<{icon:string|null,banner:string|null}>
      admin(id:string,user:string,admin:boolean):Promise<void>
      update(id:string,data:{name:string,icon?:string,banner?:string,version:number}):Promise<void>
    }
    chat: {
      videoPreview(links:string[]):Promise<{service:string,title:string,author:string,image:string,href:string}|null>
      openLink(href:string):Promise<void>
      emojis(server?:string):Promise<import('./chat').Emojis>
      addEmoji(name:string,image:string|Uint8Array,server?:string,delays?:number[]):Promise<void>
      react(channel:string,id:string,emoji:string,active:boolean):Promise<void>
      reactions(channel:string,ids:string[]):Promise<{reactions:import('./chat').Reaction[]}>
      inviteVoice(peer:string,room:string,join:string,id:string):Promise<import('./chat').Message>
      direct(peer:string):Promise<{id:string}>
      channels():Promise<{announcement?:import('./developer').Notice,servers?:import('./chat').Community[],channels:import('./chat').Channel[]}>
      create(kind:'voice'|'text',name:string,server:string,category:string):Promise<import('./chat').Channel>
      read(channel:string,id:string):Promise<void>
      notify(channel:string,mention:boolean,preview?:{author:string,room:string,text:string}):Promise<void>
      onOpen(cb:(id:string)=>void):()=>void
      onProgress(cb:(id:string,value:number)=>void):()=>void
      playFile(id:string,type:string):Promise<string>
      stopPlayer(url:string):void
      file(id:string,save:null):Promise<Uint8Array<ArrayBuffer>>
      file(id:string,save:string):Promise<void>
      favorites(owner:string,action:'list'):Promise<{items:import('./gifs').SavedGif[]}>
      favorites(owner:string,action:'remove',id:string):Promise<void>
      favorites(owner:string,action:'link'|'source'|'upload',value:string,bytes?:Uint8Array):Promise<import('./gifs').SavedGif>
      reuseGif(channel:string,id:string,source:string,reply?:string):Promise<import('./chat').Message>
      forward(source:string,original:string,destination:{peer:string}|{channel:string},id:string):Promise<import('./chat').Message>
      upload(channel:string,id:string,text:string,files:{name:string,bytes:Uint8Array}[],reply?:string):Promise<import('./chat').Message>
      edit(channel:string,id:string,text:string): Promise<import('./chat').Message>
      remove(channel:string,id:string): Promise<void>
      messages(channel:string,ids:string[]): Promise<{messages:import('./chat').Message[]}>
      typing(channel:string,active:boolean): Promise<void>
      pad(room:string,join:string,action:'list'):Promise<import('./soundpad').Clip[]>
      pad(room:string,join:string,action:'get',id:string):Promise<Uint8Array>
      pad(room:string,join:string,action:'play'|'delete',id:string):Promise<void>
      pad(room:string,join:string,action:'upload',id:undefined,upload:{name:string,pcm:Uint8Array}):Promise<import('./soundpad').Clip>
      onSound(cb:(data:import('./soundpad').SoundEvent)=>void):()=>void
      onTyping(cb:(data:{channel:string,user_id:string,active:boolean})=>void):()=>void
      search(input:import('./search').SearchRequest): Promise<{messages:import('./chat').Message[], more:boolean}>
      history(direction:'before'|'after', cursor:string,channel:string): Promise<{messages:import('./chat').Message[], more:boolean}>
      send(id:string,text:string,channel:string,reply?:string): Promise<import('./chat').Message>
      subscribe(callback:()=>void): ()=>void
    }
    auth: {
      register(input: {invite_code: string, username: string, nickname: string, password: string}): Promise<{user: {id:string,username:string,nickname:string,role:'admin'|'member'}}>
      login(input: {username: string, password: string}): Promise<{user: {id:string,username:string,nickname:string,role:'admin'|'member'}, persistent:boolean}>
      persist(): Promise<boolean>
      restore(): Promise<{id:string,username:string,nickname:string,role:'admin'|'member'} | null>
      logout(): Promise<void>
      invite(): Promise<{invite_code:string}>
    }
    profile: {
      get(id:string):Promise<import('./profiles').Profile>
      save(input:import('./profiles').ProfileEdit):Promise<import('./profiles').Profile>
    }
    presence: {
      status(mode:import('./status').Mode):Promise<void>
      move(user:string, from:string, to:string):Promise<{queued:true}>
      heartbeat(input: {room:string, join:string, sharing:boolean, watching:string[], microphone_muted:boolean, deafened:boolean}): Promise<void>
      list(): Promise<{users:import('./profiles').Presence[], voice_move?:import('./voice-move').VoiceMove}>
    }
    token(room: string): Promise<{url: string, token: string}>
    portal: boolean
    playbackApps(): Promise<Array<{key:string, name:string}>>
    prepareCapture(kind: 'window' | 'screen', wholeApp: boolean, appKey: string): Promise<void>
    applicationAudio(): Promise<string[]>
    windowsAudio(): Promise<{ready:boolean, pcm:Uint8Array}>
    stopCapture(): void
    linux: boolean
    loopback: boolean
  }
}
