<script setup lang="ts">
import GifStar from './GifStar.vue'
import {gifLink} from './gifs'
import ChatImage from './ChatImage.vue'
import { computed, ref, watch, nextTick } from 'vue'
import { formatChat, emojiOnly } from './chatFormat'

const props = defineProps<{ broadcast?:boolean,text:string,custom:Record<string,string>,memberIds:ReadonlyMap<string,string> }>()
const emit = defineEmits<{ resize:[],profile:[event:MouseEvent,username:string] }>()
const spans = computed(() => formatChat(props.text,props.custom,props.memberIds,props.broadcast))
const preview = computed(() => spans.value.find(part => part.preview)?.href)
const paragraph = ref<HTMLElement>()
type Video = Awaited<ReturnType<typeof window.mediaSpike.chat.videoPreview>>
const video = ref<Video>(null)
watch([paragraph, () => props.text], ([element], _, cleanup) => {
  video.value = null
  const links = spans.value.flatMap(part => part.href ? [part.href] : []).slice(0,32)
  if (!element || !links.length) return
  let active = true
  const observer = new IntersectionObserver(async entries => {
    if (!active || !entries.some(entry => entry.isIntersecting)) return
    observer.disconnect()
    const result = await window.mediaSpike.chat.videoPreview(links).catch(() => null)
    if (!active || !result) return
    video.value = result
    await nextTick()
    if (active) emit('resize')
  }, {rootMargin:'150px'})
  observer.observe(element)
  cleanup(() => {active = false; observer.disconnect()})
})
const show = ref(false)
const error = ref('')
// Editing a link must not carry over permission to load another external image.
watch(preview,()=>{show.value=false;error.value=''})
async function open(href:string) {
  error.value = ''
  try { await window.mediaSpike.chat.openLink(href) }
  catch { error.value = 'Не удалось открыть ссылку. Скопируйте адрес в браузер.' }
}
</script>
<template>
  <p ref="paragraph" class="message-text" :class="{'emoji-only':emojiOnly(spans)}"><template v-for="(part,i) in spans" :key="i">
    <template v-if="part.href"><a :href="part.href" :title="part.href" :class="part.style" @click.prevent="open(part.href)" @auxclick.prevent>{{ part.text }}</a><GifStar v-if="gifLink(part.href)" :href="part.href"/></template>
    <span v-else-if="part.kind==='everyone'" class="mention everyone" :class="part.style" title="Все участники сервера">{{ part.text }}</span>
    <button v-else-if="part.username" type="button" class="mention" :class="part.style" aria-haspopup="dialog" :title="'Профиль '+part.text" @click="emit('profile',$event,part.username)">{{ part.text }}</button>
    <img v-else-if="part.kind==='emoji'" class="inline-emoji" :alt="part.text" :title="part.text" :src="'data:image/png;base64,'+custom[part.text.slice(1,-1)]">
    <span v-else :class="[part.kind,part.style]">{{ part.text }}</span>
  </template></p>
  <a v-if="video" class="video-card" :href="video.href" :title="'Открыть в браузере · '+video.service"
    @click.prevent="open(video.href)" @auxclick.prevent>
    <span class="video-byline"><b>{{ video.service }}</b><span v-if="video.author">{{ video.author }}</span></span>
    <strong>{{ video.title || 'Открыть видео' }}</strong>
    <span v-if="video.image" class="video-cover">
      <img :src="video.image" alt="" @error="video.image=''; emit('resize')">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23"/><path d="M19 14 35 24 19 34Z"/></svg>
    </span>
  </a>
  <template v-if="preview">
    <ChatImage v-if="show" :src="preview" alt="Изображение по ссылке" @load="emit('resize')" @error="show=false; error='Не удалось загрузить изображение'"/>
    <button v-else class="show-gif" :title="preview" @click="show=true; error=''">Показать изображение с внешнего сайта</button>
  </template>
  <small v-if="error" class="chat-alert" role="status">{{ error }}</small>
</template>

<style scoped>
.message-text .gif-star { opacity:0; transition:opacity .12s }
.message-text a:hover + .gif-star,.message-text .gif-star:is(:hover,:focus-visible) { opacity:1 }
.video-card { display:grid; gap:6px; width:min(100%,400px); margin:7px 0 3px; text-decoration:none; color:#f3f4f8 }
.video-byline { display:flex; gap:9px; align-items:center; font-size:12px; color:#abb0bd }
.video-byline b { color:var(--accent) }
.video-byline span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.video-card strong { font-size:15px; line-height:1.35; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden }
.video-card:hover strong,.video-card:focus-visible strong { text-decoration:underline }
.video-cover { display:grid; place-items:center; position:relative; border-radius:9px; overflow:hidden; aspect-ratio:16/9; background:#101115 }
.video-cover img { width:100%; height:100%; object-fit:cover; position:absolute }
.video-cover svg { position:absolute; width:46px; fill:#101115cf; transition:fill .15s }
.video-cover path { fill:white }
.video-card:is(:hover,:focus-visible) svg { fill:#20252af5 }
.mention.everyone {background:#574528;color:#ffdc91;font-weight:600}
</style>
