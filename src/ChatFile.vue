<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import type { Attachment } from './chat'
const props=defineProps<{file:Attachment}>()
const emit=defineEmits<{resize:[]}>()
const root=ref<HTMLElement>()
const url=ref('')
const height=ref(0)
function loaded(event:Event){
  height.value=(event.target as HTMLImageElement).offsetHeight
  emit('resize')
}
const saving=ref(false), progress=ref(0), error=ref('')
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
  }catch{if(run===generation)error.value='Превью недоступно'}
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
  if(!root.value||props.file.size>16*1024*1024||!['image/gif','image/png','image/jpeg','image/webp'].includes(props.file.type))return
  observer=new IntersectionObserver(entries=>{
    if(entries.at(-1)?.isIntersecting)void preview()
    else clear()
  },{rootMargin:'200px'})
  observer.observe(root.value)
})
onBeforeUnmount(()=>{observer?.disconnect();clear();stop?.()})
</script>
<template>
  <div ref="root" class="file-card">
    <img v-if="url" :src="url" :alt="file.name" @load="loaded" @error="clear">
    <div v-else-if="height" :style="{height:height+'px'}" aria-hidden="true"></div>
    <button :disabled="saving" @click="save" title="Сохранить файл">
      <span>{{ file.name }}</span><small>{{ saving?progress+'%':(file.size/1048576).toFixed(2)+' МБ ↓' }}</small>
    </button>
    <small v-if="error">{{ error }}</small>
  </div>
</template>
