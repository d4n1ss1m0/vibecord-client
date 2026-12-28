<script lang="ts">
// Limit concurrent authenticated downloads when scrolling through a large collection.
const downloads=[Promise.resolve(),Promise.resolve()]
</script>
<script setup lang="ts">
import {ref,onMounted,onUnmounted} from 'vue'
const props=defineProps<{id:string,name:string}>()
const tile=ref<HTMLElement>()
const url=ref('')
let disposed=false
const observer=new IntersectionObserver(entries=>{
  if(!entries.some(entry=>entry.isIntersecting))return
  observer.disconnect()
  const next=downloads.shift()!.then(async()=>{
    if(disposed)return
    const bytes=await window.mediaSpike.chat.file(props.id,null)
    if(!disposed)url.value=URL.createObjectURL(new Blob([bytes],{type:'image/gif'}))
  }).catch(()=>{})
  downloads.push(next)
})
onMounted(()=>observer.observe(tile.value!))
onUnmounted(()=>{
  disposed=true
  observer.disconnect()
  if(url.value)URL.revokeObjectURL(url.value)
})
</script>
<template>
  <span ref="tile"><img v-if="url" :src="url" :alt="name"><template v-else>{{name}}</template></span>
</template>
<style scoped>
span,img { display:grid; place-items:center; width:100%; height:100%; object-fit:cover }
</style>
