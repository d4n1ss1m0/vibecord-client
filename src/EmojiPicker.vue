<script setup lang="ts">
import {nextTick,ref,shallowRef,watchEffect} from 'vue'
import {prepareEmoji,type EmojiImage} from './emojiImage'
import type {Emojis} from './chat'
const props=defineProps<{server:string,serverName?:string,catalog:Emojis,admin:boolean}>()
const emit=defineEmits<{pick:[token:string,message:string],added:[]}>()
const panel=ref<HTMLElement>()
const target=ref('')
const editing=ref(false)
const name=ref(''),image=shallowRef<EmojiImage>(),error=ref('')
const preview=ref<HTMLCanvasElement>()
watchEffect(cleanup=>{
  const animation=image.value?.animation,ctx=preview.value?.getContext('2d')
  if(!animation || !ctx)return
  let index=0,timer:number
  function draw(){
    ctx!.putImageData(animation!.frames[index],0,0)
    timer=window.setTimeout(draw,animation!.delays[index])
    index=(index+1)%animation!.frames.length
  }
  draw()
  cleanup(()=>window.clearTimeout(timer))
})
const busy=ref(false)
async function open(event:MouseEvent,id=''){
  const anchor=(event.currentTarget as HTMLElement).getBoundingClientRect()
  target.value=id
  editing.value=false
  error.value=''
  await nextTick()
  const el=panel.value!
  el.showPopover()
  el.style.left=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,anchor.right-el.offsetWidth))+'px'
  el.style.top=Math.max(8,Math.min(innerHeight-el.offsetHeight-8,anchor.top>el.offsetHeight+12?anchor.top-el.offsetHeight-6:anchor.bottom+6))+'px'
}
function pick(value:string){
  panel.value?.hidePopover()
  emit('pick',value,target.value)
}
function choose(event:Event){
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(file)void prepare(file)
}
async function prepare(source:File){
  if(busy.value)return
  busy.value=true
  image.value=undefined
  error.value=''
  try{
    image.value=await prepareEmoji(source)
    const suggestion=source.name.toLowerCase().replace(/\.[^.]+$/,'').replace(/[^a-z0-9_]+/g,'_').slice(0,32)
    if(!name.value && suggestion.length>=2)name.value=suggestion
  }catch(e){
    const reason=e instanceof Error?e.message:''
    error.value=reason==='duration'?'Выберите GIF длительностью до 10 секунд.':
      reason==='limit'?'Слишком большой файл или слишком много кадров. Выберите GIF попроще или картинку до 5 МБ.':
      'Не удалось прочитать изображение. Выберите GIF, PNG, JPEG или WebP.'
  }finally{busy.value=false}
}
async function add(){
  if(!image.value || busy.value || !/^[a-z0-9_]{2,32}$/.test(name.value))return
  busy.value=true
  try{
    const animation=image.value.animation
    let bytes:string|Uint8Array=image.value.png
    if(animation){
      const pixels=new Uint8Array(animation.frames.length*16384)
      animation.frames.forEach((frame,i)=>pixels.set(frame.data,i*16384))
      bytes=pixels
    }
    await window.mediaSpike.chat.addEmoji(name.value,bytes,props.server,animation?.delays)
    emit('added')
    name.value=error.value=''
    image.value=undefined
    editing.value=false
  }catch(e){
    error.value=image.value?.animation && String(e).includes('400')?'Для анимации обновите сервер до версии 0.17.0.':String(e).includes('409')?'Имя занято или достигнут лимит в 64 эмодзи.':String(e).includes('429')?'Слишком много загрузок. Попробуйте позже.':'Не удалось добавить эмодзи. Проверьте права и версию сервера.'
  }finally{busy.value=false}
}
defineExpose({open,close:()=>panel.value?.hidePopover()})
</script>
<template>
  <div ref="panel" class="emoji-panel" popover="auto" @toggle="!panel?.matches(':popover-open') && (editing=false)" role="dialog" aria-label="Эмодзи">
    <header><strong>{{editing?'Новый эмодзи':target?'Добавить реакцию':'Эмодзи'}}</strong>
      <button v-if="admin" :disabled="busy" @click="editing=!editing">{{editing?'Назад':'+ Добавить'}}</button>
    </header>
    <form v-if="editing" @submit.prevent="add">
      <small v-if="serverName" class="scope" :title="serverName">Сервер · {{ serverName }}</small>
      <label class="upload"><canvas v-if="image?.animation" ref="preview" width="64" height="64" aria-label="Предпросмотр анимации"></canvas>
        <img v-else-if="image" :src="'data:image/png;base64,'+image.png" alt="Превью">
        {{image?'Заменить файл':'Выбрать файл эмодзи'}}<input type="file" accept="image/png,image/webp,image/jpeg,image/gif" :disabled="busy" @change="choose">
      </label>
      <small>Анимированные GIF до 16 МБ и 10 секунд. PNG, JPEG и WebP до 5 МБ.</small>
      <label>Имя эмодзи<input v-model="name" class="text-input" placeholder="например, cat_jam" required pattern="[a-z0-9_]{2,32}" maxlength="32"></label>
      <small>2–32 символа · a–z, 0–9 и _</small>
      <button class="submit" :disabled="busy||!image||!/^[a-z0-9_]{2,32}$/.test(name)">Добавить на сервер</button>
      <small v-if="error" role="alert">{{error}}</small>
    </form>
    <div v-else class="grid">
      <template v-if="Object.keys(catalog.custom).length">
        <small class="scope" :title="serverName">{{serverName || 'На сервере'}}</small>
        <button v-for="(data,key) in catalog.custom" :key="key" :title="':'+key+':'" @click="pick(':'+key+':')"><img :src="'data:image/png;base64,'+data" :alt="':'+key+':'"></button>
      </template>
      <small>Стандартные</small>
      <button v-for="emoji in catalog.standard" :key="emoji" @click="pick(emoji)">{{emoji}}</button>
    </div>
  </div>
</template>
<style scoped>
.emoji-panel {position:fixed;inset:auto;margin:0;padding:0;width:min(326px,95vw);height:min(352px,80vh);border:1px solid #41434f;border-radius:14px;background:#202228;color:#f1f2f6;box-shadow:0 12px 38px #0007;font:14px system-ui}
header {display:flex;align-items:center;justify-content:space-between;padding:12px 15px;border-bottom:1px solid #353842}
header button {color:#96e6c6;background:none;font-size:12px}
.grid {display:grid;grid-template-columns:repeat(7,1fr);padding:10px;height:calc(100% - 46px);overflow:auto;align-content:start}
.scope {overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:100%;min-width:0}
.grid small {grid-column:1/-1;color:#aab1bf;padding:6px}
.grid button {display:grid;place-items:center;min-width:0;height:39px;background:none;border-radius:8px;font-size:23px;padding:0}
.grid button:hover,.grid button:focus-visible {background:#3a404a}
.grid img {width:27px;height:27px}
form {padding:12px;display:grid;gap:7px}
form small {font-size:11px;color:#b9bfcc}
form [role=alert] {color:#ffb19a}
.upload {display:flex;align-items:center;justify-content:center;gap:12px;cursor:pointer;height:66px;border:1px dashed #646976;border-radius:9px}
.upload img {width:52px}
.upload input {width:1px;opacity:0}
.upload:focus-within {outline:1px solid #9deaca}
.text-input {margin-top:5px;width:100%}
.submit {background:#97e6c6;color:#17342b;padding:9px;border-radius:7px}
</style>
