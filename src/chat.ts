export type Member = {id:string, username:string, nickname:string}
export type Channel = {id:string,kind:'voice'|'text',name:string,latest:string,unread:number,mentions:number}
export type Attachment = {id:string,name:string,size:number,type:string,sha256:string}
export type Message = {channel:string,file?:Attachment,id:string, client_id:string, author:Member, text:string, mentions:string[], created_at:string}

export function completion(text:string, caret:number) {
  const match = text.slice(0,caret).match(/(?:^|[^\p{L}\p{N}_@])@([\p{L}\p{N}._-]*)$/u)
  if (!match) return
  return { start: caret - match[1].length - 1, query: match[1].toLowerCase() }
}
export function suggestions(users:Member[], query:string) {
  return users.filter(p => p.username.includes(query) || p.nickname.toLowerCase().includes(query)).slice(0,6)
}
export function mergeMessages(current:Message[], incoming:Message[]) {
  const byID = new Map(current.map(m => [m.id,m]))
  for (const m of incoming) byID.set(m.id,m)
  return [...byID.values()].sort((a,b) => a.id.length-b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
