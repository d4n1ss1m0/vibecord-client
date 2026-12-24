interface Window {
  mediaSpike: {
    bindMicShortcut(key: string): Promise<boolean>
    onMicShortcut(callback: (key: string) => void): () => void
    chat: {
      history(direction:'before'|'after', cursor:string): Promise<{messages:import('./chat').Message[], more:boolean}>
      send(id:string,text:string): Promise<import('./chat').Message>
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
      heartbeat(input: {room:string, sharing:boolean, watching:string[]}): Promise<void>
      list(): Promise<{users:Array<{id:string,username:string,nickname:string,role:'admin'|'member',online:boolean,room:string,sharing:boolean,watching:string[]}>}>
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
