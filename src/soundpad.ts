export type Clip = {id:string, name:string, samples:number, manage:boolean}
export type SoundEvent = {id:string, room:string, join:string, clip_id:string, user_id:string, at:string}
export type PadMix = {muted:boolean, master:number, levels:Record<string,number>}

export function padVolume(mix:PadMix, deaf:boolean, output:number, sender:string, clip:string) {
  if (deaf || mix.muted) return 0
  const values = [output, mix.master, mix.levels['user:'+sender] ?? 1, mix.levels['clip:'+clip] ?? 1]
  return values.reduce((gain,v)=>Number.isFinite(v) ? gain*Math.max(0, Math.min(1,v)) : 0,1)
}

export function soundFilter(room:string, join:string) {
  const recent = new Set<string>()
  return (e:SoundEvent, now=Date.now())=>{
    if (e.room!==room || e.join!==join || recent.has(e.id) || !(Math.abs(now-Date.parse(e.at))<5000)) return false
    recent.add(e.id)
    if (recent.size>256) recent.delete(recent.values().next().value!)
    return true
  }
}

export const sampleRate = 24000
export function encodePCM(samples:Float32Array) {
  const bytes = new Uint8Array(samples.length*2)
  const view = new DataView(bytes.buffer)
  samples.forEach((v,i)=>view.setInt16(i*2,Math.round(Math.max(-1,Math.min(1,v))*32767),true))
  return bytes
}

export function decodePCM(bytes:Uint8Array) {
  if (!bytes.length || bytes.length%2 || bytes.length>480000) throw Error('invalid_sound')
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  return Float32Array.from({length:bytes.length/2},(_,i)=>view.getInt16(i*2,true)/32768)
}

// Only the uploader decodes the original container. The wire format has an exact duration bound.
export async function prepareSound(file:File) {
  if (!file.size || file.size>5*1024*1024) throw Error('size')
  const decoder = new OfflineAudioContext(1,1,sampleRate)
  const decoded = await decoder.decodeAudioData(await file.arrayBuffer())
  if (decoded.duration>10) throw Error('duration')
  const mono = new OfflineAudioContext(1,decoded.length,sampleRate)
  const source = mono.createBufferSource()
  source.buffer = decoded
  source.connect(mono.destination)
  source.start()
  return encodePCM((await mono.startRendering()).getChannelData(0))
}
