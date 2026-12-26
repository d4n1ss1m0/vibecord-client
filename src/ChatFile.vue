<script setup lang="ts">
import ChatImage from './ChatImage.vue'
import { onMounted, onBeforeUnmount, ref } from 'vue'
import type { Attachment } from './chat'
const props=defineProps<{file:Attachment,gallery?:boolean}>()
const emit=defineEmits<{resize:[]}>()
const root=ref<HTMLElement>()
const url=ref('')
const height=ref(0)
const inline=ref(props.file.size<=16*1024*1024 && ['image/gif','image/png','image/jpeg','image/webp'].includes(props.file.type))
function unavailable(){
  observer?.disconnect()
  clear()
  inline.value=false
  error.value='Превью недоступно'
}
function loaded(event:Event){
  height.value=(event.target as HTMLImageElement).offsetHeight
  emit('resize')
}
const saving=ref(false), progress=ref(0), error=ref('')
let viewing=false, nearby=false
function setViewing(open:boolean){
  viewing=open
  if (!open && !nearby) clear()
}
let generation=0
let observer:IntersectionObserver|undefined
let stop:(()=>void)|undefined
function clear(){
  generation++
  if(url.value)URL.revokeObjectURL(url.value)
  url.value=''
}
async function preview(){
  const run=++generation
  try{
    const data=await window.mediaSpike.chat.file(props.file.id,null)
    if(run===generation)url.value=URL.createObjectURL(new Blob([data],{type:props.file.type}))
  }catch{if(run===generation)unavailable()}
}
async function save(){
  if(saving.value)return
  saving.value=true
  error.value=''
  progress.value=0
  stop=window.mediaSpike.chat.onProgress((id,n)=>{if(id===props.file.id)progress.value=n})
  try{await window.mediaSpike.chat.file(props.file.id,props.file.name)}
  catch{error.value='Не удалось сохранить. Выберите новое имя файла.'}
  finally{stop?.();saving.value=false}
}
onMounted(()=>{
  if(!root.value || !inline.value)return
  observer=new IntersectionObserver(entries=>{
    nearby=!!entries.at(-1)?.isIntersecting
    if(nearby && !url.value)void preview()
    else if(!nearby && !viewing)clear()
  },{root:root.value.closest('.chat-history, .gallery-scroll'),rootMargin:props.gallery?'0px':'200px'})
  observer.observe(root.value)
})
onBeforeUnmount(()=>{observer?.disconnect();clear();stop?.()})
</script>
<template>
  <div ref="root" :style="inline && !gallery && height ? {minHeight:height+'px'} : undefined" :class="inline ? 'chat-image' : 'file-card'">
    <template v-if="inline">
      <ChatImage v-if="url" :src="url" :alt="file.name" @load="loaded" @error="unavailable" @viewing="setViewing"/>
      <div v-else :style="{height:(height || 36)+'px'}" aria-hidden="true"></div>
      <button v-if="url" class="save-image" :disabled="saving" @click="save" title="Сохранить изображение" :aria-label="'Сохранить '+file.name">
        <span v-if="saving">{{progress}}%</span>
        <svg v-else viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>
        </svg>
      </button>
    </template>
    <button v-else :disabled="saving" @click="save" title="Сохранить файл">
      <span>{{ file.name }}</span><small>{{ saving?progress+'%':(file.size/1048576).toFixed(2)+' МБ ↓' }}</small>
    </button>
    <small v-if="error" role="status">{{ error }}</small>
  </div>
</template>
<style scoped>
.chat-image { position:relative; width:fit-content; min-width:1px; max-width:min(100%,400px); margin-top:5px }
.chat-image .save-image { position:absolute; top:6px; right:6px; display:grid; place-items:center; min-width:30px; height:30px; background:#101217cc; color:white; border-radius:8px; opacity:0; transition:opacity .12s; font-size:12px }
.chat-image:hover .save-image,.save-image:focus-visible,.save-image:disabled { opacity:1 }
.chat-image small { display:block; color:#ffb48c }
</style>
