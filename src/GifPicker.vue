<script setup lang="ts">
import {ref,watch,computed} from 'vue'
import FavoriteGifPreview from './FavoriteGifPreview.vue'
import {useGifs,type Gif} from './gifs'
const props=defineProps<{disabled:boolean}>()
const emit=defineEmits<{pick:[gif:Gif]}>()
const {items,error,status,refresh,addLink,addFile,remove}=useGifs()
const panel=ref<HTMLElement>(),picker=ref<HTMLInputElement>()
const visible=ref(false), busy=ref(false), link=ref(''),filter=ref('')
const urls=ref(new Map<string,string>())
const failed=ref(new Set<string>())
const matches=computed(()=>items.value.filter(g=>g.name.toLowerCase().includes(filter.value.trim().toLowerCase())))
watch([visible,items],(_,__,cleanup)=>{
  if(!visible.value)return
  const map=new Map<string,string>()
  for(const g of items.value)if(g.blob)map.set(g.key,URL.createObjectURL(g.blob))
  urls.value=map
  cleanup(()=>map.forEach(url=>URL.revokeObjectURL(url)))
})
function open(e:MouseEvent){
  const el=panel.value!
  if(el.matches(':popover-open')){el.hidePopover();return}
  const box=(e.currentTarget as HTMLElement).getBoundingClientRect()
  el.showPopover()
  void refresh()
  el.style.left=Math.max(8,box.right-el.offsetWidth)+'px'
  el.style.bottom=(innerHeight-box.top+10)+'px'
}
async function change(action:()=>Promise<void>){
  error.value=''
  busy.value=true
  try{await action();filter.value='';failed.value.clear()}
  catch(e){error.value=e instanceof Error && e.message==='link'?'Нужна прямая HTTPS-ссылка на .gif.':e instanceof Error && e.message==='file'?'Выберите GIF до 16 МБ.':'Не удалось изменить избранное. Проверьте подключение и лимит в 200 GIF.'}
  finally{busy.value=false}
}
function selectFile(){
  const file=picker.value?.files?.[0]
  if(file)void change(()=>addFile(file,file.name))
  if(picker.value)picker.value.value=''
}
</script>
<template>
  <button class="emoji-trigger gif-trigger" title="Избранные GIF" aria-label="Избранные GIF" @click="open">GIF</button>
  <div ref="panel" class="gif-picker" popover="auto" @toggle="visible=!!panel?.matches(':popover-open')">
    <header><strong>Избранные GIF</strong><small>{{items.length}}</small><button title="Закрыть" @click="panel?.hidePopover()">×</button></header>
    <form @submit.prevent="change(async()=>{await addLink(link);link=''})">
      <input v-model="link" type="url" required placeholder="Ссылка на GIF" aria-label="Ссылка на GIF" :disabled="busy">
      <button :disabled="busy || !link.trim()">Добавить</button>
      <button type="button" :disabled="busy" @click="picker?.click()">＋ Файл</button>
      <input ref="picker" hidden type="file" accept="image/gif,.gif" @change="selectFile">
    </form>
    <p v-if="error" role="alert">{{error}}</p>
    <input v-if="items.length>6" v-model="filter" type="search" placeholder="Поиск по названию" aria-label="Поиск GIF">
    <div v-if="visible && matches.length" class="gif-grid">
      <div v-for="g in matches" :key="g.key" class="gif-tile">
        <button class="gif-send" :disabled="props.disabled || busy" :title="'Отправить · '+g.name" @click="panel?.hidePopover();emit('pick',g)">
          <FavoriteGifPreview v-if="g.favoriteID && g.source" :key="g.source" :id="g.source" :name="g.name" />
          <img v-else-if="!failed.has(g.key)" loading="lazy" referrerpolicy="no-referrer" :src="g.href || urls.get(g.key)" :alt="g.name" @error="failed.add(g.key)">
          <span v-else>{{g.name}}</span>
          <small v-if="g.href">↗</small>
        </button>
        <button class="remove-gif" :disabled="busy" title="Убрать из избранного" aria-label="Убрать из избранного" @click="change(()=>remove(g.key))">★</button>
      </div>
    </div>
    <p v-else>{{items.length?'Ничего не найдено':'Нажмите ☆ на GIF в чате или добавьте свою по ссылке или файлом.'}}</p>
    <footer>{{status}} · {{items.length?'Нажмите на GIF для отправки':'Файлы до 16 МБ'}}</footer>
    <footer v-if="link">Превью по ссылке загружается с внешнего сайта.</footer>
  </div>
</template>
<style scoped>
.chat button.gif-trigger { font:bold 11px system-ui; border:1.5px solid currentColor; height:20px; padding:0 }
.gif-picker { position:fixed; inset:auto; margin:0; width:min(390px,94vw); max-height:72vh; overflow:auto; padding:14px; border:1px solid #393c46; border-radius:15px; background:#1e2026; color:#f1f3f6; box-shadow:0 12px 40px #0008; font-size:13px }
header,form { display:flex; align-items:center; gap:7px; margin-bottom:11px }
header strong { font-size:15px }
header button { margin-left:auto; font-size:20px }
input { background:#14161a; padding:9px; border:1px solid #363943; border-radius:8px; width:100%; min-width:0 }
form button { flex:none; background:#30473f; color:var(--accent); border-radius:7px; padding:9px }
.gif-grid { margin-top:10px; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; max-height:36vh; overflow:auto }
.gif-tile { position:relative; aspect-ratio:1.25; overflow:hidden; background:#141619; border-radius:8px }
.gif-send,img { display:block; width:100%; height:100%; padding:0; object-fit:cover; overflow-wrap:anywhere }
.gif-send:hover { opacity:.76 }
.gif-send small,.remove-gif { position:absolute; border-radius:7px; background:#101217cc }
.gif-send small { bottom:4px; left:4px; padding:2px 6px }
.gif-picker .remove-gif { top:4px; right:4px; width:25px; height:25px; color:#ffce60; background:#101217cc }
footer,header small,p { color:#aab1be }
footer { margin-top:11px; font-size:11px }
p[role=alert] { color:#ffb48c }
</style>
