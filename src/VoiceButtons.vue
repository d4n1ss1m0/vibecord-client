<script setup lang="ts">
import VoiceIcon from './VoiceIcon.vue'
defineProps<{ mic: boolean, deaf: boolean, busy: boolean, joined: boolean }>()
defineEmits<{ microphone: [], headphones: [] }>()
</script>

<template>
  <button class="voice-toggle" :class="{ active: !mic }" :disabled="!joined || busy || deaf"
    :aria-pressed="!mic" aria-label="Отключить микрофон"
    :title="mic ? 'Выключить микрофон' : 'Включить микрофон'" @click="$emit('microphone')">
    <VoiceIcon :name="mic ? 'mic' : 'micOff'"/>
  </button>
  <button class="voice-toggle" :class="{ active: deaf }" :disabled="!joined || busy"
    :aria-pressed="deaf" aria-label="Отключить звук"
    :title="deaf ? 'Включить звук' : 'Отключить звук'" @click="$emit('headphones')">
    <VoiceIcon :name="deaf ? 'headphonesOff' : 'headphones'"/>
  </button>
</template>
