import type { Attachment } from './chat'

const formats = new Map(Object.entries({
  mp3:'audio/mpeg', wav:'audio/wav', flac:'audio/flac', aac:'audio/aac', m4a:'audio/mp4',
  oga:'audio/ogg', ogg:'audio/ogg', opus:'audio/ogg', weba:'audio/webm',
  mp4:'video/mp4', m4v:'video/mp4', webm:'video/webm', mov:'video/quicktime',
  mkv:'video/x-matroska', ogv:'video/ogg'
}))
const supported = new Set(formats.values())
export function playbackType(file:Attachment) {
  const type = file.type.split(';')[0].toLowerCase()
  if (type.startsWith('image/')) return ''
  const extension = file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  return formats.get(extension ?? '') ?? (supported.has(type) ? type : '')
}
