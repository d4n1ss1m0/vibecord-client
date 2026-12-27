<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Channel } from './chat'
import { galleryDay, galleryFilter, galleryEntries, type GalleryItem, type GalleryKind } from './chatFormat'
import { localDates } from './search'
import ChatFile from './ChatFile.vue'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{channel:Channel}>()
const tabs = {pictures:'Картинки', gif:'GIF', links:'Ссылки', files:'Файлы'}
const empty = {pictures:'Картинок пока нет', gif:'GIF пока нет', links:'Ссылок пока нет', files:'Файлов пока нет'}
const dialog = ref<HTMLDialogElement>()
const scroll = ref<HTMLElement>()
const tab = ref<GalleryKind>('pictures')
const items = ref<GalleryItem[]>([])
const query = ref(''), day = ref(''), oldest = ref('')
const filtering = computed(() => !!(query.value.trim() || day.value))
const canLoad = computed(() => more.value && (!day.value || !oldest.value || oldest.value >= day.value))
const visible = computed(() => {
  const matches = galleryFilter(query.value, day.value)
  return items.value.filter(item => item.kind === tab.value && matches(item))
})
const tiles = computed(() => tab.value === 'pictures' || tab.value === 'gif')
const loading = ref(false), more = ref(true), failed = ref(false), linkError = ref('')
const date = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short', year:'numeric'})
const seen = new Set<string>()
let cursor = '', generation = 0, legacy = false

function reset() {
  generation++
  cursor = ''
  oldest.value = ''
  seen.clear()
  items.value = []
  more.value = true
  loading.value = failed.value = false
  linkError.value = ''
  if (scroll.value) scroll.value.scrollTop = 0
}

async function load() {
  if (loading.value || !canLoad.value) return
  const run = generation
  loading.value = true
  failed.value = false
  const target = visible.value.length + 12
  try {
    if (!legacy) {
      try {
        const page = await window.mediaSpike.chat.search({
          channel:props.channel.id, kind:tab.value, query:query.value.trim(), gallery:true,
          before:cursor || undefined, ...localDates(day.value,day.value)
        })
        if (run !== generation) return
        for (const message of page.messages) {
          if (message.channel === props.channel.id) items.value.push(...galleryEntries(message))
        }
        cursor = page.messages.at(-1)?.id || ''
        more.value = !!cursor && page.more
        return
      } catch (e) {
        if (run !== generation) return
        if (!/HTTP 40[45]/.test(String(e))) throw e
        legacy = true
      }
    }
    // Pace longer searches so they leave room for normal chat traffic.
    const limit = filtering.value ? 20 : 4
    for (let i=0; i<limit && canLoad.value && visible.value.length<target; i++) {
      if (i >= 4) await new Promise(resolve => setTimeout(resolve, 300))
      if (run !== generation) return
      const page = await window.mediaSpike.chat.history('before', cursor, props.channel.id)
      if (run !== generation) return
      const next = page.messages[0]?.id
      if (page.more && (!next || (cursor && BigInt(next) >= BigInt(cursor)))) throw Error('invalid_cursor')
      for (const message of [...page.messages].reverse()) {
        if (message.channel !== props.channel.id || seen.has(message.id)) continue
        items.value.push(...galleryEntries(message))
        seen.add(message.id)
      }
      oldest.value = next ? galleryDay(page.messages[0].created_at) : ''
      cursor = next || ''
      more.value = page.more
    }
  } catch {
    if (run === generation) failed.value = true
  } finally {
    if (run === generation) loading.value = false
  }
}

watch([query, day], (_, __, cleanup) => {
  if (!dialog.value?.open) return
  if (!legacy) reset()
  generation++
  failed.value = loading.value = false
  linkError.value = ''
  if (scroll.value) scroll.value.scrollTop = 0
  if (!canLoad.value || visible.value.length >= 12 || (!filtering.value && visible.value.length)) return
  const current = generation
  const timer = setTimeout(() => {
    if (current === generation && dialog.value?.open && !loading.value) void load()
  }, 350)
  cleanup(() => clearTimeout(timer))
})
function close() {
  reset()
  query.value = day.value = ''
}
function select(kind:GalleryKind) {
  if (!legacy && tab.value !== kind) reset()
  tab.value = kind
  linkError.value = ''
  if (scroll.value) scroll.value.scrollTop = 0
  if (!visible.value.length) void load()
}
function open() {
  reset()
  dialog.value?.showModal()
  select('pictures')
}
async function follow(href:string) {
  linkError.value = ''
  try { await window.mediaSpike.chat.openLink(href) }
  catch { linkError.value = 'Не удалось открыть ссылку' }
}
watch(() => props.channel.message_version, () => {
  if (dialog.value?.open) { reset(); void load() }
})
onBeforeUnmount(() => generation++)
</script>

