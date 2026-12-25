<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { RemoteAudioTrack, Track, type RemoteTrack } from 'livekit-client'
import { floatVideo } from './pip'
import { attachPreview } from './preview'
import Playback from './Playback.vue'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{ name: string, localVideo?: MediaStreamTrack, tracks: RemoteTrack[], viewers: string[], deaf: boolean }>()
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
function syncFullscreen() { fullscreen.value = document.fullscreenElement === root.value }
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
onMounted(() => document.addEventListener('fullscreenchange', syncFullscreen))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen))
</script>
<template>
  <article ref="root" class="broadcast" :aria-label="name">
    <header class="broadcast-header">
      <div class="broadcast-avatar">{{ name.slice(0, 1).toUpperCase() }}</div>
      <div class="broadcast-author"><strong>{{ name }}</strong><span>Демонстрация экрана</span></div>
      <span class="broadcast-live"><i/>В эфире</span>
      <button class="broadcast-icon" :title="localVideo ? 'Скрыть предпросмотр' : 'Закрыть трансляцию'" :aria-label="localVideo ? 'Скрыть предпросмотр' : 'Закрыть трансляцию'" @click="$emit('close')">×</button>
    </header>
    <span class="stream-caption">{{ name }}</span>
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
      <span class="broadcast-viewers" :title="viewers.join(', ')">{{ viewers.length ? viewers.join(', ') : localVideo ? 'Зрителей нет' : 'Вы смотрите' }}</span>
      <button class="broadcast-icon pip-control" :aria-pressed="floating" :disabled="!pipTrack" :title="floating ? 'Закрыть мини-окно' : 'Картинка в картинке'" @click="togglePip"><VoiceIcon name="pip"/></button>
      <button class="broadcast-icon" :title="fullscreen ? 'Выйти из полного экрана' : 'Во весь экран'" @click="toggleFullscreen"><VoiceIcon :name="fullscreen ? 'minimize' : 'maximize'"/></button>
    </footer>
    <p v-if="error" class="broadcast-error" role="alert">{{ error }}</p>
  </article>
</template>
