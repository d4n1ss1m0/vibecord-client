import { Track } from 'livekit-client'

export async function measure(label: string, track: Track, local: boolean) {
  const report = await track.getRTCStatsReport()
  const rows: string[] = []
  if (!report) return rows
  const number = (v: unknown, scale = 1) => typeof v === 'number' ? (v * scale).toFixed(1) : '—'
  if (local && track.source === Track.Source.ScreenShare) {
    const s = track.mediaStreamTrack.getSettings()
    rows.push(label + ' · захват ' + (s.width ?? '—') + '×' + (s.height ?? '—') + ' · ' + number(s.frameRate) + ' FPS (настройка устройства)')
  }
  report.forEach(r => {
    if (r.type === 'media-source' && r.kind === 'video' && local) {
      rows.push(label + ' · источник ' + (r.width ?? '—') + '×' + (r.height ?? '—') + ' · ' + number(r.framesPerSecond) + ' FPS')
    }
    if (r.type !== (local ? 'outbound-rtp' : 'inbound-rtp')) return
    const transport = report.get(r.transportId)
    const pair = transport && report.get(transport.selectedCandidatePairId)
    const candidate = pair && report.get(pair.localCandidateId)
    const feedback = r.remoteId && report.get(r.remoteId)
    const video = r.kind === 'video' ? (r.frameWidth ?? '—') + '×' + (r.frameHeight ?? '—') + ' · ' + number(r.framesPerSecond) + ' FPS · пропуск кадров ' + (r.framesDropped ?? '—') + ' · ' : ''
    rows.push(label + ' · ' + video + number(track.currentBitrate, 0.000001) + ' Мбит/с · RTT ' + number(pair?.currentRoundTripTime, 1000) + ' мс · потеряно пакетов ' + (r.packetsLost ?? feedback?.packetsLost ?? '—') + ' · ICE ' + (candidate?.candidateType ?? '—'))
  })
  return rows
}
