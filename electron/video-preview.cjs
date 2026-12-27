// Rebuild public video URLs from IDs. Never fetch the URL pasted in chat.
function videoSource(href) {
  if (typeof href !== 'string' || href.length > 8192) return
  let url
  try { url = new URL(href) } catch { return }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname
  if (['youtu.be','youtube.com','m.youtube.com','music.youtube.com','youtube-nocookie.com'].includes(host)) {
    const id = host === 'youtu.be' ? path.slice(1).replace(/\/$/, '') :
      path === '/watch' ? url.searchParams.get('v') : path.match(/^\/(?:shorts|embed|live|v)\/([^/]+)\/?$/)?.[1]
    if (id && /^[\w-]{11}$/.test(id)) return {
      service:'YouTube', endpoint:'https://www.youtube.com/oembed',
      canonical:'https://www.youtube.com/watch?v='+id, cover:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = path.match(/^\/(?:video\/)?(\d{1,15})\/?$/)?.[1]
    if (id) return {service:'Vimeo', endpoint:'https://vimeo.com/api/oembed.json', canonical:'https://vimeo.com/'+id}
  }
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const id = path.match(host === 'dai.ly' ? /^\/([a-z0-9]{5,16})\/?$/i : /^\/(?:embed\/)?video\/([a-z0-9]{5,16})(?:_[^/]*)?\/?$/i)?.[1]
    if (id) return {service:'Dailymotion', endpoint:'https://www.dailymotion.com/services/oembed', canonical:'https://www.dailymotion.com/video/'+id}
  }
}

async function read(url, limit, signal) {
  const res = await fetch(url, { signal, redirect:'error', credentials:'omit' })
  if (!res.ok || Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel()
    throw Error('unavailable')
  }
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > limit) throw Error('oversize')
    chunks.push(chunk)
  }
  return { bytes:Buffer.concat(chunks), mime:res.headers.get('content-type')?.split(';')[0] }
}

function coverURL(source, value) {
  if (source.cover) return source.cover
  if (typeof value !== 'string' || value.length > 2048) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return
  if (source.service === 'Vimeo' && url.hostname === 'i.vimeocdn.com') return url.href
  if (source.service === 'Dailymotion' && /^(?:s\d*|thumbnail)\.dmcdn\.net$/.test(url.hostname)) return url.href
}

async function load(source) {
  const signal = AbortSignal.timeout(7000)
  const endpoint = new URL(source.endpoint)
  endpoint.searchParams.set('url', source.canonical)
  endpoint.searchParams.set('format','json')
  const clean = v => typeof v === 'string' ? v.replace(/\s+/g,' ').trim().slice(0,200) : ''
  let data = {}
  try { data = JSON.parse((await read(endpoint,65536,signal)).bytes.toString()) || {} } catch {}
  const result = {service:source.service,title:clean(data.title),author:clean(data.author_name),image:''}
  try {
    const cover = coverURL(source,data.thumbnail_url)
    if (cover) {
      const {bytes,mime} = await read(cover,512*1024,signal)
      if (['image/jpeg','image/webp','image/png'].includes(mime)) result.image='data:'+mime+';base64,'+bytes.toString('base64')
    }
  } catch { /* Metadata is still useful without a cover. */ }
  return result.title || result.image ? result : null
}

function createVideoPreview() {
  const cache = new Map()
  const queue = []
  let busy = 0
  function drain() {
    if (busy >= 4 || !queue.length) return
    busy++
    const {source, resolve} = queue.shift()
    load(source).catch(()=>null).then(value=>{
      cache.set(source.canonical,{value,until:Date.now()+(value ? 600000 : 30000)})
      if(cache.size>32)cache.delete(cache.keys().next().value)
      resolve(value)
      busy--
      drain()
    })
  }
  const pending = new Map()
  return async links => {
    if (!Array.isArray(links) || links.length > 32) return null
    for (const href of links) {
      const source = videoSource(href)
      if (!source) continue
      const key = source.canonical
      const hit = cache.get(key)
      if (hit && hit.until > Date.now()) return hit.value && {...hit.value,href}
      if (!pending.has(key)) {
        if (queue.length >= 32) return null
        pending.set(key,new Promise(resolve=>{queue.push({source,resolve});drain()}).finally(()=>pending.delete(key)))
      }
      const value = await pending.get(key)
      return value && {...value,href}
    }
    return null
  }
}
module.exports = { createVideoPreview, videoSource, coverURL }
