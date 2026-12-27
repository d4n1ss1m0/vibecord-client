<script setup lang="ts">
import {nextTick,ref} from 'vue'
import type {Emojis} from './chat'
const props=defineProps<{server?:string,catalog:Emojis,admin:boolean}>()
const emit=defineEmits<{pick:[token:string,message:string],added:[]}>()
const panel=ref<HTMLElement>()
const target=ref('')
const editing=ref(false)
const name=ref(''),image=ref(''),error=ref('')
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
async function prepare(event:Event){
  const file=(event.target as HTMLInputElement).files?.[0]
  image.value=error.value=''
  if(!file)return
  busy.value=true
  try{
    if(!['image/png','image/webp','image/jpeg'].includes(file.type)||file.size>5242880)throw Error()
    const img=await createImageBitmap(file)
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=64
    const scale=64/Math.max(img.width,img.height)
    const w=img.width*scale,h=img.height*scale
    canvas.getContext('2d')!.drawImage(img,(64-w)/2,(64-h)/2,w,h)
    img.close()
    image.value=canvas.toDataURL('image/png').split(',')[1]
  }catch{error.value='Выберите PNG, JPEG или WebP до 5 МБ.'}
  finally{busy.value=false}
}
async function add(){
  if(!image.value || busy.value || !/^[a-z0-9_]{2,32}$/.test(name.value))return
  busy.value=true
  try{
    await window.mediaSpike.chat.addEmoji(name.value,image.value,props.server)
    emit('added')
    name.value=image.value=error.value=''
    editing.value=false
  }catch(e){
    error.value=String(e).includes('409')?'Имя занято или достигнут лимит в 64 эмодзи.':String(e).includes('429')?'Слишком много загрузок. Попробуйте позже.':'Не удалось добавить эмодзи. Проверьте права и версию сервера.'
  }finally{busy.value=false}
}
defineExpose({open,close:()=>panel.value?.hidePopover()})
</script>
<template>
  <div ref="panel" class="emoji-panel" popover="auto" role="dialog" aria-label="Эмодзи">
    <header><strong>{{editing?'Новый эмодзи':target?'Добавить реакцию':'Эмодзи'}}</strong>
      <button v-if="admin" @click="editing=!editing">{{editing?'Назад':'+ Добавить'}}</button>
    </header>
    <form v-if="editing" @submit.prevent="add">
      <label class="upload"><img v-if="image" :src="'data:image/png;base64,'+image" alt="Превью">
        {{image?'Заменить картинку':'Выбрать картинку'}}<input type="file" accept="image/png,image/webp,image/jpeg" :disabled="busy" @change="prepare">
      </label>
      <label>Имя эмодзи<input v-model="name" class="text-input" placeholder="например, cat_jam" required pattern="[a-z0-9_]{2,32}" maxlength="32"></label>
      <small>2–32 символа · a–z, 0–9 и _</small>
      <button class="submit" :disabled="busy||!image||!/^[a-z0-9_]{2,32}$/.test(name)">Добавить на сервер</button>
      <small v-if="error" role="alert">{{error}}</small>
    </form>
    <div v-else class="grid">
      <template v-if="Object.keys(catalog.custom).length">
        <small>На сервере</small>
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
.grid small {grid-column:1/-1;color:#aab1bf;padding:6px}
.grid button {display:grid;place-items:center;min-width:0;height:39px;background:none;border-radius:8px;font-size:23px;padding:0}
.grid button:hover,.grid button:focus-visible {background:#3a404a}
.grid img {width:27px;height:27px}
form {padding:15px;display:grid;gap:10px}
.upload {display:flex;align-items:center;justify-content:center;gap:12px;cursor:pointer;height:79px;border:1px dashed #646976;border-radius:9px}
.upload img {width:52px}
.upload input {width:1px;opacity:0}
.upload:focus-within {outline:1px solid #9deaca}
.text-input {margin-top:5px;width:100%}
.submit {background:#97e6c6;color:#17342b;padding:9px;border-radius:7px}
</style>
