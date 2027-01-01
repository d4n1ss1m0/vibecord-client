<script setup lang="ts">
const paths = {
  soundpad: 'M3 10v4 M7.5 6v12 M12 3v18 M16.5 7v10 M21 10v4',
  file: 'M6 3h8l5 5v13H5V3h1 M14 3v6h5 M9 13h6 M9 17h4',
  home: 'M3 10 12 3l9 7v10H15v-7H9v7H3z',
  updates: "M20 5v6h-6 M4 19v-6h6 M20 11a8 8 0 0 0-15-3 M4 13a8 8 0 0 0 15 3",
  startup: "M12 2v10 M6.3 5.2a9 9 0 1 0 11.4 0",
  developer: "M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z M15 15l6 6",
  gallery: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M3 17l5-5 4 4 4-5 5 6 M15 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
  edit: 'M15 5l4 4 M4 16 17 3a2 2 0 0 1 3 3L7 19l-4 1z M13 20h8',
  trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 14h12l1-14 M10 10v6 M14 10v6',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M8.5 9h.1 M15.5 9h.1 M8 14q4 5 8 0',
  forward: 'M14 5l8 7-8 7v-4c-6 0-9 1-12 5 1-7 4-11 12-11z',
  reply: 'M10 5 3 12l7 7v-4c5 0 8 1 11 4-1-7-4-10-11-10z',
  send: 'M3 3l18 9-18 9 3-9-3-9z M6 12h15',
  keyboard: 'M2 5h20v14H2z M6 9h.1 M10 9h.1 M14 9h.1 M18 9h.1 M6 12h.1 M10 12h.1 M14 12h.1 M18 12h.1 M8 15h8',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 11v1a7 7 0 0 0 14 0v-1 M12 19v3 M9 22h6',
  micOff: 'M10 3a3 3 0 0 1 5 2v5 M9 9v3a3 3 0 0 0 5 2 M5 11v1a7 7 0 0 0 12 5 M12 19v3 M9 22h6 M3 3l18 18',
  headphonesOff: 'M3 3l18 18 M3 17v-5q0-2 1-4 M8 4a9 9 0 0 1 13 8v5 M3 13h4v8H5a2 2 0 0 1-2-2z M17 13h4 M17 17v4h2',
  headphones: 'M3 15v-3a9 9 0 0 1 18 0v3 M3 13h4v8H5a2 2 0 0 1-2-2z M21 13h-4v8h2a2 2 0 0 0 2-2z',
  speaker: 'M3 9h4l5-4v14l-5-4H3z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6 M22 9l-6 6',
  sliders: 'M4 6h4m4 0h8 M4 12h10m4 0h2 M4 18h2m4 0h10 M8 3v6 M16 9v6 M8 15v6',
  leave: 'M3 16v-3c3-5 15-5 18 0v3l-5-1v-3 M8 12v3z',
  pip: 'M8 19H3V5h18v4 M11 12h10v7H11z',
  maximize: 'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5',
  minimize: 'M3 8h5V3 M21 8h-5V3 M8 21v-5H3 M16 21v-5h5',
  members: 'M15 20v-2a6 5 0 0 0-12 0v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M16 4a4 4 0 0 1 0 7 M18 14q4 1 4 6',
  exit: 'M10 4H4v16h6 M9 12h12 M16 7l5 5-5 5',
  signal: 'M4 20v-3 M9 20v-7 M14 20V9 M19 20V4',
  screen: 'M3 4h18v13H3z M12 17v4 M8 21h8'
}
defineProps<{ name: keyof typeof paths }>()
</script>
<template><svg class="voice-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path :d="paths[name]"/></svg></template>
