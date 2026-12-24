interface Window {
  mediaSpike: {
    bindMicShortcut(key: string): Promise<boolean>
    onMicShortcut(callback: (key: string) => void): () => void
    chat: {
      openLink(href:string):Promise<void>
      channels():Promise<{channels:import('./chat').Channel[]}>
      create(kind:'voice'|'text',name:string):Promise<import('./chat').Channel>
      read(channel:string,id:string):Promise<void>
      notify(channel:string,mention:boolean):Promise<void>
      onOpen(cb:(id:string)=>void):()=>void
      onProgress(cb:(id:string,value:number)=>void):()=>void
      file(id:string,save:null):Promise<Uint8Array<ArrayBuffer>>
      file(id:string,save:string):Promise<void>
      upload(channel:string,id:string,text:string,name:string,bytes:Uint8Array):Promise<import('./chat').Message>
      history(direction:'before'|'after', cursor:string,channel:string): Promise<{messages:import('./chat').Message[], more:boolean}>
      send(id:string,text:string,channel:string): Promise<import('./chat').Message>
      subscribe(callback:()=>void): ()=>void
    }
    auth: {
      register(input: {invite_code: string, username: string, nickname: string, password: string}): Promise<{user: {id:string,username:string,nickname:string,role:'admin'|'member'}}>
      login(input: {username: string, password: string}): Promise<{user: {id:string,username:string,nickname:string,role:'admin'|'member'}, persistent:boolean}>
      restore(): Promise<{id:string,username:string,nickname:string,role:'admin'|'member'} | null>
      logout(): Promise<void>
      invite(): Promise<{invite_code:string}>
    }
    presence: {
      heartbeat(input: {room:string, sharing:boolean, watching:string[], microphone_muted:boolean, deafened:boolean}): Promise<void>
      list(): Promise<{users:Array<{id:string,username:string,nickname:string,role:'admin'|'member',online:boolean,room:string,sharing:boolean,watching:string[],microphone_muted?:boolean,deafened?:boolean}>}>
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
