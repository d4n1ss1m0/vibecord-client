// The publisher owns the track. Only detach it when the viewer closes.
export function attachPreview(element: HTMLVideoElement, video: MediaStreamTrack) {
  if (video.kind !== 'video') return
  element.muted = true
  element.srcObject = new MediaStream([video])
  return () => { element.srcObject = null }
}
