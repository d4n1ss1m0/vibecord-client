import type { Message } from './chat'

export function continued(previous: Message | undefined, current: Message) {
  if (current.reply || !previous || previous.author.id !== current.author.id || previous.channel !== current.channel) return false
  const a = new Date(previous.created_at), b = new Date(current.created_at)
  const gap = b.getTime() - a.getTime()
  return gap >= 0 && gap <= 300000 && a.toDateString() === b.toDateString()
}

type Span = {
  kind: 'everyone' | 'emoji' | 'text' | 'mention' | 'code' | 'pre' | 'link'
  text: string
  href?: string
  username?: string
  preview?: boolean
  style?: string
}

function webAddress(value: string) {
  if (!/^(?:https?:\/\/|www\.)/i.test(value) || /[\s\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return
  try {
    const url = new URL(/^www\./i.test(value) ? 'https://' + value : value)
    if (!url.username && !url.password && url.hostname) return url
  } catch { /* Leave malformed addresses as text. */ }
}

function trimEnd(value: string) {
  let link = value.replace(/[.,!?;:…»”’]+$/u, '')
  for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']]) {
    let extra = link.split(close).length - link.split(open).length
    while (extra-- > 0 && link.endsWith(close)) link = link.slice(0, -1)
  }
  return link
}

// Emit a small set of text spans. Message content never becomes HTML or a tag name.
export function formatChat(source: string, custom:Record<string,string> = {}, members?:ReadonlyMap<string,string>, broadcast=false): Span[] {
  const result: Span[] = []
  function parse(text: string, style = '', depth = 0) {
    const pattern = /```(?:[\w+-]*\n)?([\s\S]*?)```|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s<>]+?)\)|(?<![\p{L}\p{N}_@])(?:https?:\/\/|www\.)[^\s<>"'`]+|(?<![\p{L}\p{N}_@])@[a-z0-9._-]{3,}(?![a-z0-9._-])|:[a-z0-9_]{2,32}:|(\*\*|~~|__|\*|_)(?=\S)([^\n]+?)(?<!\s)\5/giu
    let pos = 0
    const plain = (value: string) => { if (value) result.push({ kind:'text', text:value, style }) }
    for (const match of text.matchAll(pattern)) {
      const [raw, block, code, label, address, marker, inner] = match
      plain(text.slice(pos, match.index))
      pos = match.index! + raw.length
      if (block !== undefined || code !== undefined) {
        result.push({kind:block !== undefined ? 'pre' : 'code', text:block ?? code})
      } else if (raw.startsWith(':')) {
        const name = raw.slice(1,-1)
        if(Object.hasOwn(custom,name)) result.push({kind:'emoji',text:raw})
        else plain(raw)
      } else if (marker) {
        const name = marker === '**' ? 'bold' : marker === '~~' ? 'strike' : marker === '__' ? 'underline' : 'italic'
        if (depth >= 3 || (marker.startsWith('_') && /[\p{L}\p{N}]/u.test(text[match.index! - 1] ?? ''))) plain(raw)
        else parse(inner, (style + ' ' + name).trim(), depth + 1)
      } else if (raw.startsWith('@')) {
        const login = raw.slice(1).toLowerCase()
        if (broadcast && /^everyone\.*$/.test(login) && !/^[\p{L}\p{N}@]/u.test(text.slice(pos))) {
          result.push({kind:'everyone',text:raw.slice(0,9),style})
          plain(raw.slice(9))
          continue
        }
        const username = members?.has(login) ? login : login.replace(/\.+$/, '')
        const length = members?.has(username) ? username.length + 1 : raw.length
        result.push({kind:'mention', text:raw.slice(0,length), style, username:members?.has(username) ? username : undefined})
        plain(raw.slice(length))
      } else {
        const value = address ?? trimEnd(raw)
        const url = webAddress(value)
        if (!url) { plain(raw); continue }
        result.push({kind:'link', href:url.href, text:label ? label+' ('+url.host+')' : value, style,
          preview:url.protocol === 'https:' && !url.port && /\.(?:gif|png|jpe?g|webp)$/i.test(url.pathname)})
        if (!address) plain(raw.slice(value.length))
      }
    }
    plain(text.slice(pos))
  }
  parse(source)
  return result
}

// Match entire Unicode emoji sequences, including flags, keycaps and ZWJ families.
const emojiSequence = new RegExp('^(?:\\p{RGI_Emoji}|\\s)+$', 'v')
export function emojiOnly(parts:Span[]){
  return parts.some(p=>p.text.trim()) && parts.every(p=>p.kind==='emoji' ||
    (p.kind==='text' && emojiSequence.test(p.text)))
}

export type GalleryKind = 'pictures' | 'gif' | 'links' | 'files'
export type GalleryItem = {key:string, kind:GalleryKind, author:string, date:string, day:string, search:string, file?:Message['file'], href?:string}

export function galleryDay(timestamp:string) {
  const d = new Date(timestamp)
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}

export function galleryFilter(query:string, day:string) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return (item:GalleryItem) => (!day || item.day === day) && terms.every(term => item.search.includes(term))
}

export function galleryEntries(message:Message): GalleryItem[] {
  if (message.deleted) return []
  const items:GalleryItem[] = []
  const author = message.author.nickname || message.author.username
  const spans = formatChat(message.text || '')
  const caption = spans.filter(span => !span.href).map(span => span.text).join(' ')
  const meta = { author, date:message.created_at, day:galleryDay(message.created_at) }
  const search = (value:string) => [author, '@'+message.author.username, caption, value].join(' ').toLowerCase()
  for (const file of message.file ? [message.file,...(message.extra_files ?? [])] : []) {
    const mime = file.type.split(';')[0].trim().toLowerCase()
    const kind = mime === 'image/gif' ? 'gif' : mime.startsWith('image/') ? 'pictures' : 'files'
    items.push({...meta, key:message.id+":"+file.id, kind, file, search:search(file.name)})
  }
  const links = new Map<string,string>()
  for (const {href,text} of spans) if (href) links.set(href, (links.get(href) || '')+' '+text)
  for (const [href,label] of links) items.push({...meta, key:message.id+':'+href, kind:'links', href, search:search(href+' '+label)})
  return items
}
