<script setup lang="ts">
import { nextTick, ref, reactive, watch, shallowRef, computed, onBeforeUnmount, onMounted } from 'vue'
import { Room, RoomEvent, Track, RemoteAudioTrack, type RemoteTrack } from 'livekit-client'
import { setMicGate, setGateThreshold, clampThreshold } from './mic-processing'
import { captureApplicationAudio } from './application-audio'
import { captureWindowsAudio } from './windows-audio'
import { modes,statusLabels,statusOf,type Mode } from './status'
import ClientUpdates from './ClientUpdates.vue'
import OverlaySettings from './OverlaySettings.vue'
import StartupSettings from './StartupSettings.vue'
import DeveloperPanel from './DeveloperPanel.vue'
import { provideGifs } from './gifs'
import PanelDivider from './PanelDivider.vue'
import ServerRail from './ServerRail.vue'
import { useChannels } from './channels'
import AvatarFace from './AvatarFace.vue'
import Soundpad from './Soundpad.vue'
import VoiceTile from './VoiceTile.vue'
import CallDuration from './CallDuration.vue'
import { callStarts } from './call-duration'
import { moveDestination } from './voice-move'
import ProfileEditor from './ProfileEditor.vue'
import { useProfiles, type Presence } from './profiles'
import ForwardDialog from './ForwardDialog.vue'
import {inviteDestination,type Message,type VoiceInvite} from './chat'
import MemberCard from './MemberCard.vue'
import CommunityChat from './CommunityChat.vue'
import Playback from './Playback.vue'
import StreamViewer from './StreamViewer.vue'
import { streamLayout } from './stream-layout'
import { monitorSpeakers } from './speaking'
import { keyLabel, useVoiceShortcuts } from './mic-shortcut'
import VoiceButtons from './VoiceButtons.vue'
import { cueLabels, playCue, silenceCue, type Cue } from './voice-feedback'
import VoiceIcon from './VoiceIcon.vue'
import MediaGallery from './MediaGallery.vue'
import MessageSearch from './MessageSearch.vue'
import NetworkPanel from './NetworkPanel.vue'
import MicTest from './MicTest.vue'

const state = ref('Вне комнаты'), error = ref(''), notice = ref('')
const authUser = ref<{id:string,username:string,nickname:string,role:'admin'|'member'} | null>(null)
provideGifs(()=>authUser.value?.id)
const retrySession = ref(false), sessionWarning = ref(false)
const authReady = ref(false), authMode = ref<'login'|'register'>('login')
const username = ref(''), nickname = ref(''), password = ref(''), inviteCode = ref('')
const activeRoom = ref('')
const soundpad = ref<InstanceType<typeof Soundpad>>()
let voiceJoin = ''
const busy = ref(false), joined = ref(false), deaf = ref(false), mic = ref(false)
const sharing = ref(false), systemAudio = ref(false), audioRequested = ref(true)
const height = ref(1080), fps = ref(60), bitrate = ref(12), relay = ref(false)
const linux = window.mediaSpike.linux
const windowLoopback = window.mediaSpike.loopback
const shareKind = ref<'window' | 'screen'>('window')
const portal = window.mediaSpike.portal
const playbackApps = ref<Array<{key:string, name:string}>>([])
const appKey = ref('')
async function refreshApps() {
  playbackApps.value = await window.mediaSpike.playbackApps().catch(() => [])
  if (!playbackApps.value.some(app => app.key === appKey.value)) appKey.value = ''
}
const wholeApp = ref(false)
const windowAudioReady = ref(false)
const audioNotice = ref('')
const shareDialog = ref(false)
const fullscreenStream = shallowRef<HTMLElement>()
function syncFullscreenStream() {
  const element = document.fullscreenElement
  fullscreenStream.value = element instanceof HTMLElement && element.matches('.broadcast') ? element : undefined
}
const monitors = ref<MediaDeviceInfo[]>([]), monitorId = ref('')
async function refreshMonitors() {
  const devices = await navigator.mediaDevices.enumerateDevices()
  monitors.value = devices.filter(d => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId) && /\bmonitor\b|\.monitor$/i.test(d.label))
  if (!monitors.value.some(d => d.deviceId === monitorId.value)) monitorId.value = ''
}
const people = shallowRef<{ id: string, name: string, screen: boolean, watching: boolean, tracks: RemoteTrack[] }[]>([])
const showMembers = ref(window.innerWidth > 900)
const localVideo = shallowRef<MediaStreamTrack>()
const preview = ref(false)
const sharingParticipant = ref('')
const presenceUsers = ref<Presence[]>([])
const voiceStarts = shallowRef(new Map<string,number>())
const {profiles,apply:applyProfile}=useProfiles(authUser,presenceUsers)
const presenceListError = ref('')
const presenceHeartbeatError = ref('')
const myPresence=computed(()=>presenceUsers.value.find(p=>p.id===authUser.value?.id))
const statusPanel=ref<HTMLElement>()
const savingMode=ref(false)
const modeError=ref('')
let modeRevision=0
async function setMode(mode:Mode){
  if(savingMode.value)return
  const account=authUser.value
  savingMode.value=true
  modeError.value=''
  try{
    await window.mediaSpike.presence.status(mode)
    if(account!==authUser.value)return
    modeRevision++
    if(myPresence.value)Object.assign(myPresence.value,{mode,status:mode})
    statusPanel.value?.hidePopover()
  }catch{modeError.value='Не удалось сохранить статус.'}
  finally{savingMode.value=false}
}
const peerStatus=(id?:string)=>statusOf(presenceUsers.value.find(p=>p.id===id))
const onlineUsers = computed(() => {
  const users = presenceUsers.value.filter(person => person.online).map(person => ({ ...person }))
  if (joined.value && authUser.value) {
    const self = users.find(person => person.id === authUser.value?.id || person.username === authUser.value?.username)
    if (self) Object.assign(self, { room: activeRoom.value, sharing: sharing.value, microphone_muted: joined.value && !mic.value, deafened: joined.value && deaf.value })
    else users.push({ ...authUser.value, online: true, room: activeRoom.value, sharing: sharing.value, watching: [], microphone_muted: joined.value && !mic.value, deafened: joined.value && deaf.value })
  }
  if (joined.value) for (const participant of people.value) {
    const matches=(person:{id:string,username:string})=>person.id===participant.id||person.username===participant.id
    // LiveKit's participant list is authoritative for the room currently joined.
    // Invisible members are intentionally absent from the API's online roster,
    // but their active voice connection must still appear in this room.
    const member=presenceUsers.value.find(matches)
    const voiceUser=users.find(matches)
    const visibleState=member?.status==='invisible'||member?.mode==='invisible'
      ? {status:'online' as const,mode:'online' as const}
      : {}
    if (voiceUser) Object.assign(voiceUser,{...visibleState,online:true,room:activeRoom.value,sharing:participant.screen})
    else users.push({
      ...(member??{id:participant.id,username:participant.id,nickname:participant.name,role:'member' as const,watching:[],microphone_muted:false,deafened:false}),
      ...visibleState,online:true,room:activeRoom.value,sharing:participant.screen
    })
  }
  return users
})
const roomUsers = (roomId: string) => onlineUsers.value.filter(person => person.room === roomId).map(person => ({ ...person, voiceId: peerIdentity(person.id, person.username) }))
const inviteOpen = ref(false)

const chatOpen = ref(false)
const forwarding=ref<Message>()
watch(authUser,()=>{forwarding.value=undefined})
const chatPanel = ref<InstanceType<typeof CommunityChat>>()
async function jumpToResult(channel:string,id:string){
  openChannel(channel)
  await nextTick()
  if(activeChat.value.id===channel)await chatPanel.value?.jump(id)
}
const serverRail=ref<InstanceType<typeof ServerRail>>()
const hiddenNotice=ref(-1)
const { mainMenu,showMainMenu,announcement,servers,currentServer,serverChanged,selectServer,canManage,allText,allVoice,category,mutedServers,muteServer,unreadServers,directChannels,directError,openDirect,textChannels,availableScreens,activeChat,openChannel,notifications,notificationPreview,channelError,drafts,
  createDialog,channelName,kind,newChannel,createChannel,creating,createError,refreshChannels } =
  useChannels(authUser,chatOpen,()=>{if(!deaf.value)cue('message_notification')},()=>myPresence.value?.mode==='dnd')
