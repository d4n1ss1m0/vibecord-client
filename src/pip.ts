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
  doc.body.replaceChildren(video)

  function release() {
    if (detach !== release) return
    detach = undefined
    popup = null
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
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') close()
    else onKey(event)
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
