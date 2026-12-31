<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { RemoteAudioTrack, Track, type RemoteTrack } from 'livekit-client'
import { floatVideo } from './pip'
import { attachPreview } from './preview'
import AvatarFace from './AvatarFace.vue'
import type { Presence } from './profiles'
import Playback from './Playback.vue'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{ name: string, localVideo?: MediaStreamTrack, tracks: RemoteTrack[], viewers: Presence[], viewerError?: boolean, deaf: boolean }>()
const emit = defineEmits<{ close: [], pipKey: [event: KeyboardEvent] }>()
const root = ref<HTMLElement>()
const previewElement = ref<HTMLVideoElement>()
watchEffect(onCleanup => {
  const element = previewElement.value
  const video = props.localVideo
  if (!element || !video) return
  const detach = attachPreview(element, video)
  if (detach) onCleanup(detach)
})
const volume = ref(1)
const muted = ref(false)
const fullscreen = ref(false)
const controls = ref(false)
const viewersOpen = ref(false)
const viewerButton = ref<HTMLButtonElement>()
const viewerPanel = ref<HTMLElement>()
function toggleViewers() {
  viewersOpen.value = !viewersOpen.value
  revealControls()
}
function dismissViewers(event: Event) {
  if (!viewersOpen.value || !(event.target instanceof Node)) return
  if (!viewerButton.value?.contains(event.target) && !viewerPanel.value?.contains(event.target)) {
    viewersOpen.value = false
    if (root.value?.contains(event.target)) revealControls()
    else hideControls()
  }
}
function escapeViewers(event: KeyboardEvent) {
  if (!viewersOpen.value || event.key !== 'Escape') return
  event.stopPropagation()
  viewersOpen.value = false
  viewerButton.value?.focus()
  revealControls()
}
let hideTimer: ReturnType<typeof setTimeout>
function hideControls() {
  clearTimeout(hideTimer)
  viewersOpen.value = false
  controls.value = false
}
function revealControls() {
  if (!document.hasFocus()) return
  clearTimeout(hideTimer)
  controls.value = true
  if (!viewersOpen.value) hideTimer = setTimeout(hideControls, 2000)
}
function pointerActivity(event:PointerEvent) {
  if (event.buttons && event.target instanceof HTMLInputElement) {
    clearTimeout(hideTimer)
    controls.value = true
  } else revealControls()
}
const error = ref('')
const videos = computed(() => props.tracks.filter(t => t.source === Track.Source.ScreenShare))
const audio = computed(() => props.tracks.filter(t => t.source === Track.Source.ScreenShareAudio))
const pipTrack = computed(() => props.localVideo ?? videos.value[0]?.mediaStreamTrack)
const floating = ref(false)
let closePip: (()=>void) | undefined
function togglePip() {
  error.value = ''
  if (closePip) return closePip()
  if (!pipTrack.value) return
  try {
    closePip = floatVideo(pipTrack.value, props.name, () => {
      floating.value = false
      closePip = undefined
    }, event => emit('pipKey', event))
    floating.value = true
  } catch { error.value = 'Не удалось открыть «Картинку в картинке».' }
}
watch(pipTrack, () => closePip?.())
onBeforeUnmount(() => closePip?.())
function syncFullscreen() {
  fullscreen.value = document.fullscreenElement === root.value
  hideControls()
  if (fullscreen.value) revealControls()
}
async function toggleFullscreen() {
  error.value = ''
  try {
    if (fullscreen.value) await document.exitFullscreen()
    else await root.value?.requestFullscreen()
  } catch { error.value = 'Не удалось открыть полный экран.' }
}
watchEffect(() => {
  for (const track of audio.value) {
    if (track instanceof RemoteAudioTrack) track.setVolume(muted.value || props.deaf ? 0 : volume.value)
  }
})
onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreen)
  window.addEventListener('blur',hideControls)
  document.addEventListener('pointerdown', dismissViewers, true)
  document.addEventListener('focusin', dismissViewers)
  document.addEventListener('keydown', escapeViewers, true)
})
onBeforeUnmount(() => {
  hideControls()
  document.removeEventListener('fullscreenchange', syncFullscreen)
  window.removeEventListener('blur',hideControls)
  document.removeEventListener('pointerdown', dismissViewers, true)
  document.removeEventListener('focusin', dismissViewers)
  document.removeEventListener('keydown', escapeViewers, true)
})
</script>
<template>
  <article ref="root" class="broadcast" :aria-label="name" :class="{'controls-hidden':!controls}"
    @pointermove="pointerActivity" @pointerdown="pointerActivity" @pointerup="revealControls"
    @pointerleave="hideControls" @pointercancel="hideControls" @focusin="revealControls" @keydown="revealControls">
    <header class="broadcast-header">
      <div class="broadcast-avatar">{{ name.slice(0, 1).toUpperCase() }}</div>
      <div class="broadcast-author"><strong>{{ name }}</strong><span>Демонстрация экрана</span></div>
      <button ref="viewerButton" class="viewer-toggle" title="Кто смотрит трансляцию" :aria-expanded="viewersOpen"
        :aria-label="viewerError ? 'Список зрителей недоступен' : 'Зрители: '+viewers.length" @click="toggleViewers">
        <VoiceIcon name="eye"/>{{ viewerError ? '—' : viewers.length }}
      </button>
      <span class="broadcast-live"><i/>В эфире</span>
      <button class="broadcast-icon" :title="localVideo ? 'Скрыть предпросмотр' : 'Закрыть трансляцию'" :aria-label="localVideo ? 'Скрыть предпросмотр' : 'Закрыть трансляцию'" @click="$emit('close')">×</button>
    </header>
    <section v-if="viewersOpen" ref="viewerPanel" class="viewer-panel" aria-label="Зрители трансляции">
      <strong>Сейчас смотрят</strong>
      <p v-if="viewerError">Список зрителей недоступен</p>
      <p v-else-if="!viewers.length">Пока нет зрителей</p>
      <ul v-else>
        <li v-for="person in viewers" :key="person.id">
          <span class="avatar remote-avatar"><AvatarFace :id="person.id" :name="person.nickname"/></span>
          <div><b>{{ person.nickname }}</b><small>@{{ person.username }}</small></div>
        </li>
      </ul>
    </section>
    <div class="broadcast-video" @dblclick="toggleFullscreen">
      <video v-if="localVideo" ref="previewElement" autoplay muted playsinline/>
      <Playback v-for="track in videos" :key="track.sid" :track="track" :deaf="deaf" embedded/>
      <div v-if="!localVideo && !videos.length" class="broadcast-wait"><VoiceIcon name="screen"/><span>Подключаем видео…</span></div>
    </div>
    <Playback v-for="track in audio" :key="track.sid" :track="track" :deaf="deaf || muted" embedded/>
    <footer class="broadcast-controls">
      <span v-if="localVideo" class="silent-preview"><VoiceIcon name="muted"/>Предпросмотр без звука</span>
      <template v-else>
      <button class="broadcast-icon" :disabled="!audio.length" :title="muted ? 'Включить звук трансляции' : 'Выключить звук трансляции'" :aria-pressed="muted" @click="muted = !muted"><VoiceIcon :name="muted || deaf ? 'muted' : 'speaker'"/></button>
      <label class="broadcast-volume"><span class="sr-only">Громкость трансляции</span><input v-model.number="volume" type="range" min="0" max="1" step=".01" :disabled="!audio.length || deaf"><output>{{ Math.round(volume * 100) }}%</output></label>
      </template>
      <span v-if="!localVideo && !audio.length" class="broadcast-audio-state">Без звука</span>
      <button class="broadcast-icon pip-control" :aria-pressed="floating" :disabled="!pipTrack" :title="floating ? 'Закрыть мини-окно' : 'Картинка в картинке'" @click="togglePip"><VoiceIcon name="pip"/></button>
      <button class="broadcast-icon" :title="fullscreen ? 'Выйти из полного экрана' : 'Во весь экран'" @click="toggleFullscreen"><VoiceIcon :name="fullscreen ? 'minimize' : 'maximize'"/></button>
    </footer>
    <p v-if="error" class="broadcast-error" role="alert">{{ error }}</p>
  </article>
</template>
