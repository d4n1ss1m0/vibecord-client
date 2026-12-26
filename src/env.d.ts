interface Window {
  mediaSpike: {
    pipFullscreen(action:'toggle'|'escape'):Promise<boolean>
    bindVoiceShortcut(key: string, action: 'mic'|'headphones'): Promise<boolean>
    onVoiceShortcut(callback: (key: string) => void): () => void
    chat: {
      videoPreview(links:string[]):Promise<{service:string,title:string,author:string,image:string,href:string}|null>
      openLink(href:string):Promise<void>
      emojis():Promise<import('./chat').Emojis>
      addEmoji(name:string,image:string):Promise<void>
      react(channel:string,id:string,emoji:string,active:boolean):Promise<void>
      reactions(channel:string,ids:string[]):Promise<{reactions:import('./chat').Reaction[]}>
      direct(peer:string):Promise<{id:string}>
      channels():Promise<{channels:import('./chat').Channel[]}>
      create(kind:'voice'|'text',name:string):Promise<import('./chat').Channel>
      read(channel:string,id:string):Promise<void>
      notify(channel:string,mention:boolean):Promise<void>
      onOpen(cb:(id:string)=>void):()=>void
      onProgress(cb:(id:string,value:number)=>void):()=>void
      file(id:string,save:null):Promise<Uint8Array<ArrayBuffer>>
      file(id:string,save:string):Promise<void>
      upload(channel:string,id:string,text:string,name:string,bytes:Uint8Array,reply?:string):Promise<import('./chat').Message>
      edit(channel:string,id:string,text:string): Promise<import('./chat').Message>
      remove(channel:string,id:string): Promise<void>
      messages(channel:string,ids:string[]): Promise<{messages:import('./chat').Message[]}>
      typing(channel:string,active:boolean): Promise<void>
      onTyping(cb:(data:{channel:string,user_id:string,active:boolean})=>void):()=>void
      history(direction:'before'|'after', cursor:string,channel:string): Promise<{messages:import('./chat').Message[], more:boolean}>
      send(id:string,text:string,channel:string,reply?:string): Promise<import('./chat').Message>
      subscribe(callback:()=>void): ()=>void
    }
    auth: {
      register(input: {invite_code: string, username: string, nickname: string, password: string}): Promise<{user: {id:string,username:string,nickname:string,role:'admin'|'member'}}>
      login(input: {username: string, password: string}): Promise<{user: {id:string,username:string,nickname:string,role:'admin'|'member'}, persistent:boolean}>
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
      heartbeat(input: {room:string, sharing:boolean, watching:string[], microphone_muted:boolean, deafened:boolean}): Promise<void>
      list(): Promise<{users:import('./profiles').Presence[]}>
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
