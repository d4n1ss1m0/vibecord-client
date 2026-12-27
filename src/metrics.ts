import type { Room } from 'livekit-client'

type Counters = { time: number, sent: number, received: number }
export type Snapshot = ReturnType<typeof summarize>

export function summarize(reports: (RTCStatsReport | undefined)[], previous = new Map<string, Counters>()) {
  const counters = new Map<string, Counters>()
  const videos: string[] = []
  const routes = new Set<string>()
  let ping: number | undefined, jitter: number | undefined
  let incoming = 0, outgoing = 0, rates = false
  let lost = 0, received = 0, remoteLoss: number | undefined
  reports.forEach((report, index) => report?.forEach(row => {
    if (row.type === 'transport') {
      const pair = report.get(row.selectedCandidatePairId)
      if (!pair) return
      const candidate = report.get(pair.localCandidateId)
      if (candidate) routes.add([candidate.candidateType === 'relay' ? 'TURN' : 'ICE', (candidate.relayProtocol || candidate.protocol)?.toUpperCase()].join(' '))
      if (Number.isFinite(pair.currentRoundTripTime)) ping = Math.max(ping ?? 0, pair.currentRoundTripTime * 1000)
      const id = index + '/' + pair.id
      const last = previous.get(id)
      if (![pair.timestamp, pair.bytesSent, pair.bytesReceived].every(Number.isFinite)) return
      counters.set(id, { time: pair.timestamp, sent: pair.bytesSent, received: pair.bytesReceived })
      if (last && pair.timestamp > last.time && pair.bytesSent >= last.sent && pair.bytesReceived >= last.received) {
        const scale = 8 / (pair.timestamp - last.time)
        incoming += (pair.bytesReceived - last.received) * scale
        outgoing += (pair.bytesSent - last.sent) * scale
        rates = true
      }
    }
    if (row.kind === 'video' && ['inbound-rtp', 'outbound-rtp'].includes(row.type) && row.frameWidth && row.frameHeight) {
      const direction = row.type === 'inbound-rtp' ? '↓' : '↑'
      videos.push(direction + ' ' + row.frameWidth + '×' + row.frameHeight + ' · ' + (row.framesPerSecond ?? '—') + ' FPS')
    }
    if (row.type === 'inbound-rtp') {
      if (Number.isFinite(row.jitter)) jitter = Math.max(jitter ?? 0, row.jitter * 1000)
      if (Number.isFinite(row.packetsLost) && Number.isFinite(row.packetsReceived)) {
        lost += Math.max(0, row.packetsLost)
        received += row.packetsReceived
      }
    }
    if (row.type === 'remote-inbound-rtp' && Number.isFinite(row.fractionLost)) {
      remoteLoss = Math.max(remoteLoss ?? 0, row.fractionLost * 100)
    }
  }))
  return { counters, videos, ping, jitter, route: [...routes].join(', '), lost, remoteLoss,
    loss: received + lost ? 100 * lost / (received + lost) : undefined,
    incoming: rates ? incoming : undefined, outgoing: rates ? outgoing : undefined }
}

// One report per peer connection, including when no microphone track is published.
export async function sample(room: Room, previous?: Snapshot) {
  const manager = room.engine.pcManager
  const reports = await Promise.all([manager?.publisher, manager?.subscriber].map(async pc => {
    try { return await pc?.getStats() } catch { return undefined }
  }))
  return summarize(reports, previous?.counters)
}
