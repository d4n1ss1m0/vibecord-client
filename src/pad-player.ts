import {decodePCM, sampleRate} from './soundpad'

export function padPlayer(fetchClip:(id:string)=>Promise<Uint8Array>, volume:(sender:string,id:string)=>number, output:()=>string) {
  let context:AudioContext|undefined
  let bus:DynamicsCompressorNode
  const cache = new Map<string,Promise<Uint8Array>>()
  const voices = new Map<AudioBufferSourceNode,{gain:GainNode,sender:string,id:string}>()
  let generation=0
  function stop(){
    generation++
    for (const voice of voices.keys()) voice.stop()
    voices.clear()
  }
  function reset(){
    stop()
    void context?.close()
    context=undefined
    cache.clear()
  }
  function update(){
    for(const [voice,{gain,sender,id}] of voices){
      const value=volume(sender,id)
      if (!value) voice.stop()
      else gain.gain.setTargetAtTime(value,gain.context.currentTime,0.01)
    }
  }
  function load(id:string){
    let task=cache.get(id)
    if(!task){
      if(cache.size>=32) cache.delete(cache.keys().next().value!)
      task=fetchClip(id).catch(error=>{cache.delete(id); throw error})
      cache.set(id,task)
    }
    return task
  }
  async function play(sender:string,id:string,local?:Uint8Array){
    if (!volume(sender,id)) return
    const run=generation, start=performance.now()
    const bytes=local ?? await load(id)
    if (run!==generation || !volume(sender,id)) return
    if(!context){
      context=new AudioContext({sinkId:output()} as AudioContextOptions)
      bus=context.createDynamicsCompressor()
      bus.connect(context.destination)
    }
    const ctx=context
    await ctx.resume()
    if (run!==generation || !volume(sender,id) || performance.now()-start>4000) return
    const samples=decodePCM(bytes)
    const voice=ctx.createBufferSource()
    voice.buffer=ctx.createBuffer(1,samples.length,sampleRate)
    voice.buffer.copyToChannel(samples,0)
    const gain=ctx.createGain()
    gain.gain.value=volume(sender,id)
    voice.connect(gain).connect(bus)
    if(voices.size>=10){
      const oldest=voices.keys().next().value!
      oldest.stop()
      voices.delete(oldest)
    }
    voices.set(voice,{gain,sender,id})
    voice.onended=()=>{ voices.delete(voice); voice.disconnect(); gain.disconnect() }
    voice.start()
  }
  return {play,update,stop,reset}
}