const canMoveVoice = computed(() => canManage.value || authUser.value?.role === 'admin')
const draggedMember = ref<{user:string, from:string}>()
const dropRoom = ref('')
const moveNotice = ref('')
let noticeTimer: ReturnType<typeof setTimeout>
const pendingMove = ref<{user:string, to:string}>()
function showMoveNotice(text:string) {
  clearTimeout(noticeTimer)
  moveNotice.value = text
  const pending = pendingMove.value
  noticeTimer = setTimeout(() => {
    if (pending && pending === pendingMove.value) {
      pendingMove.value = undefined
      showMoveNotice('Не удалось подтвердить переход участника.')
    } else moveNotice.value = ''
  }, pending ? 18000 : 4000)
}
watch(presenceUsers, users => {
  const pending = pendingMove.value
  if (!pending) return
  const arrived = users.find(p => p.id === pending.user && p.room === pending.to)
  if (arrived) {
    pendingMove.value = undefined
    showMoveNotice(arrived.nickname + ' перешёл в «' + (allVoice.value.find(c=>c.id===pending.to)?.name ?? 'голосовой канал') + '».')
  }
})
watch(() => authUser.value?.id, () => {
  clearTimeout(noticeTimer)
  pendingMove.value = undefined
  moveNotice.value = ''
  endDrag()
})
onBeforeUnmount(() => clearTimeout(noticeTimer))
function endDrag() {
  draggedMember.value = undefined
  dropRoom.value = ''
}
watch(currentServer, (next,old) => { if (next?.id !== old?.id) endDrag() })
function dragMember(event:DragEvent, user:string, from:string) {
  if (!event.dataTransfer || !canMoveVoice.value || user === authUser.value?.id) return event.preventDefault()
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-vibecord-member', user)
  draggedMember.value = {user,from}
}
function dragOverRoom(event:DragEvent, to:string) {
  if (!draggedMember.value || draggedMember.value.from === to || !canMoveVoice.value) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dropRoom.value = to
}
function leaveDropRoom(event:DragEvent, id:string) {
  if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return
  if (dropRoom.value === id) dropRoom.value = ''
}
async function dropMember(event:DragEvent, to:string) {
  const drag = draggedMember.value
  endDrag()
  if (!drag || drag.from === to || !canMoveVoice.value || event.dataTransfer?.getData('application/x-vibecord-member') !== drag.user) return
  try {
    await window.mediaSpike.presence.move(drag.user,drag.from,to)
    pendingMove.value = {user:drag.user,to}
    showMoveNotice('Перемещение запрошено. Ожидаем подключения участника…')
  } catch (e) {
    pendingMove.value = undefined
    showMoveNotice(String(e).includes('403') ? 'Недостаточно прав для перемещения.' :
      'Перемещение недоступно. Проверьте, что участник ещё в канале и его клиент обновлён.')
  }
}
const directUnread=computed(()=>directChannels.value.reduce((sum,c)=>sum+c.unread,0))
const offlineUsers=computed(()=>presenceUsers.value.filter(p=>!p.online && !onlineUsers.value.some(u=>u.id===p.id)))
const settingsOpen = ref(false)
const voiceServer=computed(()=>allVoice.value.find(c=>c.id===activeRoom.value)?.server_id??(activeRoom.value?'home':undefined))
const emojiCommunity=computed(()=>servers.value.find(s=>s.id===(activeChat.value.server_id || 'home')))
const callCommunity=computed(()=>servers.value.find(s=>s.id===voiceServer.value))
const callLabel=computed(()=>{
  const channel=allVoice.value.find(c=>c.id===activeRoom.value)
  const community=callCommunity.value
  return [mainMenu.value||community?.id!==currentServer.value?.id?community?.name:'', channel?.name].filter(Boolean).join(' · ')
})
const visibleMember=(person:{id:string})=>mainMenu.value||!currentServer.value||Object.hasOwn(currentServer.value.members,person.id)
const serverMembers=computed(()=>presenceUsers.value.filter(visibleMember))
const rosterOnline=computed(()=>onlineUsers.value.filter(visibleMember))
const rosterOffline=computed(()=>offlineUsers.value.filter(visibleMember))
const chatMembers=computed(()=>activeChat.value.kind==='dm'?presenceUsers.value.filter(p=>p.id===activeChat.value.peer_id||p.id===authUser.value?.id):serverMembers.value)
const settingsDialog = ref<HTMLDialogElement>()
const settingsPage = ref<'profile' | 'audio' | 'shortcuts' | 'sounds' | 'developer' | 'startup' | 'overlay' | 'updates'>('audio')
const { bindings, keydown: pipKeydown, cancel: cancelRecording } = useVoiceShortcuts(joined, () => {
  if (!deaf.value && !busy.value) void run(toggleMicrophone)
}, () => {
  if (!busy.value) void run(toggleDeaf)
})
const voiceBindings = reactive(bindings)
function changePage(page: typeof settingsPage.value) {
  cancelRecording()
  settingsPage.value = page
}
function editProfile() {
  profile.value=undefined
  changePage('profile')
  settingsDialog.value?.showModal()
  settingsOpen.value = true
  navigator.mediaDevices.addEventListener('devicechange', refreshDevices)
}
function closeSettings() {
  settingsOpen.value = false
  settingsPage.value='audio'
  cancelRecording()
  settingsDialog.value?.close()
  navigator.mediaDevices.removeEventListener('devicechange', refreshDevices)
}
function openSettings() {
  changePage('audio')
  settingsDialog.value?.showModal()
  settingsOpen.value = true
  navigator.mediaDevices.addEventListener('devicechange', refreshDevices)
  void refreshDevices()
}
onBeforeUnmount(closeSettings)
const settingsError = ref('')
const audioInputs = ref<MediaDeviceInfo[]>([])
const audioOutputs = ref<MediaDeviceInfo[]>([])
const selectedInput = ref(localStorage.getItem('vibecord.audioInput') ?? '')
const selectedOutput = ref(localStorage.getItem('vibecord.audioOutput') ?? '')
const noiseSuppression = ref(localStorage.getItem('vibecord.noiseSuppression') !== 'false')
const echoCancellation = ref(localStorage.getItem('vibecord.echoCancellation') !== 'false')
const outputVolume = ref(Math.max(0, Math.min(1, Number(localStorage.getItem('vibecord.outputVolume') ?? '1'))))
const autoGainControl = ref(localStorage.getItem('vibecord.autoGainControl') === 'true')
const micGate = ref(localStorage.getItem('vibecord.micGate') === 'true')
const threshold = ref(clampThreshold(Number(localStorage.getItem('vibecord.micThreshold') ?? -48)))
watch(threshold, value => {
  localStorage.setItem('vibecord.micThreshold', String(value))
  setGateThreshold(microphoneTrack(), value)
})
const processingBusy = ref(false)
const micWarning = ref('')
function microphoneProcessing() {
  return {
    noiseSuppression: noiseSuppression.value,
    echoCancellation: echoCancellation.value,
    autoGainControl: autoGainControl.value,
    voiceIsolation: false,
  }
}
async function refreshDevices() {
  settingsError.value = ''
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    audioInputs.value = devices.filter(device => device.kind === 'audioinput' && device.deviceId !== 'default' && !device.label.startsWith('VibeCord-'))
    audioOutputs.value = devices.filter(device => device.kind === 'audiooutput' && device.deviceId !== 'default')
    if (selectedInput.value && !audioInputs.value.some(device => device.deviceId === selectedInput.value)) selectedInput.value = ''
    if (selectedOutput.value && !audioOutputs.value.some(device => device.deviceId === selectedOutput.value)) selectedOutput.value = ''
  } catch {
    settingsError.value = 'Не удалось получить список устройств. Проверь разрешение на микрофон в системе.'
  }
}
async function chooseInput(deviceId: string) {
  settingsError.value = ''
  try {
    if (room && mic.value && !await room.switchActiveDevice('audioinput', deviceId || 'default')) throw Error('input unavailable')
    checkProcessing()
    selectedInput.value = deviceId
    localStorage.setItem('vibecord.audioInput', deviceId)
  } catch { settingsError.value = 'Не удалось переключить микрофон.' }
}
async function chooseOutput(deviceId: string) {
  settingsError.value = ''
  try {
    if (room) {
      const applied = await room.switchActiveDevice('audiooutput', deviceId || 'default')
      if (!applied) throw new Error('device switch not supported')
    }
    selectedOutput.value = deviceId
    localStorage.setItem('vibecord.audioOutput', deviceId)
  } catch { settingsError.value = 'Не удалось переключить устройство вывода. Проверь поддержку выбора выхода в этой системе.' }
}
function microphoneTrack() {
  return room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack
}
function checkProcessing() {
  const actual = microphoneTrack()?.getSourceTrackSettings()
  if (!actual) return
  const mismatches = []
  if (actual.noiseSuppression !== noiseSuppression.value) mismatches.push('шумоподавление')
  if (actual.echoCancellation !== echoCancellation.value) mismatches.push('подавление эха')
  if (actual.autoGainControl !== autoGainControl.value) mismatches.push('автоусиление')
  micWarning.value = mismatches.length ? 'Система не подтвердила настройки — ' + mismatches.join(', ') + '.' : ''
}
async function configureMicrophone(update: boolean) {
  const track = microphoneTrack()
  if (!track) return
  processingBusy.value = true
  const gateFailed = () => {
    if (track === microphoneTrack()) micWarning.value = 'Фильтр пауз недоступен. Микрофон работает без него.'
  }
  try {
    if (update) await track.applyConstraints(microphoneProcessing())
    if (track !== microphoneTrack()) return
    checkProcessing()
    await setMicGate(track, micGate.value, gateFailed, threshold.value).catch(gateFailed)
  } catch {
    micWarning.value = 'Не удалось применить обработку. Выключи и снова включи микрофон.'
  } finally {
    processingBusy.value = false
  }
}
async function updateMicrophoneProcessing(updateNative = true) {
  for (const [key, value] of Object.entries({ noiseSuppression, echoCancellation, autoGainControl, micGate })) {
    localStorage.setItem('vibecord.' + key, String(value.value))
  }
  await configureMicrophone(updateNative)
}
const profile = shallowRef<{id:string, anchor:HTMLElement}>()
const profileMember = computed(() => {
  const id = profile.value?.id
  return onlineUsers.value.find(p => p.id === id) ?? offlineUsers.value.find(p => p.id === id)
})
const profileVoiceId = computed(() => {
  const member = profileMember.value
  return member ? peerIdentity(member.id, member.username) || member.id : ''
})
function openProfile(event:MouseEvent, id:string) {
  const anchor = event.currentTarget as HTMLElement
  profile.value = profile.value?.anchor === anchor ? undefined : {id,anchor}
}
const inviting=ref(false)
const inviteRoom=computed(()=>{
  const peer=profileMember.value
  const server=callCommunity.value
  if(!peer || !joined.value || !server || !Object.hasOwn(server.members,peer.id) ||
      peer.room===activeRoom.value || people.value.some(p=>p.id===peer.id))return
  return allVoice.value.find(c=>c.id===activeRoom.value)
})
const actionNotice=ref('')
let actionTimer:ReturnType<typeof setTimeout>
function reportNotice(text:string){
  clearTimeout(actionTimer)
  actionNotice.value=text
  actionTimer=setTimeout(()=>actionNotice.value='',4000)
}
onBeforeUnmount(()=>clearTimeout(actionTimer))
async function inviteProfile(){
  const target=inviteRoom.value, peer=profileMember.value, account=authUser.value
  if(!target||!peer||!account||inviting.value)return
  inviting.value=true
  profile.value=undefined
  try{
    await window.mediaSpike.chat.inviteVoice(peer.id,target.id,voiceJoin,crypto.randomUUID())
    if(authUser.value?.id!==account.id)return
    refreshChannels()
    reportNotice('Приглашение в «'+target.name+'» отправлено в ЛС · '+peer.nickname)
  }catch(e){
    if(authUser.value?.id===account.id)reportNotice(String(e).includes('429')?'Слишком много сообщений. Попробуйте чуть позже.':'Не удалось отправить приглашение. Проверьте подключение и доступ к серверу.')
  }finally{inviting.value=false}
}
function acceptVoiceInvite(invite:VoiceInvite){
  const destination=inviteDestination(invite,allVoice.value)
  if(!destination){reportNotice('Канал недоступен.');return}
  void run(async()=>{
    try{
      if(room)await switchRoom(destination.id)
      else await connectToRoom(destination.id)
      if(activeRoom.value===destination.id){
        selectServer(invite.server_id)
        chatOpen.value=false
      }
    }catch{
      refreshChannels()
      reportNotice('Не удалось подключиться к каналу. Проверьте соединение и доступ к серверу.')
    }
  })
}
function directProfile() {
  const person=profileMember.value
  profile.value=undefined
  if(person)void openDirect(person.id)
}
function mentionProfile() {
  const person = profileMember.value
  profile.value = undefined
  if (person) {
    if(activeChat.value.kind==='dm' && activeChat.value.peer_id!==person.id)return
    chatOpen.value = true
    void chatPanel.value?.mention(person)
  }
}
watch(profileMember, person => { if (!person) profile.value = undefined })
type VoicePreference = { muted: boolean, volume: number }
const voicePrefs = ref<Record<string, VoicePreference>>({})
watch(() => authUser.value?.id, id => {
  profile.value = undefined
  voicePrefs.value = {}
  if (!id) return
  try {
    const saved = JSON.parse(localStorage.getItem('vibecord.voice.' + id) || '{}')
    for (const [peer, value] of Object.entries(saved) as [string, VoicePreference][]) {
      if (value && typeof value.muted === 'boolean' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 2)
        voicePrefs.value[peer] = value
    }
  } catch { /* Start with default levels if storage is unavailable. */ }
})
function preference(id: string): VoicePreference {
  return voicePrefs.value[id] ?? { muted: false, volume: 1 }
}
function voiceGain(id: string) {
  const pref = preference(id)
  return pref.muted ? 0 : outputVolume.value * pref.volume
}
function changeVoice(id: string, change: Partial<VoicePreference>) {
  voicePrefs.value[id] = { ...preference(id), ...change }
  updateOutputVolume()
  localStorage.setItem('vibecord.voice.' + authUser.value?.id, JSON.stringify(voicePrefs.value))
}
function peerIdentity(id: string, username: string) {
  return people.value.find(p => p.id === id || p.id === username)?.id ?? ''
}
let stopSpeakers: (() => void) | undefined
function startSpeakers(r: Room) {
  stopSpeakers?.()
  stopSpeakers = monitorSpeakers(() => {
    if (room !== r) return []
    return [r.localParticipant, ...r.remoteParticipants.values()].flatMap(p => {
      const pub = p.getTrackPublication(Track.Source.Microphone)
      if (!pub || pub.isMuted || (p === r.localParticipant && deaf.value)) return []
      return [{ id: p.identity, track: pub.track?.mediaStreamTrack, fallback: p.isSpeaking }]
    })
  }, ids => { speakers.value = ids })
}
const speakers = shallowRef(new Set<string>())
const speakingSelf = computed(() => joined.value && mic.value && !deaf.value &&
  !!room && speakers.value.has(room.localParticipant.identity))
