<script setup lang="ts">
import {computed} from 'vue'
import {inviteDestination,type VoiceInvite,type Channel} from './chat'
import VoiceIcon from './VoiceIcon.vue'

const props=defineProps<{invite:VoiceInvite,rooms:Channel[],active:string,busy:boolean}>()
const emit=defineEmits<{join:[invite:VoiceInvite]}>()
const room=computed(()=>inviteDestination(props.invite,props.rooms))
const here=computed(()=>room.value?.id===props.active)
</script>
<template>
  <div class="voice-invite">
    <small>Приглашение в голосовой канал</small>
    <div class="destination">
      <div class="symbol"><VoiceIcon name="speaker"/></div>
      <div><strong>{{room?.name ?? invite.room_name}}</strong><span>{{invite.server_name}}</span></div>
    </div>
    <button :disabled="busy || !room || here" @click="emit('join',invite)">
      {{ !room ? 'Канал недоступен' : here ? 'Вы уже в канале' : 'Присоединиться' }}
    </button>
  </div>
</template>
<style scoped>
.voice-invite {box-sizing:border-box;width:min(330px,100%);margin:7px 0;padding:14px;border:1px solid #3b414b;border-radius:13px;background:#262930}
small,span {display:block;color:#b5bcc9;font:12px system-ui}
.destination {display:flex;align-items:center;gap:11px;margin:13px 0;overflow-wrap:anywhere}
.symbol {display:grid;place-items:center;flex:none;width:42px;height:42px;color:#90e6c4;background:#29443e;border-radius:13px}
.symbol svg {width:23px;height:23px}
strong {display:block;font:650 16px system-ui;margin-bottom:3px;color:#edf1f7}
.voice-invite button {border-radius:8px;width:100%;background:#90e2c2;color:#123629;padding:9px;font:650 13px system-ui}
.voice-invite button:hover {background:#acf0d8}
.voice-invite button:disabled {background:#353b45;color:#c2cad6;cursor:default}
</style>
