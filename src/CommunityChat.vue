<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, toRef, watch } from 'vue'
import { type VoiceInvite, completion, mergeMessages, suggestions, type Draft, type Reaction, type Emojis, type Reply, type Channel, type Member, type Message } from './chat'
import { useTyping } from './typing'
import GifPicker from './GifPicker.vue'
import {useGifs,type Gif} from './gifs'
import EmojiPicker from './EmojiPicker.vue'
import AvatarFace from './AvatarFace.vue'
import ChatText from './ChatText.vue'
import { continued } from './chatFormat'
import ChatFile from './ChatFile.vue'
import DraftAttachment from './DraftAttachment.vue'
import VoiceInviteCard from './VoiceInviteCard.vue'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{ rooms:Channel[],activeRoom:string,busy:boolean,serverName?:string, canManage:boolean, user:Member, members:Member[], visible:boolean, channel:Channel, drafts:Map<string,Draft> }>()
const emit = defineEmits<{ forward:[message:Message],joinVoice:[invite:VoiceInvite],changed:[], profile:[event:MouseEvent,id:string] }>()
const memberIDs=computed(()=>new Map(props.members.map(p=>[p.username.toLowerCase(),p.id])))
function showMention(event:MouseEvent,username:string){
  const id=memberIDs.value.get(username)
  if(id)emit('profile',event,id)
}
const authorName=(m:Message)=>props.members.find(p=>p.id===m.author.id)?.nickname ?? m.author.nickname
const recent = ref<Message[]>([])
const archive = ref<Message[] | null>(null)
const messages = computed(() => archive.value ?? recent.value)
const grouped = computed(() => messages.value.map((m,i,items) => continued(items[i-1],m)))
const olderAvailable = ref(false)
const list = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const channel=props.channel.id
// The request can outlive this view when switching channels.
const drafts=props.drafts
const composer:Draft=drafts.get(channel) ?? shallowReactive({text:'',files:[],progress:0,sending:false,error:''})
drafts.set(channel,composer)
const draft=toRef(composer,'text')
const files=toRef(composer,'files')
const picker=ref<HTMLInputElement>()
const progress=toRef(composer,'progress')
const tray=ref<HTMLElement>()
function attach(items?:FileList|null){
  if(!items?.length || sending.value)return
  const valid=Array.from(items).filter(file=>file.size>0 && file.size<=100*1024*1024)
  const size=files.value.reduce((sum,item)=>sum+item.file.size,0)+valid.reduce((sum,file)=>sum+file.size,0)
  if (files.value.length+valid.length>10 || size>100*1024*1024) {
    sendError.value='В одном сообщении можно отправить до 10 файлов общим размером до 100 МБ.'
    return
  }
  if (!valid.length) {sendError.value='Выберите непустые файлы до 100 МБ.';return}
  sendError.value=valid.length===items.length ? '' : 'Пропущены пустые файлы или файлы больше 100 МБ.'
  files.value=[...files.value,...valid.map(file=>({key:crypto.randomUUID(),file}))]
  input.value?.focus()
  void nextTick(()=>{
    if(tray.value)tray.value.scrollLeft=tray.value.scrollWidth
    followImage()
  })
}
function removeAttachment(key:string){
  if(sending.value)return
  if(composer.pending?.files)composer.pending=undefined
  files.value=files.value.filter(entry=>entry.key!==key)
  sendError.value=''
  input.value?.focus()
}
function paste(e:ClipboardEvent){
  const items=e.clipboardData?.files
  if(items?.length){e.preventDefault();attach(items)}
}
function followImage(){
  if(atBottom.value&&props.visible&&list.value)list.value.scrollTop=list.value.scrollHeight
}
const caret = ref(0)
const choice = ref(0)
const dismissed = ref(false)
const sending=toRef(composer,'sending')
const loading = ref(true)
const more = ref(false)
const paging = ref(false)
const failure = ref('')
const sendError=toRef(composer,'error')
let lastRead='', reading=false
let cursor = '', disposed = false, running = false, again = false
const gifs=useGifs()
let unsubscribe: (()=>void) | undefined
let timer: ReturnType<typeof setInterval>
const atBottom = ref(true)
const mentioning = computed(() => dismissed.value ? undefined : completion(draft.value, caret.value))
const matches = computed(() => mentioning.value ? suggestions(props.channel.kind==='dm'?props.members.filter(p=>p.id===props.channel.peer_id||p.id===props.user.id):props.members,mentioning.value.query,props.channel.kind==='text') : [])
const clock = new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'})
const date = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'})
const reply=toRef(composer,'reply')
// DMs retain the home catalog, matching the API's DM reaction validation.
const emojiServer=computed(()=>props.channel.server_id || 'home')
const emojiPanel=ref<InstanceType<typeof EmojiPicker>>()
const catalog=ref<Emojis>({standard:'😀 😂 🤣 😊 😍 😎 😭 🤔 😡 😅 😴 🤡 💀 👀 👍 👎 👏 🙏 ❤️ 🔥 🎉 🚀 💯 ✅ ❌'.split(' '),custom:{}})
const reactions=ref<Record<string,Reaction[]>>({})
const interactionError=ref('')
const highlight=ref('')
let flash:ReturnType<typeof setTimeout>
let reactionRun=0,emojiRun=0
let retryEmoji=false,retryReactions=false
const reactionError='Не удалось обновить реакции.'
function interactionsAvailable(){
  if(props.channel.reaction_version!==undefined)return true
  interactionError.value='Для ответов и реакций обновите сервер до версии 0.10.0.'
  return false
}
async function syncEmoji(){
  const run=++emojiRun
  try{
    const data=await window.mediaSpike.chat.emojis(emojiServer.value)
    if(!disposed && run===emojiRun){catalog.value=data;retryEmoji=false}
  }catch{ if(run===emojiRun)retryEmoji=true }
}
async function syncReactions(){
  const run=++reactionRun
  if(disposed||!messages.value.length||!props.visible||props.channel.reaction_version===undefined)return
  try{
    const result=await window.mediaSpike.chat.reactions(channel,messages.value.map(m=>m.id))
    if(disposed||run!==reactionRun)return
    const grouped:Record<string,Reaction[]>={}
    for(const r of result.reactions)(grouped[r.message]??=[]).push(r)
    retryReactions=false
    if(interactionError.value===reactionError)interactionError.value=''
    reactions.value=grouped
    await nextTick()
    followImage()
  }catch{if(run===reactionRun){retryReactions=true;interactionError.value=reactionError}}
}
const typing = useTyping(props)
const editing = ref('')
const editText = ref('')
const deleting = ref<Message>()
const confirmDelete = ref<HTMLDialogElement>()
const saving = ref(false)
const actionError = ref('')
let revisionRun = 0, retryRevision = false
function replaceLoaded(items:Message[]) {
  const changes = new Map(items.map(m=>[m.id,m]))
  const patch = (m:Message) => changes.get(m.id) ?? m
  recent.value = recent.value.map(patch)
  if (archive.value) archive.value = archive.value.map(patch)
  if (changes.get(editing.value)?.deleted) editing.value = ''
  if (reply.value) {
    const parent = changes.get(reply.value.id)
    if (parent?.deleted) reply.value = undefined
    else if (parent) reply.value={...reply.value,text:(parent.text==='📎' && parent.file ? parent.file.name : parent.text).slice(0,160)}
  }
  void nextTick(followImage)
}
async function reloadChanges() {
  const run = ++revisionRun
  const ids = [...new Set([...recent.value,...(archive.value ?? [])].map(m=>m.id))]
  retryRevision = false
  try {
    for (let i=0;i<ids.length;i+=300) {
      const result = await window.mediaSpike.chat.messages(channel,ids.slice(i,i+300))
      if (disposed || run!==revisionRun) return
      replaceLoaded(result.messages)
    }
  } catch { if (run===revisionRun) retryRevision=true }
}
watch(()=>props.channel.message_version, version=>{ if(version!==undefined) void reloadChanges() })
async function beginEdit(m:Message) {
  editing.value=m.id
  editText.value=m.file && m.text==='📎' ? '' : m.text
  actionError.value=''
  await nextTick()
  const field=list.value?.querySelector<HTMLTextAreaElement>('.message-edit textarea')
  field?.focus()
  field?.setSelectionRange(field.value.length,field.value.length)
}
function askDelete(m:Message) {
  deleting.value=m
  actionError.value=''
  confirmDelete.value?.showModal()
}
async function saveChange(m:Message, remove=false) {
  if (saving.value || m.author.id!==props.user.id) return
  const text = editText.value.trim() || (m.file ? '📎' : '')
  if (!remove && (!text || [...text].length>2000)) return
  saving.value=true
  actionError.value=''
  try {
    let changed:Message
    if (remove) {
      await window.mediaSpike.chat.remove(channel,m.id)
      changed={...m,deleted:true,forwarded_from:undefined,voice_invite:undefined,text:'Сообщение удалено',mentions:[],file:undefined,extra_files:undefined,reply:undefined,edited_at:undefined}
      confirmDelete.value?.close()
    } else changed=await window.mediaSpike.chat.edit(channel,m.id,text)
    if (disposed) return
    editing.value=''
    replaceLoaded([changed])
    emit('changed')
    void reloadChanges()
  } catch(e) { actionError.value=String(e).includes('404') ? 'Сообщение недоступно.' : errorText(e) }
  finally { saving.value=false }
}
const changing=ref(false)
async function react(id:string,emoji:string){
  if(changing.value||!interactionsAvailable())return
  changing.value=true
  interactionError.value=''
  const mine=reactions.value[id]?.find(r=>r.emoji===emoji)?.users.includes(props.user.id)
  try{
    await window.mediaSpike.chat.react(channel,id,emoji,!mine)
    await syncReactions()
  }catch(e){interactionError.value=errorText(e)}
  finally{changing.value=false}
}
async function pickEmoji(value:string,id:string){
  if(id)return react(id,value)
  const el=input.value
  if(!el)return
  const start=el.selectionStart
  draft.value=draft.value.slice(0,start)+value+draft.value.slice(el.selectionEnd)
  await nextTick()
  el.focus()
  el.setSelectionRange(start+value.length,start+value.length)
  updateCaret()
}
function answer(m:Message){
  if(sending.value||!interactionsAvailable())return
  reply.value={id:m.id,author:authorName(m),text:(m.text==='📎'&&m.file?m.file.name:m.text).slice(0,160)}
  input.value?.focus()
  void nextTick(followImage)
}
async function loadPage(direction:'before'|'after', id:string) {
  const version=props.channel.message_version
  const page=await window.mediaSpike.chat.history(direction,id,channel)
  // An edit may have committed while this page was still in flight.
  if (!disposed && version!==props.channel.message_version && page.messages.length) {
    const {messages}=await window.mediaSpike.chat.messages(channel,page.messages.map(m=>m.id))
    return {...page,messages}
  }
  return page
}
async function jump(id:string){
  if(paging.value)return
  paging.value=true
  try{
    if(!messages.value.some(m=>m.id===id)){
      const page=await loadPage('before',String(BigInt(id)+1n))
      if(disposed)return
      if(!page.messages.some(m=>m.id===id))throw Error()
      atBottom.value=false
      archive.value=page.messages
      olderAvailable.value=page.more
      await nextTick()
    }
    list.value?.querySelector('[data-message="'+id+'"]')?.scrollIntoView({block:'center'})
    highlight.value=id
    clearTimeout(flash)
    flash=setTimeout(()=>highlight.value='',1800)
  }catch{interactionError.value='Не удалось открыть исходное сообщение.'}
  finally{paging.value=false}
}
watch(()=>props.channel.emoji_count,()=>{if(props.channel.emoji_count!==undefined)void syncEmoji()},{immediate:true})
watch([()=>props.channel.reaction_version,()=>props.visible,()=>messages.value.map(m=>m.id).join(',')],()=>void syncReactions())

