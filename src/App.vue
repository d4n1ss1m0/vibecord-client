<script setup lang="ts">
import { ref, reactive, watch, shallowRef, computed, onBeforeUnmount, onMounted } from 'vue'
import { Room, RoomEvent, Track, RemoteAudioTrack, type RemoteTrack } from 'livekit-client'
import { captureApplicationAudio } from './application-audio'
import { captureWindowsAudio } from './windows-audio'
import Playback from './Playback.vue'
import StreamViewer from './StreamViewer.vue'
import VoiceIcon from './VoiceIcon.vue'
import { measure } from './metrics'

const state = ref('Вне комнаты'), error = ref(''), notice = ref('')
const authUser = ref<{id:string,username:string,nickname:string,role:'admin'|'member'} | null>(null)
const authReady = ref(false), authMode = ref<'login'|'register'>('login')
const username = ref(''), nickname = ref(''), password = ref(''), inviteCode = ref('')
const activeRoom = ref('')
const busy = ref(false), joined = ref(false), deaf = ref(false), mic = ref(false)
const sharing = ref(false), systemAudio = ref(false), audioRequested = ref(true)
const height = ref(1080), fps = ref(60), bitrate = ref(12), relay = ref(false)
const linux = window.mediaSpike.linux
const windowLoopback = window.mediaSpike.loopback
const shareKind = ref<'window' | 'screen'>('window')
const windowAudioMode = ref<'window' | 'stream' | 'off'>('window')
const audioNotice = ref('')
const shareDialog = ref(false)
const monitors = ref<MediaDeviceInfo[]>([]), monitorId = ref('')
async function refreshMonitors() {
  const devices = await navigator.mediaDevices.enumerateDevices()
  monitors.value = devices.filter(d => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId) && /\bmonitor\b|\.monitor$/i.test(d.label))
  if (!monitors.value.some(d => d.deviceId === monitorId.value)) monitorId.value = ''
}
const metrics = ref<string[]>([])
const people = shallowRef<{ id: string, name: string, screen: boolean, watching: boolean, tracks: RemoteTrack[] }[]>([])
const activeScreen = ref('')
const sharingParticipant = ref('')
const presenceUsers = ref<Array<{id:string,username:string,nickname:string,role:'admin'|'member',online:boolean,room:string,sharing:boolean,watching:string[]}>>([])
const presenceListError = ref('')
const presenceHeartbeatError = ref('')
const onlineUsers = computed(() => {
  const users = presenceUsers.value.filter(person => person.online).map(person => ({ ...person }))
  if (joined.value && authUser.value) {
    const self = users.find(person => person.id === authUser.value?.id || person.username === authUser.value?.username)
    if (self) Object.assign(self, { room: activeRoom.value, sharing: sharing.value })
    else users.push({ ...authUser.value, online: true, room: activeRoom.value, sharing: sharing.value, watching: [] })
  }
  if (joined.value) for (const participant of people.value) {
    const member = users.find(person => person.id === participant.id || person.username === participant.id)
    if (member) Object.assign(member, { room: activeRoom.value, sharing: participant.screen })
    else users.push({ id: participant.id, username: participant.id, nickname: participant.name, role: 'member', online: true, room: activeRoom.value, sharing: participant.screen, watching: [] })
  }
  return users
})
const roomUsers = (roomId: string) => onlineUsers.value.filter(person => person.room === roomId).map(person => ({ ...person, voiceId: peerIdentity(person.id, person.username) }))
const inviteOpen = ref(false)
const showStats = ref(false)
const settingsOpen = ref(false)
const settingsError = ref('')
const audioInputs = ref<MediaDeviceInfo[]>([])
const audioOutputs = ref<MediaDeviceInfo[]>([])
const selectedInput = ref(localStorage.getItem('vibecord.audioInput') ?? '')
const selectedOutput = ref(localStorage.getItem('vibecord.audioOutput') ?? '')
const noiseSuppression = ref(localStorage.getItem('vibecord.noiseSuppression') !== 'false')
const echoCancellation = ref(localStorage.getItem('vibecord.echoCancellation') !== 'false')
const outputVolume = ref(Math.max(0, Math.min(1, Number(localStorage.getItem('vibecord.outputVolume') ?? '1'))))
function microphoneOptions() {
  return {
    deviceId: selectedInput.value || undefined,
    noiseSuppression: noiseSuppression.value,
    echoCancellation: echoCancellation.value,
    autoGainControl: true,
  }
}
async function openSettings() {
  settingsOpen.value = true
  settingsError.value = ''
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    audioInputs.value = devices.filter(device => device.kind === 'audioinput')
    audioOutputs.value = devices.filter(device => device.kind === 'audiooutput')
    if (selectedInput.value && !audioInputs.value.some(device => device.deviceId === selectedInput.value)) selectedInput.value = ''
    if (selectedOutput.value && !audioOutputs.value.some(device => device.deviceId === selectedOutput.value)) selectedOutput.value = ''
  } catch {
    settingsError.value = 'Не удалось получить список устройств. Проверь разрешение на микрофон в системе.'
  }
}
async function chooseInput(deviceId: string) {
  settingsError.value = ''
  try {
    if (room && mic.value) await room.switchActiveDevice('audioinput', deviceId || 'default')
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
async function updateMicrophoneProcessing() {
  localStorage.setItem('vibecord.noiseSuppression', String(noiseSuppression.value))
  localStorage.setItem('vibecord.echoCancellation', String(echoCancellation.value))
  if (!room || !mic.value) return
  try {
    const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track
    await track?.mediaStreamTrack.applyConstraints({
      noiseSuppression: noiseSuppression.value, echoCancellation: echoCancellation.value, autoGainControl: true
    })
  } catch {
    settingsError.value = 'Не удалось применить обработку микрофона.'
  }
}
const selectedVoice = ref('')
type VoicePreference = { muted: boolean, volume: number }
const voicePrefs = ref<Record<string, VoicePreference>>({})
watch(() => authUser.value?.id, id => {
  selectedVoice.value = ''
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
const availableScreens = [
  { id: 'lounge', name: 'Общий голос', icon: '◉', kind: 'voice' },
  { id: 'games', name: 'Игры', icon: '◉', kind: 'voice' },
]
const current = (id: string) => people.value.find(person => person.id === id)
let room: Room | undefined
let restoreMic = false
let stopWindowsAudio: (() => void) | undefined
let timer: ReturnType<typeof setInterval> | undefined
let presenceTimer: ReturnType<typeof setInterval> | undefined
const watching = reactive(new Set<string>())
watch(() => [activeRoom.value, sharing.value, ...watching], () => {
  if (authUser.value) void updatePresence()
})
function sync() {
  if (!room) return
  mic.value = room.localParticipant.isMicrophoneEnabled
  sharing.value = room.localParticipant.isScreenShareEnabled
  systemAudio.value = !!room.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.track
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
  const localScreen = !!room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track
  if (localScreen) sharingParticipant.value = room.localParticipant.identity
  else if (sharingParticipant.value === room.localParticipant.identity) sharingParticipant.value = ''
  if (activeScreen.value && !localScreen && !current(activeScreen.value)?.screen) activeScreen.value = ''
  if (!activeScreen.value) activeScreen.value = localScreen ? room.localParticipant.identity : people.value.find(p => p.screen)?.id ?? ''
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
  stopWindowsAudio?.()
  stopWindowsAudio = undefined
  window.mediaSpike.stopCapture()
  audioNotice.value = ''
  r.removeAllListeners()
  room = undefined
  clearInterval(timer)
  watching.clear()
  monitors.value = []
  monitorId.value = ''
  joined.value = deaf.value = restoreMic = mic.value = sharing.value = systemAudio.value = false
  people.value = []
  metrics.value = []
  activeScreen.value = ''
  sharingParticipant.value = ''
  state.value = 'Вне комнаты'
  activeRoom.value = ''
}
async function enterRoom(roomId: string) {
  if (room) await switchRoom(roomId)
  else await connectToRoom(roomId)
}
async function updatePresence() {
  try {
    await window.mediaSpike.presence.heartbeat({room: activeRoom.value, sharing: sharing.value, watching: [...watching]})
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
      const result = await window.mediaSpike.presence.list()
      if (authUser.value !== user) return
      presenceUsers.value = result.users
      presenceListError.value = ''
    } catch (e) {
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
    presenceUsers.value = []
  }
}
let stopPresence = () => {}
async function connectToRoom(roomId: string, issuedGrant?: {url: string, token: string}) {
  const r = new Room({ webAudioMix: true })
  room = r
  state.value = 'Подключение'
  r.on(RoomEvent.TrackPublished, sync).on(RoomEvent.TrackUnpublished, (pub, p) => {
    if (pub.source === Track.Source.ScreenShare) watching.delete(p.identity)
    sync()
  })
    .on(RoomEvent.TrackSubscribed, sync).on(RoomEvent.TrackUnsubscribed, sync)
    .on(RoomEvent.LocalTrackPublished, sync).on(RoomEvent.LocalTrackUnpublished, pub => {
      if (pub.source === Track.Source.ScreenShare) {
        stopWindowsAudio?.()
        stopWindowsAudio = undefined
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
    .on(RoomEvent.ParticipantConnected, sync)
    .on(RoomEvent.ParticipantDisconnected, p => { watching.delete(p.identity); sync() })
    .on(RoomEvent.Reconnecting, () => { state.value = 'Восстановление связи' })
    .on(RoomEvent.Reconnected, () => { state.value = 'В комнате'; sync() })
    .on(RoomEvent.Disconnected, () => reset(r))
  try {
    const grant = issuedGrant ?? await window.mediaSpike.token(roomId)
    await r.connect(grant.url, grant.token, {autoSubscribe: false, rtcConfig: {iceTransportPolicy: relay.value ? 'relay' : 'all'}})
    if (selectedInput.value) await r.switchActiveDevice('audioinput', selectedInput.value).catch(() => { settingsError.value = 'Выбранный микрофон недоступен.'; return false })
    if (selectedOutput.value) await r.switchActiveDevice('audiooutput', selectedOutput.value).catch(() => { settingsError.value = 'Выбранное устройство вывода недоступно.'; return false })
    joined.value = true
    activeRoom.value = roomId
    state.value = 'В комнате'
    sync()
    await r.startAudio()
    let sampling = false
    timer = setInterval(async () => {
      if (sampling) return
      sampling = true
      try {
        const jobs = [r.localParticipant, ...r.remoteParticipants.values()].flatMap(p =>
          p.getTrackPublications().flatMap(pub => pub.track ?
            [measure(p.identity + ' / ' + pub.source, pub.track, p === r.localParticipant)] : []))
        const rows = await Promise.allSettled(jobs)
        if (room === r) metrics.value = rows.flatMap(row => row.status === 'fulfilled' ? row.value : [])
      } finally { sampling = false }
    }, 2000)
  } catch (e) { await r.disconnect(); reset(r); throw e }
}
async function switchRoom(roomId: string) {
  if (!room || roomId === activeRoom.value) return
  const oldRoom = room
  const grant = await window.mediaSpike.token(roomId)
  if (sharing.value) await oldRoom.localParticipant.setScreenShareEnabled(false)
  await oldRoom.disconnect()
  await connectToRoom(roomId, grant)
}
async function login() {
  const result = await window.mediaSpike.auth.login({username:username.value,password:password.value})
  authUser.value = result.user
  password.value = ''
  startPresence()
  notice.value = result.persistent ? 'Вход выполнен. Сессия сохранится на этом устройстве.' : 'Вход выполнен. На этом устройстве нет доступного защищённого хранилища, поэтому после закрытия приложения потребуется войти снова.'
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
  stopPresence()
  if (room) await room.disconnect()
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
    await participant.setMicrophoneEnabled(true, microphoneOptions())
  } else {
    const track = participant.getTrackPublication(Track.Source.Microphone)?.track
    if (track) await participant.unpublishTrack(track, true)
  }
}
async function toggleDeaf() {
  if (!room) return
  if (!deaf.value) {
    restoreMic = room.localParticipant.isMicrophoneEnabled
    await setMicrophone(false)
    deaf.value = true
  } else {
    await setMicrophone(restoreMic)
    deaf.value = false
  }
}
async function share() {
  if (!room) return
  if (sharing.value) { await room.localParticipant.setScreenShareEnabled(false); return }
  const currentRoom = room
  const participant = room.localParticipant
  const kind = shareKind.value
  const withAudio = audioRequested.value
  audioNotice.value = ''

  await window.mediaSpike.prepareCapture(kind)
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
  if (kind === 'window' && windowLoopback) {
    try {
      const capture = await captureWindowsAudio(() => room === currentRoom && video === participant.getTrackPublication(Track.Source.ScreenShare)?.track)
      stopWindowsAudio = capture.stop
      await participant.publishTrack(capture.track, { source: Track.Source.ScreenShareAudio })
      if (room !== currentRoom || video !== participant.getTrackPublication(Track.Source.ScreenShare)?.track) capture.stop()
    } catch {
      stopWindowsAudio?.()
      stopWindowsAudio = undefined
      audioNotice.value = 'Звук приложения недоступен. Требуется Windows 11 и компонент захвата из Windows-сборки.'
    }
    return
  }
  if (!window.mediaSpike.linux) return
  if (kind === 'window') {
    try {
      const capture = await captureApplicationAudio(() => room === currentRoom && video === participant.getTrackPublication(Track.Source.ScreenShare)?.track)
      stopWindowsAudio = capture.stop
      await participant.publishTrack(capture.track, { source: Track.Source.ScreenShareAudio })
      if (room !== currentRoom || video !== participant.getTrackPublication(Track.Source.ScreenShare)?.track) capture.stop()
      audioNotice.value = 'Передаётся звук всех потоков выбранного приложения.'
    } catch {
      stopWindowsAudio?.()
      stopWindowsAudio = undefined
      window.mediaSpike.stopCapture()
      audioNotice.value = 'Система не связала выбранное окно со звуком приложения. Включите воспроизведение до начала показа. На Wayland автоматическая привязка может быть недоступна.'
    }
    return
  }
  const stillSharing = () => room === currentRoom && video === participant.getTrackPublication(Track.Source.ScreenShare)?.track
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

async function waitForWindowDevice(label: string, active: () => boolean) {
  for (let attempt = 0; attempt < 12 && active(); attempt++) {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const input = devices.find(d => d.kind === 'audioinput' && d.label === label &&
      !['', 'default', 'communications'].includes(d.deviceId))
    if (input) return input.deviceId
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw Error('isolated window input unavailable')
}
function view(id: string) {
  if (watching.has(id)) watching.delete(id)
  else watching.add(id)
  sync()
}
async function openShareDialog() {
  if (linux) await refreshMonitors()
  shareDialog.value = true
}
const watchedPeople = computed(() => people.value.filter(person => watching.has(person.id) && person.screen))
function viewerNames(streamId: string) {
  return presenceUsers.value.filter(person => person.online && person.room === activeRoom.value && person.watching?.includes(streamId)).map(person => person.nickname)
}
onMounted(async () => { try { authUser.value = await window.mediaSpike.auth.restore(); if (authUser.value) startPresence() } catch { notice.value = 'Не удалось проверить сохранённую сессию. Проверьте соединение и войдите повторно.' } finally { authReady.value = true } })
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
        <p v-if="notice" class="join-description">{{ notice }}</p><p v-if="error" class="error-message" role="alert">{{ error }}</p>
      </form>
    </template>
    <p v-else>Входим…</p>
    <p class="join-footer">Медиаузел · vibe.musiq.su <i></i> Защищённое соединение</p>
  </div>
</main>
<main v-else class="app-shell">
  <aside class="rail"><div class="community-mark" title="VibeCord">V</div><div class="rail-divider"></div><button class="rail-dm" title="Голосовые комнаты">◌</button><button class="rail-add" title="Добавить сообщество">+</button><div class="rail-bottom"><span :class="{ neutral: !ownOnline }"></span></div></aside>
  <aside class="channel-panel">
    <header class="community-header"><strong>Круг друзей</strong><span>⌄</span></header>
    <div class="channel-scroll"><p class="section-label">ГОЛОСОВЫЕ КОМНАТЫ <button title="Добавить комнату">+</button></p>
      <div v-for="channel in availableScreens" :key="channel.id" class="channel-entry">
        <button class="channel-row" :class="{ selected: activeRoom === channel.id }" :disabled="busy" @click="run(() => enterRoom(channel.id))">
          <span class="channel-icon"><VoiceIcon name="speaker"/></span><span>{{ channel.name }}</span><span v-if="roomUsers(channel.id).length" class="channel-count">{{ roomUsers(channel.id).length }}</span>
        </button>
        <div v-if="roomUsers(channel.id).length" class="channel-members" :aria-label="`Участники комнаты ${channel.name}`">
          <div v-for="person in roomUsers(channel.id)" :key="person.id"><div class="channel-member" :title="person.sharing ? 'Сейчас показывает экран' : person.nickname">
            <span class="channel-member-avatar" :class="person.id === authUser?.id ? 'self-member-avatar' : ''">{{ person.nickname.slice(0, 1).toUpperCase() }}<i></i></span>
            <span class="channel-member-name">{{ person.nickname }}</span><span v-if="person.sharing" class="channel-member-live">LIVE</span>
            <button v-if="person.voiceId" class="peer-button" :title="'Громкость · ' + person.nickname" :aria-expanded="selectedVoice === person.id" @click="selectedVoice = selectedVoice === person.id ? '' : person.id"><VoiceIcon :name="preference(person.voiceId).muted ? 'muted' : 'sliders'"/></button>
          </div>
          <div v-if="selectedVoice === person.id && person.voiceId" class="peer-controls">
            <label><input type="checkbox" :checked="preference(person.voiceId).muted" @change="changeVoice(person.voiceId, { muted: ($event.target as HTMLInputElement).checked })"> Заглушить для меня</label>
            <label>Голос · {{ Math.round(preference(person.voiceId).volume * 100) }}%<input type="range" min="0" max="2" step=".01" :value="preference(person.voiceId).volume" @input="changeVoice(person.voiceId, { volume: ($event.target as HTMLInputElement).valueAsNumber })"></label>
          </div>
          </div>
        </div>
      </div>
      <p class="section-label stream-label">ТРАНСЛЯЦИИ <span v-if="[sharingParticipant, ...people.filter(p => p.screen).map(p => p.id)].filter(Boolean).length" class="live-dot"></span></p>
      <button v-for="person in [...people.filter(p => p.screen), ...presenceUsers.filter(p => p.online && p.sharing && p.room === activeRoom).map(p => ({id:p.id,name:p.nickname,screen:true}))].filter((p,i,a) => a.findIndex(q => q.id === p.id) === i)" :key="person.id" class="channel-row stream-row" :class="{ selected: watching.has(person.id) }" :title="`Смотрят: ${viewerNames(person.id).join(', ') || 'пока никто'}`" @click="room && view(person.id)">
        <span class="stream-thumb">▰</span><span class="channel-name">{{ person.name }}</span><span class="stream-viewers">{{ viewerNames(person.id).length }} зр.</span><span class="live-tag">LIVE</span>
      </button>
      <div class="channel-spacer"></div>
      <div v-if="sharing" class="share-status"><span class="live-dot"></span><div><strong>Вы показываете экран</strong><small>В комнате {{ people.length + 1 }} участника</small></div><button @click="run(share)" title="Остановить показ">■</button></div>
    </div>
    <footer class="profile-bar"><div class="avatar self-avatar">{{ authUser?.nickname.slice(0, 1).toUpperCase() }}</div><div class="profile-name"><strong>{{ authUser?.nickname }}</strong><small><span class="online-dot" :class="{ neutral: !ownOnline }"></span>{{ ownOnline ? 'В сети' : 'Нет подтверждения связи' }}</small></div><button class="profile-icon" :class="{ active: mic }" :title="mic ? 'Выключить микрофон' : 'Включить микрофон'" :disabled="busy || deaf" @click="run(() => setMicrophone(!mic))"><VoiceIcon :name="mic ? 'mic' : 'micOff'"/></button><button class="profile-icon" :class="{ active: deaf }" :title="deaf ? 'Включить звук' : 'Отключить звук'" @click="run(toggleDeaf)"><VoiceIcon :name="deaf ? 'muted' : 'headphones'"/></button><button class="profile-icon" title="Настройки" aria-label="Настройки" @click="openSettings"><VoiceIcon name="sliders"/></button><button class="profile-icon" title="Выйти из аккаунта" @click="run(logout)">↪</button></footer>
  </aside>
  <section class="stage">
    <header class="stage-header"><div class="breadcrumb"><span class="breadcrumb-icon">◉</span><strong>{{ joined ? (people.some(p => p.id === activeScreen && p.screen) || (sharing && activeScreen === room?.localParticipant.identity) ? 'Трансляция' : 'Голосовая комната') : 'Обзор сообщества' }}</strong><span v-if="joined" class="breadcrumb-slash">/</span><span v-if="joined">{{ people.find(p => p.id === activeScreen)?.name ?? (sharing && activeScreen === room?.localParticipant.identity ? 'Ваш экран' : availableScreens.find(c => c.id === activeRoom)?.name ?? 'Голосовая комната') }}</span></div><button class="help-button" title="Информация о сообществе">?</button></header>
    <template v-for="person in people" :key="person.id">
      <Playback v-for="track in person.tracks.filter(t => t.source === Track.Source.Microphone)" :key="track.sid" :track="track" :deaf="deaf"/>
    </template>
    <div class="stage-content">
      <div v-if="error" class="toast-error" role="alert">{{ error }}<button @click="error = ''">×</button></div>
      <p v-if="audioNotice" class="audio-warning global-audio-warning" role="status">{{ audioNotice }}</p>
      <template v-if="!joined">
        <div class="home-stage"><div class="home-welcome"><p class="eyebrow">КРУГ ДРУЗЕЙ</p><h1>Привет, {{ authUser?.nickname }}</h1><p>Ты в приложении. Выбери голосовую комнату, чтобы присоединиться к разговору.</p><details class="connection-options"><summary>Настройки соединения</summary><label class="check-label"><input v-model="relay" type="checkbox"> Подключаться через TURN</label></details></div><section class="home-section"><header><h2>Голосовые комнаты</h2><span>{{ availableScreens.length }}</span></header><div class="home-rooms"><button v-for="channel in availableScreens" :key="channel.id" class="home-room" :disabled="busy" @click="run(() => enterRoom(channel.id))"><span class="channel-icon">◉</span><div><strong>{{ channel.name }}</strong><small>{{ presenceUsers.filter(p => p.online && p.room === channel.id).length }} в комнате</small></div><b>↗</b></button></div></section><section class="home-section"><header><h2>Сейчас в VibeCord</h2><span>{{ presenceUsers.filter(p => p.online).length }} в сети</span></header><div class="home-presence"><div v-for="person in presenceUsers" :key="person.id" class="home-person"><div class="avatar" :class="person.online ? 'remote-avatar' : ''">{{ person.nickname.slice(0,1).toUpperCase() }}<i :class="person.online ? 'online-dot' : 'offline-dot'"></i></div><div><strong>{{ person.nickname }} <small>@{{ person.username }}</small></strong><p>{{ !person.online ? 'Не в сети' : person.sharing ? `Транслирует · ${availableScreens.find(c => c.id === person.room)?.name ?? person.room}` : person.room ? `В голосе · ${availableScreens.find(c => c.id === person.room)?.name ?? person.room}` : 'В приложении' }}</p></div><span v-if="person.sharing" class="live-tag">LIVE</span></div><p v-if="!presenceUsers.length" class="empty-streams">Загружаем список участников…</p></div></section><button v-if="authUser?.role === 'admin'" class="home-invite" @click="run(createInvite)">＋ Создать приглашение</button></div>
      </template>
      <template v-else-if="watchedPeople.length">
        <div class="streams-grid">
          <StreamViewer v-for="person in watchedPeople" :key="person.id" :name="person.name" :tracks="person.tracks" :viewers="viewerNames(person.id)" :deaf="deaf" @close="view(person.id)"/>

        </div>
      </template>
      <div v-else class="voice-stage"><div class="voice-room-heading"><div class="voice-symbol">◉</div><p class="eyebrow">ГОЛОСОВАЯ КОМНАТА</p><h1>{{ availableScreens.find(c => c.id === activeRoom)?.name ?? 'Голосовая комната' }}</h1><p>Разговоры звучат лучше, когда ты рядом.</p></div><div class="voice-tiles"><div class="voice-tile local-tile"><div class="avatar large self-avatar">{{ authUser?.nickname.slice(0, 1).toUpperCase() }}</div><strong>{{ authUser?.nickname }} <span>(вы)</span></strong><small><span class="online-dot"></span>{{ mic ? 'Микрофон включён' : 'Микрофон выключен' }}</small><span v-if="deaf" class="muted-badge">Звук отключён</span></div><div v-for="person in people" :key="person.id" class="voice-tile"><button v-if="person.screen" class="mini-stream" @click="view(person.id)"><span class="live-dot"></span>{{ watching.has(person.id) ? 'Закрыть трансляцию' : 'Смотреть трансляцию' }} <b>↗</b></button><div class="avatar large remote-avatar">{{ person.name.slice(0, 1).toUpperCase() }}</div><strong>{{ person.name }}</strong><small><span class="online-dot"></span>В комнате</small></div></div><div class="room-actions"><span><span class="online-dot"></span>Подключено к голосу</span><button class="share-button" @click="sharing ? run(share) : run(openShareDialog)"><VoiceIcon name="screen"/>{{ sharing ? 'Остановить показ' : 'Показать экран' }}</button><span v-if="sharing" class="audio-state">{{ systemAudio ? 'Со звуком' : 'Без системного звука' }}</span></div></div>
      <div v-if="joined" class="floating-controls"><button :class="{ active: mic }" :disabled="busy || deaf" :title="mic ? 'Выключить микрофон' : 'Включить микрофон'" @click="run(() => setMicrophone(!mic))"><VoiceIcon :name="mic ? 'mic' : 'micOff'"/></button><button :class="{ active: deaf }" :title="deaf ? 'Включить звук' : 'Отключить звук'" @click="run(toggleDeaf)"><VoiceIcon :name="deaf ? 'muted' : 'headphones'"/></button><span></span><button class="leave-control" title="Отключиться от комнаты" @click="run(async () => room?.disconnect())"><VoiceIcon name="leave"/></button></div>
    </div>
  </section>
  <aside class="member-panel"><header><strong>Сейчас в сети</strong><span class="member-total">{{ onlineUsers.length }}</span></header><p class="member-group">УЧАСТНИКИ СООБЩЕСТВА</p><p v-if="presenceListError || presenceHeartbeatError" class="presence-sync-error">Синхронизация: {{ presenceListError || presenceHeartbeatError }}</p><div class="member-list"><div v-for="person in onlineUsers" :key="person.id" class="member-item"><div class="avatar" :class="person.id === authUser?.id ? 'self-avatar' : 'remote-avatar'">{{ person.nickname.slice(0,1).toUpperCase() }}<i></i></div><div class="member-meta"><strong>{{ person.nickname }}</strong><small>{{ person.sharing ? `Транслирует · ${availableScreens.find(c => c.id === person.room)?.name ?? 'в комнате'}` : person.room ? `В голосе · ${availableScreens.find(c => c.id === person.room)?.name ?? person.room}` : 'В приложении' }}</small></div><span v-if="person.sharing" class="member-live">LIVE</span></div></div><div v-if="sharing || people.some(p => p.screen)" class="member-hint"><span>▰</span><p><strong>Трансляция доступна</strong><small>Нажми «Смотреть», чтобы открыть её</small></p></div>
    <footer class="connection-bar"><span class="online-dot" :class="{ neutral: !joined || state !== 'В комнате' }"></span><div><strong>{{ state }}</strong><small>vibe.musiq.su</small></div><button :title="showStats ? 'Скрыть показатели' : 'Показать показатели'" @click="showStats = !showStats">⌁</button></footer>
  </aside>
  <div v-if="inviteOpen" class="modal-backdrop" @click.self="inviteOpen = false"><div class="invite-modal"><button class="modal-close" @click="inviteOpen = false">×</button><div class="brand-mark">V</div><h2>Приглашение</h2><p>Передай этот одноразовый код одному другу. Он понадобится только при создании аккаунта.</p><textarea class="text-input invite-code" readonly :value="inviteCode"></textarea><button class="primary-button" @click="inviteOpen = false">Готово</button></div></div>
  <div v-if="settingsOpen" class="modal-backdrop" @click.self="settingsOpen = false"><section class="invite-modal settings-modal" aria-labelledby="settings-title"><button class="modal-close" title="Закрыть настройки" @click="settingsOpen = false">×</button><p class="eyebrow">НАСТРОЙКИ</p><h2 id="settings-title">Голос и звук</h2><label class="field-label">Устройство ввода<select class="text-input" :value="selectedInput" @change="chooseInput(($event.target as HTMLSelectElement).value)"><option value="">Системное устройство по умолчанию</option><option v-for="device in audioInputs" :key="device.deviceId" :value="device.deviceId">{{ device.label || 'Микрофон' }}</option></select></label><label class="field-label">Устройство вывода<select class="text-input" :value="selectedOutput" @change="chooseOutput(($event.target as HTMLSelectElement).value)"><option value="">Системное устройство по умолчанию</option><option v-for="device in audioOutputs" :key="device.deviceId" :value="device.deviceId">{{ device.label || 'Устройство вывода' }}</option></select></label><label class="field-label range-label">Громкость собеседников <span>{{ Math.round(outputVolume * 100) }}%</span><input v-model.number="outputVolume" type="range" min="0" max="1" step="0.01" @input="updateOutputVolume"></label><label class="check-label"><input v-model="noiseSuppression" type="checkbox" @change="updateMicrophoneProcessing"> Шумоподавление</label><label class="check-label"><input v-model="echoCancellation" type="checkbox" @change="updateMicrophoneProcessing"> Подавление эха микрофона</label><p class="settings-note">Изменения микрофона применяются сразу. Выбор устройства сохранится для следующих подключений.</p><p v-if="settingsError" class="error-message" role="alert">{{ settingsError }}</p><button class="primary-button" @click="settingsOpen = false">Готово</button></section></div>
  <div v-if="shareDialog" class="modal-backdrop" @click.self="shareDialog = false"><div class="invite-modal share-modal"><button class="modal-close" @click="shareDialog = false">×</button><p class="eyebrow">ТРАНСЛЯЦИЯ</p><h2>Что показать?</h2><label class="field-label">Источник<select v-model="shareKind" class="text-input"><option value="window">Окно приложения</option><option value="screen">Весь рабочий стол</option></select></label><label class="check-label"><input v-model="audioRequested" type="checkbox"> Передавать звук</label><label v-if="linux && shareKind === 'screen' && audioRequested" class="field-label">Звук рабочего стола<select v-model="monitorId" class="text-input"><option value="">Автоматически</option><option v-for="device in monitors" :key="device.deviceId" :value="device.deviceId">{{ device.label }}</option></select></label><p v-if="shareKind === 'screen' && windowLoopback && audioRequested" class="join-description">Захватится системный звук, при этом звук самого VibeCord будет исключён, чтобы собеседники не слышали себя с задержкой.</p><p v-else-if="shareKind === 'screen' && linux && audioRequested" class="join-description">Захватится звук выбранного выхода. Linux пока может включить голоса VibeCord; для звука только одного приложения выбери «Окно приложения».</p><p v-else-if="shareKind === 'window' && linux && audioRequested" class="join-description">Передаётся звук приложения выбранного окна. Автоматическая привязка поддерживается в X11; на Wayland может быть недоступна.</p><p v-else-if="shareKind === 'window' && !linux && audioRequested" class="join-description">Будет передан звук приложения выбранного окна. Другие окна того же приложения могут использовать общий звуковой процесс.</p><p v-else class="join-description">Трансляция будет передана без системного звука.</p><p v-if="linux && shareKind === 'screen' && audioRequested && !monitors.length" class="audio-warning">Список выходов пока недоступен. Разрешите приложению доступ к аудио и попробуйте снова.</p><label class="field-label">Качество<select v-model.number="height" class="text-input"><option :value="720">720p</option><option :value="1080">1080p</option></select></label><label class="field-label">Частота кадров<select v-model.number="fps" class="text-input"><option :value="30">30 FPS</option><option :value="60">60 FPS</option></select></label><label class="field-label">Битрейт<input v-model.number="bitrate" class="text-input" type="number" min="1" max="20"> Мбит/с</label><button class="primary-button" @click="shareDialog = false; run(share)">Начать трансляцию</button></div></div>
</main></template>
