<script setup lang="ts">
import { computed, inject } from 'vue'
import { jpeg, profilesKey } from './profiles'
const props=defineProps<{ id:string, name:string }>()
const cache=inject(profilesKey)!
const photo=computed(()=>cache.get(props.id)?.avatar)
</script>
<template>
  <img v-if="photo" :src="jpeg(photo)" alt="" class="avatar-photo">
  <template v-else>{{ Array.from(name)[0]?.toUpperCase() }}</template>
</template>
<style scoped>
.avatar-photo { position:absolute; inset:0; width:100%; height:100%; border-radius:inherit; object-fit:cover; pointer-events:none }
</style>
