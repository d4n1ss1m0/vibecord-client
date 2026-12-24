<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watchEffect } from 'vue'
import { RemoteAudioTrack, RemoteTrack, Track } from 'livekit-client'
const props = defineProps<{ track: RemoteTrack, deaf: boolean, embedded?: boolean }>()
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
watchEffect(() => {
  if (!props.embedded && props.track.source === Track.Source.ScreenShareAudio && props.track instanceof RemoteAudioTrack)
    props.track.setVolume(volume.value)
})
</script>
<template>
  <div v-if="track.kind === Track.Kind.Video" ref="viewer" class="stream-viewer">
    <video ref="element" autoplay playsinline muted></video>
    <button v-if="!embedded" @click="toggleFullscreen">{{ fullscreen ? 'Выйти из полного экрана' : 'Во весь экран' }}</button>
    <p v-if="fullscreenError" role="alert">{{ fullscreenError }}</p>
  </div>
  <template v-else>
    <audio ref="element" autoplay></audio>
    <label v-if="!embedded && track.source === Track.Source.ScreenShareAudio">Громкость трансляции
      <input v-model.number="volume" type="range" min="0" max="1" step=".05">
    </label>
  </template>
</template>
