<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import type {Channel,Community,Member,Message} from './chat'
import AvatarFace from './AvatarFace.vue'
import VoiceIcon from './VoiceIcon.vue'

const props=defineProps<{message:Message,channels:Channel[],members:Member[],servers:Community[],self:string}>()
const emit=defineEmits<{close:[],sent:[]}>()
const dialog=ref<HTMLDialogElement>()
const query=ref(''),selected=ref(''),error=ref('')
const sending=ref(false)
const attempts=new Map<string,string>()
const targets=computed(()=>[
  ...props.members.filter(m=>m.id!==props.self).map(m=>({
    key:'peer:'+m.id,name:m.nickname,details:'@'+m.username,peer:m.id,channel:''
  })),
  ...props.channels.map(c=>({
    key:'channel:'+c.id,name:'# '+c.name,details:props.servers.find(s=>s.id===(c.server_id??'home'))?.name??'Сервер',channel:c.id,peer:''
  }))
])
const results=computed(()=>targets.value.filter(t=>(t.name+' '+t.details).toLowerCase().includes(query.value.trim().toLowerCase())))
const target=computed(()=>results.value.find(t=>t.key===selected.value))
const files=computed(()=>props.message.file?[props.message.file,...(props.message.extra_files??[])]:[])
onMounted(()=>dialog.value?.showModal())
async function send(){
  const recipient=target.value
  if(!recipient||sending.value)return
  sending.value=true
  error.value=''
  const id=attempts.get(recipient.key)??crypto.randomUUID()
  attempts.set(recipient.key,id)
  try{
    await window.mediaSpike.chat.forward(props.message.channel,props.message.id,
      recipient.peer?{peer:recipient.peer}:{channel:recipient.channel},id)
    emit('sent')
    emit('close')
  }catch(e){
    const reason=String(e)
    error.value=reason.includes('404')?'Сообщение или чат недоступны. Проверьте версию сервера.':
      reason.includes('429')?'Сервер занят. Попробуйте через несколько секунд.':
      reason.includes('507')?'На сервере недостаточно места.':'Не удалось переслать. Повторите попытку.'
  }finally{sending.value=false}
}
</script>
<template>
  <dialog ref="dialog" class="forward-dialog" aria-label="Переслать сообщение" @cancel.prevent="!sending && emit('close')">
    <header><strong>Переслать сообщение</strong><button aria-label="Закрыть" :disabled="sending" @click="emit('close')">✕</button></header>
    <div class="summary">
      <b>{{message.forwarded_from?.author ?? message.author.nickname}}</b>
      <p v-if="!message.file || message.text!=='📎'">{{message.text}}</p>
      <p v-if="files.length">{{files.map(f=>f.name).join(' · ')}}</p>
    </div>
    <input autofocus v-model="query" :disabled="sending" placeholder="Поиск по людям, каналам и серверам" aria-label="Поиск получателя" @input="selected='';error=''"/>
    <div class="targets">
      <button v-for="item in results" :key="item.key" :aria-pressed="item.key===selected" :disabled="sending" @click="selected=item.key;error=''">
        <span class="avatar"><AvatarFace v-if="item.peer" :id="item.peer" :name="item.name"/><template v-else>#</template></span>
        <span class="identity"><b>{{item.name}}</b><small>{{item.details}}</small></span><span v-if="selected===item.key">✓</span>
      </button>
      <p v-if="!results.length">Никого не нашли</p>
    </div>
    <p v-if="error" role="alert">{{error}}</p>
    <p v-else-if="target?.channel">Копию увидят все участники канала. Упоминания не сработают.</p>
    <p v-else>В копии сохранятся имя автора и вложения.</p>
    <button class="confirm" :disabled="sending||!target" @click="send"><VoiceIcon name="forward"/>{{sending?'Отправляем…':target?'Переслать · '+target.name:'Переслать'}}</button>
  </dialog>
</template>
<style scoped>
.forward-dialog{margin:auto;padding:18px;border:1px solid #40434d;border-radius:16px;background:#202228;color:#f3f5fa;width:min(410px,90vw);max-height:90vh;font:14px system-ui;box-shadow:0 16px 55px #0007}
dialog::backdrop{background:#08090ccc}
header,button{display:flex;align-items:center;gap:10px}
header{justify-content:space-between;font-size:17px}
.summary{border-left:3px solid #89dfbf;padding:6px 10px;background:#272b31;border-radius:0 8px 8px 0;margin:13px 0;overflow-wrap:anywhere}
.summary b{color:#93e5c4}
p,small{font-size:12px;color:#b8bfcc}
.summary p{margin:3px 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
input{width:100%;padding:10px;background:#17191e;color:#edf0f5;border:1px solid #414650;border-radius:9px}
.targets{height:min(32vh,270px);overflow:auto;margin-top:8px}
button{color:inherit;background:transparent;padding:8px;border-radius:9px;text-align:left}
.targets button,.confirm{width:100%}
button:hover{background:#30333c}
button[aria-pressed=true]{background:#29453d;color:#abf2d5}
.avatar{position:relative;display:grid;place-items:center;flex:none;width:32px;height:32px;background:#394049;border-radius:50%;overflow:hidden}
.identity{flex:1;min-width:0}
.identity>*{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.confirm{background:#91e2c3;color:#142e26;justify-content:center;font-weight:650;overflow-wrap:anywhere}
.confirm:hover{background:#a5edd2}
.confirm svg{width:17px;height:17px}
button:disabled{opacity:.55;cursor:default}
[role=alert]{color:#ffb79b}
</style>
