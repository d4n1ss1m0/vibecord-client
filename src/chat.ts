export type Reply = {id:string,author:string,text:string}
export type Draft = {
  text:string, files:{key:string,file:File}[], progress:number, reply?:Reply, sending:boolean, error:string
  pending?:{id:string,text:string,files?:Draft['files'],gifKey?:string,reply?:string}
}
export type Reaction = {message:string,emoji:string,users:string[]}
export type Emojis = {standard:string[],custom:Record<string,string>}
export type Member = {role?:string,id:string, username:string, nickname:string}
export type ServerRole = 'owner'|'admin'|'member'
export type Community = {id:string,name:string,version:number,art:boolean,role:ServerRole,members:Record<string,ServerRole>}
export type Channel = {server_id?:string,category?:string,message_version?:number,reaction_version?:number,emoji_count?:number,id:string,peer_id?:string,kind:'voice'|'text'|'dm',name:string,latest:string,unread:number,mentions:number}
export type Attachment = {id:string,name:string,size:number,type:string,sha256:string}
export type VoiceInvite = {server_id:string,server_name:string,room_id:string,room_name:string}
export function inviteDestination(invite:VoiceInvite,channels:Channel[]){
  return channels.find(c=>c.kind==='voice' && c.id===invite.room_id && (c.server_id??'home')===invite.server_id)
}
export type Message = {forwarded_from?:{author:string,created_at:string},voice_invite?:VoiceInvite,edited_at?:string,deleted?:boolean,reply?:Reply,channel:string,file?:Attachment,extra_files?:Attachment[],id:string, client_id:string, author:Member, text:string, mentions:string[], created_at:string}

export function completion(text:string, caret:number) {
  const match = text.slice(0,caret).match(/(?:^|[^\p{L}\p{N}_@])@([\p{L}\p{N}._-]*)$/u)
  if (!match) return
  return { start: caret - match[1].length - 1, query: match[1].toLowerCase() }
}
export function suggestions(users:Member[], query:string, broadcast=false) {
  const people=users.filter(p => (!broadcast || p.username!=='everyone') &&
    (p.username.includes(query) || p.nickname.toLowerCase().includes(query)))
  if (broadcast && ('everyone'.startsWith(query) || 'все'.startsWith(query))) {
    const tag={id:'@everyone',username:'everyone',nickname:'Все участники сервера'}
    return query ? [tag,...people.slice(0,5)] : [...people.slice(0,5),tag]
  }
  return people.slice(0,6)
}
export function mergeMessages(current:Message[], incoming:Message[]) {
  const byID = new Map(current.map(m => [m.id,m]))
  for (const m of incoming) byID.set(m.id,m)
  return [...byID.values()].sort((a,b) => a.id.length-b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