const overlayNames=computed(()=>[
  ...(speakingSelf.value?['Вы']:[]),
  ...people.value.filter(p=>speakers.value.has(p.id)).map(p=>profiles.get(p.id)?.nickname || p.name)
].slice(0,6))
function memberSpeaking(person: {id:string, username:string, room:string}) {
  if (!joined.value || person.room !== activeRoom.value) return false
  if (person.id === authUser.value?.id || person.username === authUser.value?.username) return speakingSelf.value
  return speakers.value.has(peerIdentity(person.id, person.username))
}
function remoteVoiceState(identity: string) {
  return presenceUsers.value.find(person => person.id === identity || person.username === identity)
}
const soundsEnabled = ref(localStorage.getItem('vibecord.voiceSounds') !== 'false')
watch(soundsEnabled, enabled => {
  localStorage.setItem('vibecord.voiceSounds', String(enabled))
  if (!enabled) silenceCue()
})
function cue(name: Cue) {
  if (soundsEnabled.value) void playCue(name, selectedOutput.value, outputVolume.value)
}
const ownOnline = computed(() => !presenceListError.value && presenceUsers.value.some(p => p.id === authUser.value?.id && p.online))
function updateOutputVolume() {
  localStorage.setItem('vibecord.outputVolume', String(outputVolume.value))
  if (!room) return
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      if (publication.source === Track.Source.Microphone && publication.track instanceof RemoteAudioTrack) publication.track.setVolume(voiceGain(participant.identity))
    }
  }
}
const current = (id: string) => people.value.find(person => person.id === id)
let room: Room | undefined
let restoreMic = false
let stopWindowAudio: (() => void) | undefined
let presenceTimer: ReturnType<typeof setInterval> | undefined
const watching = reactive(new Set<string>())
watch(() => [activeRoom.value, sharing.value, mic.value, deaf.value, ...watching], () => {
  if (authUser.value) void updatePresence()
})
function sync() {
  if (!room) return
  mic.value = room.localParticipant.isMicrophoneEnabled
  sharing.value = room.localParticipant.isScreenShareEnabled
  systemAudio.value = !!room.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.track &&
    (shareKind.value !== 'window' || windowAudioReady.value)
  people.value = Array.from(room.remoteParticipants.values(), p => {
    const screen = p.trackPublications.size > 0 && !!p.getTrackPublication(Track.Source.ScreenShare)
    const pubs = Array.from(p.trackPublications.values())
    for (const pub of pubs) {
      const stream = pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio
      const want = pub.source === Track.Source.Microphone || (stream && screen && watching.has(p.identity))
      if (pub.isDesired !== want) pub.setSubscribed(want)
      if (pub.source === Track.Source.Microphone && pub.track instanceof RemoteAudioTrack) pub.track.setVolume(voiceGain(p.identity))
    }
    return { id: p.identity, name: p.name || p.identity, screen, watching: watching.has(p.identity), tracks: pubs.flatMap(pub => pub.track ? [pub.track] : []) }
  })
  const localScreen = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack
  if (localScreen !== localVideo.value) {
    localVideo.value = localScreen
    preview.value = !!localScreen
  }
  if (localScreen) sharingParticipant.value = room.localParticipant.identity
  else if (sharingParticipant.value === room.localParticipant.identity) sharingParticipant.value = ''
}
async function run(action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try { await action() }
  catch (e) {
    const detail = e instanceof Error ? e.message : ''
    error.value = detail.includes('invalid_credentials') || detail.includes('401') ? 'Неверный логин или пароль.' :
      detail.includes('invalid_invitation') ? 'Приглашение недействительно или уже использовано.' :
      detail.includes('username_unavailable') ? 'Этот логин уже занят.' :
      detail.includes('invalid_request') ? 'Сервер отклонил данные. Проверьте логин, имя, пароль и полный код приглашения.' :
      detail.includes('429') ? 'Слишком много попыток. Попробуйте позже.' :
      detail ? `Ошибка: ${detail}` : 'Действие не выполнено. Повторите попытку.'
  } finally { sync(); busy.value = false }
}
function reset(r: Room) {
  if (room !== r) return
  stopWindowAudio?.()
  stopWindowAudio = undefined
  window.mediaSpike.stopCapture()
  audioNotice.value = ''
  stopSpeakers?.()
  stopSpeakers = undefined
  if (joined.value) cue('user_leave')
  r.removeAllListeners()
  room = undefined
  localVideo.value = undefined
  preview.value = false
  watching.clear()
  monitors.value = []
  monitorId.value = ''
  joined.value = deaf.value = restoreMic = mic.value = sharing.value = systemAudio.value = false
  people.value = []
  sharingParticipant.value = ''
  state.value = 'Вне комнаты'
  activeRoom.value = ''
  voiceJoin = ''
}
async function enterRoom(roomId: string) {
  chatOpen.value = false
  if (joined.value && activeRoom.value === roomId) return
  if (room) await switchRoom(roomId)
  else await connectToRoom(roomId)
}
async function updatePresence() {
  try {
    await window.mediaSpike.presence.heartbeat({room: activeRoom.value, join:voiceJoin, sharing: sharing.value, watching: [...watching], microphone_muted: joined.value && !mic.value, deafened: joined.value && deaf.value})
    presenceHeartbeatError.value = ''
  } catch (e) { presenceHeartbeatError.value = e instanceof Error ? e.message : 'ошибка heartbeat' }
}
function startPresence() {
  if (presenceTimer) return
  const user = authUser.value
  let loading = false
  async function refresh() {
    if (loading || !user || authUser.value !== user) return
    loading = true
    try {
      const revision=modeRevision
      const result = await window.mediaSpike.presence.list()
      if(revision!==modeRevision)return
      if (authUser.value !== user) return
      voiceStarts.value = callStarts(result.users, performance.now())
      presenceUsers.value = result.users
      presenceListError.value = ''
      if (result.voice_move && joined.value && !busy.value) {
        const target = moveDestination(result.voice_move, voiceJoin, activeRoom.value, allVoice.value)
        if (target) void run(async () => {
          await switchRoom(target.id, true)
          if (activeRoom.value === target.id) showMoveNotice('Администратор переместил вас в «' + target.name + '». Микрофон выключен.')
        })
      }
    } catch (e) {
      if (authUser.value === user && /HTTP 401 unauthorized/.test(String(e))) {
        await logout().catch(()=>{})
        notice.value='Сеанс завершён. Войдите снова.'
        return
      }
      if (authUser.value === user) presenceListError.value = e instanceof Error ? e.message : 'ошибка списка участников'
    } finally { loading = false }
  }
  void refresh()
  presenceTimer = setInterval(refresh, 2000)
  window.addEventListener('focus', refresh)
  window.addEventListener('online', refresh)
  stopPresence = () => {
    clearInterval(presenceTimer)
    presenceTimer = undefined
    window.removeEventListener('focus', refresh)
    window.removeEventListener('online', refresh)
    voiceStarts.value = new Map()
    presenceUsers.value = []
  }
}
let stopPresence = () => {}
async function connectToRoom(roomId: string, issuedGrant?: {url: string, token: string}, movedDeaf?: boolean) {
  const r = new Room({ webAudioMix: true })
  room = r
  state.value = 'Подключение'
  function roomCue(name: Cue) {
    if (room === r && joined.value && !deaf.value && state.value === 'В комнате') cue(name)
  }
  r.on(RoomEvent.TrackPublished, pub => {
    if (pub.source === Track.Source.ScreenShare) roomCue('stream_start')
    sync()
  }).on(RoomEvent.TrackUnpublished, (pub, p) => {
    if (pub.source === Track.Source.ScreenShare) roomCue('stream_end')
    if (pub.source === Track.Source.ScreenShare) watching.delete(p.identity)
    sync()
  })
    .on(RoomEvent.TrackSubscribed, sync).on(RoomEvent.TrackUnsubscribed, sync)
    .on(RoomEvent.LocalTrackPublished, pub => {
      if (pub.source === Track.Source.ScreenShare) roomCue('stream_start')
      sync()
    }).on(RoomEvent.LocalTrackUnpublished, pub => {
      if (pub.source === Track.Source.ScreenShare) roomCue('stream_end')
      if (pub.source === Track.Source.ScreenShare) {
        stopWindowAudio?.()
        stopWindowAudio = undefined
        window.mediaSpike.stopCapture()
        audioNotice.value = ''
        const audio = r.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.track
        if (audio) {
          audio.stop()
          void r.localParticipant.unpublishTrack(audio).catch(() => { error.value = 'Не удалось снять публикацию остановленной аудиодорожки.' })
        }
      }
      sync()
    })
    .on(RoomEvent.ParticipantConnected, () => { roomCue('user_join'); sync() })
    .on(RoomEvent.ParticipantDisconnected, p => { roomCue('user_leave'); watching.delete(p.identity); sync() })
    .on(RoomEvent.Reconnecting, () => { if (room === r) { stopSpeakers?.(); stopSpeakers = undefined; state.value = 'Восстановление связи' } })
    .on(RoomEvent.Reconnected, () => { if (room === r) { startSpeakers(r); state.value = 'В комнате'; sync() } })
    .on(RoomEvent.Disconnected, () => reset(r))
  try {
    const grant = issuedGrant ?? await window.mediaSpike.token(roomId)
    await r.connect(grant.url, grant.token, {autoSubscribe: false, rtcConfig: {iceTransportPolicy: relay.value ? 'relay' : 'all'}})
    if (selectedInput.value) await r.switchActiveDevice('audioinput', selectedInput.value).catch(() => { settingsError.value = 'Выбранный микрофон недоступен.'; return false })
    if (selectedOutput.value) await r.switchActiveDevice('audiooutput', selectedOutput.value).catch(() => { settingsError.value = 'Выбранное устройство вывода недоступно.'; return false })
    if (room !== r) return
    voiceJoin = crypto.randomUUID()
    deaf.value = movedDeaf ?? false
    joined.value = true
    activeRoom.value = roomId
    state.value = 'В комнате'
    sync()
    await r.startAudio()
    if (room !== r) return
    startSpeakers(r)
    cue('user_join')
    if (movedDeaf === undefined) await restoreMicrophone(r)
  } catch (e) { await r.disconnect(); reset(r); throw e }
}
async function switchRoom(roomId: string, moved = false) {
  if (!room || roomId === activeRoom.value) return
  const oldRoom = room
  const movedDeaf = moved ? deaf.value : undefined
  const grant = await window.mediaSpike.token(roomId)
  if (room !== oldRoom) return
  if (moved) shareDialog.value = false
  if (sharing.value) await oldRoom.localParticipant.setScreenShareEnabled(false)
  if (room !== oldRoom) return
  await oldRoom.disconnect()
  await connectToRoom(roomId, grant, movedDeaf)
}
async function login() {
  const result = await window.mediaSpike.auth.login({username:username.value,password:password.value})
  authUser.value = result.user
  password.value = ''
  startPresence()
  retrySession.value = false
  saveFailed.value = false
  sessionWarning.value = !result.persistent
}
async function register() {
  const login = username.value.trim().toLowerCase()
  const name = nickname.value.trim()
  const code = inviteCode.value.trim()
  if (!/^[a-z0-9._-]{3,32}$/.test(login)) throw Error('Логин: от 3 до 32 символов, латинские буквы, цифры, точка, дефис или подчёркивание.')
  if ([...name].length < 1 || [...name].length > 48 || /[\p{Cc}]/u.test(name)) throw Error('Имя: от 1 до 48 символов без переносов строк и управляющих символов.')
  if ([...password.value].length < 12 || [...password.value].length > 128) throw Error('Пароль должен содержать от 12 до 128 символов.')
  const codeLength = new TextEncoder().encode(code).length
  if (codeLength < 32 || codeLength > 128) throw Error('Код приглашения неполный. Скопируйте его целиком.')
  await window.mediaSpike.auth.register({invite_code:code,username:login,nickname:name,password:password.value})
  authMode.value = 'login'
  inviteCode.value = ''; password.value = ''
  notice.value = 'Аккаунт создан. Теперь войдите с логином и паролем.'
}
async function logout() {
  closeSettings()
  hiddenNotice.value=-1
  inviteOpen.value=false
  inviteCode.value=''
  stopPresence()
  if (room) await room.disconnect().catch(()=>{})
  try { await window.mediaSpike.auth.logout() }
  finally { authUser.value = null; password.value = ''; notice.value = 'Вы вышли из аккаунта.' }
}
async function createInvite() {
  const result = await window.mediaSpike.auth.invite()
  inviteCode.value = result.invite_code
  inviteOpen.value = true
}
async function setMicrophone(enabled: boolean) {
  const participant = room?.localParticipant
  if (!participant) return
  if (enabled) {
    await participant.setMicrophoneEnabled(true, {
      deviceId: selectedInput.value || undefined, channelCount: 1, ...microphoneProcessing(),
    })
    if (participant === room?.localParticipant) await configureMicrophone(false)
  } else {
    const track = participant.getTrackPublication(Track.Source.Microphone)?.track
    if (track) await participant.unpublishTrack(track, true)
  }
}
// Save confirmed user actions only. Disconnecting also unpublishes the track.
function rememberMicrophone(enabled: boolean) {
  const id = authUser.value?.id
  if (!id) return
  try {
    localStorage.setItem('vibecord.micEnabled.' + id, String(enabled))
  } catch {
    error.value = 'Не удалось сохранить состояние микрофона.'
  }
}
async function restoreMicrophone(r: Room) {
  const id = authUser.value?.id
  if (!id || room !== r || deaf.value) return
  try {
    if (localStorage.getItem('vibecord.micEnabled.' + id) !== 'true') return
    await setMicrophone(true)
    if (room !== r) return
    sync()
    if (mic.value) return
  } catch {
    // A microphone error must not disconnect a listener.
  }
  if (room === r) error.value = 'Не удалось включить микрофон. Проверьте устройство и разрешения.'
}
async function toggleMicrophone() {
  const currentRoom = room
  if (!currentRoom || deaf.value) return
  const enabled = !currentRoom.localParticipant.isMicrophoneEnabled
  await setMicrophone(enabled)
  if (room === currentRoom && currentRoom.localParticipant.isMicrophoneEnabled === enabled) {
    rememberMicrophone(enabled)
    cue(enabled ? 'microphone_on' : 'microphone_off')
  }
}
async function toggleDeaf() {
  if (!room) return
  const currentRoom = room
  if (!deaf.value) {
    restoreMic = room.localParticipant.isMicrophoneEnabled
    await setMicrophone(false)
    if (room !== currentRoom) return
    deaf.value = true
  } else {
    await setMicrophone(restoreMic)
    if (room !== currentRoom) return
    deaf.value = false
  }
  rememberMicrophone(!deaf.value && currentRoom.localParticipant.isMicrophoneEnabled)
  cue(deaf.value ? 'headphones_off' : 'headphones_on')
}
async function share() {
  if (!room) return
  if (sharing.value) { await room.localParticipant.setScreenShareEnabled(false); return }
  const currentRoom = room
  const participant = room.localParticipant
  const kind = shareKind.value
  const withAudio = audioRequested.value
  audioNotice.value = ''

  windowAudioReady.value = false
  await window.mediaSpike.prepareCapture(kind, kind === 'window' && withAudio && (portal ? !!appKey.value : wholeApp.value), appKey.value)
  try {
    const displayAudio = kind === 'screen' && windowLoopback && withAudio
      ? ({ restrictOwnAudio: true } as MediaTrackConstraints)
      : false
    await participant.setScreenShareEnabled(true, {
      audio: displayAudio,
      video: { displaySurface: kind === 'screen' ? 'monitor' : 'window' },
      surfaceSwitching: 'exclude',
      resolution: {width: height.value === 1080 ? 1920 : 1280, height: height.value, frameRate: fps.value},
      contentHint: 'motion'
    }, {simulcast: false, screenShareEncoding: {maxBitrate: Math.max(1, Math.min(20, bitrate.value)) * 1000000, maxFramerate: fps.value}})
  } catch (e) { window.mediaSpike.stopCapture(); throw e }
  const video = participant.getTrackPublication(Track.Source.ScreenShare)?.track
  if (!video || !withAudio) return
  const stillSharing = () => room === currentRoom && video === participant.getTrackPublication(Track.Source.ScreenShare)?.track
  if (kind === 'window') {
    const report = (connected: boolean) => {
      if (!stillSharing()) return
      windowAudioReady.value = connected
      audioNotice.value = connected ? '' : linux
        ? 'Нет отдельного источника звука. Видео идёт без звука. Ждём воспроизведения в выбранном окне.'
        : 'Захват звука остановлен. Проверьте, нет ли второго окна приложения.'
      sync()
    }
    try {
      const capture = linux
        ? await captureApplicationAudio(stillSharing, report)
        : await captureWindowsAudio(stillSharing, () => report(false))
      if (!stillSharing()) { capture.stop(); return }
      stopWindowAudio = capture.stop
      if (!linux) report(true)
      await participant.publishTrack(capture.track, { source: Track.Source.ScreenShareAudio })
      if (!stillSharing()) {
        capture.stop()
        await participant.unpublishTrack(capture.track)
      }
    } catch {
      if (!stillSharing()) return
      stopWindowAudio?.()
      stopWindowAudio = undefined
      window.mediaSpike.stopCapture()
      windowAudioReady.value = false
      systemAudio.value = false
      audioNotice.value = portal ? 'Видео без звука. Проверьте воспроизведение и доступ к PipeWire.' : linux
        ? 'Видео без звука. Нужны X11, PipeWire и данные о выбранном окне.'
        : 'Видео без звука. Закройте другие окна приложения и проверьте наличие компонента захвата Windows 11.'
    }
    return
  }
  if (!linux) return
  let capture: MediaStream | undefined
  try {
    let deviceId: string
    if (!monitorId.value) await refreshMonitors()
    if (!monitorId.value && monitors.value.length) monitorId.value = monitors.value[0].deviceId
    if (!monitorId.value) throw Error('no desktop monitor')
    if (video.mediaStreamTrack.getSettings().displaySurface !== 'monitor') throw Error('unconfirmed monitor')
    deviceId = monitorId.value
    if (!stillSharing()) throw Error('capture ended')
    capture = await navigator.mediaDevices.getUserMedia({audio: {
      deviceId: {exact: deviceId}, echoCancellation: false, noiseSuppression: false, autoGainControl: false
    }})
    const audio = capture.getAudioTracks()[0]
    if (!audio || audio.getSettings().deviceId !== deviceId) throw Error('audio source unavailable')
    if (!stillSharing()) throw Error('capture ended')
    audio.addEventListener('ended', () => {
      if (!stillSharing()) return
      window.mediaSpike.stopCapture()
      const published = participant.getTrackPublication(Track.Source.ScreenShareAudio)?.track
      if (published?.mediaStreamTrack === audio) {
        void participant.unpublishTrack(published).catch(() => { error.value = 'Не удалось снять аудиодорожку.' })
      }
      audioNotice.value = 'Источник звука остановлен. Для повторного выбора запустите показ заново.'
    }, { once: true })
    await participant.publishTrack(audio, {source: Track.Source.ScreenShareAudio})
    if (!stillSharing()) { audio.stop(); await participant.unpublishTrack(audio) }
  } catch {
    capture?.getTracks().forEach(t => t.stop())
    window.mediaSpike.stopCapture()
    if (stillSharing()) {
      audioNotice.value = 'Видео запущено, но системный звук недоступен. Проверьте разрешение захвата экрана и устройства вывода.'

    }
  }
}

