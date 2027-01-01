<script setup lang="ts">
import { inject, onMounted, onBeforeUnmount, ref } from 'vue'
import AvatarFace from './AvatarFace.vue'
import { profilesKey, jpeg } from './profiles'
const profiles=inject(profilesKey)!
import VoiceIcon from './VoiceIcon.vue'
import { profilePosition } from './profile-position'
import { statusLabels,statusOf } from './status'
import type { Member } from './chat'

const props = defineProps<{
  anchor: HTMLElement
  person: Member & { status?:keyof typeof statusLabels, signature?:string, online:boolean, sharing:boolean, microphone_muted?:boolean, deafened?:boolean }
  inviteRoom?: string
  inviting:boolean
  roomName: string
  canMention: boolean
  self: boolean
  speaking: boolean
  audio: {volume:number, muted:boolean}
}>()
const emit = defineEmits<{
  edit: []
  close: []
  invite: []
  direct: []
  mention: []
  change: [value:{volume?:number, muted?:boolean}]
}>()
const panel = ref<HTMLElement>()
function position() {
  const el = panel.value
  if (!el) return
  if (!props.anchor.isConnected) { emit('close'); return }
  const point = profilePosition(props.anchor.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, innerWidth, innerHeight)
  el.style.left = point.left + 'px'
  el.style.top = point.top + 'px'
}
function toggle(event: Event) {
  if ((event as ToggleEvent).newState === 'closed') emit('close')
}
function onScroll(event:Event) {
  if (event.target instanceof Element && event.target.contains(props.anchor)) position()
}
let observer:ResizeObserver
onMounted(() => {
  panel.value!.showPopover()
  position()
  observer = new ResizeObserver(position)
  observer.observe(panel.value!)
  window.addEventListener('resize',position)
  document.addEventListener('scroll',onScroll,true)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize',position)
  document.removeEventListener('scroll',onScroll,true)
})
</script>
<template>
  <section ref="panel" class="member-card" popover="auto" role="dialog" :aria-label="'Профиль ' + person.nickname" @toggle="toggle">
    <div class="cover">
      <img v-if="profiles.get(person.id)?.banner" :src="jpeg(profiles.get(person.id)!.banner!)" alt="">
      <button class="close" aria-label="Закрыть профиль" @click="panel?.hidePopover()">×</button>
    </div>
    <div class="info">
      <div class="portrait" :class="{speaking, online:person.online}"><AvatarFace :id="person.id" :name="person.nickname"/><i :data-status="statusOf(person)"/></div>
      <h2>{{ person.nickname }} <span v-if="person.role==='admin'" class="developer-badge" title="Глобальный администратор VibeCord">Developer</span></h2>
      <div class="login">@{{ person.username }} · {{ statusLabels[statusOf(person)] }}</div>
      <p v-if="person.signature" class="signature">{{ person.signature }}</p>
      <div v-if="roomName" class="room">
        <VoiceIcon name="speaker"/><strong>{{ roomName }}</strong>
        <span v-if="person.sharing" class="live-tag">LIVE</span>
        <VoiceIcon v-if="person.microphone_muted" name="micOff" title="Микрофон выключен"/>
        <VoiceIcon v-if="person.deafened" name="headphonesOff" title="Наушники выключены"/>
      </div>
      <div v-if="!self" class="audio">
        <label class="volume">Громкость голоса <output>{{ Math.round(audio.volume*100) }}%</output>
          <input type="range" min="0" max="2" step="0.01" :value="audio.volume" :aria-valuetext="Math.round(audio.volume*100)+'%'" @input="emit('change',{volume:($event.target as HTMLInputElement).valueAsNumber})">
        </label>
        <label class="mute"><VoiceIcon :name="audio.muted?'muted':'speaker'"/>Заглушить для меня
          <input type="checkbox" role="switch" :checked="audio.muted" @change="emit('change',{muted:($event.target as HTMLInputElement).checked})">
        </label>
      </div>
      <button v-if="self" class="ping" @click="emit('edit')">Редактировать профиль</button>
      <template v-else>
        <button class="ping" @click="emit('direct')">Написать сообщение</button>
        <button v-if="inviteRoom" class="invite" :disabled="inviting" @click="emit('invite')"><VoiceIcon name="speaker"/><span>{{ inviting ? 'Отправляем…' : 'Пригласить в «'+inviteRoom+'»' }}</span></button>
        <button v-if="canMention" class="mention-action" @click="emit('mention')">@ Упомянуть в чате</button>
      </template>
    </div>
  </section>
</template>
<style scoped>
.member-card { position:fixed; inset:auto; margin:0; width:min(298px,calc(100vw - 20px)); max-height:calc(100vh - 20px); overflow:auto; padding:0; color:#f2f3f7; background:#1b1d23; border:1px solid #ffffff1a; border-radius:16px; box-shadow:0 12px 44px #0008; font:13px/1.4 system-ui }
.signature { margin:10px 0 0; color:#e4e6ed }
.cover img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover }
.cover { position:relative; height:74px; background:radial-gradient(ellipse at 13% 100%,#5ab097,transparent 70%),linear-gradient(115deg,#277665,#34466c) }
.close { position:relative; float:right; margin:9px; width:27px; height:27px; border-radius:50%; background:#11151e85; font:20px/1 system-ui }
.close:hover { background:#15171c }
.info { padding:0 16px 16px; overflow-wrap:anywhere }
.portrait { position:relative; margin-top:-39px; display:grid; place-items:center; width:74px; height:74px; border-radius:50%; background:#55577e; border:5px solid #1b1d23; font-size:26px; font-weight:700 }
.portrait.speaking { box-shadow:inset 0 0 0 3px #68dda6 }
.portrait i { position:absolute; bottom:-2px; right:-2px; border-radius:50%; background:#858997; width:21px; height:21px; border:4px solid #1b1d23 }
.online i { background:#56da9a }
h2 { font-size:19px; margin:5px 0 1px }
.login { color:#b0b4c1; font-size:12px }
.room,.mute { display:flex; align-items:center; gap:8px }
.room { margin-top:14px; color:#cbcfdb }
.room strong { flex:1; min-width:0; font-weight:550 }
.voice-icon { flex:none; width:16px; height:16px }
.audio { margin-top:14px; background:#262930; border-radius:11px; padding:12px }
.volume { display:grid; grid-template-columns:1fr auto; gap:9px }
output { color:#98e6c6; font-variant-numeric:tabular-nums }
.volume input { width:100%; margin:0; grid-column:1/-1; accent-color:#94e4bf; cursor:pointer }
.mute { border-top:1px solid #ffffff12; margin-top:12px; padding-top:12px; cursor:pointer }
.mute input { appearance:none; margin:0 0 0 auto; border-radius:12px; background:#555967; padding:3px; width:34px; cursor:pointer }
.mute input::before { content:''; display:block; width:14px; height:14px; background:white; border-radius:50% }
.mute input:checked { background:#37966f }
.mute input:checked::before { transform:translateX(14px) }
.mention-action { width:100%; padding:8px; margin-top:5px; background:transparent; color:#bfc2ce }
.ping { width:100%; margin-top:14px; background:#93dfbf; color:#142f26; font-weight:650; padding:9px; border-radius:8px }
.invite {display:flex;align-items:center;justify-content:center;gap:7px;width:100%;margin-top:7px;padding:9px;border-radius:8px;color:#a6eace;background:#28423c;font-weight:600}
.invite span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.invite:hover {background:#31534a}
.ping:hover { background:#aff4d6 }
</style>
