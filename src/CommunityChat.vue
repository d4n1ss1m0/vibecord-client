<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { completion, mergeMessages, suggestions, type Draft, type Reaction, type Emojis, type Reply, type Channel, type Member, type Message } from './chat'
import EmojiPicker from './EmojiPicker.vue'
import AvatarFace from './AvatarFace.vue'
import ChatText from './ChatText.vue'
import { continued } from './chatFormat'
import ChatFile from './ChatFile.vue'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{ user:Member, members:Member[], visible:boolean, channel:Channel, drafts:Map<string,Draft> }>()
const emit = defineEmits<{ changed:[] }>()
const authorName=(m:Message)=>props.members.find(p=>p.id===m.author.id)?.nickname ?? m.author.nickname
const recent = ref<Message[]>([])
const archive = ref<Message[] | null>(null)
const messages = computed(() => archive.value ?? recent.value)
const grouped = computed(() => messages.value.map((m,i,items) => continued(items[i-1],m)))
const olderAvailable = ref(false)
const list = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const channel=props.channel.id
const saved=props.drafts.get(channel)
const draft = ref(saved?.text??'')
const file=ref<File|undefined>(saved?.file)
const picker=ref<HTMLInputElement>()
const progress=ref(0)
function attach(item?:File){
  if(!item||sending.value)return
  sendError.value=''
  if(!item.size||item.size>100*1024*1024){sendError.value='Выберите непустой файл до 100 МБ.';return}
  file.value=item
  input.value?.focus()
}
function paste(e:ClipboardEvent){
  const first=e.clipboardData?.files[0]
  if(first){e.preventDefault();attach(first)}
}
function followImage(){
  if(atBottom.value&&props.visible&&list.value)list.value.scrollTop=list.value.scrollHeight
}
const caret = ref(0)
const choice = ref(0)
const dismissed = ref(false)
const sending = ref(false)
const loading = ref(true)
const more = ref(false)
const paging = ref(false)
const failure = ref('')
const sendError = ref('')
let lastRead='', reading=false
let cursor = '', disposed = false, running = false, again = false
let pending: {id:string,text:string,file?:File,reply?:string} | undefined
let unsubscribe: (()=>void) | undefined
let timer: ReturnType<typeof setInterval>
const atBottom = ref(true)
const mentioning = computed(() => dismissed.value ? undefined : completion(draft.value, caret.value))
const matches = computed(() => mentioning.value ? suggestions(props.channel.kind==='dm'?props.members.filter(p=>p.id===props.channel.peer_id||p.id===props.user.id):props.members,mentioning.value.query) : [])
const clock = new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'})
const date = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'})
const reply=ref<Reply|undefined>(saved?.reply)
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
    const data=await window.mediaSpike.chat.emojis()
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
async function jump(id:string){
  if(paging.value)return
  paging.value=true
  try{
    if(!messages.value.some(m=>m.id===id)){
      const page=await window.mediaSpike.chat.history('before',String(BigInt(id)+1n),channel)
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
  atBottom.value = !archive.value && el.scrollHeight - el.scrollTop - el.clientHeight < 36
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
      const page = await window.mediaSpike.chat.history('after', cursor,channel)
      if (disposed) return
      failure.value = ''
      const follow = atBottom.value
      const batch = page.messages
      if (first) more.value = page.more
      if (batch.length) {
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
      if (follow && props.visible) bottom()
      else mark()
    } while (again && !disposed)
  } catch(e) { if (!disposed) failure.value = errorText(e) }
  finally { running = false }
}
async function older() {
  const el = list.value
  if (!el || paging.value || !messages.value.length) return
  paging.value = true
  try {
    const page = await window.mediaSpike.chat.history('before',messages.value[0].id,channel)
    if (disposed) return
    const anchor = el.querySelector('article')
    const previousTop = anchor?.getBoundingClientRect().top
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
    if (anchor && previousTop !== undefined) el.scrollTop += anchor.getBoundingClientRect().top - previousTop
    scroll()
  } catch(e) { failure.value = errorText(e) }
  finally { paging.value = false }
}
async function newer() {
  if (!archive.value || paging.value) return
  paging.value = true
  try {
    const page = await window.mediaSpike.chat.history('after',archive.value[archive.value.length - 1].id,channel)
    if (disposed || !archive.value) return
    if (!page.more) {
      archive.value = null
      await refresh()
    } else {
      archive.value = mergeMessages(archive.value,page.messages).slice(-300)
      olderAvailable.value = true
    }
    await nextTick()
    scroll()
  } catch(e) { failure.value = errorText(e) }
  finally { paging.value = false }
}
async function send() {
  const text = draft.value.trim()
  if ((!text && !file.value) || sending.value || [...text].length > 2000) return
  const item=file.value
  if (pending?.text !== text || pending.file!==item || pending.reply!==reply.value?.id) pending = { id:crypto.randomUUID(), text, file:item,reply:reply.value?.id }
  progress.value=0
  sending.value = true
  sendError.value = ''
  try {
    const id=pending.id
    const m = item ? await window.mediaSpike.chat.upload(channel,id,text,item.name,new Uint8Array(await item.arrayBuffer()),pending.reply)
                   : await window.mediaSpike.chat.send(id,text,channel,pending.reply)
    if (disposed) {
      const old=props.drafts.get(channel)
      if(old?.text.trim()===text&&old.file===item&&old.reply?.id===pending.reply)props.drafts.delete(channel)
      return
    }
    reply.value=undefined
    file.value=undefined
    emit('changed')
    recent.value = mergeMessages(recent.value,[m]).slice(-300)
    if (draft.value.trim() === text) draft.value = ''
    input.value?.focus()
    pending = undefined
    await nextTick()
    bottom()
    void refresh()
  } catch(e) { sendError.value = errorText(e) }
  finally { sending.value = false }
}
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
defineExpose({ mention })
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
  if (!open) { emojiPanel.value?.close(); return }
  await nextTick()
  if (atBottom.value) bottom()
  input.value?.focus()
  void refresh()
})
watch(()=>props.channel.latest,()=>void refresh())
onMounted(() => {
  unsubscribe = window.mediaSpike.chat.onProgress((id,n)=>{if(id===pending?.id)progress.value=n})
  if(props.visible)input.value?.focus()
  window.addEventListener('focus',focus)
  timer = setInterval(()=>{
    void refresh()
    if(retryEmoji)void syncEmoji()
    if(retryReactions)void syncReactions()
  },15000)
  void refresh()
})
onBeforeUnmount(() => {
  clearTimeout(flash)
  if(draft.value||file.value||reply.value)props.drafts.set(channel,{text:draft.value,file:file.value,reply:reply.value})
  else props.drafts.delete(channel)
  disposed = true
  clearInterval(timer)
  window.removeEventListener('focus',focus)
  unsubscribe?.()
})
</script>
<template>
  <section v-show="visible" class="chat" :aria-label="props.channel.name" @dragover.prevent @drop.prevent="attach($event.dataTransfer?.files[0])">
    <div v-if="failure" class="chat-alert" role="alert">{{ failure }} <button @click="refresh">Повторить</button></div>
    <div ref="list" class="chat-history" role="log" @scroll="scroll">
      <button v-if="archive ? olderAvailable : more" class="chat-earlier" :disabled="paging" @click="older">{{ paging ? 'Загрузка…' : 'Показать предыдущие сообщения' }}</button>
      <div v-else-if="!failure" class="chat-start">
        <template v-if="props.channel.kind==='dm'"><b>@</b><h2>{{ props.channel.name }}</h2><p>Личная переписка. Только вы и ваш собеседник.</p></template>
        <template v-else><b>#</b><h2># {{ props.channel.name }}</h2><p>{{ loading ? 'Загружаем сообщения…' : 'Здесь все участники. Напишите @, чтобы позвать кого-нибудь.' }}</p></template>
      </div>
      <template v-for="(m,i) in messages" :key="m.id">
        <div v-if="!i || date.format(new Date(m.created_at)) !== date.format(new Date(messages[i-1].created_at))" class="chat-day">{{ date.format(new Date(m.created_at)) }}</div>
        <article :data-message="m.id" :class="{ highlighted:highlight===m.id, pinged:m.mentions.includes(user.id), continued:grouped[i] }" :aria-label="authorName(m) + ', ' + clock.format(new Date(m.created_at))">
          <div class="message-actions">
            <button title="Добавить реакцию" aria-label="Добавить реакцию" @click="emojiPanel?.open($event,m.id)"><VoiceIcon name="smile"/></button>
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
            <ChatText v-if="!m.file || m.text!=='📎'" :text="m.text" :custom="catalog.custom" @resize="followImage"/>
            <ChatFile v-if="m.file" :file="m.file" @resize="followImage"/>
            <div v-if="reactions[m.id]?.length" class="reaction-list">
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
    <div v-if="file" class="upload-row"><span>{{ file.name }}</span>
      <progress v-if="sending" max="100" :value="progress"></progress>
      <button v-else title="Убрать файл" @click="file=undefined">×</button>
    </div>
    <EmojiPicker ref="emojiPanel" :catalog="catalog" :admin="user.role==='admin' && props.channel.emoji_count!==undefined" @pick="pickEmoji" @added="syncEmoji(); emit('changed')"/>
    <div v-if="interactionError" role="alert" class="chat-alert">{{interactionError}} <button @click="interactionError=''">Закрыть</button></div>
    <div v-if="reply" class="reply-bar">
      <VoiceIcon name="reply"/><b>Ответ для {{reply.author}}</b><span>{{reply.text}}</span>
      <button title="Отменить ответ" :disabled="sending" @click="reply=undefined">×</button>
    </div>
    <div class="composer">
      <input ref="picker" hidden type="file" @change="attach(picker?.files?.[0]); if(picker) picker.value=''">
      <button class="attach-button" title="Прикрепить файл" :disabled="sending" @click="picker?.click()">+</button>
      <div v-if="matches.length" class="mentions">
        <button v-for="(person,i) in matches" :key="person.id" :class="{chosen:i===choice}" @mousedown.prevent @click="mention(person)">
          <strong>{{ person.nickname }}</strong> @{{ person.username }}
        </button>
      </div>
      <textarea ref="input" v-model="draft" rows="2" :placeholder="(props.channel.kind==='dm'?'Написать лично · ':'Написать в #')+props.channel.name" @paste="paste" aria-label="Сообщение" @input="updateCaret" @click="updateCaret" @keyup.left="updateCaret" @keyup.right="updateCaret" @keydown="keydown"/>
      <button class="emoji-trigger" title="Эмодзи" aria-label="Эмодзи" @click="emojiPanel?.open($event)"><VoiceIcon name="smile"/></button>
      <button class="chat-send" :disabled="sending || (!draft.trim() && !file) || [...draft.trim()].length>2000" title="Отправить (Enter)" @click="send"><VoiceIcon name="send"/></button>
    </div>
    <small v-if="sendError || draft.length>1800" class="chat-limit">{{ sendError || [...draft.trim()].length + ' / 2000' }}</small>
  </section>
</template>