function view(id: string) {
  if (watching.has(id)) watching.delete(id)
  else watching.add(id)
  sync()
}
async function openShareDialog() {
  wholeApp.value = false
  appKey.value = ''
  if (portal) void refreshApps()
  shareKind.value = 'window'
  shareDialog.value = true
}
watch(shareKind, kind => {
  if (linux && kind === 'screen') void refreshMonitors().catch(() => { monitors.value = [] })
})
const publishers = computed(() => people.value.filter(person => person.screen))
const watchedPeople = computed(() => publishers.value.filter(person => watching.has(person.id)))
const streamCount = computed(() => watchedPeople.value.length + Number(preview.value && !!localVideo.value))
function watchAll() {
  chatOpen.value = false
  for (const person of publishers.value) watching.add(person.id)
  sync()
}
const gridElement = ref<HTMLElement>()
const gridSize = ref({ width: 0, height: 0 })
watch(gridElement, (element, _, cleanup) => {
  if (!element) return
  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    gridSize.value = { width, height }
  })
  observer.observe(element)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
const gridStyle = computed(() => {
  const { columns, rows } = streamLayout(streamCount.value, gridSize.value.width, gridSize.value.height)
  return {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`
  }
})
function streamViewers(streamId: string) {
  return presenceUsers.value.filter(person => person.id !== streamId && person.online &&
    person.room === activeRoom.value && person.watching?.includes(streamId))
}
const myViewers = computed(() => streamViewers(sharingParticipant.value))
function viewerHint(viewers: Presence[]) {
  return presenceListError.value ? 'Список зрителей недоступен' :
    'Смотрят: ' + (viewers.map(person => person.nickname).join(', ') || 'пока никто')
}
const savingSession = ref(false)
const saveFailed = ref(false)
async function persistSession() {
  const user = authUser.value
  if (!user || savingSession.value) return
  savingSession.value = true
  try {
    const saved = await window.mediaSpike.auth.persist().catch(() => false)
    if (user === authUser.value) {
      sessionWarning.value = !saved
      saveFailed.value = !saved
    }
  } finally { savingSession.value = false }
}

let retryTimer: number | undefined
let retryCount = 0
function retryUntouchedSession() {
  if (!retrySession.value || busy.value || authUser.value || authMode.value !== 'login' ||
      username.value || password.value || document.activeElement?.tagName === 'INPUT') return
  void restoreSession()
}
async function restoreSession() {
  window.clearTimeout(retryTimer)
  authReady.value = false
  retrySession.value = false
  notice.value = error.value = ''
  try {
    authUser.value = await window.mediaSpike.auth.restore()
    if (authUser.value) {
      password.value = ''
      startPresence()
    }
  } catch (reason) {
    retrySession.value = true
    const locked = String(reason).includes('storage_unavailable')
    notice.value = locked
      ? 'Не удалось прочитать сессию. Разблокируйте системное хранилище ключей и повторите вход.'
      : 'Не удалось проверить сессию. Проверьте подключение к серверу.'
    // A desktop login can precede both network access and keyring unlock.
    if (retryCount < (locked ? 1 : 3)) {
      retryTimer = window.setTimeout(retryUntouchedSession, [5000, 15000, 30000][retryCount++])
    }
  } finally { authReady.value = true }
}
onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreenStream)
  window.addEventListener('online', retryUntouchedSession)
  void restoreSession()
})
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', syncFullscreenStream)
  window.clearTimeout(retryTimer)
  window.removeEventListener('online', retryUntouchedSession)
})

onBeforeUnmount(() => { stopPresence(); if (room) { const r = room; reset(r); void r.disconnect() } })
</script>
<template>
<main v-if="!authReady || !authUser" class="join-screen">
  <div class="join-card">
    <div class="brand-mark">V</div>
    <template v-if="!authReady"><p class="eyebrow">ПРИВАТНОЕ ПРОСТРАНСТВО</p><h1>Проверяем сессию…</h1></template>
    <template v-else-if="!authUser">
      <p class="eyebrow">ПРИВАТНОЕ ПРОСТРАНСТВО</p>
      <h1>{{ authMode === 'login' ? 'С возвращением' : 'Создать аккаунт' }}</h1>
      <p class="join-description">{{ authMode === 'login' ? 'Войди по логину и паролю.' : 'Регистрация доступна по личному приглашению.' }}</p>
      <form @submit.prevent="run(authMode === 'login' ? login : register)">
        <label v-if="authMode === 'register'" class="field-label">Код приглашения<input v-model="inviteCode" class="text-input" type="password" maxlength="128" required autocomplete="off"></label>
        <label class="field-label">Логин<input v-model="username" class="text-input" minlength="3" maxlength="32" required autocomplete="username" placeholder="например, alex"></label><small v-if="authMode === 'register'" class="join-description">Логин — латиница, цифры, точка, дефис или подчёркивание. Пароль — минимум 12 символов.</small>
        <label v-if="authMode === 'register'" class="field-label">Отображаемое имя<input v-model="nickname" class="text-input" maxlength="48" required autocomplete="nickname"></label>
        <label class="field-label">Пароль<input v-model="password" class="text-input" type="password" :minlength="authMode === 'register' ? 12 : undefined" maxlength="128" required :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'"></label>
        <button class="primary-button" :disabled="busy">{{ busy ? 'Подождите…' : authMode === 'login' ? 'Войти' : 'Создать аккаунт' }} <span>↗</span></button>
        <button type="button" class="auth-switch" @click="authMode = authMode === 'login' ? 'register' : 'login'; error = ''">{{ authMode === 'login' ? 'Есть приглашение? Создать аккаунт' : 'Уже зарегистрирован? Войти' }}</button>
        <p v-if="notice" class="join-description">{{ notice }}</p>
        <button v-if="retrySession && authMode==='login'" type="button" class="auth-switch" :disabled="busy" @click="restoreSession">Повторить вход без пароля</button>
        <p v-if="error" class="error-message" role="alert">{{ error }}</p>
      </form>
    </template>
    <p v-else>Входим…</p>
    <ClientUpdates compact :joined="joined" :busy="busy"/>
    <p class="join-footer">Медиаузел · vibe.musiq.su <i></i> Защищённое соединение</p>
  </div>
</main>
<main v-else class="app-shell" :class="{ 'with-members': showMembers, 'multi-server':currentServer }">
  <ServerRail v-if="currentServer" ref="serverRail" :main-menu="mainMenu" :direct-unread="directUnread" @home="showMainMenu" :current="currentServer" :servers="servers" :people="presenceUsers" :muted="mutedServers" :unread="unreadServers" :voice="voiceServer" @select="selectServer" @mute="muteServer" @changed="serverChanged" @account-invite="run(createInvite)"/>
  <aside class="channel-panel">
    <PanelDivider side="left"/>
    <header v-if="mainMenu" class="community-header"><span class="brand-v">V</span>VibeCord</header>
    <button v-else-if="currentServer" class="community-header server-header" title="Открыть настройки сервера" @click="serverRail?.manage()">
      <strong>{{ currentServer.name }}</strong><span>⌄</span>
    </button>
    <header v-else class="community-header"><span class="brand-v">V</span>Круг друзей</header>
    <img v-if="!mainMenu && currentServer && serverRail?.art[currentServer.id]?.banner" class="server-banner" :src="'data:image/jpeg;base64,'+serverRail.art[currentServer.id].banner" alt="">
    <div class="channel-scroll">
      <button v-if="!currentServer" class="channel-row" @click="mainMenu ? (mainMenu=false,chatOpen=false) : showMainMenu()"><VoiceIcon :name="mainMenu?'speaker':'home'"/>{{ mainMenu?'Круг друзей':'Главное меню' }}</button>
      <template v-if="mainMenu">
      <button class="channel-row" :class="{selected:!chatOpen}" @click="showMainMenu"><VoiceIcon :name="joined?'speaker':'members'"/>{{ joined?'К звонку':'Друзья' }}</button>
      <small v-if="directError" class="channel-error" role="alert">{{ directError }}</small>
      <div class="section-label voice-label">Личные сообщения</div>
      <button v-for="c in directChannels" :key="c.id" class="channel-row direct-row" :class="{selected:chatOpen && activeChat.id===c.id,unread:c.unread}" @click="openChannel(c.id)">
        <span class="avatar remote-avatar"><AvatarFace :id="c.peer_id!" :name="c.name"/><i :data-status="peerStatus(c.peer_id)" :title="statusLabels[peerStatus(c.peer_id)]"/></span>
        <span class="channel-name">{{ profiles.get(c.peer_id!)?.nickname ?? c.name }}</span>
        <span v-if="c.unread" class="chat-badge ping" :title="'Непрочитанных: '+c.unread">{{ c.unread }}</span>
      </button>
      <p v-if="!directChannels.length && !directError" class="dm-empty">Откройте профиль участника и выберите «Написать сообщение».</p>
      </template>
      <template v-else>
      <div class="section-label">Текстовые каналы<button v-if="canManage" class="add-channel" title="Создать текстовый канал" @click="newChannel('text')">+</button></div>
      <small v-if="channelError" class="channel-error">{{ channelError }}</small>
      <template v-for="(c,index) in textChannels" :key="c.id">
      <div v-if="c.category && textChannels[index-1]?.category!==c.category" class="channel-category">{{ c.category }}</div>
      <button class="channel-row chat-channel" :class="{selected:chatOpen && activeChat.id===c.id,unread:c.unread}" @click="openChannel(c.id)">
        <span class="hash">#</span><span class="channel-name">{{ c.name }}</span>
        <span v-if="c.unread" class="chat-badge" :class="{ping:c.mentions}" :title="'Непрочитанных: '+c.unread+' · Упоминаний: '+c.mentions">{{ c.mentions?'@ ':'' }}{{ c.unread }}</span>
      </button>
      </template>
      <div class="section-label voice-label">Голосовые каналы<button v-if="canManage" class="add-channel" title="Создать голосовой канал" @click="newChannel('voice')">+</button></div>
      <div v-for="(channel,index) in availableScreens" :key="channel.id" class="channel-entry"
        :class="{ 'voice-drop': dropRoom === channel.id }" @dragover="dragOverRoom($event, channel.id)"
        @dragleave="leaveDropRoom($event, channel.id)" @drop.prevent="dropMember($event, channel.id)">
        <div v-if="channel.category && availableScreens[index-1]?.category!==channel.category" class="channel-category">{{ channel.category }}</div>
        <button class="channel-row" :class="{ selected: !chatOpen && activeRoom === channel.id }" :disabled="busy" @click="run(() => enterRoom(channel.id))">
          <span class="channel-icon"><VoiceIcon name="speaker"/></span><span class="channel-name">{{ channel.name }}</span>
          <CallDuration v-if="roomUsers(channel.id).length" :start="voiceStarts.get(channel.id)" :count="roomUsers(channel.id).length"/>
        </button>
        <div v-if="roomUsers(channel.id).length" class="channel-members" :aria-label="`Участники комнаты ${channel.name}`">
          <button v-for="person in roomUsers(channel.id)" :key="person.id" class="channel-member"
            :draggable="canMoveVoice && person.id !== authUser.id" @dragstart="dragMember($event,person.id,channel.id)" @dragend="endDrag"
            aria-haspopup="dialog" :aria-label="'Профиль ' + person.nickname" @click="openProfile($event,person.id)" :class="{ speaking: memberSpeaking(person) }" :title="person.sharing ? 'Сейчас показывает экран' : person.nickname">
            <span class="channel-member-avatar" :class="person.id === authUser?.id ? 'self-member-avatar' : ''"><AvatarFace :id="person.id" :name="person.nickname"/><i :data-status="statusOf(person)" :title="statusLabels[statusOf(person)]"></i></span>
            <span class="channel-member-name">{{ person.nickname }}</span>
            <span v-if="person.microphone_muted" class="audio-state-icon" :title="person.nickname + ' · микрофон выключен'"><VoiceIcon name="micOff"/></span>
            <span v-if="person.deafened" class="audio-state-icon" :title="person.nickname + ' · наушники выключены'"><VoiceIcon name="headphonesOff"/></span>
            <span v-if="person.sharing" class="channel-member-live">LIVE</span>
            <span v-if="preference(person.voiceId || person.id).muted" class="audio-state-icon" title="Заглушен для меня"><VoiceIcon name="muted"/></span>
          </button>
        </div>
      </div>
      </template>
      <p v-if="localVideo || publishers.length" class="section-label stream-label">
        Трансляции
        <button v-if="publishers.length > 1 && watchedPeople.length < publishers.length" class="watch-all" @click="watchAll">Смотреть все</button>
      </p>
      <button v-if="localVideo" class="channel-row stream-row" :class="{ selected: preview }" :aria-pressed="preview" :title="viewerHint(myViewers)" @click="preview = chatOpen || !preview; chatOpen = false">
        <VoiceIcon name="screen"/><span class="channel-name">{{ preview ? 'Скрыть просмотр' : 'Мой экран' }}</span><span class="stream-viewers my-viewer-count"><VoiceIcon name="eye"/>{{ presenceListError ? '—' : myViewers.length }}</span><span class="live-tag">LIVE</span>
      </button>
      <button v-for="person in publishers" :key="person.id" class="channel-row stream-row" :class="{ selected: watching.has(person.id) }" :aria-pressed="watching.has(person.id)" :title="viewerHint(streamViewers(person.id))" @click="if (!chatOpen || !watching.has(person.id)) view(person.id); chatOpen = false">
        <VoiceIcon name="screen"/><span class="channel-name">{{ profiles.get(person.id)?.nickname ?? person.name }}</span><span class="stream-viewers">{{ watching.has(person.id) ? 'Смотрю' : streamViewers(person.id).length + ' зр.' }}</span><span class="live-tag">LIVE</span>
      </button>
    </div>
    <div v-if="joined" class="call-status">
      <NetworkPanel v-if="room" :room="room" :reconnecting="state !== 'В комнате'"/><div class="call-summary" :title="callLabel"><strong>{{ state }}</strong>
      <small>{{ sharing ? (systemAudio ? 'Эфир со звуком' : 'Эфир без звука') : callLabel }}</small></div>
      <button class="quick-share" title="Саундпад" aria-label="Саундпад" @click="soundpad?.open()"><VoiceIcon name="soundpad"/></button>
      <button class="quick-share" :aria-pressed="sharing" :disabled="busy" :title="sharing ? 'Остановить показ' : 'Показать экран'" @click="sharing ? run(share) : run(openShareDialog)"><VoiceIcon name="screen"/></button>
      <button class="quick-leave" :disabled="busy" title="Отключиться от комнаты" @click="run(async () => room?.disconnect())"><VoiceIcon name="leave"/></button>
    </div>
    <footer class="profile-bar" :class="{ speaking: speakingSelf }"><button type="button" class="avatar self-avatar" title="Редактировать профиль" @click="editProfile"><AvatarFace :id="authUser.id" :name="authUser.nickname"/></button><button class="profile-name" popovertarget="status-panel" :title="'Изменить статус · '+statusLabels[statusOf(myPresence)]" aria-label="Изменить статус">
      <strong>{{ authUser?.nickname }}</strong><small><span class="online-dot" :data-status="ownOnline?statusOf(myPresence):'offline'"></span>{{ ownOnline ? statusLabels[statusOf(myPresence)] : 'Нет связи' }}</small>
    </button>
    <div id="status-panel" ref="statusPanel" popover="auto">
      <strong>Мой статус</strong>
      <button v-for="mode in modes" :key="mode" :disabled="savingMode||!myPresence?.mode" :aria-pressed="myPresence?.mode===mode" @click="setMode(mode)">
        <i class="online-dot" :data-status="mode"/><span>{{ statusLabels[mode] }}</span><b v-if="myPresence?.mode===mode">✓</b>
      </button>
      <small v-if="!myPresence?.mode">Для смены статуса нужен сервер 0.11.0.</small>
      <small v-else-if="modeError" role="alert">{{modeError}}</small>
      <small v-else>Через 5 минут бездействия «В сети» сменится на «Отошёл». Невидимость не скрывает участие в звонке от собеседников.</small>
    </div><VoiceButtons :mic="mic" :deaf="deaf" :busy="busy" :joined="joined" @microphone="run(toggleMicrophone)" @headphones="run(toggleDeaf)"/><button class="profile-icon" title="Настройки" aria-label="Настройки" @click="openSettings"><VoiceIcon name="sliders"/></button><button class="profile-icon" title="Выйти из аккаунта" @click="run(logout)"><VoiceIcon name="exit"/></button></footer>
  </aside>
  <section class="stage">
    <header class="stage-header">
      <div v-if="chatOpen" class="breadcrumb"><span class="hash">{{ activeChat.kind==='dm'?'@':'#' }}</span><strong class="channel-name">{{ activeChat.name }}</strong>
        <button class="back-call" @click="chatOpen = false">{{ joined ? 'К звонку' : 'К обзору' }}</button>
      </div>
      <div v-else class="breadcrumb"><VoiceIcon :name="joined ? 'speaker' : 'members'"/>
        <strong>{{ joined ? callLabel : mainMenu ? 'Друзья' : 'Обзор сообщества' }}</strong>
        <span v-if="joined">{{ people.length + 1 }}</span>
      </div>
      <div class="stage-actions">
        <MessageSearch v-if="chatOpen" :key="activeChat.id" :channel="activeChat" :channels="textChannels" :members="chatMembers" @jump="jumpToResult"/>
        <MediaGallery v-if="chatOpen" :key="authUser.id+activeChat.id" :channel="activeChat"/>
        <button class="members-toggle" :aria-pressed="showMembers" title="Участники сообщества" @click="showMembers = !showMembers"><VoiceIcon name="members"/></button>
      </div>
    </header>
    <ClientUpdates compact :joined="joined" :busy="busy"/>
    <div v-if="announcement?.body && hiddenNotice!==announcement.version" class="developer-notice" role="status">
      <strong>VibeCord</strong><span>{{ announcement.body }}</span>
      <button aria-label="Скрыть объявление" @click="hiddenNotice=announcement.version">×</button>
    </div>
    <div v-if="sessionWarning" class="session-warning" role="status">
      <span v-if="linux">{{ saveFailed ? 'Не удалось сохранить вход.' : 'Сессия действует до закрытия приложения.' }} Проверьте, что хранилище ключей запущено и разблокировано. В Hyprland нужен Secret Service, например GNOME Keyring.</span>
      <span v-else>{{ saveFailed ? 'Сохранить сессию пока не удалось. Проверьте доступ к системному хранилищу ключей.' : 'Сессия действует до закрытия приложения. Разблокируйте системное хранилище ключей для сохранения входа.' }}</span>
      <button class="retry-save" :disabled="savingSession" @click="persistSession">{{ savingSession ? 'Сохраняем…' : 'Сохранить сессию' }}</button>
      <button aria-label="Скрыть предупреждение" @click="sessionWarning=false">×</button>
    </div>
    <template v-for="person in people" :key="person.id">
      <Playback v-for="track in person.tracks.filter(t => t.source === Track.Source.Microphone)" :key="track.sid" :track="track" :deaf="deaf"/>
    </template>
    <div v-if="chatOpen && error" class="toast-error" role="alert">{{ error }}<button @click="error = ''">×</button></div>
    <ForwardDialog v-if="forwarding" :message="forwarding" :channels="allText" :members="presenceUsers" :servers="servers" :self="authUser.id" @close="forwarding=undefined" @sent="refreshChannels();reportNotice('Сообщение переслано')"/>
    <CommunityChat @forward="forwarding=$event" ref="chatPanel" :rooms="allVoice" :active-room="activeRoom" :busy="busy" @join-voice="acceptVoiceInvite" :key="authUser.id+activeChat.id+(activeChat.server_id || 'home')" :server-name="emojiCommunity?.name" :channel="activeChat" :drafts="drafts" :user="authUser" :members="chatMembers" :can-manage="canManage" :visible="chatOpen" @changed="refreshChannels" @profile="openProfile"/>
    <div v-show="!chatOpen" class="stage-content" :class="{ calling: joined }">
      <Teleport :to="fullscreenStream ?? 'body'" :disabled="!fullscreenStream">
      <div v-if="error" class="toast-error" role="alert">{{ error }}<button @click="error = ''">×</button></div>
      <p v-if="audioNotice" class="audio-warning global-audio-warning" role="status">{{ audioNotice }}</p>
      </Teleport>
      <template v-if="!joined">
        <div class="home-stage"><div class="home-welcome"><p class="eyebrow">{{ mainMenu ? 'VibeCord' : currentServer?.name ?? 'Круг друзей' }}</p><h1>Привет, {{ authUser?.nickname }}</h1><p>{{ mainMenu ? 'Выбери друга, чтобы открыть его профиль и начать переписку.' : 'Выбери голосовую комнату, чтобы присоединиться к разговору.' }}</p><details class="connection-options"><summary>Настройки соединения</summary><label class="check-label"><input v-model="relay" type="checkbox"> Подключаться через TURN</label></details></div><section v-if="!mainMenu" class="home-section"><header><h2>Голосовые комнаты</h2><span>{{ availableScreens.length }}</span></header><div class="home-rooms"><button v-for="channel in availableScreens" :key="channel.id" class="home-room" :disabled="busy" @click="run(() => enterRoom(channel.id))"><span class="channel-icon">◉</span><div><strong>{{ channel.name }}</strong><small>{{ presenceUsers.filter(p => p.online && p.room === channel.id).length }} в комнате</small></div><b>↗</b></button></div></section><section class="home-section"><header><h2>Сейчас в VibeCord</h2><span>{{ presenceUsers.filter(p => p.online).length }} в сети</span></header><div class="home-presence"><button v-for="person in serverMembers" :key="person.id" class="home-person" @click="openProfile($event,person.id)"><div class="avatar" :class="person.online ? 'remote-avatar' : ''"><AvatarFace :id="person.id" :name="person.nickname"/><i :data-status="statusOf(person)" :title="statusLabels[statusOf(person)]" :class="person.online ? 'online-dot' : 'offline-dot'"></i></div><div><strong>{{ person.nickname }} <small>@{{ person.username }}</small></strong><p>{{ !person.online ? 'Не в сети' : person.sharing ? `Транслирует · ${allVoice.find(c => c.id === person.room)?.name ?? person.room}` : person.room ? `В голосе · ${allVoice.find(c => c.id === person.room)?.name ?? person.room}` : statusLabels[statusOf(person)] }}</p></div><span v-if="person.sharing" class="live-tag">LIVE</span></button><p v-if="!serverMembers.length" class="empty-streams">Загружаем список участников…</p></div></section><button v-if="authUser?.role === 'admin'" class="home-invite" @click="run(createInvite)">＋ Создать приглашение</button></div>
      </template>
      <div v-else class="call-layout" :class="{ viewing: streamCount > 0 }">
        <div v-if="streamCount" ref="gridElement" class="streams-grid" :class="{ multiple: streamCount > 1 }" :style="gridStyle">
          <StreamViewer @pip-key="pipKeydown" v-if="preview && localVideo" name="Мой экран" :local-video="localVideo" :tracks="[]" :viewers="myViewers" :viewer-error="!!presenceListError" deaf @close="preview = false"/>
          <StreamViewer @pip-key="pipKeydown" v-for="person in watchedPeople" :key="person.id" :name="profiles.get(person.id)?.nickname ?? person.name" :tracks="person.tracks" :viewers="streamViewers(person.id)" :viewer-error="!!presenceListError" :deaf="deaf" @close="view(person.id)"/>

        </div>
        <div class="voice-tiles">
          <VoiceTile local :id="authUser.id" :name="authUser.nickname" :class="{ speaking: speakingSelf }">
            <strong><VoiceIcon v-if="deaf || !mic" :name="deaf ? 'muted' : 'micOff'"/>{{ authUser.nickname }} (вы)</strong>
          </VoiceTile>
          <VoiceTile v-for="person in people" :key="person.id" :id="person.id" :name="person.name" :class="{ speaking: speakers.has(person.id) }">
            <button v-if="person.screen && !watching.has(person.id)" class="mini-stream" @click="view(person.id)"><span class="live-dot"/>Смотреть</button>
            <strong>
              <VoiceIcon v-if="remoteVoiceState(person.id)?.microphone_muted" name="micOff" :title="'Микрофон выключен · ' + person.name"/>
              <VoiceIcon v-if="remoteVoiceState(person.id)?.deafened" name="headphonesOff" :title="'Наушники выключены · ' + person.name"/>
              <VoiceIcon v-if="preference(person.id).muted" name="muted" :title="'Заглушен только для вас · ' + person.name"/>
              {{ profiles.get(person.id)?.nickname ?? person.name }}
            </strong>
          </VoiceTile>
        </div>
      </div>
    </div>
    <Soundpad v-if="joined && activeRoom" ref="soundpad" :server-name="callCommunity?.name" :key="voiceJoin" :join="voiceJoin" :room="activeRoom" :user="authUser.id" :people="people" :output="selectedOutput" :deaf="deaf" :volume="outputVolume"/>
    <Teleport :to="fullscreenStream ?? 'body'" :disabled="!fullscreenStream">
      <div v-if="joined && !chatOpen" class="floating-controls" role="group" aria-label="Управление звонком">
        <VoiceButtons :mic="mic" :deaf="deaf" :busy="busy" :joined="joined" @microphone="run(toggleMicrophone)" @headphones="run(toggleDeaf)"/>
        <button title="Саундпад" aria-label="Саундпад" @click="soundpad?.open()"><VoiceIcon name="soundpad"/></button>
        <button :class="{ casting: sharing }" :disabled="busy" :aria-pressed="sharing" :title="sharing ? 'Остановить показ' : 'Показать экран'" @click="sharing ? run(share) : run(openShareDialog)"><VoiceIcon name="screen"/></button>
        <span></span>
        <button class="leave-control" :disabled="busy" title="Отключиться от комнаты" @click="run(async () => room?.disconnect())"><VoiceIcon name="leave"/></button>
      </div>
    </Teleport>
  </section>
  <aside v-if="showMembers" class="member-panel"><PanelDivider side="right"/><header><strong>Участники</strong><span class="member-total">{{ rosterOnline.length + rosterOffline.length }}</span></header><p v-if="presenceListError || presenceHeartbeatError" class="presence-sync-error">Синхронизация: {{ presenceListError || presenceHeartbeatError }}</p><div class="member-list"><h3 v-if="rosterOnline.length">В сети · {{ rosterOnline.length }}</h3><button v-for="person in rosterOnline" :key="person.id" class="member-item" :class="{ speaking: memberSpeaking(person) }" aria-haspopup="dialog" @click="openProfile($event,person.id)">
      <span class="avatar" :class="person.id === authUser.id ? 'self-avatar' : 'remote-avatar'"><AvatarFace :id="person.id" :name="person.nickname"/><i :data-status="statusOf(person)" :title="statusLabels[statusOf(person)]"></i></span>
      <span class="member-meta"><strong>{{ person.nickname }}</strong>
        <small v-if="person.signature && !person.room">{{ person.signature }}</small><small v-else>{{ person.sharing ? `Транслирует · ${allVoice.find(c => c.id === person.room)?.name ?? 'в комнате'}` : person.room ? `В голосе · ${allVoice.find(c => c.id === person.room)?.name ?? person.room}` : statusLabels[statusOf(person)] }}</small>
      </span>
      <span v-if="person.microphone_muted" class="audio-state-icon member-audio-icon" title="Микрофон выключен"><VoiceIcon name="micOff"/></span>
      <span v-if="person.deafened" class="audio-state-icon member-audio-icon" title="Наушники выключены"><VoiceIcon name="headphonesOff"/></span>
      <span v-if="person.sharing" class="member-live">LIVE</span>
    </button>
    <h3 v-if="rosterOffline.length">Не в сети · {{ rosterOffline.length }}</h3>
    <button v-for="person in rosterOffline" :key="person.id" class="member-item offline" aria-haspopup="dialog" @click="openProfile($event,person.id)">
      <span class="avatar"><AvatarFace :id="person.id" :name="person.nickname"/><i class="offline-dot"></i></span>
      <span class="member-meta"><strong>{{ person.nickname }}</strong><small>@{{ person.username }}</small></span>
    </button></div>
  </aside>
  <MemberCard v-if="profile && profileMember" :key="profileMember.id" :anchor="profile.anchor" :person="profileMember" :invite-room="inviteRoom?.name" :inviting="inviting" @invite="inviteProfile"
    :room-name="allVoice.find(c => c.id === profileMember?.room)?.name ?? profileMember.room"
    :can-mention="(!mainMenu || chatOpen) && chatMembers.some(p=>p.id===profileMember?.id)" :self="profileMember.id === authUser.id" :speaking="memberSpeaking(profileMember)" :audio="preference(profileVoiceId)"
    @change="changeVoice(profileVoiceId, $event)" @close="profile=undefined" @direct="directProfile" @mention="mentionProfile" @edit="editProfile"/>
  <dialog ref="createDialog" class="create-channel" closedby="any" @cancel="creating && $event.preventDefault()">
    <form @submit.prevent="createChannel">
      <h2>{{ kind==='text'?'Новый текстовый канал':'Новый голосовой канал' }}</h2>
      <label class="field-label">Название<input v-model="channelName" class="text-input" maxlength="48" autofocus required :placeholder="kind==='text'?'например, мемы':'например, Музыка'"></label>
      <label v-if="currentServer" class="field-label">Категория<input v-model="category" class="text-input" maxlength="32" list="known-categories" placeholder="Без категории"></label>
      <datalist id="known-categories"><option v-for="label in new Set([...textChannels,...availableScreens].map(c=>c.category).filter(Boolean))" :key="label" :value="label"/></datalist>
      <p v-if="createError" class="error-message">{{ createError }}</p>
      <footer><button type="button" :disabled="creating" @click="createDialog?.close()">Отмена</button><button class="primary-button" :disabled="creating||!channelName.trim()">Создать</button></footer>
    </form>
  </dialog>
  <div v-if="actionNotice" class="voice-move-notice" role="status">{{ actionNotice }}</div>
  <div v-else-if="moveNotice" class="voice-move-notice" role="status">{{ moveNotice }}</div>
  <div v-if="inviteOpen" class="modal-backdrop" @click.self="inviteOpen = false"><div class="invite-modal"><button class="modal-close" @click="inviteOpen = false">×</button><div class="brand-mark">V</div><h2>Приглашение</h2><p>Передай этот одноразовый код одному другу. Он понадобится только при создании аккаунта.</p><textarea class="text-input invite-code" readonly :value="inviteCode"></textarea><button class="primary-button" @click="inviteOpen = false">Готово</button></div></div>
  <dialog ref="settingsDialog" class="preferences" aria-label="Настройки" @cancel.prevent="closeSettings" closedby="any">
    <div class="preferences-body">
      <nav aria-label="Разделы настроек">
        <h2>Настройки</h2>
        <button :aria-current="settingsPage === 'profile'" @click="changePage('profile')"><VoiceIcon name="members"/>Мой профиль</button>
        <button :aria-current="settingsPage === 'audio'"  @click="changePage('audio')"><VoiceIcon name="mic"/>Голос и звук</button>
        <button :aria-current="settingsPage === 'shortcuts'" @click="changePage('shortcuts')"><VoiceIcon name="keyboard"/>Горячие клавиши</button>
        <button :aria-current="settingsPage === 'sounds'" @click="changePage('sounds')"><VoiceIcon name="speaker"/>Уведомления</button>
        <button :aria-current="settingsPage==='overlay'" @click="changePage('overlay')"><VoiceIcon name="pip"/>Оверлей</button>
        <button :aria-current="settingsPage==='startup'" @click="changePage('startup')"><VoiceIcon name="startup"/>Автозапуск</button>
        <button :aria-current="settingsPage==='updates'" @click="changePage('updates')"><VoiceIcon name="updates"/>Обновления</button>
        <button v-if="authUser.role==='admin'" :aria-current="settingsPage==='developer'" @click="changePage('developer')"><VoiceIcon name="developer"/>Developer</button>
      </nav>
      <button class="prefs-close" aria-label="Закрыть настройки" title="Закрыть (Esc)" @click="closeSettings">×</button>
      <OverlaySettings v-show="settingsPage==='overlay'" :key="authUser.id" :user="authUser.id" :visible="settingsOpen && settingsPage==='overlay'" :joined="joined" :room="allVoice.find(c=>c.id===activeRoom)?.name || activeRoom" :mic="mic" :deaf="deaf" :names="overlayNames"/>
      <StartupSettings v-if="settingsPage==='startup'"/>
      <ClientUpdates v-else-if="settingsPage==='updates'" :joined="joined" :busy="busy"/>
      <DeveloperPanel v-else-if="settingsPage==='developer' && authUser.role==='admin'" :me="authUser.id" @changed="refreshChannels"/>
      <ProfileEditor v-else-if="settingsPage === 'profile'" :user="authUser" @saved="applyProfile"/>
      <section v-else-if="settingsPage === 'audio'">
        <h2>Голос и звук</h2>
        <h3>Устройства</h3>
        <label class="device-field"><span><VoiceIcon name="mic"/>Микрофон</span>
          <select :value="selectedInput" @change="chooseInput(($event.target as HTMLSelectElement).value)">
            <option value="">По умолчанию в системе</option>
            <option v-for="(device,index) in audioInputs" :key="device.deviceId || index" :value="device.deviceId" :disabled="!device.deviceId">{{ device.label || 'Микрофон ' + (index + 1) }}</option>
          </select>
        </label>
        <label class="device-field"><span><VoiceIcon name="headphones"/>Вывод звука</span>
          <select :value="selectedOutput" @change="chooseOutput(($event.target as HTMLSelectElement).value)">
            <option value="">По умолчанию в системе</option>
            <option v-for="(device,index) in audioOutputs" :key="device.deviceId || index" :value="device.deviceId" :disabled="!device.deviceId">{{ device.label || 'Устройство ' + (index + 1) }}</option>
          </select>
        </label>
        <label class="prefs-volume">Громкость собеседников <output>{{ Math.round(outputVolume * 100) }}%</output>
          <input v-model.number="outputVolume" type="range" min="0" max="1" step="0.01" @input="updateOutputVolume">
        </label>
        <h3>Чувствительность и проверка</h3>
        <label class="prefs-toggle"><span>Активация по голосу<small>Фильтр пауз пропускает звук выше порога</small></span><input v-model="micGate" type="checkbox" role="switch" :disabled="processingBusy || busy" @change="updateMicrophoneProcessing(false)"></label>
        <MicTest v-if="settingsOpen" v-model:threshold="threshold" :gate="micGate" :input="selectedInput" :output="selectedOutput" :processing="microphoneProcessing()" :deaf="deaf" :live="mic" :volume="outputVolume" :joined="joined"/>
        <h3>Обработка микрофона</h3>
        <label class="prefs-toggle"><span>Шумоподавление<small>Снижает фоновый шум и стук клавиш</small></span><input v-model="noiseSuppression" type="checkbox" role="switch" :disabled="processingBusy || busy" @change="updateMicrophoneProcessing()"></label>
        <label class="prefs-toggle"><span>Подавление эха<small>Помогает при разговоре через колонки</small></span><input v-model="echoCancellation" type="checkbox" role="switch" :disabled="processingBusy || busy" @change="updateMicrophoneProcessing()"></label>
        <label class="prefs-toggle"><span>Автоусиление<small>Выравнивает громкость голоса, но может усилить фон</small></span><input v-model="autoGainControl" type="checkbox" role="switch" :disabled="processingBusy || busy" @change="updateMicrophoneProcessing()"></label>

        <p v-if="mic && micWarning" class="error-message" role="alert">{{ micWarning }}</p>
        <p v-if="settingsError" class="error-message" role="alert">{{ settingsError }}</p>
      </section>
      <section v-else-if="settingsPage === 'shortcuts'">
        <h2>Горячие клавиши</h2>
        <p>Нажмите на назначение и выберите одну клавишу или сочетание. Например, Num −, M или Alt + 2. Esc отменяет запись.</p>
        <div v-for="item in voiceBindings" :key="item.action" class="voice-binding">
          <div class="binding"><span><VoiceIcon :name="item.action"/>{{ item.action==='mic' ? 'Микрофон' : 'Наушники' }}</span>
            <button class="recorder" :aria-label="item.action==='mic' ? 'Назначить клавишу микрофона' : 'Назначить клавишу наушников'"
              :aria-pressed="item.recording" @click="item.recording ? item.finish() : (cancelRecording(), item.recording = true)">
              <template v-if="item.recording">Нажмите клавишу…</template>
              <template v-else-if="item.key"><kbd v-for="part in item.key.split('+')" :key="part">{{ keyLabel(part) }}</kbd></template>
              <template v-else>Назначить</template>
            </button>
          </div>
          <p v-if="item.hint" role="alert" class="error-message">{{ item.hint }}</p>
          <p v-if="item.detected && !item.recording" class="key-feedback" role="status">
            {{ item.detected }} · {{ !joined ? 'Войдите в голосовую комнату' : busy ? 'Подождите…' : item.action==='headphones' ? (deaf ? 'Наушники выключены' : 'Наушники включены') : deaf ? 'Сначала включите наушники' : mic ? 'Микрофон включён' : 'Микрофон выключен' }}
          </p>
          <div class="binding-actions">
            <button v-if="item.recording" @click="item.finish('Escape')">Назначить Esc</button>
            <button @click="cancelRecording(); item.finish(item.initial)">По умолчанию</button>
            <button :disabled="!item.key" @click="cancelRecording(); item.finish('')">Убрать сочетание</button>
          </div>
          <label class="prefs-toggle"><span>Работать в фоне</span>
            <input :checked="item.background" @change="item.setBackground(($event.target as HTMLInputElement).checked)" type="checkbox" role="switch">
          </label>
          <p v-if="item.key && item.background && !item.key.includes('+')">Во время звонка система может перехватывать эту клавишу в других приложениях, в том числе при наборе текста.</p>
          <p v-if="!item.hint" role="status">{{ !item.key ? 'Клавиша не назначена.' : !item.background ? 'Работает в окне VibeCord во время звонка.' : !joined ? 'Проверим сочетание при входе в комнату.' : item.recording ? 'На время записи переключение отключено.' : item.paused ? 'На время ввода текста клавиша приостановлена.' : item.registered ? 'Сочетание зарегистрировано в системе.' : 'Сочетание занято или недоступно. Оно работает только в окне VibeCord.' }}</p>
        </div>
      </section>
      <section v-else-if="settingsPage==='sounds'">
        <h2>Уведомления</h2>
        <h3>Звуки интерфейса</h3>
        <label class="prefs-toggle"><span>Сообщения<small>Звук в других каналах и системные уведомления в фоне</small></span><input v-model="notifications" type="checkbox" role="switch"></label>
        <label class="prefs-toggle"><span>Показывать автора и текст<small>Имя и начало сообщения могут быть видны на экране блокировки</small></span><input v-model="notificationPreview" :disabled="!notifications" type="checkbox" role="switch"></label>
        <label class="prefs-toggle"><span>Сигналы звонка<small>Микрофон, наушники, участники, трансляции и упоминания</small></span><input v-model="soundsEnabled" type="checkbox" role="switch"></label>
        <div class="cue-list">
          <button v-for="(label, name) in cueLabels" :key="name" class="prefs-test" :disabled="!outputVolume" @click="playCue(name, selectedOutput, outputVolume)">
            <VoiceIcon name="speaker"/>{{ label }}
          </button>
        </div>
        <p>Сигналы воспроизводятся на выбранном устройстве вывода с учётом громкости собеседников.</p>
      </section>
    </div>
  </dialog>
  <Teleport :to="fullscreenStream ?? 'body'" :disabled="!fullscreenStream">
  <div v-if="shareDialog" class="modal-backdrop" @click.self="shareDialog = false"><div class="invite-modal share-modal"><button class="modal-close" @click="shareDialog = false">×</button><h2>Что показать?</h2>
    <div class="source-tabs">
      <button :aria-pressed="shareKind === 'window'" @click="shareKind = 'window'"><VoiceIcon name="maximize"/>Окно</button>
      <button :aria-pressed="shareKind === 'screen'" @click="shareKind = 'screen'"><VoiceIcon name="screen"/>Весь экран</button>
    </div>
    <label class="check-label"><input v-model="audioRequested" type="checkbox"> Передавать звук</label>
    <template v-if="portal && shareKind === 'window' && audioRequested">
      <label class="field-label">Звук приложения
        <select v-model="appKey" class="text-input">
          <option value="">Выберите приложение</option>
          <option v-for="app in playbackApps" :key="app.key" :value="app.key">{{ app.name }}</option>
        </select>
      </label>
      <button class="refresh-apps" @click="refreshApps">Обновить список</button>
    </template>
    <label v-if="linux && shareKind === 'screen' && audioRequested" class="field-label">Звук рабочего стола<select v-model="monitorId" class="text-input"><option value="">Автоматически</option><option v-for="device in monitors" :key="device.deviceId" :value="device.deviceId">{{ device.label }}</option></select></label><p v-if="shareKind === 'screen' && windowLoopback && audioRequested" class="join-description">Захватится системный звук, при этом звук самого VibeCord будет исключён, чтобы собеседники не слышали себя с задержкой.</p><p v-else-if="shareKind === 'screen' && linux && audioRequested" class="join-description">Захватится звук выбранного выхода. Linux пока может включить голоса VibeCord; для звука только одного приложения выбери «Окно приложения».</p><p v-else-if="shareKind === 'window' && audioRequested" class="join-description">
      {{ portal ? 'Wayland не связывает звук с окном. Включите воспроизведение и выберите приложение. Будут слышны все его окна и вкладки.' : wholeApp ? 'Могут быть слышны все окна и вкладки приложения.' : linux
        ? 'Только звук выбранного окна. Если PipeWire не указывает окно X11, эфир пойдёт без звука.'
        : 'Windows 11 передаёт звук процесса окна, включая его вкладки. При обнаружении второго окна того же процесса звук отключится.' }}
    </p><p v-else class="join-description">Трансляция будет передана без системного звука.</p>
    <details class="share-options">
      <summary>{{ height }}p · {{ fps }} FPS · {{ bitrate }} Мбит/с</summary>
      <label v-if="!portal && shareKind === 'window' && audioRequested" class="check-label"><input v-model="wholeApp" type="checkbox"> Звук всего приложения</label>
      <label class="field-label">Качество<select v-model.number="height" class="text-input"><option :value="720">720p</option><option :value="1080">1080p</option></select></label><label class="field-label">Частота кадров<select v-model.number="fps" class="text-input"><option :value="30">30 FPS</option><option :value="60">60 FPS</option></select></label><label class="field-label">Битрейт<input v-model.number="bitrate" class="text-input" type="number" min="1" max="20"> Мбит/с</label>
    </details>
    <button class="primary-button" :disabled="portal && shareKind === 'window' && audioRequested && !appKey" @click="shareDialog = false; run(share)">{{ shareKind === 'window' ? 'Выбрать окно' : 'Выбрать экран' }}</button></div></div>
  </Teleport>
</main></template>
