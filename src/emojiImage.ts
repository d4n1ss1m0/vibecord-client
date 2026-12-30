const limit=16*1024*1024
export type Animation={frames:ImageData[],delays:number[]}
export type EmojiImage={png:string,animation?:Animation}

// Group consecutive frames, keeping the duration of each group.
export function sampleFrames(frames:ImageData[],delays:number[]):Animation{
  const result:Animation={frames:[],delays:[]}
  const count=Math.min(24,frames.length)
  for(let i=0;i<count;i++){
    const start=Math.floor(i*frames.length/count),end=Math.floor((i+1)*frames.length/count)
    result.frames.push(frames[start])
    result.delays.push(delays.slice(start,end).reduce((a,b)=>a+b,0))
  }
  return result
}

export async function prepareEmoji(file:Blob):Promise<EmojiImage>{
  const gif=file.type==='image/gif'
  if(!file.size || file.size>(gif?limit:5*1024*1024))throw Error('limit')
  let area=0
  if(gif){
    const header=new DataView(await file.slice(0,13).arrayBuffer())
    if(header.byteLength<13 || !/^GIF8[79]a$/.test(new TextDecoder().decode(header.buffer.slice(0,6))))throw Error('format')
    area=header.getUint16(6,true)*header.getUint16(8,true)
    if(!area || area>4096*4096)throw Error('limit')
  }
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=64
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  ctx.imageSmoothingQuality='high'
  function render(img:CanvasImageSource,width:number,height:number){
    const scale=64/Math.max(width,height), w=width*scale,h=height*scale
    ctx.clearRect(0,0,64,64)
    ctx.drawImage(img,(64-w)/2,(64-h)/2,w,h)
  }
  const png=()=>canvas.toDataURL('image/png').split(',')[1]
  if(!gif){
    if(!['image/png','image/webp','image/jpeg'].includes(file.type))throw Error('format')
    const img=await createImageBitmap(file)
    try{render(img,img.width,img.height);return {png:png()}}finally{img.close()}
  }
  const decoder=new ImageDecoder({type:'image/gif',data:await file.arrayBuffer()})
  try{
    await decoder.tracks.ready
    const count=decoder.tracks.selectedTrack?.frameCount??0
    if(!count || count>500 || count*area>100_000_000)throw Error('limit')
    const frames:ImageData[]=[],delays:number[]=[]
    let total=0
    for(let i=0;i<count;i++){
      const {image}=await decoder.decode({frameIndex:i})
      try{
        const delay=Math.max(20,Math.round((image.duration || 100000)/1000))
        if((total+=delay)>10000)throw Error('duration')
        render(image,image.displayWidth,image.displayHeight)
        frames.push(ctx.getImageData(0,0,64,64))
        delays.push(delay)
      }finally{image.close()}
    }
    return count===1 ? {png:png()} : {png:'',animation:sampleFrames(frames,delays)}
  }finally{decoder.close()}
}
