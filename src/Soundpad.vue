<script setup lang="ts">
import {ref, reactive, watch, onBeforeUnmount} from 'vue'
import VoiceIcon from './VoiceIcon.vue'
import {padVolume, prepareSound, soundFilter, sampleRate, type Clip, type PadMix} from './soundpad'
import {padPlayer} from './pad-player'

const props=defineProps<{serverName?:string,room:string,join:string,user:string,people:{id:string,name:string}[],output:string,volume:number,deaf:boolean}>()
const api=window.mediaSpike.chat
const dialog=ref<HTMLDialogElement>()
const picker=ref<HTMLInputElement>()
const clips=ref<Clip[]>([])
const message=ref(''), busy=ref(false), name=ref(''), deleting=ref('')
const draft=ref<Uint8Array>()
const key='vibecord.soundpad.'+props.user
const mix=reactive<PadMix>({muted:false,master:0.6,levels:{}})
try {
  const saved=JSON.parse(localStorage.getItem(key)??'null')
  if(saved && typeof saved.master==='number' && saved.levels && typeof saved.levels==='object'){
    mix.master=saved.master
    mix.muted=!!saved.muted
    mix.levels=saved.levels
  }
} catch {}
const gain=(sender:string,id:string)=>padVolume(mix,props.deaf,props.volume,sender,id)
const player=padPlayer(id=>api.pad(props.room,props.join,'get',id),gain,()=>props.output)
watch(mix,()=>{
  try {localStorage.setItem(key,JSON.stringify(mix))} catch {}
  if(mix.muted||!mix.master) player.stop()
  else player.update()
})
watch(()=>[props.deaf,props.volume],()=>props.deaf||!props.volume?player.stop():player.update())
watch(()=>props.output,player.reset)
const accept=soundFilter(props.room,props.join)
const unsubscribe=api.onSound(event=>{
  if(accept(event)) void player.play(event.user_id,event.clip_id).catch(()=>{message.value='Не удалось воспроизвести звук.'})
})
onBeforeUnmount(()=>{unsubscribe();player.reset()})

