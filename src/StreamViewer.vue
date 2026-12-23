<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { RemoteAudioTrack, Track, type RemoteTrack } from 'livekit-client'
import Playback from './Playback.vue'
import VoiceIcon from './VoiceIcon.vue'

const props = defineProps<{ name: string, tracks: RemoteTrack[], viewers: string[], deaf: boolean }>()
defineEmits<{ close: [] }>()
const root = ref<HTMLElement>()
const volume = ref(1)
const muted = ref(false)
const fullscreen = ref(false)
const error = ref('')
const videos = computed(() => props.tracks.filter(t => t.source === Track.Source.ScreenShare))
const audio = computed(() => props.tracks.filter(t => t.source === Track.Source.ScreenShareAudio))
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
  <article ref="root" class="broadcast">
    <header class="broadcast-header">
      <div class="broadcast-avatar">{{ name.slice(0, 1).toUpperCase() }}</div>
      <div class="broadcast-author"><strong>{{ name }}</strong><span>Демонстрация экрана</span></div>
      <span class="broadcast-live"><i/>В эфире</span>
      <button class="broadcast-icon" title="Закрыть трансляцию" aria-label="Закрыть трансляцию" @click="$emit('close')">×</button>
    </header>
    <div class="broadcast-video" @dblclick="toggleFullscreen">
      <Playback v-for="track in videos" :key="track.sid" :track="track" :deaf="deaf" embedded/>
      <div v-if="!videos.length" class="broadcast-wait"><VoiceIcon name="screen"/><span>Подключаем видео…</span></div>
    </div>
    <Playback v-for="track in audio" :key="track.sid" :track="track" :deaf="deaf || muted" embedded/>
    <footer class="broadcast-controls">
      <button class="broadcast-icon" :disabled="!audio.length" :title="muted ? 'Включить звук трансляции' : 'Выключить звук трансляции'" :aria-pressed="muted" @click="muted = !muted"><VoiceIcon :name="muted || deaf ? 'muted' : 'speaker'"/></button>
      <label class="broadcast-volume"><span class="sr-only">Громкость трансляции</span><input v-model.number="volume" type="range" min="0" max="1" step=".01" :disabled="!audio.length || deaf"><output>{{ Math.round(volume * 100) }}%</output></label>
      <span v-if="!audio.length" class="broadcast-audio-state">Без звука</span>
      <span class="broadcast-viewers" :title="viewers.join(', ')">{{ viewers.length ? viewers.join(', ') : 'Вы смотрите' }}</span>
      <button class="broadcast-icon" :title="fullscreen ? 'Выйти из полного экрана' : 'Во весь экран'" @click="toggleFullscreen"><VoiceIcon :name="fullscreen ? 'minimize' : 'maximize'"/></button>
    </footer>
    <p v-if="error" class="broadcast-error" role="alert">{{ error }}</p>
  </article>
</template>
