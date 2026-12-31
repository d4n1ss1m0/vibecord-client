<script setup lang="ts">
import { inject, ref, watch } from 'vue'
import AvatarFace from './AvatarFace.vue'
import { profilesKey } from './profiles'
import { sampleAvatar } from './tile-color'

const props = defineProps<{ id: string, name: string, local?: boolean }>()
const profiles = inject(profilesKey)!
const color = ref<string>()
watch(() => profiles.get(props.id)?.avatar, () => { color.value = undefined })

function onAvatarLoad(event: Event) {
  if (event.target instanceof HTMLImageElement) color.value = sampleAvatar(event.target)
}
</script>

<template>
  <div class="voice-tile" :class="{ 'local-tile': local }" :style="{ backgroundColor: color }">
    <div class="avatar large" :class="local ? 'self-avatar' : 'remote-avatar'" @load.capture="onAvatarLoad">
      <AvatarFace :id="id" :name="name"/>
    </div>
    <slot/>
  </div>
</template>
