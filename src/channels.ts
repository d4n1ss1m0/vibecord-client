import { computed, ref, watch, type Ref } from 'vue'
import type { Community, Channel, Member, Draft } from './chat'

const api = window.mediaSpike.chat
function directMessageError(error: unknown) {
  const detail = String(error)
  if (detail.includes('HTTP 400 invalid_peer')) return 'Сервер отклонил ID собеседника. Для личных сообщений нужен сервер VibeCord 0.11.1 или новее.'
  if (detail.includes('invalid_peer')) return 'Не удалось определить собеседника. Откройте его профиль в списке участников.'
  if (detail.includes('member_not_found')) return 'Пользователь не найден.'
  if (detail.includes('HTTP 401') || detail.includes('unauthorized')) return 'Сессия истекла. Войдите заново.'
  if (detail.includes('HTTP 429')) return 'Слишком много запросов. Попробуйте чуть позже.'
  if (detail.includes('invalid_conversation')) return 'Диалог не появился в списке каналов. Попробуйте открыть его ещё раз.'
  if (detail.includes('HTTP 404')) return 'Сервер не поддерживает личные сообщения. Проверьте версию сервера и настройки прокси.'
  if (detail.includes('HTTP 5')) return 'Ошибка сервера при открытии диалога. Повторите попытку позже.'
  return 'Не удалось связаться с сервером. Проверьте подключение.'
}
export function useChannels(user:Ref<Member|null>, open:Ref<boolean>, alert:()=>void,quiet:()=>boolean) {
  const announcement=ref<import('./developer').Notice>()
  const general:Channel={id:'general',name:'общий',kind:'text',latest:'0',unread:0,mentions:0}
  const defaults:Channel[]=[general,...[['lounge','Общий голос'],['games','Игры']].map(([id,name])=>({...general,id,name,kind:'voice' as const}))]
  const channels=ref(defaults)
  const servers=ref<Community[]>([])
  const serverID=ref('home')
  const mainMenu=ref(true)
  function showMainMenu(){
    opening++
    pending=''
    directError.value=''
    mainMenu.value=true
    open.value=false
  }
  const mutedServers=ref<string[]>([])
  const currentServer=computed(()=>servers.value.find(s=>s.id===serverID.value))
  const canManage=computed(()=>currentServer.value ? currentServer.value.role!=='member' : user.value?.role==='admin')
  const lastText=new Map<string,string>()
  const serverOf=(c:Channel)=>c.server_id??'home'
  const categorized=(kind:Channel['kind'])=>computed(()=>channels.value
    .filter(c=>c.kind===kind && serverOf(c)===serverID.value)
    .sort((a,b)=>(a.category??'').localeCompare(b.category??'','ru')))
  const textChannels=categorized('text')
  const allText=computed(()=>channels.value.filter(c=>c.kind==='text'))
  const allVoice=computed(()=>channels.value.filter(c=>c.kind==='voice'))
  const unreadServers=computed(()=>{
    const counts=new Map<string,number>()
    for(const c of channels.value)if(c.kind==='text'&&c.unread)counts.set(serverOf(c),(counts.get(serverOf(c))??0)+c.unread)
    return counts
  })
  function muteServer(id:string){
    mutedServers.value=mutedServers.value.includes(id)?mutedServers.value.filter(key=>key!==id):[...mutedServers.value,id]
    localStorage.setItem('vibecord.mutedServers.'+user.value?.id,JSON.stringify(mutedServers.value))
  }
  let pending=''
  function selectServer(id:string){
    if(!servers.value.some(s=>s.id===id))return
    const text=channels.value.filter(c=>c.kind==='text' && serverOf(c)===id)
    const target=text.find(c=>c.id===lastText.get(id))??text[0]
    if(target)openChannel(target.id)
  }
  function serverChanged(id?:string){
    pending=id??''
    refresh()
  }
  const directChannels=computed(()=>channels.value.filter(c=>c.kind==='dm').sort((a,b)=>b.latest.length-a.latest.length||b.latest.localeCompare(a.latest)))
  const availableScreens=categorized('voice')
  const selected=ref('general')
  const activeChat=computed(()=>channels.value.find(c=>c.kind!=='voice'&&c.id===selected.value)??general)
  const notifications=ref(localStorage.getItem('vibecord.notifications')!=='false')
  watch(notifications,value=>localStorage.setItem('vibecord.notifications',String(value)))
  const notificationPreview=ref(localStorage.getItem('vibecord.notificationPreview')!=='false')
  watch(notificationPreview,value=>localStorage.setItem('vibecord.notificationPreview',String(value)))
  const channelError=ref('')
  const drafts=ref(new Map<string,Draft>())
  function openChannel(id:string){
    const channel=channels.value.find(c=>c.id===id&&c.kind!=='voice')
    if(!channel)return
    pending=''
    mainMenu.value=channel.kind==='dm'
    if(channel.kind==='text'){
      serverID.value=serverOf(channel)
      lastText.set(serverID.value,id)
    }
    opening++
    selected.value=id
    open.value=true
  }
  let refresh=()=>{}
  const directError=ref('')
  let opening=0
  async function openDirect(peer:string){
    showMainMenu()
    const run=++opening
    directError.value=''
    const existing=directChannels.value.find(c=>c.peer_id===peer)
    if(existing){openChannel(existing.id);return}
    try{
      const {id}=await api.direct(peer)
      if(run!==opening)return
      const {channels:next}=await api.channels()
      if(run!==opening)return
      const dm=next.find(c=>c.kind==='dm'&&c.id===id&&c.peer_id===peer)
      if(!dm)throw Error('invalid_conversation')
      if(!channels.value.some(c=>c.id===id))channels.value=[...channels.value,dm]
      openChannel(id)
      refresh()
    }catch(error){if(run===opening)directError.value=directMessageError(error)}
  }
  watch(user,(account,_,cleanup)=>{
    opening++
    directError.value=''
    drafts.value.clear()
    drafts.value=new Map()
    selected.value='general'
    channels.value=defaults
    servers.value=[]
    announcement.value=undefined
    mainMenu.value=true
    serverID.value='home'
    lastText.clear()
    pending=''
    mutedServers.value=[]
    try{
      const stored=JSON.parse(localStorage.getItem('vibecord.mutedServers.'+account?.id)??'[]')
      if(Array.isArray(stored))mutedServers.value=stored.filter(v=>typeof v==='string')
    }catch{}
    channelError.value=''
    open.value=false
    if(!account)return
    let disposed=false,running=false,again=false,initial=true
    const accountId=account.id
    async function notify(c:Channel, ping:boolean) {
      let preview
      if (notificationPreview.value) {
        try {
          const {messages}=await api.messages(c.id,[c.latest])
          const message=messages.find(m=>m.id===c.latest && m.channel===c.id)
          if (message?.deleted || message?.author.id===accountId) return
          if (message) {
            const file=message.file
            const attachment=file?.type==='image/gif' ? 'GIF' : file?.type.startsWith('image/') ? 'Изображение'
              : file?.type.startsWith('video/') ? 'Видео' : file?.type.startsWith('audio/') ? 'Аудио' : 'Файл'
            preview={author:message.author.nickname || message.author.username,
              room:c.kind==='dm' ? '' : c.name,
              text:(file && message.text==='📎' ? '' : message.text.trim()) || (message.extra_files?.length ? 'Вложений: '+(message.extra_files.length+1) : file ? attachment+' · '+file.name : '')}
            ping=message.mentions?.includes(accountId) ?? ping
          }
        } catch { /* Keep a generic notification if the message cannot be fetched. */ }
        const current=channels.value.find(channel=>channel.id===c.id)
        if (!current?.unread || current.latest!==c.latest) return
      }
      if(disposed || !notifications.value || quiet() || document.hasFocus() ||
        (c.kind==='text' && mutedServers.value.includes(serverOf(c)))) return
      await api.notify(c.id,ping,notificationPreview.value ? preview : undefined)
    }
    async function sync(){
      if(disposed)return
      if(running){again=true;return}
      running=true
      try{
        do{
          again=false
          const {channels:next,servers:list,announcement:notice}=await api.channels()
          if(disposed)return
          // A list request started before opening a DM must never redirect its composer to general.
          const current=activeChat.value
          if(current.kind==='dm'&&!next.some(c=>c.id===current.id))next.push(current)
          const notices: [Channel,boolean][]=[]
          for(const c of next){
            if((c.kind==='text'&&mutedServers.value.includes(serverOf(c)))||initial||quiet()||c.kind==='voice'||!c.unread)continue
            const prev=channels.value.find(old=>old.id===c.id)
            if(c.latest===prev?.latest||c.unread<=(prev?.unread??0))continue
            const ping=c.mentions>(prev?.mentions??0)
            const viewing=open.value && selected.value===c.id && document.hasFocus()
            if(notifications.value && (ping || !viewing))alert()
            if(notifications.value && !document.hasFocus())notices.push([c,ping])
          }
          initial=false
          channels.value=next
          for (const [channel,ping] of notices) void notify(channel,ping).catch(()=>{})
          servers.value=list??[]
          announcement.value=notice
          if(pending)selectServer(pending)
          channelError.value=''
        }while(again)
      }catch{if(!disposed)channelError.value='Не удалось обновить каналы'}
      finally{running=false}
    }
    refresh=sync
    const unsub=api.subscribe(sync)
    const stopOpen=api.onOpen(openChannel)
    const timer=setInterval(sync,15000)
    window.addEventListener('focus',sync)
    void sync()
    cleanup(()=>{
      disposed=true
      unsub()
      stopOpen()
      clearInterval(timer)
      window.removeEventListener('focus',sync)
    })
  })
  const createDialog=ref<HTMLDialogElement>()
  const category=ref('')
  const channelName=ref(''),createError=ref(''),creating=ref(false)
  const kind=ref<'text'|'voice'>('text')
  function newChannel(type:'text'|'voice'){
    kind.value=type
    category.value=channelName.value=createError.value=''
    createDialog.value?.showModal()
  }
  async function createChannel(){
    if(!channelName.value.trim()||creating.value)return
    creating.value=true
    const account=user.value
    try{
      const c=await api.create(kind.value,channelName.value.trim(),serverID.value,category.value.trim())
      if(account!==user.value)return
      if(!channels.value.some(item=>item.id===c.id)) channels.value=[...channels.value,c]
      if(c.kind==='text')openChannel(c.id)
      createDialog.value?.close()
      refresh()
    }catch(e){
      createError.value=String(e).includes('409')?'Имя занято или достигнут лимит каналов.':'Не удалось создать канал. Проверьте права и подключение.'
    }finally{creating.value=false}
  }
  return {mainMenu,showMainMenu,announcement,servers,serverID,serverChanged,currentServer,canManage,allText,allVoice,category,selectServer,muteServer,mutedServers,unreadServers,directChannels,openDirect,directError,textChannels,availableScreens,activeChat,openChannel,notifications,notificationPreview,channelError,drafts,
    createDialog,channelName,kind,newChannel,createChannel,creating,createError,refreshChannels:()=>refresh()}
}
