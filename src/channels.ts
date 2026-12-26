import { computed, ref, watch, type Ref } from 'vue'
import type { Channel, Member, Draft } from './chat'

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
  const general:Channel={id:'general',name:'общий',kind:'text',latest:'0',unread:0,mentions:0}
  const defaults:Channel[]=[general,...[['lounge','Общий голос'],['games','Игры']].map(([id,name])=>({...general,id,name,kind:'voice' as const}))]
  const channels=ref(defaults)
  const textChannels=computed(()=>channels.value.filter(c=>c.kind==='text'))
  const directChannels=computed(()=>channels.value.filter(c=>c.kind==='dm').sort((a,b)=>b.latest.length-a.latest.length||b.latest.localeCompare(a.latest)))
  const availableScreens=computed(()=>channels.value.filter(c=>c.kind==='voice'))
  const selected=ref('general')
  const activeChat=computed(()=>channels.value.find(c=>c.kind!=='voice'&&c.id===selected.value)??general)
  const notifications=ref(localStorage.getItem('vibecord.notifications')!=='false')
  watch(notifications,value=>localStorage.setItem('vibecord.notifications',String(value)))
  const channelError=ref('')
  const drafts=ref(new Map<string,Draft>())
  function openChannel(id:string){
    if(!channels.value.some(c=>c.id===id&&c.kind!=='voice'))return
    opening++
    selected.value=id
    open.value=true
  }
  let refresh=()=>{}
  const directError=ref('')
  let opening=0
  async function openDirect(peer:string){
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
    drafts.value=new Map()
    selected.value='general'
    channels.value=defaults
    channelError.value=''
    open.value=false
    if(!account)return
    let disposed=false,running=false,again=false,initial=true
    async function sync(){
      if(disposed)return
      if(running){again=true;return}
      running=true
      try{
        do{
          again=false
          const {channels:next}=await api.channels()
          if(disposed)return
          // A list request started before opening a DM must never redirect its composer to general.
          const current=activeChat.value
          if(current.kind==='dm'&&!next.some(c=>c.id===current.id))next.push(current)
          for(const c of next){
            if(initial||quiet()||c.kind==='voice'||!c.unread)continue
            const prev=channels.value.find(old=>old.id===c.id)
            if(c.latest===prev?.latest||c.unread<=(prev?.unread??0))continue
            const ping=c.mentions>(prev?.mentions??0)
            const viewing=open.value && selected.value===c.id && document.hasFocus()
            if(notifications.value && (ping || !viewing))alert()
            if(notifications.value && !document.hasFocus())void api.notify(c.id,ping).catch(()=>{})
          }
          initial=false
          channels.value=next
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
  const channelName=ref(''),createError=ref(''),creating=ref(false)
  const kind=ref<'text'|'voice'>('text')
  function newChannel(type:'text'|'voice'){
    kind.value=type
    channelName.value=createError.value=''
    createDialog.value?.showModal()
  }
  async function createChannel(){
    if(!channelName.value.trim()||creating.value)return
    creating.value=true
    const account=user.value
    try{
      const c=await api.create(kind.value,channelName.value.trim())
      if(account!==user.value)return
      if(!channels.value.some(item=>item.id===c.id)) channels.value=[...channels.value,c]
      if(c.kind==='text')openChannel(c.id)
      createDialog.value?.close()
      refresh()
    }catch(e){
      createError.value=String(e).includes('409')?'Имя занято или достигнут лимит каналов.':'Не удалось создать канал. Проверьте права и подключение.'
    }finally{creating.value=false}
  }
  return {directChannels,openDirect,directError,textChannels,availableScreens,activeChat,openChannel,notifications,channelError,drafts,
    createDialog,channelName,kind,newChannel,createChannel,creating,createError,refreshChannels:()=>refresh()}
}
