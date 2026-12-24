import { computed, ref, watch, type Ref } from 'vue'
import type { Channel, Member } from './chat'

const api = window.mediaSpike.chat
export function useChannels(user:Ref<Member|null>, open:Ref<boolean>, alert:()=>void) {
  const general:Channel={id:'general',name:'общий',kind:'text',latest:'0',unread:0,mentions:0}
  const defaults:Channel[]=[general,...[['lounge','Общий голос'],['games','Игры']].map(([id,name])=>({...general,id,name,kind:'voice' as const}))]
  const channels=ref(defaults)
  const textChannels=computed(()=>channels.value.filter(c=>c.kind==='text'))
  const availableScreens=computed(()=>channels.value.filter(c=>c.kind==='voice'))
  const selected=ref('general')
  const activeChat=computed(()=>textChannels.value.find(c=>c.id===selected.value)??general)
  const notifications=ref(localStorage.getItem('vibecord.notifications')!=='false')
  watch(notifications,value=>localStorage.setItem('vibecord.notifications',String(value)))
  const channelError=ref('')
  const drafts=new Map<string,{text:string,file?:File}>()
  function openChannel(id:string){
    selected.value=id
    open.value=true
  }
  let refresh=()=>{}
  watch(user,(account,_,cleanup)=>{
    drafts.clear()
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
          for(const c of next){
            if(initial||c.kind!=='text'||!c.unread)continue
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
  const kind=ref<Channel['kind']>('text')
  function newChannel(type:Channel['kind']){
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
  return {textChannels,availableScreens,activeChat,openChannel,notifications,channelError,drafts,
    createDialog,channelName,kind,newChannel,createChannel,creating,createError,refreshChannels:()=>refresh()}
}
