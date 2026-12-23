<script setup lang="ts">
import { ref, shallowRef, onBeforeUnmount, onMounted } from 'vue'
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client'
import Playback from './Playback.vue'
import { measure } from './metrics'

const state = ref('Вне комнаты'), error = ref(''), notice = ref('')
const authUser = ref<{id:string,username:string,nickname:string,role:'admin'|'member'} | null>(null)
const authReady = ref(false), authMode = ref<'login'|'register'>('login')
const username = ref(''), nickname = ref(''), password = ref(''), inviteCode = ref('')
const activeRoom = ref('')
const busy = ref(false), joined = ref(false), deaf = ref(false), mic = ref(false)
const sharing = ref(false), systemAudio = ref(false), audioRequested = ref(window.mediaSpike.loopback)
const height = ref(1080), fps = ref(60), bitrate = ref(12), relay = ref(false)
const linux = window.mediaSpike.linux
const windowLoopback = window.mediaSpike.loopback
const shareKind = ref<'window' | 'screen'>('window')
const windowAudioMode = ref<'window' | 'stream' | 'off'>('window')
const audioNotice = ref('')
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
const presenceUsers = ref<Array<{id:string,username:string,nickname:string,role:'admin'|'member',online:boolean,room:string,sharing:boolean}>>([])
const inviteOpen = ref(false)
const showStats = ref(false)
const availableScreens = [
  { id: 'lounge', name: 'Общий голос', icon: '◉', kind: 'voice' },
  { id: 'games', name: 'Игры', icon: '◉', kind: 'voice' },
]
const current = (id: string) => people.value.find(person => person.id === id)
let room: Room | undefined
let restoreMic = false
let timer: ReturnType<typeof setInterval> | undefined
let presenceTimer: ReturnType<typeof setInterval> | undefined
const watching = new Set<string>()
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
      detail.includes('429') ? 'Слишком много попыток. Попробуйте позже.' :
      detail ? `Ошибка: ${detail}` : 'Действие не выполнено. Повторите попытку.'
  } finally { sync(); busy.value = false }
}
function reset(r: Room) {
  if (room !== r) return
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
  void updatePresence()
}
async function enterRoom(roomId: string) {
  if (room) await switchRoom(roomId)
  else await connectToRoom(roomId)
}
async function updatePresence() {
  try { await window.mediaSpike.presence.heartbeat({room: activeRoom.value, sharing: sharing.value}) } catch {}
}
async function refreshPresence() {
  try { presenceUsers.value = (await window.mediaSpike.presence.list()).users } catch {}
}
function startPresence() {
  if (presenceTimer) return
  void updatePresence()
  void refreshPresence()
  presenceTimer = setInterval(() => { void updatePresence(); void refreshPresence() }, 15000)
}
async function connectToRoom(roomId: string, issuedGrant?: {url: string, token: string}) {
  const r = new Room()
  room = r
  state.value = 'Подключение'
  r.on(RoomEvent.TrackPublished, sync).on(RoomEvent.TrackUnpublished, (pub, p) => {
    if (pub.source === Track.Source.ScreenShare) watching.delete(p.identity)
    sync()
  })
    .on(RoomEvent.TrackSubscribed, sync).on(RoomEvent.TrackUnsubscribed, sync)
    .on(RoomEvent.LocalTrackPublished, sync).on(RoomEvent.LocalTrackUnpublished, pub => {
      if (pub.source === Track.Source.ScreenShare) {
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
    joined.value = true
    activeRoom.value = roomId
    void updatePresence()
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
  await window.mediaSpike.auth.register({invite_code:inviteCode.value,username:username.value,nickname:nickname.value,password:password.value})
  authMode.value = 'login'
  inviteCode.value = ''; password.value = ''
  notice.value = 'Аккаунт создан. Теперь войдите с логином и паролем.'
}
async function logout() {
  if (presenceTimer) clearInterval(presenceTimer)
  presenceTimer = undefined
  if (room) await room.disconnect()
  try { await window.mediaSpike.auth.logout() }
  finally { authUser.value = null; password.value = ''; notice.value = 'Вы вышли из аккаунта.' }
}
async function createInvite() {
  const result = await window.mediaSpike.auth.invite()
  inviteCode.value = result.invite_code
  inviteOpen.value = true
}
async function toggleDeaf() {
  if (!room) return
  if (!deaf.value) {
    restoreMic = room.localParticipant.isMicrophoneEnabled
    await room.localParticipant.setMicrophoneEnabled(false)
    deaf.value = true
  } else {
    await room.localParticipant.setMicrophoneEnabled(restoreMic)
    deaf.value = false
  }
}
async function share() {
  if (!room) return
  if (sharing.value) { await room.localParticipant.setScreenShareEnabled(false); return }
  const currentRoom = room
  const participant = room.localParticipant
  const kind = shareKind.value
  audioNotice.value = ''
  await window.mediaSpike.prepareCapture(kind)
  try {
    await participant.setScreenShareEnabled(true, {
      audio: kind === 'screen' && windowLoopback && audioRequested.value,
      video: { displaySurface: kind === 'screen' ? 'monitor' : 'window' },
      surfaceSwitching: 'exclude',
      resolution: {width: height.value === 1080 ? 1920 : 1280, height: height.value, frameRate: fps.value},
      contentHint: 'motion'
    }, {simulcast: false, screenShareEncoding: {maxBitrate: Math.max(1, Math.min(20, bitrate.value)) * 1000000, maxFramerate: fps.value}})
  } catch (e) { window.mediaSpike.stopCapture(); throw e }
  const video = participant.getTrackPublication(Track.Source.ScreenShare)?.track
  if (!video || !window.mediaSpike.linux) return
  const stillSharing = () => room === currentRoom && video === participant.getTrackPublication(Track.Source.ScreenShare)?.track
  let capture: MediaStream | undefined
  try {
    let deviceId: string
    if (kind === 'window') {
      if (windowAudioMode.value === 'off') return
      const label = await window.mediaSpike.windowAudio(windowAudioMode.value)
      if (!label) throw Error('no isolated window audio')
      deviceId = await waitForWindowDevice(label, stillSharing)
    } else {
      if (!monitorId.value) return
      if (video.mediaStreamTrack.getSettings().displaySurface !== 'monitor') throw Error('unconfirmed monitor')
      deviceId = monitorId.value
    }
    if (!stillSharing()) throw Error('capture ended')
    capture = await navigator.mediaDevices.getUserMedia({audio: {
      deviceId: {exact: deviceId}, echoCancellation: false, noiseSuppression: false, autoGainControl: false
    }})
    const audio = capture.getAudioTracks()[0]
    if (!audio || audio.getSettings().deviceId !== deviceId) throw Error('audio source unavailable')
    if (kind === 'window' && !await window.mediaSpike.verifyWindowAudio()) throw Error('unconfirmed window audio')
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
      if (kind === 'screen') audioNotice.value = 'Источник звука экрана недоступен.'
      else if (windowAudioMode.value === 'window') audioNotice.value = 'Не удалось связать окно со звуком. Чтобы выбрать поток вручную, остановите показ.'
      else audioNotice.value = 'Аудиопоток не подключён. Проверьте воспроизведение и доступ к аудиоустройствам.'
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
onMounted(async () => { try { authUser.value = await window.mediaSpike.auth.restore(); if (authUser.value) startPresence() } catch { notice.value = 'Не удалось проверить сохранённую сессию. Проверьте соединение и войдите повторно.' } finally { authReady.value = true } })
onBeforeUnmount(() => { if (room) { const r = room; reset(r); void r.disconnect() } })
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
        <label class="field-label">Логин<input v-model="username" class="text-input" minlength="3" maxlength="32" required autocomplete="username" placeholder="например, alex"></label>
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
  <aside class="rail"><div class="community-mark" title="VibeCord">V</div><div class="rail-divider"></div><button class="rail-dm" title="Голосовые комнаты">◌</button><button class="rail-add" title="Добавить сообщество">+</button><div class="rail-bottom"><span></span></div></aside>
  <aside class="channel-panel">
    <header class="community-header"><strong>Круг друзей</strong><span>⌄</span></header>
    <div class="channel-scroll"><p class="section-label">ГОЛОСОВЫЕ КОМНАТЫ <button title="Добавить комнату">+</button></p>
      <button v-for="channel in availableScreens" :key="channel.id" class="channel-row" :class="{ selected: activeRoom === channel.id }" :disabled="busy" @click="run(() => enterRoom(channel.id))">
        <span class="channel-icon">{{ channel.icon }}</span><span>{{ channel.name }}</span><span v-if="presenceUsers.filter(p => p.online && p.room === channel.id).length" class="channel-count">{{ presenceUsers.filter(p => p.online && p.room === channel.id).length }}</span>
      </button>
      <p class="section-label stream-label">ТРАНСЛЯЦИИ <span v-if="[sharingParticipant, ...people.filter(p => p.screen).map(p => p.id)].filter(Boolean).length" class="live-dot"></span></p>
      <button v-for="person in [...people.filter(p => p.screen), ...presenceUsers.filter(p => p.online && p.sharing && p.room === activeRoom).map(p => ({id:p.id,name:p.nickname,screen:true}))].filter((p,i,a) => a.findIndex(q => q.id === p.id) === i)" :key="person.id" class="channel-row stream-row" :class="{ selected: activeScreen === person.id }" @click="room && (view(person.id), activeScreen = person.id)">
        <span class="stream-thumb">▰</span><span class="channel-name">{{ person.name }}</span><span class="live-tag">LIVE</span>
      </button>
      <p v-if="!sharing && !people.some(p => p.screen) && !presenceUsers.some(p => p.online && p.sharing && p.room === activeRoom)" class="empty-streams">Пока никто не показывает экран</p>
      <div class="channel-spacer"></div>
      <div v-if="sharing" class="share-status"><span class="live-dot"></span><div><strong>Вы показываете экран</strong><small>В комнате {{ people.length + 1 }} участника</small></div><button @click="run(share)" title="Остановить показ">■</button></div>
    </div>
    <footer class="profile-bar"><div class="avatar self-avatar">{{ authUser?.nickname.slice(0, 1).toUpperCase() }}</div><div class="profile-name"><strong>{{ authUser?.nickname }}</strong><small><span class="online-dot"></span>В сети</small></div><button class="profile-icon" :class="{ active: mic }" :title="mic ? 'Выключить микрофон' : 'Включить микрофон'" :disabled="busy || deaf" @click="run(async () => room?.localParticipant.setMicrophoneEnabled(!mic))">{{ mic ? '♩' : '♬' }}</button><button class="profile-icon" :class="{ active: deaf }" :title="deaf ? 'Включить звук' : 'Отключить звук'" @click="run(toggleDeaf)">{{ deaf ? '◖' : '◗' }}</button><button class="profile-icon" title="Выйти из аккаунта" @click="run(logout)">↪</button></footer>
  </aside>
  <section class="stage">
    <header class="stage-header"><div class="breadcrumb"><span class="breadcrumb-icon">◉</span><strong>{{ joined ? (people.some(p => p.id === activeScreen && p.screen) || (sharing && activeScreen === room?.localParticipant.identity) ? 'Трансляция' : 'Голосовая комната') : 'Обзор сообщества' }}</strong><span v-if="joined" class="breadcrumb-slash">/</span><span v-if="joined">{{ people.find(p => p.id === activeScreen)?.name ?? (sharing && activeScreen === room?.localParticipant.identity ? 'Ваш экран' : availableScreens.find(c => c.id === activeRoom)?.name ?? 'Голосовая комната') }}</span></div><button class="help-button" title="Информация о сообществе">?</button></header>
    <div class="stage-content">
      <div v-if="error" class="toast-error" role="alert">{{ error }}<button @click="error = ''">×</button></div>
      <template v-if="!joined">
        <div class="home-stage"><div class="home-welcome"><p class="eyebrow">КРУГ ДРУЗЕЙ</p><h1>Привет, {{ authUser?.nickname }}</h1><p>Ты в приложении. Выбери голосовую комнату, чтобы присоединиться к разговору.</p><details class="connection-options"><summary>Настройки соединения</summary><label class="check-label"><input v-model="relay" type="checkbox"> Подключаться через TURN</label></details></div><section class="home-section"><header><h2>Голосовые комнаты</h2><span>{{ availableScreens.length }}</span></header><div class="home-rooms"><button v-for="channel in availableScreens" :key="channel.id" class="home-room" :disabled="busy" @click="run(() => enterRoom(channel.id))"><span class="channel-icon">◉</span><div><strong>{{ channel.name }}</strong><small>{{ presenceUsers.filter(p => p.online && p.room === channel.id).length }} в комнате</small></div><b>↗</b></button></div></section><section class="home-section"><header><h2>Сейчас в VibeCord</h2><span>{{ presenceUsers.filter(p => p.online).length }} в сети</span></header><div class="home-presence"><div v-for="person in presenceUsers" :key="person.id" class="home-person"><div class="avatar" :class="person.online ? 'remote-avatar' : ''">{{ person.nickname.slice(0,1).toUpperCase() }}<i :class="person.online ? 'online-dot' : 'offline-dot'"></i></div><div><strong>{{ person.nickname }} <small>@{{ person.username }}</small></strong><p>{{ !person.online ? 'Не в сети' : person.sharing ? `Транслирует · ${availableScreens.find(c => c.id === person.room)?.name ?? person.room}` : person.room ? `В голосе · ${availableScreens.find(c => c.id === person.room)?.name ?? person.room}` : 'В приложении' }}</p></div><span v-if="person.sharing" class="live-tag">LIVE</span></div><p v-if="!presenceUsers.length" class="empty-streams">Загружаем список участников…</p></div></section><button v-if="authUser?.role === 'admin'" class="home-invite" @click="run(createInvite)">＋ Создать приглашение</button></div>
      </template>
      <template v-else-if="activeScreen && (current(activeScreen)?.screen || (sharing && activeScreen === room?.localParticipant.identity))">
        <div class="stream-stage"><div class="stream-toolbar"><div><span class="live-dot"></span><strong>{{ activeScreen === room?.localParticipant.identity ? 'Ваша трансляция' : current(activeScreen)?.name ?? activeScreen }}</strong><small>Доступна участникам комнаты</small></div><button class="stage-control" @click="view(activeScreen)" title="Закрыть трансляцию">×</button></div>
          <div class="stream-canvas"><Playback v-for="track in (current(activeScreen)?.tracks ?? []).filter(t => t.kind === 'video')" :key="track.sid" :track="track" :deaf="deaf"/><div v-if="activeScreen === room?.localParticipant.identity && sharing" class="local-preview"><span class="live-dot"></span>Вы показываете экран</div></div>
          <div class="stream-footer"><div><span class="signal-icon">◉</span><strong>{{ activeScreen === room?.localParticipant.identity ? 'Ваш экран' : current(activeScreen)?.name ?? activeScreen }}</strong><span class="quality-pill">{{ height }}p · {{ fps }} FPS</span></div><button class="stage-control" :class="{ selected: showStats }" @click="showStats = !showStats" title="Показатели трансляции">⌁</button></div>
          <div v-if="showStats" class="stats-panel"><p v-for="line in metrics.filter(line => line.includes('screen_share'))" :key="line">{{ line }}</p><p v-if="!metrics.some(line => line.includes('screen_share'))">Собираем показатели…</p></div>
        </div>
      </template>
      <div v-else class="voice-stage"><div class="voice-room-heading"><div class="voice-symbol">◉</div><p class="eyebrow">ГОЛОСОВАЯ КОМНАТА</p><h1>{{ availableScreens.find(c => c.id === activeRoom)?.name ?? 'Голосовая комната' }}</h1><p>Разговоры звучат лучше, когда ты рядом.</p></div><div class="voice-tiles"><div class="voice-tile local-tile"><div class="avatar large self-avatar">{{ authUser?.nickname.slice(0, 1).toUpperCase() }}</div><strong>{{ authUser?.nickname }} <span>(вы)</span></strong><small><span class="online-dot"></span>{{ mic ? 'Микрофон включён' : 'Микрофон выключен' }}</small><span v-if="deaf" class="muted-badge">Звук отключён</span></div><div v-for="person in people" :key="person.id" class="voice-tile"><button v-if="person.screen" class="mini-stream" @click="view(person.id); activeScreen = person.id"><span class="live-dot"></span>Смотреть трансляцию <b>↗</b></button><div class="avatar large remote-avatar">{{ person.name.slice(0, 1).toUpperCase() }}</div><strong>{{ person.name }}</strong><small><span class="online-dot"></span>В комнате</small></div></div><div class="room-actions"><span><span class="online-dot"></span>Подключено к голосу</span><button class="share-button" @click="share"><span>▰</span>{{ sharing ? 'Остановить показ' : 'Показать экран' }}</button><button class="sound-settings" v-if="linux && sharing" @click="run(refreshMonitors)">Настроить звук</button></div></div>
      <div v-if="joined" class="floating-controls"><button :class="{ active: mic }" :disabled="busy || deaf" :title="mic ? 'Выключить микрофон' : 'Включить микрофон'" @click="run(async () => room?.localParticipant.setMicrophoneEnabled(!mic))">{{ mic ? '♩' : '♬' }}</button><button :class="{ active: deaf }" :title="deaf ? 'Включить звук' : 'Отключить звук'" @click="run(toggleDeaf)">{{ deaf ? '◖' : '◗' }}</button><span></span><button class="leave-control" title="Отключиться от комнаты" @click="run(async () => room?.disconnect())">↪</button></div>
    </div>
  </section>
  <aside class="member-panel"><header><strong>{{ joined ? 'Участники комнаты' : 'Участники' }}</strong><span class="member-total">{{ joined ? people.length + 1 : presenceUsers.filter(p => p.online).length }}</span></header><p class="member-group">{{ joined ? `В КОМНАТЕ — ${people.length + 1}` : 'В СЕТИ' }}</p><div class="member-list"><template v-if="joined"><div class="member-item"><div class="avatar self-avatar">{{ authUser?.nickname.slice(0, 1).toUpperCase() }}<i></i></div><div class="member-meta"><strong>{{ authUser?.nickname }}</strong><small>{{ mic ? 'С микрофоном' : 'Без микрофона' }}</small></div><span v-if="sharing" class="member-live">LIVE</span></div><div v-for="person in people" :key="person.id" class="member-item"><button class="avatar remote-avatar" :class="{ speaking: false }" @click="person.screen && (activeScreen = person.id, view(person.id))">{{ person.name.slice(0, 1).toUpperCase() }}<i></i></button><div class="member-meta"><strong>{{ person.name }}</strong><small>{{ person.screen ? 'Показывает экран' : 'Голосовая связь' }}</small></div><button v-if="person.screen" class="member-live" @click="view(person.id); activeScreen = person.id">Смотреть</button></div></template><template v-else><div v-for="person in presenceUsers.filter(p => p.online)" :key="person.id" class="member-item"><div class="avatar remote-avatar">{{ person.nickname.slice(0,1).toUpperCase() }}<i></i></div><div class="member-meta"><strong>{{ person.nickname }}</strong><small>{{ person.sharing ? 'Транслирует экран' : person.room ? `В голосе · ${availableScreens.find(c => c.id === person.room)?.name ?? person.room}` : 'В приложении' }}</small></div><span v-if="person.sharing" class="member-live">LIVE</span></div></template></div><div v-if="sharing || people.some(p => p.screen)" class="member-hint"><span>▰</span><p><strong>Трансляция доступна</strong><small>Нажми «Смотреть», чтобы открыть её</small></p></div>
    <footer class="connection-bar"><span class="online-dot"></span><div><strong>{{ state }}</strong><small>vibe.musiq.su</small></div><button :title="showStats ? 'Скрыть показатели' : 'Показать показатели'" @click="showStats = !showStats">⌁</button></footer>
  </aside>
  <div v-if="inviteOpen" class="modal-backdrop" @click.self="inviteOpen = false"><div class="invite-modal"><button class="modal-close" @click="inviteOpen = false">×</button><div class="brand-mark">V</div><h2>Приглашение</h2><p>Передай этот одноразовый код одному другу. Он понадобится только при создании аккаунта.</p><textarea class="text-input invite-code" readonly :value="inviteCode"></textarea><button class="primary-button" @click="inviteOpen = false">Готово</button></div></div>
</main></template>
