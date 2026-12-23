<script setup lang="ts">
const paths = {
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 11v1a7 7 0 0 0 14 0v-1 M12 19v3 M9 22h6',
  micOff: 'M10 3a3 3 0 0 1 5 2v5 M9 9v3a3 3 0 0 0 5 2 M5 11v1a7 7 0 0 0 12 5 M12 19v3 M9 22h6 M3 3l18 18',
  headphones: 'M3 15v-3a9 9 0 0 1 18 0v3 M3 13h4v8H5a2 2 0 0 1-2-2z M21 13h-4v8h2a2 2 0 0 0 2-2z',
  speaker: 'M3 9h4l5-4v14l-5-4H3z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6 M22 9l-6 6',
  sliders: 'M4 6h4m4 0h8 M4 12h10m4 0h2 M4 18h2m4 0h10 M8 3v6 M16 9v6 M8 15v6',
  leave: 'M3 16v-3c3-5 15-5 18 0v3l-5-1v-3 M8 12v3z',
  maximize: 'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5',
  minimize: 'M3 8h5V3 M21 8h-5V3 M8 21v-5H3 M16 21v-5h5',
  screen: 'M3 4h18v13H3z M12 17v4 M8 21h8'
}
defineProps<{ name: keyof typeof paths }>()
</script>
<template><svg class="voice-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path :d="paths[name]"/></svg></template>
