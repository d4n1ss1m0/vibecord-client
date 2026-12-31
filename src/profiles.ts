import { provide, shallowReactive, watch, type InjectionKey, type Ref } from 'vue'

export type Profile = {id:string, nickname:string, signature:string, version:number, avatar?:string, banner?:string}
export type ProfileEdit = Omit<Profile,'id'>
export type Presence = {status?:keyof typeof import('./status').statusLabels,mode?:import('./status').Mode,id:string,username:string,nickname:string,role:'admin'|'member',online:boolean,room:string,call_elapsed_ms?:number,sharing:boolean,watching:string[],microphone_muted?:boolean,deafened?:boolean,profile_version?:number,signature?:string}
export const profilesKey: InjectionKey<Map<string,Profile>> = Symbol('profiles')
export const jpeg = (value:string) => 'data:image/jpeg;base64,' + value

export function useProfiles(user:Ref<{id:string,nickname:string}|null>, members:Ref<Presence[]>) {
  const profiles = shallowReactive(new Map<string,Profile>())
  provide(profilesKey,profiles)
  const pending = new Set<string>()
  watch(user,()=>{ profiles.clear(); pending.clear() })
  function apply(p:Profile) {
    if ((profiles.get(p.id)?.version ?? -1) > p.version) return
    profiles.set(p.id,p)
    if (user.value?.id === p.id) user.value.nickname = p.nickname
    const member = members.value.find(m=>m.id===p.id)
    if (member) Object.assign(member,{nickname:p.nickname,signature:p.signature,profile_version:p.version})
  }
  watch(members,list=>{
    const account=user.value
    if (!account) return
    for (const m of list) {
      const current=profiles.get(m.id)
      if (current && current.version >= (m.profile_version ?? 0)) {
        Object.assign(m,{nickname:current.nickname,signature:current.signature})
        continue
      }
      if (!m.profile_version || pending.has(m.id)) continue
      pending.add(m.id)
      window.mediaSpike.profile.get(m.id).then(p=>{
        if (account===user.value && p.id===m.id) apply(p)
      }).catch(()=>{}).finally(()=>pending.delete(m.id))
    }
  })
  return {profiles,apply}
}

export function crop(width:number,height:number,w:number,h:number,x:number,y:number) {
  const scale=Math.max(w/width,h/height)
  return [(width-w/scale)*x,(height-h/scale)*y,w/scale,h/scale] as const
}
