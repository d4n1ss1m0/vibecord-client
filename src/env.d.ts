interface Window {
  mediaSpike: {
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
    prepareCapture(kind: 'window' | 'screen'): Promise<void>
    windowAudio(mode: 'window' | 'stream'): Promise<string | null>
    applicationAudio(): Promise<string[]>
    windowsAudio(): Promise<{ready:boolean, pcm:Uint8Array}>
    verifyWindowAudio(): Promise<boolean>
    stopCapture(): void
    linux: boolean
    loopback: boolean
  }
}
