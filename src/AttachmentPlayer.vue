<script lang="ts">
// Only one attachment plays at a time, including across gallery and chat.
let stopCurrent: (()=>void) | undefined
</script>
<script setup lang="ts">
import {nextTick,onBeforeUnmount,ref,watch} from 'vue'
import type {Attachment} from './chat'

const props=defineProps<{file:Attachment,type:string,hiddenPlayer?:boolean,saving:boolean,progress:number}>()
const emit=defineEmits<{save:[],resize:[]}>()
const video=props.type.startsWith('video/')
const player=ref<HTMLMediaElement>()
const src=ref(''), loading=ref(false), error=ref('')
const api=window.mediaSpike.chat
let generation=0
function stop(){
  generation++
  if(stopCurrent===stop)stopCurrent=undefined
  loading.value=false
  player.value?.pause()
  if(src.value)api.stopPlayer(src.value)
  src.value=''
}
function fail(){
  if(stopCurrent!==stop)return
  error.value=player.value?.error?.code===2?'Загрузка прервалась. Попробуйте ещё раз.':'Не удалось воспроизвести файл. Сохраните его и откройте в другом плеере.'
  stop()
  emit('resize')
}
async function start(){
  stopCurrent?.()
  stopCurrent=stop
  const attempt=++generation
  error.value=''
  loading.value=true
  try{
    const url=await api.playFile(props.file.id,props.type)
    if(attempt!==generation){api.stopPlayer(url);return}
    src.value=url
    await nextTick()
    if(attempt!==generation)return
    await player.value?.play()
  }catch(e){
    if(attempt!==generation)return
    loading.value=false
    if(e instanceof DOMException && ['NotAllowedError','AbortError'].includes(e.name))return
    fail()
  }
}
watch(()=>props.hiddenPlayer,hidden=>{if(hidden)stop()})
onBeforeUnmount(stop)
</script>
<template>
  <div class="attachment-player">
    <div class="media-heading">
      <button v-if="!src && !loading" class="play" :aria-label="'Воспроизвести '+file.name" title="Воспроизвести" @click="start">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4v16l13-8Z"/></svg>
      </button>
      <button v-else class="stop" title="Закрыть плеер" aria-label="Закрыть плеер" @click="stop">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
      <div class="info"><span :title="file.name">{{ file.name }}</span>
        <small>{{ loading?'Загрузка…':video?'Видео':'Аудио' }} · {{ (file.size/1048576).toFixed(2) }} МБ</small>
      </div>
      <button class="download" :aria-label="'Сохранить '+file.name" title="Сохранить файл" :disabled="saving" @click="emit('save')">
        <template v-if="saving">{{progress}}%</template>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
      </button>
    </div>
    <component v-if="src" :is="video?'video':'audio'" ref="player" :src="src" :aria-label="file.name"
      controls controlslist="nodownload noremoteplayback" playsinline
      @waiting="loading=true" @canplay="loading=false" @playing="loading=false" @pause="loading=false"
      @loadedmetadata="emit('resize')" @error="fail"/>
    <p v-if="error" role="status">{{error}}</p>
  </div>
</template>
<style scoped>
.attachment-player { min-width:0; color-scheme:dark }
.media-heading { display:flex; align-items:center; gap:11px; padding:3px }
.info { min-width:0; flex:1 }
.info span { display:block; font-size:13px; font-weight:600; color:#f0f1f5 }
.info small { display:block; margin-top:3px; font-size:11px }
.media-heading button { display:grid; place-items:center; place-content:center; flex:none; width:36px; height:36px; padding:0; border-radius:50%; background:transparent; color:#a3ebcd; font-size:13px }
.media-heading button:is(.play,.stop) { background:#91e4c4; color:#102820 }
.media-heading button:hover { filter:brightness(1.13) }
.media-heading .download:hover { background:#ffffff12 }
svg { width:20px; height:20px }
audio,video { display:block; width:100%; margin-top:9px; border-radius:8px }
video { background:#08090b; max-height:50vh; object-fit:contain }
video:fullscreen { max-height:none; height:100%; margin:0; border-radius:0 }
p { color:#ffb48c; font-size:12px; margin:6px 4px }
</style>
