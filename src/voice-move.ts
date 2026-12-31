import type { Channel } from './chat'

export type VoiceMove = {from:string, to:string, join:string}

export function moveDestination(move:VoiceMove, join:string, active:string, channels:Channel[]) {
  if (!join || move.join !== join || move.from !== active || move.to === active) return
  const source = channels.find(c => c.kind === 'voice' && c.id === active)
  const target = channels.find(c => c.kind === 'voice' && c.id === move.to)
  if (source && target && (source.server_id ?? 'home') === (target.server_id ?? 'home')) return target
}
