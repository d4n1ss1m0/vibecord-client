<script setup lang="ts">
import {computed,ref} from 'vue'
import {useGifs} from './gifs'
import type {Attachment} from './chat'
const props=defineProps<{href?:string,file?:Attachment,blob?:Blob}>()
const library=useGifs()
const key=computed(()=>props.href||props.file?.sha256||'')
const active=computed(()=>library.items.value.some(g=>g.key===key.value))
const label=computed(()=>active.value?'Убрать GIF из избранного':'Добавить GIF в избранное')
const busy=ref(false),failed=ref(false)
async function toggle(){
  busy.value=true
  failed.value=false
  try{
    if(active.value)await library.remove(key.value)
    else if(props.href)await library.addLink(props.href)
    else if(props.file&&props.blob)await library.addFile(props.blob,props.file.name,props.file)
  }catch{failed.value=true}
  finally{busy.value=false}
}
</script>
<template>
  <button type="button" class="gif-star" :aria-pressed="active" :disabled="busy" :title="failed?'Не удалось изменить избранное':label" :aria-label="label" @click.stop="toggle">
    <span v-if="failed">!</span>
    <svg v-else viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" :fill="active?'currentColor':'none'"><path d="m12 2 3 6.4 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1Z"/></svg>
  </button>
</template>
<style scoped>
button.gif-star { display:inline-grid; place-items:center; vertical-align:middle; width:30px; height:30px; padding:0; border-radius:8px; background:#101217cc; color:white }
button.gif-star:hover,button.gif-star[aria-pressed=true] { color:#ffce60 }
</style>