async function mark() {
  if(disposed||reading||!props.visible||!document.hasFocus()||!atBottom.value||!cursor||lastRead===cursor)return
  const id=cursor
  reading=true
  try{
    await window.mediaSpike.chat.read(channel,id)
    lastRead=id
    if(!disposed)emit('changed')
  }catch{ return }
  finally{reading=false}
  if(cursor!==id)void mark()
}
function scroll() {
  const el = list.value
  if (!el || !props.visible) return
  atBottom.value = !archive.value && el.scrollHeight - el.scrollTop - el.clientHeight <= 2
  mark()
}
function bottom() {
  archive.value = null
  void nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight })
  atBottom.value = true
  mark()
}
function errorText(e:unknown) {
  const detail = String(e)
  if (detail.includes('413')) return 'Файл превышает лимит сервера.'
  if (detail.includes('507')) return 'Недостаточно места на сервере.'
  if (detail.includes('503')) return 'На сервере не настроено хранилище файлов.'
  if (detail.includes('400')) return 'Проверьте текст сообщения и уберите управляющие символы.'
  if (detail.includes('429')) return 'Слишком часто. Повторите через несколько секунд.'
  if (detail.includes('404') || detail.includes('405')) return 'Чат пока недоступен. Обновите сервер VibeCord.'
  if (detail.includes('401')) return 'Сессия истекла. Войдите заново.'
  return 'Не удалось связаться с чатом. Проверьте соединение.'
}
async function refresh() {
  if (disposed) return
  if (running) { again = true; return }
  running = true
  try {
    do {
      again = false
      const first = !cursor
      const page = await loadPage('after',cursor)
      if (disposed) return
      failure.value = ''
      const follow = atBottom.value
      const batch = page.messages
      if (first) more.value = page.more
      if (batch.length) {
        confirmFromHistory(batch)
        cursor = batch[batch.length-1].id
        const merged = mergeMessages(recent.value,batch)
        if (merged.length > 300) {
          more.value = true
          if (!follow && !archive.value) {
            archive.value = recent.value
            olderAvailable.value = true
          }
        }
        recent.value = merged.slice(-300)
        if (!first && page.more) again = true
      }
      loading.value = false
      await nextTick()
      if (follow && !archive.value && props.visible && batch.length) bottom()
      else mark()
    } while (again && !disposed)
  } catch(e) { if (!disposed) failure.value = errorText(e) }
  finally { running = false }
}
// Restore the same message after Vue adds a page and trims the opposite end.
// Measure only the residual shift after Chromium's own scroll anchoring.
function pageAnchor(el: HTMLElement, edge: 'first' | 'last') {
  const item = el.querySelector(edge === 'first' ? 'article:first-of-type' : 'article:last-of-type')
  const top = item?.getBoundingClientRect().top
  return () => {
    if (!props.visible || !item?.isConnected || top === undefined) return
    const shift = item.getBoundingClientRect().top - top
    if (shift) el.scrollTop += shift
  }
}
async function older() {
  const el = list.value
  if (!el || paging.value || !messages.value.length) return
  paging.value = true
  try {
    const page = await loadPage('before',messages.value[0].id)
    if (disposed) return
    const restore = pageAnchor(el, 'first')
    const merged = mergeMessages(messages.value,page.messages)
    if (archive.value || merged.length > 300) {
      archive.value = merged.slice(0,300)
      olderAvailable.value = page.more
    } else {
      recent.value = merged
      more.value = page.more
    }
    failure.value = ''
    await nextTick()
    restore()
    scroll()
  } catch(e) { failure.value = errorText(e) }
  finally { paging.value = false }
}
async function newer() {
  if (!archive.value || paging.value) return
  paging.value = true
  try {
    const page = await loadPage('after',archive.value[archive.value.length - 1].id)
    if (disposed || !archive.value || !list.value) return
    const restore = pageAnchor(list.value, 'last')
    if (!page.more) {
      archive.value = null
      void refresh()
    } else {
      archive.value = mergeMessages(archive.value,page.messages).slice(-300)
      olderAvailable.value = true
    }
    await nextTick()
    restore()
    scroll()
  } catch(e) { failure.value = errorText(e) }
  finally { paging.value = false }
}
function confirmSend(pending:NonNullable<Draft['pending']>) {
  if(composer.pending?.id!==pending.id)return
  if(reply.value?.id===pending.reply)reply.value=undefined
  if(!pending.gifKey){
    if(pending.files && pending.files===files.value)files.value=[]
    if(draft.value.trim()===pending.text)draft.value=''
  }
  composer.pending=undefined
  sendError.value=''
}
function confirmFromHistory(batch:Message[]) {
  const pending=composer.pending
  if(pending && !sending.value && batch.some(m=>m.author.id===props.user.id && m.client_id===pending.id))
    confirmSend(pending)
}
async function send(gif?:Gif) {
  const text = gif ? gif.href ?? '' : draft.value.trim()
  const batch = !gif && files.value.length ? files.value : undefined
  if ((!text && !batch && !gif?.blob && !gif?.source) || sending.value || [...text].length > 2000) return
  let pending=composer.pending
  if (pending?.text !== text || pending.files!==batch || pending.gifKey!==gif?.key || pending.reply!==reply.value?.id)
    pending = { id:crypto.randomUUID(), text, files:batch,gifKey:gif?.key,reply:reply.value?.id }
  composer.pending=pending
  progress.value=0
  typing.stop()
  sending.value=true
  sendError.value=''
  try {
    const {id,reply:parent}=pending
    const api=window.mediaSpike.chat
    let m:Message|undefined
    if(gif?.source){
      try{m=await api.reuseGif(channel,id,gif.source,parent)}
      catch(e){
        // Older servers have no reuse route. A saved local copy also survives deletion.
        if(!/HTTP 404(?: file_not_found)?$/.test(String(e))||!gif.blob||disposed)throw e
      }
    }
    if(!m){
      const parts=gif?.blob ? [{name:gif.name,data:gif.blob}] : batch?.map(({file})=>({name:file.name,data:file}))
      if(parts){
        const uploads=[]
        for(const {name,data} of parts){
          const bytes=new Uint8Array(await data.arrayBuffer())
          if(!drafts.has(channel))return
          uploads.push({name,bytes})
        }
        m=await api.upload(channel,id,text,uploads,parent)
      }else m=await api.send(id,text,channel,parent)
    }
    confirmSend(pending)
    if(disposed)return
    if(gif)gifs.sent(gif,m.file?.id)
    emit('changed')
    recent.value = mergeMessages(recent.value,[m]).slice(-300)
    input.value?.focus()
    await nextTick()
    bottom()
    void refresh()
  } catch(e) {
    sendError.value = batch && batch.length>1 && String(e).includes('HTTP 400')
      ? 'Не удалось отправить подборку. Проверьте имена файлов и версию сервера.' : errorText(e)
  } finally { sending.value=false }
}
// A remounted channel may have received the message before the POST timed out.
watch(sending,active=>{
  if(!active && composer.pending)confirmFromHistory(recent.value)
})
function updateCaret() {
  caret.value = input.value?.selectionStart ?? 0
  choice.value = 0
  dismissed.value = false
}
async function mention(person:Member) {
  const start = mentioning.value?.start ?? draft.value.length
  const end = mentioning.value ? caret.value : start
  const prefix = draft.value.slice(0,start)
  const left = prefix + (prefix && !/\s$/.test(prefix) ? ' ' : '') + '@' + person.username + ' '
  draft.value = left + draft.value.slice(end)
  dismissed.value = true
  await nextTick()
  input.value?.focus()
  input.value?.setSelectionRange(left.length,left.length)
  caret.value = left.length
}
defineExpose({ mention, jump })
function keydown(e:KeyboardEvent) {
  if (e.isComposing) return
  if (e.repeat && e.key === 'Enter') { e.preventDefault(); return }
  const n = matches.value.length
  if (n && ['ArrowDown','ArrowUp','Tab','Escape','Enter'].includes(e.key) && !e.shiftKey) {
    e.preventDefault()
    if (e.key === 'Escape') dismissed.value = true
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') choice.value = (choice.value + (e.key === 'ArrowDown' ? 1 : n-1)) % n
    else void mention(matches.value[choice.value] ?? matches.value[0])
  } else if(e.key==='Escape' && !sending.value)reply.value=undefined
  else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() }
}
function focus() { mark(); void refresh() }
watch(() => props.visible, async open => {
  if (!open) { emojiPanel.value?.close(); confirmDelete.value?.close(); return }
  await nextTick()
  if (atBottom.value) bottom()
  input.value?.focus()
  void refresh()
})
watch(()=>props.channel.latest,()=>void refresh())
onMounted(() => {
  unsubscribe = window.mediaSpike.chat.onProgress((id,n)=>{if(id===composer.pending?.id)progress.value=n})
  if(props.visible)input.value?.focus()
  window.addEventListener('focus',focus)
  timer = setInterval(()=>{
    void refresh()
    if(retryRevision)void reloadChanges()
    if(retryEmoji)void syncEmoji()
    if(retryReactions)void syncReactions()
  },15000)
  void refresh()
})
onBeforeUnmount(() => {
  clearTimeout(flash)
  if(!sending.value && !composer.pending && !draft.value && !files.value.length && !reply.value)
    drafts.delete(channel)
  disposed = true
  clearInterval(timer)
  window.removeEventListener('focus',focus)
  unsubscribe?.()
})
</script>
<template>
  <section v-show="visible" class="chat" :aria-label="props.channel.name" @dragover.prevent @drop.prevent="attach($event.dataTransfer?.files)">
    <dialog ref="confirmDelete" class="delete-dialog" aria-labelledby="delete-title" @cancel="saving && $event.preventDefault()" @close="deleting=undefined">
      <h3 id="delete-title">Удалить сообщение?</h3>
      <p>Оно исчезнет из чата у всех участников. Отменить удаление нельзя.</p>
      <blockquote>{{ deleting?.file?.name || deleting?.text }}</blockquote>
      <small v-if="actionError" role="alert">{{ actionError }}</small>
      <div><button autofocus :disabled="saving" @click="confirmDelete?.close()">Отмена</button>
        <button class="remove-message" :disabled="saving" @click="deleting && saveChange(deleting,true)">Удалить</button></div>
    </dialog>
    <div v-if="failure" class="chat-alert" role="alert">{{ failure }} <button @click="refresh">Повторить</button></div>
    <div class="chat-viewport">
    <div ref="list" class="chat-history" role="log" @scroll="scroll">
      <button v-if="archive ? olderAvailable : more" class="chat-earlier" :disabled="paging" @click="older">{{ paging ? 'Загрузка…' : 'Показать предыдущие сообщения' }}</button>
      <div v-else-if="!failure" class="chat-start">
        <template v-if="props.channel.kind==='dm'"><b>@</b><h2>{{ props.channel.name }}</h2><p>Личная переписка. Только вы и ваш собеседник.</p></template>
        <template v-else><b>#</b><h2># {{ props.channel.name }}</h2><p>{{ loading ? 'Загружаем сообщения…' : 'Здесь все участники. Напишите @, чтобы позвать кого-нибудь.' }}</p></template>
      </div>
      <template v-for="(m,i) in messages" :key="m.id">
        <div v-if="!i || date.format(new Date(m.created_at)) !== date.format(new Date(messages[i-1].created_at))" class="chat-day">{{ date.format(new Date(m.created_at)) }}</div>
        <article :data-message="m.id" :class="{ highlighted:highlight===m.id, pinged:m.mentions.includes(user.id), continued:grouped[i] }" :aria-label="authorName(m) + ', ' + clock.format(new Date(m.created_at))">
          <div v-if="!m.deleted && editing!==m.id" class="message-actions">
            <template v-if="m.author.id===user.id && props.channel.message_version!==undefined">
              <button v-if="!m.voice_invite && !m.forwarded_from" title="Редактировать" aria-label="Редактировать" :disabled="saving" @click="beginEdit(m)"><VoiceIcon name="edit"/></button>
              <button class="remove-message" title="Удалить" aria-label="Удалить" :disabled="saving" @click="askDelete(m)"><VoiceIcon name="trash"/></button>
            </template>
            <button title="Добавить реакцию" aria-label="Добавить реакцию" @click="emojiPanel?.open($event,m.id)"><VoiceIcon name="smile"/></button>
            <button v-if="!m.voice_invite" title="Переслать" aria-label="Переслать" @click="emit('forward',m)"><VoiceIcon name="forward"/></button>
            <button title="Ответить" aria-label="Ответить" :disabled="sending" @click="answer(m)"><VoiceIcon name="reply"/></button>
          </div>
          <button v-if="m.reply" class="reply-link" title="Перейти к сообщению" @click="jump(m.reply.id)">
            <VoiceIcon name="reply"/><b>{{m.reply.author}}</b><span>{{m.reply.text}}</span>
          </button>
          <time v-if="grouped[i]" class="compact-time" :datetime="m.created_at">{{ clock.format(new Date(m.created_at)) }}</time>
          <button v-else class="avatar" :class="m.author.id === user.id ? 'self-avatar' : 'remote-avatar'" :title="'Упомянуть @'+m.author.username" @click="mention(m.author)"><AvatarFace :id="m.author.id" :name="authorName(m)"/></button>
          <div><template v-if="!grouped[i]"><button class="chat-author" :title="'@'+m.author.username" @click="mention(m.author)">{{ authorName(m) }}</button>
            <time :datetime="m.created_at">{{ clock.format(new Date(m.created_at)) }}</time>
            </template>
            <div v-if="m.forwarded_from && !m.deleted" class="forwarded-label">
              <VoiceIcon name="forward"/><span>Переслано от <b>{{m.forwarded_from.author}}</b></span>
              <time :datetime="m.forwarded_from.created_at">{{new Date(m.forwarded_from.created_at).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})}}</time>
            </div>
            <span v-if="m.deleted" class="removed-text">Сообщение удалено</span>
            <VoiceInviteCard v-else-if="m.voice_invite && props.channel.kind==='dm'" :invite="m.voice_invite" :rooms="rooms" :active="activeRoom" :busy="busy" @join="emit('joinVoice',$event)"/>
            <form v-else-if="editing===m.id" class="message-edit" @submit.prevent="saveChange(m)">
              <textarea v-model="editText" aria-label="Изменить сообщение" rows="3" :disabled="saving"
                @keydown.esc.prevent="editing=''" @keydown.enter.exact="if (!$event.isComposing) { $event.preventDefault(); saveChange(m) }"/>
              <small v-if="actionError" role="alert">{{ actionError }}</small>
              <div><button type="button" :disabled="saving" @click="editing=''">Отмена</button>
                <button class="save-edit" :disabled="saving || (!editText.trim() && !m.file) || [...editText.trim()].length>2000">Сохранить</button></div>
            </form>
            <ChatText v-else-if="!m.file || m.text!=='📎'" :text="m.text" :broadcast="props.channel.kind==='text'" :custom="catalog.custom" :member-ids="memberIDs" @profile="showMention" @resize="followImage"/>
            <small v-if="m.edited_at && !m.deleted && editing!==m.id" class="edited-label" :title="new Date(m.edited_at).toLocaleString('ru-RU')">изменено</small>
            <div v-if="!m.deleted && m.file && m.extra_files?.length" class="message-album">
              <ChatFile v-for="part in [m.file,...m.extra_files]" :key="part.id" :file="part" gallery :hidden-player="!visible" @resize="followImage"/>
            </div>
            <ChatFile v-else-if="!m.deleted && m.file" :file="m.file" :hidden-player="!visible" @resize="followImage"/>
            <div v-if="!m.deleted && reactions[m.id]?.length" class="reaction-list">
              <button v-for="r in reactions[m.id]" :key="r.emoji" :aria-pressed="r.users.includes(user.id)" :disabled="changing"
                :title="r.users.map(id=>members.find(p=>p.id===id)?.nickname ?? 'Участник').join(', ')" @click="react(m.id,r.emoji)">
                <img v-if="r.emoji.startsWith(':') && catalog.custom[r.emoji.slice(1,-1)]" :src="'data:image/png;base64,'+catalog.custom[r.emoji.slice(1,-1)]" :alt="r.emoji">
                <span v-else>{{r.emoji}}</span>{{r.users.length}}
              </button>
            </div>
          </div>
        </article>
      </template>
      <button v-if="archive" class="chat-earlier" :disabled="paging" @click="newer">Показать следующие сообщения</button>
    </div>
    <button v-if="!atBottom" class="chat-bottom" @click="bottom">К последним ↓</button>
    </div>
    <div v-if="files.length" ref="tray" class="draft-files" role="group" aria-label="Вложения перед отправкой">
      <DraftAttachment v-for="entry in files" :key="entry.key" :file="entry.file" :sending="sending"
        @remove="removeAttachment(entry.key)"/>
    </div>
    <progress v-if="sending && composer.pending?.files" class="album-progress" aria-label="Загрузка вложений" :value="progress" max="100"/>
    <EmojiPicker ref="emojiPanel" :catalog="catalog" :server="emojiServer" :server-name="serverName" :admin="canManage && props.channel.kind!=='dm' && props.channel.emoji_count!==undefined" @pick="pickEmoji" @added="syncEmoji(); emit('changed')"/>
    <div v-if="interactionError" role="alert" class="chat-alert">{{interactionError}} <button @click="interactionError=''">Закрыть</button></div>
    <div v-if="reply" class="reply-bar">
      <VoiceIcon name="reply"/><b>Ответ для {{reply.author}}</b><span>{{reply.text}}</span>
      <button title="Отменить ответ" :disabled="sending" @click="reply=undefined">×</button>
    </div>
    <div class="composer">
      <input ref="picker" hidden type="file" multiple @change="attach(picker?.files); if(picker) picker.value=''">
      <button class="attach-button" title="Прикрепить файл" :disabled="sending" @click="picker?.click()">+</button>
      <div v-if="matches.length" class="mentions">
        <button v-for="(person,i) in matches" :key="person.id" :class="{chosen:i===choice}" @mousedown.prevent @click="mention(person)">
          <strong>{{ person.nickname }}</strong> @{{ person.username }}
        </button>
      </div>
      <textarea ref="input" v-model="draft" rows="1" :placeholder="(props.channel.kind==='dm'?'Написать лично · ':'Написать в #')+props.channel.name" @paste="paste" aria-label="Сообщение" @input="updateCaret(); typing.input(($event.target as HTMLTextAreaElement).value)" @blur="typing.stop" @click="updateCaret" @keyup.left="updateCaret" @keyup.right="updateCaret" @keydown="keydown"/>
      <GifPicker v-if="visible" :disabled="sending" @pick="send($event)"/>
      <button class="emoji-trigger" title="Эмодзи" aria-label="Эмодзи" @click="emojiPanel?.open($event)"><VoiceIcon name="smile"/></button>
      <button class="chat-send" :disabled="sending || (!draft.trim() && !files.length) || [...draft.trim()].length>2000" title="Отправить (Enter)" @click="send()"><VoiceIcon name="send"/></button>
    </div>
    <div v-if="props.channel.message_version!==undefined" class="typing-status" role="status">
      <template v-if="typing.label.value"><i/><i/><i/><span>{{ typing.label.value }}</span></template>
    </div>
    <small v-if="sendError || draft.length>1800" class="chat-limit">{{ sendError || [...draft.trim()].length + ' / 2000' }}</small>
  </section>
</template>

<style scoped>
.forwarded-label {display:flex;gap:6px;align-items:center;color:#91dfc1;font-size:12px;border-left:3px solid #65b793;padding:4px 8px;margin:5px 0;background:#83deba0b;max-width:100%;width:fit-content;border-radius:0 6px 6px 0}
.forwarded-label svg {width:15px;height:15px;flex-shrink:0}
.forwarded-label span {overflow-wrap:anywhere}
.forwarded-label time {white-space:nowrap}
</style>