async function refresh(){
  clips.value=await api.pad(props.room,props.join,'list')
}
async function manage(action:()=>Promise<void>){
  if(busy.value) return
  busy.value=true
  message.value=''
  try {await action()} catch(error){
    const why=String(error)
    message.value=why.includes('409')?'Библиотека заполнена. Удалите лишние звуки.':
      why.includes('429')?'Достигнут лимит загрузок. Попробуйте позже.':
      why.includes('403')?'Дождитесь подключения к голосовому каналу.':'Саундпад недоступен. Проверьте подключение и версию сервера.'
  } finally {busy.value=false}
}
function open(){
  dialog.value?.showModal()
  void manage(refresh)
}
defineExpose({open})
async function choose(e:Event){
  const input=e.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(!file || busy.value) return
  draft.value=undefined
  busy.value=true
  message.value=''
  try{
    draft.value=await prepareSound(file)
    name.value=file.name.replace(/\.[^.]+$/,'').slice(0,32)
  }catch{message.value='Выберите аудиофайл до 5 МБ и до 10 секунд.'}
  finally{busy.value=false}
}
function upload(){
  void manage(async()=>{
    if(!draft.value||!name.value.trim()) return
    await api.pad(props.room,props.join,'upload',undefined,{name:name.value.trim(),pcm:draft.value})
    draft.value=undefined
    await refresh()
  })
}
function remove(id:string){
  void manage(async()=>{
    await api.pad(props.room,props.join,'delete',id)
    deleting.value=''
    await refresh()
  })
}
async function send(id:string){
  message.value=''
  try{await api.pad(props.room,props.join,'play',id)}
  catch(e){message.value=String(e).includes('429')?'Лимит 10 запусков. Ещё один через секунду.':'Звук недоступен. Обновите список.'}
}
function preview(id:string,bytes?:Uint8Array){
  message.value=''
  if(!gain('',id)){message.value='Для проверки включите звук и наушники.';return}
  void player.play('',id,bytes).catch(()=>{message.value='Не удалось воспроизвести звук.'})
}
function shortcut(e:KeyboardEvent){
  if(e.defaultPrevented || e.target instanceof HTMLInputElement || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !/^[1-9]$/.test(e.key))return
  const clip=clips.value[Number(e.key)-1]
  if(clip&&!e.repeat){e.preventDefault();void send(clip.id)}
}
function muteSender(id:string){
  const key='user:'+id
  if(mix.levels[key]===0) mix.levels[key]=mix.levels['restore:'+id]||1
  else{
    mix.levels['restore:'+id]=mix.levels[key]??1
    mix.levels[key]=0
  }
}
function level(key:string,event:Event){
  mix.levels[key]=(event.target as HTMLInputElement).valueAsNumber
}
</script>
<template>
  <dialog ref="dialog" class="pad" aria-label="Саундпад" @keydown="shortcut" @close="deleting=''">
    <header><VoiceIcon name="soundpad"/><strong>Саундпад<small v-if="serverName" class="library" :title="serverName">{{serverName}}</small></strong><small>{{clips.length}} / 32</small>
      <button title="Обновить список" :disabled="busy" @click="manage(refresh)"><VoiceIcon name="updates"/></button>
      <button aria-label="Закрыть" @click="dialog?.close()">✕</button>
    </header>
    <div class="mix">
      <button :aria-pressed="mix.muted" :title="mix.muted?'Включить звуки':'Отключить звуки'" @click="mix.muted=!mix.muted"><VoiceIcon :name="mix.muted?'muted':'headphones'"/></button>
      <label>У меня <input v-model.number="mix.master" aria-label="Громкость саундпада" type="range" min="0" max="1" step=".01" :disabled="mix.muted"/>{{mix.muted?'Выкл.':Math.round(mix.master*100)+'%'}}</label>
      <button @click="player.stop">Остановить у меня</button>
    </div>
    <details v-if="people.length"><summary>Громкость по участникам</summary>
      <div class="sender" v-for="p in people" :key="p.id">
        <button :title="(mix.levels['user:'+p.id]===0?'Включить звуки от ':'Отключить звуки от ')+p.name" :aria-pressed="mix.levels['user:'+p.id]===0" @click="muteSender(p.id)">
          <VoiceIcon :name="mix.levels['user:'+p.id]===0?'muted':'speaker'"/>
        </button>
        <label><span>{{p.name}}</span>
        <input type="range" min="0" max="1" step=".01" :value="mix.levels['user:'+p.id]??1" @input="level('user:'+p.id,$event)"/>
        {{Math.round((mix.levels['user:'+p.id]??1)*100)}}%
        </label>
      </div>
    </details>
    <p>Нажмите на звук или клавишу 1–9, чтобы его услышал канал. Наушники — для проверки у себя.</p>
    <p v-if="message" role="alert">{{message}}</p>
    <div class="tiles">
      <article v-for="(clip,i) in clips" :key="clip.id">
        <button class="play" @click="send(clip.id)"><kbd v-if="i<9">{{i+1}}</kbd><VoiceIcon name="soundpad"/><span>{{clip.name}}</span></button>
        <div v-if="deleting===clip.id"><button class="danger" @click="remove(clip.id)">Удалить?</button><button @click="deleting=''">Отмена</button></div>
        <div v-else>
          <button :title="'Послушать у себя · '+(clip.samples/sampleRate).toFixed(1)+' с'" @click="preview(clip.id)"><VoiceIcon name="headphones"/></button>
          <input type="range" :aria-label="'Громкость '+clip.name" min="0" max="1" step=".01" :value="mix.levels['clip:'+clip.id]??1" @input="level('clip:'+clip.id,$event)"/>
          <button v-if="clip.manage" title="Удалить звук" @click="deleting=clip.id"><VoiceIcon name="trash"/></button>
        </div>
      </article>
    </div>
    <footer v-if="draft">
      <input v-model="name" maxlength="32" placeholder="Название звука"/>
      <button title="Проверить у себя" @click="preview('',draft)"><VoiceIcon name="headphones"/></button>
      <button class="add" :disabled="busy||!name.trim()" @click="upload">Добавить</button>
      <button :disabled="busy" aria-label="Отменить" @click="draft=undefined">✕</button>
    </footer>
    <footer v-else>
      <button class="add" :disabled="busy||clips.length>=32" @click="picker?.click()">＋ Добавить звук</button>
      <input ref="picker" hidden type="file" accept="audio/*" @change="choose"/>
      <small>{{busy?'Загрузка…':'До 10 секунд · до 5 МБ'}}</small>
    </footer>
  </dialog>
</template>
<style scoped>
.pad{margin:auto;width:min(540px,94vw);max-height:85vh;overflow:auto;background:#202228;color:#f2f4f7;border:1px solid #393d47;border-radius:18px;padding:18px;box-shadow:0 20px 70px #0008;font:13px system-ui}
.pad::backdrop{background:#07090c88}
header,footer,.mix,.sender,label,article div,button{display:flex;align-items:center;gap:8px}
strong{font-size:17px;flex:1;min-width:0}
.library{display:block;font:500 13px system-ui;color:#89dfbf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
small,p,summary{color:#afb6c4}
p{line-height:1.5;margin:12px 0}
.sender{margin:6px 0}
summary{cursor:pointer;margin:10px 0}
button{color:#d8dfe8;background:#31353e;border-radius:8px;justify-content:center;padding:7px;min-height:30px;font:600 12px system-ui}
button:hover{background:#414753}
button:disabled{opacity:.5}
button[aria-pressed=true],.danger,[role=alert]{color:#ff988f}
svg{width:17px;height:17px}
header>svg,.play svg{color:#89dfbf}
.mix{margin-top:14px}
label,input{flex:1;min-width:0}
input[type=range]{accent-color:#89dfbf;width:70px}
span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
label span{width:35%}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px}
article{min-width:0;border-radius:12px;background:#2c3038;padding:5px}
.play{position:relative;flex-direction:column;width:100%;padding:12px;background:#343a43}
kbd{position:absolute;left:8px;top:6px;color:#aab3c1}
article div{gap:4px;margin-top:4px}
article div button{background:transparent;padding:5px}
article div button:hover{background:#ffffff12}
footer{padding-top:14px}
.add{background:#91e2c3;color:#132c25;padding:9px 13px}
.add:hover{background:#adf2d8}
footer input:not([hidden]){background:#17191e;color:white;border:1px solid #424856;border-radius:8px;padding:9px}
</style>
