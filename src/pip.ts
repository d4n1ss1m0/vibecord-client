// Reuse one floating window and one video-only stream for all viewers.
// Audio remains in the call, including volume, mute and deafen controls.
let popup: Window | null = null
let detach: (() => void) | undefined

export function floatVideo(track: MediaStreamTrack, title: string, onClose: () => void, onKey: (event: KeyboardEvent) => void) {
  if (track.kind !== 'video' || track.readyState === 'ended') throw Error('missing_video')
  const win = popup && !popup.closed ? popup : window.open('about:blank','vibecord-pip','popup,width=480,height=270')
  if (!win) throw Error('popup_blocked')
  detach?.()
  popup = win
  const doc = win.document
  doc.title = title + ' · VibeCord'
  const video = doc.createElement('video')
  video.muted = true
  video.autoplay = true
  video.playsInline = true
  video.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block'
  doc.body.style.cssText = 'margin:0;height:100vh;background:#08090c;overflow:hidden'
  const bar = doc.createElement('div')
  bar.style.cssText = 'position:fixed;inset:0 0 auto;display:flex;align-items:center;padding:8px;gap:6px;background:linear-gradient(#0009,transparent);transition:opacity .15s'
  const grip = doc.createElement('div')
  grip.style.cssText = 'flex:1;height:30px;-webkit-app-region:drag;cursor:move'
  bar.append(grip)
  function button(label:string, symbol:string, action:()=>void) {
    const control = doc.createElement('button')
    control.title = label
    control.setAttribute('aria-label',label)
    control.textContent = symbol
    control.style.cssText = 'border:0;border-radius:8px;background:#16171cce;color:white;font:22px/30px system-ui;width:34px;cursor:pointer;-webkit-app-region:no-drag'
    control.onclick = action
    bar.append(control)
  }
  async function fullscreen() {
    try { await window.mediaSpike.pipFullscreen('toggle'); hide() }
    catch { show() }
  }
  let timer: ReturnType<typeof setTimeout>
  function hide() {
    clearTimeout(timer)
    grip.style.setProperty('-webkit-app-region','no-drag')
    bar.style.opacity = '0'
    bar.style.pointerEvents = 'none'
    video.style.cursor = 'none'
  }
  function show() {
    clearTimeout(timer)
    grip.style.setProperty('-webkit-app-region','drag')
    bar.style.opacity = '1'
    bar.style.pointerEvents = 'auto'
    video.style.cursor = 'auto'
    timer = setTimeout(hide,2000)
  }
  button('Переключить полный экран','⛶',fullscreen)
  button('Закрыть мини-окно','×',close)
  video.ondblclick = fullscreen
  bar.addEventListener('focusin',show)
  doc.body.replaceChildren(video,bar)
  win.addEventListener('pointermove',show)
  win.addEventListener('pointerdown',show)
  win.addEventListener('blur',hide)
  show()

  function release() {
    if (detach !== release) return
    detach = undefined
    popup = null
    clearTimeout(timer)
    win!.removeEventListener('pointermove',show)
    win!.removeEventListener('pointerdown',show)
    win!.removeEventListener('blur',hide)
    track.removeEventListener('ended', close)
    win!.removeEventListener('pagehide', release)
    win!.removeEventListener('keydown', escape)
    video.srcObject = null
    onClose()
  }
  function close() {
    if (detach !== release) return
    release()
    if (!win!.closed) win!.close()
  }
  async function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape') return onKey(event)
    if (event.repeat) return
    try {
      if (await window.mediaSpike.pipFullscreen('escape')) return
    } catch { /* The owner may already be closing. */ }
    close()
  }
  detach = release
  win.addEventListener('pagehide', release)
  win.addEventListener('keydown', escape)
  track.addEventListener('ended', close)
  try {
    video.srcObject = new MediaStream([track])
    win.focus()
  } catch (error) {
    close()
    throw error
  }
  return close
}
