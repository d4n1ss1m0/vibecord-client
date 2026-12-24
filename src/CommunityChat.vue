<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { completion, mergeMessages, parts, suggestions, type Member, type Message } from './chat'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{ user:Member, members:Member[], visible:boolean }>()
const emit = defineEmits<{ unread:[count:number, pings:number], ping:[] }>()
const recent = ref<Message[]>([])
const archive = ref<Message[] | null>(null)
const messages = computed(() => archive.value ?? recent.value)
const olderAvailable = ref(false)
const list = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const draft = ref('')
const caret = ref(0)
const choice = ref(0)
const dismissed = ref(false)
const sending = ref(false)
const loading = ref(true)
const more = ref(false)
const paging = ref(false)
const failure = ref('')
const sendError = ref('')
const readKey = 'vibecord.general.read.' + props.user.id
let lastRead = localStorage.getItem(readKey) || ''
let cursor = '', disposed = false, running = false, again = false
let pending: {id:string,text:string} | undefined
let unsubscribe: (()=>void) | undefined
let timer: ReturnType<typeof setInterval>
const atBottom = ref(true)
const mentioning = computed(() => dismissed.value ? undefined : completion(draft.value, caret.value))
const matches = computed(() => mentioning.value ? suggestions(props.members,mentioning.value.query) : [])
const clock = new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'})
const date = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'})
function mark() {
  if (props.visible && document.hasFocus() && atBottom.value && cursor) {
    lastRead = cursor
    localStorage.setItem(readKey, cursor)
  }
  const unseen = recent.value.filter(m => m.author.id !== props.user.id && BigInt(m.id)>BigInt(lastRead || '0'))
  emit('unread', unseen.length, unseen.filter(m => m.mentions.includes(props.user.id)).length)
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
      const page = await window.mediaSpike.chat.history('after', cursor)
      if (disposed) return
      failure.value = ''
      const follow = atBottom.value
      const batch = page.messages
      if (first) more.value = page.more
      if (batch.length) {
        const initial = loading.value
        cursor = batch[batch.length-1].id
        if (initial && !lastRead) {
          lastRead = cursor
          localStorage.setItem(readKey, cursor)
        }
        if (!initial && batch.some(m => m.author.id !== props.user.id && m.mentions.includes(props.user.id))) emit('ping')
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
    const page = await window.mediaSpike.chat.history('before',messages.value[0].id)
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
    const page = await window.mediaSpike.chat.history('after',archive.value[archive.value.length - 1].id)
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
  if (!text || sending.value || [...text].length > 2000) return
  if (pending?.text !== text) pending = { id:crypto.randomUUID(), text }
  sending.value = true
  sendError.value = ''
  try {
    const m = await window.mediaSpike.chat.send(pending.id,text)
    if (disposed) return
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
  } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() }
}
function focus() { mark(); void refresh() }
watch(() => props.visible, async open => {
  if (!open) return
  await nextTick()
  if (atBottom.value) bottom()
  input.value?.focus()
  void refresh()
})
onMounted(() => {
  unsubscribe = window.mediaSpike.chat.subscribe(refresh)
  window.addEventListener('focus',focus)
  timer = setInterval(refresh,15000)
  void refresh()
})
onBeforeUnmount(() => {
  disposed = true
  clearInterval(timer)
  window.removeEventListener('focus',focus)
  unsubscribe?.()
})
</script>
<template>
  <section v-show="visible" class="chat" aria-label="Общий чат">
    <div v-if="failure" class="chat-alert" role="alert">{{ failure }} <button @click="refresh">Повторить</button></div>
    <div ref="list" class="chat-history" role="log" @scroll="scroll">
      <button v-if="archive ? olderAvailable : more" class="chat-earlier" :disabled="paging" @click="older">{{ paging ? 'Загрузка…' : 'Показать предыдущие сообщения' }}</button>
      <div v-else-if="!failure" class="chat-start">
        <b>#</b><h2>Общий чат</h2><p>{{ loading ? 'Загружаем сообщения…' : 'Здесь все участники. Напишите @, чтобы позвать кого-нибудь.' }}</p>
      </div>
      <template v-for="(m,i) in messages" :key="m.id">
        <div v-if="!i || date.format(new Date(m.created_at)) !== date.format(new Date(messages[i-1].created_at))" class="chat-day">{{ date.format(new Date(m.created_at)) }}</div>
        <article :class="{ pinged:m.mentions.includes(user.id) }">
          <button class="avatar" :class="m.author.id === user.id ? 'self-avatar' : 'remote-avatar'" :title="'Упомянуть @'+m.author.username" @click="mention(m.author)">{{ m.author.nickname[0].toUpperCase() }}</button>
          <div><button class="chat-author" :title="'@'+m.author.username" @click="mention(m.author)">{{ m.author.nickname }}</button>
            <time :datetime="m.created_at">{{ clock.format(new Date(m.created_at)) }}</time>
            <p><span v-for="(part,j) in parts(m.text)" :key="j" :class="{mention:j%2}">{{ part }}</span></p>
          </div>
        </article>
      </template>
      <button v-if="archive" class="chat-earlier" :disabled="paging" @click="newer">Показать следующие сообщения</button>
    </div>
    <button v-if="!atBottom" class="chat-bottom" @click="bottom">К последним ↓</button>
    <div class="composer">
      <div v-if="matches.length" class="mentions">
        <button v-for="(person,i) in matches" :key="person.id" :class="{chosen:i===choice}" @mousedown.prevent @click="mention(person)">
          <strong>{{ person.nickname }}</strong> @{{ person.username }}
        </button>
      </div>
      <textarea ref="input" v-model="draft" rows="2" placeholder="Написать в #общий" aria-label="Сообщение" @input="updateCaret" @click="updateCaret" @keyup.left="updateCaret" @keyup.right="updateCaret" @keydown="keydown"/>
      <button class="chat-send" :disabled="sending || !draft.trim() || [...draft.trim()].length>2000" title="Отправить (Enter)" @click="send"><VoiceIcon name="send"/></button>
    </div>
    <small v-if="sendError || draft.length>1800" class="chat-limit">{{ sendError || [...draft.trim()].length + ' / 2000' }}</small>
  </section>
</template>
