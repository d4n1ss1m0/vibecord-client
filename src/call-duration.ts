import type { Presence } from './profiles'

// Anchor server durations to the monotonic clock, independent of desktop clock skew.
export function callStarts(users:Presence[], now:number) {
  const starts = new Map<string,number>()
  for (const {room,online,call_elapsed_ms:ms} of users) {
    if (!room || !online || ms === undefined || !Number.isSafeInteger(ms) || ms < 0) continue
    starts.set(room, Math.min(starts.get(room) ?? now, now - ms))
  }
  return starts
}

export function formatDuration(ms:number) {
  const seconds = Math.max(0, Math.floor(ms/1000))
  const minutes = Math.floor(seconds/60)
  const pad = (n:number) => String(n).padStart(2,'0')
  const prefix = minutes < 60 ? String(minutes) : Math.floor(minutes/60) + ':' + pad(minutes%60)
  return prefix + ':' + pad(seconds%60)
}