<template>
  <button class="members-toggle" aria-label="Медиагалерея" title="Медиагалерея" aria-haspopup="dialog" @click="open"><VoiceIcon name="gallery"/></button>
  <Teleport to="body">
    <dialog ref="dialog" class="gallery" aria-label="Медиагалерея" @close="close" @click.self="dialog?.close()">
      <div class="gallery-body">
        <header>
          <strong>Медиагалерея</strong>
          <span>{{ channel.kind==='dm'?'@':'#' }} {{ channel.name }}</span>
          <button aria-label="Закрыть галерею" @click="dialog?.close()">×</button>
        </header>
        <nav aria-label="Тип медиа">
          <button v-for="(label, kind) in tabs" :key="kind" :aria-pressed="kind===tab" @click="select(kind)">{{ label }}</button>
        </nav>
        <div class="filters" role="search">
          <input v-model="query" type="search" aria-label="Поиск по медиа" placeholder="Название, ссылка, подпись или автор" maxlength="200">
          <label>Дата <input v-model="day" type="date" aria-label="Дата отправки" :max="galleryDay(new Date().toISOString())"></label>
          <button :disabled="!filtering" @click="query = day = ''">Сбросить</button>
        </div>
        <div ref="scroll" class="gallery-scroll">
          <div :class="tiles?'tiles':'rows'">
            <article v-for="item in visible" :key="item.key">
              <div v-if="item.file" class="attachment"><ChatFile :file="item.file" gallery/></div>
              <button v-else-if="item.href" class="link" :title="item.href" @click="follow(item.href)">
                <span>{{ item.href }}</span><span aria-hidden="true">↗</span>
              </button>
              <footer><span>{{ item.author }}</span>{{ date.format(new Date(item.date)) }}</footer>
            </article>
          </div>
          <div class="status" role="status" :class="{center:!visible.length}">
            <template v-if="loading">Загрузка…</template>
            <template v-else-if="failed">Не удалось загрузить историю <button @click="load">Повторить</button></template>
            <template v-else-if="canLoad">
              <span v-if="!visible.length">В просмотренных сообщениях ничего нет</span>
              <button @click="load">{{ visible.length?'Загрузить ещё':'Искать дальше' }}</button>
            </template>
            <template v-else-if="!visible.length">{{ filtering?'Ничего не найдено':empty[tab] }}</template>
          </div>
        </div>
        <div v-if="linkError" role="alert">{{ linkError }}</div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.gallery { width:min(820px,94vw); height:min(690px,88vh); padding:0; border:1px solid #373942; border-radius:17px; color:#eceef4; background:#1b1d23; overflow:hidden; box-shadow:0 20px 70px #0007 }
.gallery::backdrop { background:#08090dbf }
.gallery-body { height:100%; display:flex; flex-direction:column }
header,nav,footer,.link { display:flex; align-items:center; gap:12px }
header { padding:18px 22px 10px; font-size:18px }
header span,footer span,.link span:first-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
header span { color:#a5abba; font-size:14px }
button { background:transparent; border-radius:8px }
header button { margin-left:auto; font-size:24px; width:32px; color:#bec2cc }
nav { padding:0 22px; gap:20px; border-bottom:1px solid #34363f }
nav button { padding:11px 3px; font-size:14px; font-weight:600; color:#abb0bd; border-bottom:2px solid transparent; border-radius:0 }
nav button[aria-pressed=true] { border-color:currentColor; color:var(--accent) }
button:hover { color:white }
.filters,.filters label { display:flex; align-items:center; gap:10px; font-size:13px; color:#b5bac7 }
.filters { margin:16px 22px 0 }
.filters input { min-width:0; border:1px solid #373a44; border-radius:8px; background:#14161b; padding:8px 11px; height:36px; color:#eceef4 }
.filters input:focus { outline:1px solid var(--accent) }
.filters input[type=search] { flex:1 }
.filters button { color:var(--accent); padding:7px }
.gallery-scroll { flex:1; overflow:auto; padding:20px 22px; scrollbar-color:#434650 transparent }
.tiles,.rows { display:grid; gap:16px 12px }
.tiles { grid-template-columns:repeat(auto-fill,minmax(160px,1fr)) }
article { min-width:0 }
.tiles .attachment { aspect-ratio:4/3; background:#262931; border-radius:10px; overflow:hidden; display:grid; place-items:center; grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr) }
.tiles :deep(.chat-image),.tiles :deep(.image-thumb),.tiles :deep(.image-thumb img) { width:100%; height:100%; margin:0; object-fit:cover }
.gallery :deep(.file-card),.link { width:100%; margin:0; background:#252831; padding:12px; border:0 }
.gallery :deep(.file-card > button) { background:none; padding:0 }
.tiles :deep(.file-card > button) { flex-direction:column }
.tiles :deep(.file-card span) { max-width:100% }
.gallery :deep(.save-image) { padding:0 6px }
.link { font-size:14px; justify-content:space-between; color:#89ccff }
.link:hover,.gallery :deep(.file-card:hover),header button:hover { background:#303440 }
footer { margin:6px 2px 0; color:#9fa5b4; font-size:11px; gap:6px; white-space:nowrap }
footer span { font-weight:600; color:#cfd3dd }
.status { display:grid; justify-items:center; align-content:center; gap:10px; color:#adb3c1; font-size:14px }
.status:not(:empty) { padding:16px }
.center { height:100% }
.status button { color:var(--accent); background:#263c38; padding:9px 14px }
[role=alert] { padding:12px; text-align:center; color:#ffb48c }
</style>
