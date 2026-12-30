import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'

export const defaultKey = 'Control+Shift+M'
const keys = new Map(Object.entries({
  NumpadMultiply:'nummult', NumpadSubtract:'numsub', NumpadAdd:'numadd',
  NumpadDivide:'numdiv', NumpadDecimal:'numdec', NumpadComma:'numdec',
  NumpadEnter:'Enter', NumpadEqual:'=', Minus:'-', Equal:'=', Comma:',', Period:'.',
  Slash:'/', Backslash:'\\', BracketLeft:'[', BracketRight:']', Backquote:'`',
  Quote:"'", Semicolon:';', ArrowUp:'Up', ArrowDown:'Down', ArrowLeft:'Left', ArrowRight:'Right',
  AudioVolumeMute:'VolumeMute', AudioVolumeUp:'VolumeUp', AudioVolumeDown:'VolumeDown',
  MediaTrackNext:'MediaNextTrack', MediaTrackPrevious:'MediaPreviousTrack'
}))
const labels:Record<string,string> = {
  Control:'Ctrl', Super:'Win / Super', nummult:'Num *', numsub:'Num −', numadd:'Num +',
  numdiv:'Num /', numdec:'Num .', Space:'Пробел', Up:'↑', Down:'↓', Left:'←', Right:'→'
}
export function keyLabel(part:string) {
  return /^num[0-9]$/.test(part) ? 'Num '+part.slice(3) : labels[part] ?? part
}

export function accelerator(event: KeyboardEvent) {
  if (event.isComposing || event.getModifierState('AltGraph')) return ''
  const code = event.code
  let key = keys.get(code)
  if (/^(?:Key[A-Z]|Digit[0-9])$/.test(code)) key = code.replace(/^(Key|Digit)/, '')
  if (/^Numpad[0-9]$/.test(code)) key = 'num' + code.slice(-1)
  if (/^(?:F(?:[1-9]|1\d|2[0-4])|Insert|Delete|Home|End|PageUp|PageDown|Backspace|Tab|Space|Enter|Escape|PrintScreen|MediaPlayPause|MediaStop)$/.test(code)) key = code
  if (!key) return ''
  return [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift',
    event.metaKey && 'Super', key].filter(Boolean).join('+')
}

function editor(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!(el?.isContentEditable || el?.closest?.('input:not([type=checkbox]), textarea, select, [role="textbox"]'))
}
function typingKey(value: string) {
  return !/^(?:Control\+|Alt\+|.*Super\+|(?:Shift\+)?(?:F\d+|Insert|Media\w+|Volume\w+|PrintScreen)$)/.test(value)
}

type Action = 'mic' | 'headphones'

export function useVoiceShortcuts(joined: Ref<boolean>, toggleMic: () => void, toggleDeaf: () => void) {
  const recorder = ref<Action>()
  const editing = ref(false)
  function updateFocus() {
    editing.value = document.hasFocus() && editor(document.activeElement)
  }
  function blur() {
    editing.value = false
    cancel()
  }
  const mic = binding('mic', defaultKey, toggleMic)
  const headphones = binding('headphones', 'Control+Shift+D', toggleDeaf)
  const bindings = [mic, headphones]
  if (mic.key.value && mic.key.value === headphones.key.value) headphones.finish('')

  function binding(action: Action, initial: string, toggle: () => void) {
    const keyStore = 'vibecord.' + action + 'Key'
    const bgStore = action === 'mic' ? 'vibecord.backgroundKey' : 'vibecord.headphonesBackgroundKey'
    const key = ref(localStorage.getItem(keyStore) ?? initial)
    const background = ref(localStorage.getItem(bgStore) === 'true')
    const paused = computed(() => editing.value && typingKey(key.value))
    const registered = ref(false)
    const recording = computed({
      get: () => recorder.value === action,
      set: (active: boolean) => {
        recorder.value = active ? action : undefined
      }
    })
    const hint = ref('')
    const detected = ref('')
    let previous: { source: 'window' | 'system', time: number } | undefined
    function activate(source: 'window' | 'system') {
      // The portal may report success but still forward the key to Chromium.
      // Handle either path, ignoring the other half of the same key press.
      const time = Date.now()
      if (previous && source !== previous.source && time - previous.time < 250) {
        previous = undefined
        return
      }
      previous = { source, time }
      detected.value = source === 'window' ? 'Нажатие в окне' : 'Системное сочетание'
      if (joined.value) toggle()
    }
    function setBackground(enabled: boolean) {
      cancel()
      background.value = enabled
    }
    function finish(next?: string) {
      const value = next ?? key.value
      const other = bindings.find(item => item.action !== action && item.key.value === value)
      if (value && other) {
        hint.value = other.action === 'mic' ? 'Эта клавиша уже управляет микрофоном.' : 'Эта клавиша уже управляет наушниками.'
        return
      }
      detected.value = ''
      previous = undefined
      key.value = value
      recording.value = false
      hint.value = ''
    }
    watch([joined, key, background, recorder, paused], async (_, __, cleanup) => {
      localStorage.setItem(keyStore, key.value)
      localStorage.setItem(bgStore, String(background.value))
      registered.value = false
      let current = true
      cleanup(() => { current = false })
      const requested = joined.value && background.value && !paused.value && !recorder.value ? key.value : ''
      const result = await window.mediaSpike.bindVoiceShortcut(requested,action).catch(() => false)
      if (current) registered.value = result
    }, { immediate: true })
    return { action, initial, key, background, setBackground, paused, registered, recording, hint, finish, detected, activate }
  }
  function cancel() {
    bindings.find(item => item.recording.value)?.finish()
  }
  function keydown(event: KeyboardEvent) {
    const active = bindings.find(item => item.recording.value)
    if (active) {
      const { finish, hint } = active
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat || /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(event.code)) return
      if (event.code === 'Escape' && !(event.ctrlKey || event.altKey || event.shiftKey || event.metaKey)) { finish(); return }
      const next = accelerator(event)
      if (next) finish(next)
      else hint.value = 'Эта клавиша не распознана. Попробуйте другую клавишу.'
      return
    }
    const value = accelerator(event)
    const item = bindings.find(b => b.key.value === value)
    if (!value || !item) return
    const { activate } = item
    const target = event.target as HTMLElement | null
    if (typingKey(value) && editor(target)) return
    if (['Tab','Space','Enter'].includes(value) && target?.closest?.('button, a, [role="button"], input')) return
    if (!joined.value && !target?.closest?.('.recorder')) return
    event.preventDefault()
    if (!event.repeat) activate('window')
  }
  const unsubscribe = window.mediaSpike.onVoiceShortcut(value => {
    const item = bindings.find(b => b.key.value === value)
    if (item?.background.value && !item.paused.value && joined.value && !recorder.value) item.activate('system')
  })
  window.addEventListener('keydown', keydown, true)
  window.addEventListener('blur', blur)
  window.addEventListener('focus', updateFocus)
  window.addEventListener('focusin', updateFocus)
  window.addEventListener('focusout', updateFocus)
  if (typeof document !== 'undefined') updateFocus()
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('blur', blur)
    window.removeEventListener('focus', updateFocus)
    window.removeEventListener('focusin', updateFocus)
    window.removeEventListener('focusout', updateFocus)
    unsubscribe()
    for (const item of bindings) void window.mediaSpike.bindVoiceShortcut('',item.action).catch(() => {})
  })
  return { mic, headphones, bindings, keydown, cancel }
}
