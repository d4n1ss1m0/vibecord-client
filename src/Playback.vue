<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watchEffect } from 'vue'
import { RemoteTrack, Track } from 'livekit-client'
const props = defineProps<{ track: RemoteTrack, deaf: boolean }>()
const element = ref<HTMLMediaElement>()
const volume = ref(1)
const viewer = ref<HTMLElement>()
const fullscreen = ref(false)
const fullscreenError = ref('')
function syncFullscreen() {
  fullscreen.value = !!viewer.value && document.fullscreenElement === viewer.value
}
onMounted(() => document.addEventListener('fullscreenchange', syncFullscreen))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen))
async function toggleFullscreen() {
  fullscreenError.value = ''
  try {
    if (fullscreen.value) await document.exitFullscreen()
    else await viewer.value?.requestFullscreen()
  } catch {
    fullscreenError.value = 'Не удалось переключить полноэкранный режим.'
  }
}
watchEffect(cleanup => {
  const el = element.value
  const track = props.track
  if (!el || (track.kind === Track.Kind.Audio && props.deaf)) return
  track.attach(el)
  cleanup(() => { track.detach(el) })
})
</script>
<template>
  <div v-if="track.kind === Track.Kind.Video" ref="viewer" class="stream-viewer">
    <video ref="element" autoplay playsinline muted></video>
    <button @click="toggleFullscreen">{{ fullscreen ? 'Выйти из полного экрана' : 'Во весь экран' }}</button>
    <p v-if="fullscreenError" role="alert">{{ fullscreenError }}</p>
  </div>
  <template v-else>
    <audio ref="element" autoplay :muted="deaf" :volume="volume"></audio>
    <label v-if="track.source === Track.Source.ScreenShareAudio">Громкость трансляции
      <input v-model.number="volume" type="range" min="0" max="1" step=".05">
    </label>
  </template>
</template>
