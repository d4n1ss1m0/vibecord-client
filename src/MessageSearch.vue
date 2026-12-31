<script setup lang="ts">
import {nextTick, onBeforeUnmount, reactive, ref, watch} from 'vue'
import type {Channel, Member, Message} from './chat'
import type {GalleryKind} from './chatFormat'
import {searchRequest, type SearchRequest} from './search'
import VoiceIcon from './VoiceIcon.vue'

const props=defineProps<{channel:Channel, channels:Channel[], members:Member[]}>()
const emit=defineEmits<{jump:[channel:string,id:string]}>()
const dialog=ref<HTMLDialogElement>(), field=ref<HTMLInputElement>()
const text=ref(''), error=ref(''), busy=ref(false), more=ref(false), searched=ref(false)
const rows=ref<Message[]>([])
const defaults=()=>({channel:'',author:'',kind:'' as GalleryKind|'',from:'',through:''})
const filters=reactive(defaults())
const stamp=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'})
let generation=0
function clearResults(){
  generation++
  rows.value=[]
  busy.value=more.value=searched.value=false
  error.value=''
}
watch([text,filters],clearResults,{flush:'sync'})
onBeforeUnmount(clearResults)
async function open(){
  dialog.value?.showModal()
  await nextTick()
  field.value?.focus()
}
async function search(append=false){
  if (busy.value) return
  if (!append) clearResults()
  let input:SearchRequest
  try { input=searchRequest(text.value,props.channel,props.channels,filters) }
  catch(e){error.value=(e as Error).message;return}
  if (append) input.before=rows.value.at(-1)?.id
  const run=++generation
  busy.value=true
  error.value=''
  try {
    const page=await window.mediaSpike.chat.search(input)
    if(run!==generation)return
    rows.value.push(...page.messages)
    more.value=page.more
    searched.value=true
  } catch(e) {
    if(run===generation)error.value=/HTTP 40[45]/.test(String(e))?'Для поиска нужен сервер VibeCord 0.14.0 или новее.':'Не удалось выполнить поиск. Попробуйте ещё раз.'
  } finally { if(run===generation)busy.value=false }
}
function go(m:Message){
  dialog.value?.close()
  emit('jump',m.channel,m.id)
}
</script>

<template>
  <button class="members-toggle" aria-label="Поиск сообщений" title="Поиск сообщений" aria-haspopup="dialog" @click="open"><VoiceIcon name="search"/></button>
  <Teleport to="body">
    <dialog ref="dialog" aria-label="Поиск сообщений" closedby="any" @close="clearResults">
      <div class="panel">
        <header><strong>Поиск сообщений</strong><span>{{channel.kind==='dm'?'@ '+channel.name:'На сервере'}}</span>
          <button aria-label="Закрыть поиск" @click="dialog?.close()">×</button>
        </header>
        <form @submit.prevent="search()">
          <div class="bar">
            <input ref="field" v-model="text" type="search" maxlength="200" aria-label="Текст сообщения" placeholder="Текст сообщения или название файла">
            <button type="submit" :disabled="busy">Найти</button>
          </div>
          <div class="fields">
            <label v-if="channel.kind!=='dm'">Канал<select v-model="filters.channel"><option value="">Все каналы</option><option v-for="c in channels" :key="c.id" :value="c.id"># {{c.name}}</option></select></label>
            <label>Автор<select v-model="filters.author"><option value="">Все авторы</option><option v-for="m in members" :key="m.id" :value="'@'+m.username">{{m.nickname}} (@{{m.username}})</option></select></label>
            <label>Содержит<select v-model="filters.kind"><option value="">Любой тип</option><option value="pictures">Картинки</option><option value="gif">GIF</option><option value="links">Ссылки</option><option value="files">Файлы</option></select></label>
            <label>С<input v-model="filters.from" type="date"></label>
            <label>По<input v-model="filters.through" type="date"></label>
          </div>
          <div class="tips"><span>от:ник {{channel.kind==='dm'?'':'в:общий '}}с:25.12.2026 до:26.12.2026 есть:картинка</span>
            <button type="button" @click="text='';Object.assign(filters,defaults());clearResults()">Сбросить</button>
          </div>
        </form>
        <div class="results">
          <button v-for="m in rows" :key="m.id" class="result" @click="go(m)">
            <span class="meta"><b>{{m.author.nickname}}</b><span v-if="channel.kind!=='dm'"># {{channels.find(c=>c.id===m.channel)?.name}}</span><time>{{stamp.format(new Date(m.created_at))}}</time></span>
            <span class="excerpt">{{m.text==='📎' && m.file?'':m.text}}</span>
            <span v-if="m.file" class="filename">{{[m.file,...(m.extra_files ?? [])].map(f=>f.name).join(' · ')}}</span>
          </button>
          <p v-if="error" role="alert">{{error}}</p>
          <p v-else-if="busy" role="status">Ищем…</p>
          <p v-else-if="searched && !rows.length" role="status">Ничего не найдено</p>
          <button v-if="more && !busy" class="more" @click="search(true)">Показать ещё</button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog { width:min(850px,95vw); padding:0; border:1px solid #373942; border-radius:16px; color:#eceef4; background:#1b1d23; overflow:hidden; box-shadow:0 20px 70px #0007 }
dialog::backdrop { background:#08090dbf }
.panel { display:flex; flex-direction:column; max-height:86vh }
header,.bar,.fields,.tips,.meta { display:flex; align-items:center; gap:10px }
header { padding:18px 22px 12px; font-size:18px }
header span,.meta,.tips,label,p { color:#abb1bf; font-size:12px }
button { background:transparent; color:var(--accent); border-radius:8px }
header button { margin-left:auto; font-size:24px; color:#bec2cc }
form { padding:0 22px 14px }
input,select { width:100%; min-width:0; font-size:13px; border:1px solid #383b45; background:#13151a; border-radius:8px; padding:8px; color:#eee; height:36px }
input:focus,select:focus { outline:1px solid var(--accent) }
.bar input { height:40px; font-size:15px; padding-left:12px }
.bar button { background:var(--accent); color:#102820; font-weight:650; padding:0 24px; height:40px }
.fields { margin:14px 0; flex-wrap:wrap }
label { flex:1 1 124px; min-width:0; display:grid; gap:5px }
.tips { justify-content:space-between; flex-wrap:wrap }
.results { overflow:auto; padding:0 14px }
.result { display:block; width:100%; padding:13px 10px; text-align:left; color:inherit; font-size:14px; overflow-wrap:anywhere; border-top:1px solid #30333b }
.result:hover,header button:hover { background:#292d35 }
.meta { flex-wrap:wrap; margin-bottom:5px }
.meta b { color:#e4e6ed; font-size:14px }
time { margin-left:auto }
.excerpt { display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; white-space:pre-wrap }
.filename { color:var(--accent) }
.more,p { display:block; margin:16px auto; text-align:center }
[role=alert] { color:#ffb48c }
</style>
