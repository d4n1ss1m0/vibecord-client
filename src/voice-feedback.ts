export const cueLabels = {
  microphone_on: 'Микрофон включён',
  microphone_off: 'Микрофон выключен',
  headphones_on: 'Наушники включены',
  headphones_off: 'Наушники выключены',
  user_join: 'Вход в комнату',
  user_leave: 'Выход из комнаты',
  stream_start: 'Начало трансляции',
  stream_end: 'Конец трансляции',
  message_notification: 'Новое сообщение'
} as const
export type Cue = keyof typeof cueLabels
let playing: HTMLAudioElement | undefined

export function silenceCue() {
  playing?.pause()
  playing = undefined
}

export async function playCue(cue: Cue, output: string, volume: number) {
  silenceCue()
  if (volume <= 0) return
  const audio = new Audio(new URL('./sounds/' + cue + '.wav', document.baseURI).href)
  playing = audio
  audio.volume = volume * 0.35
  try {
    if (output) await audio.setSinkId(output)
    if (playing === audio) await audio.play()
  } catch {
    // Device changes and media permissions must never block voice controls.
    if (playing === audio) playing = undefined
  }
}
