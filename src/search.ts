import type {Channel} from './chat'
import type {GalleryKind} from './chatFormat'

export type SearchRequest = {
  channel?:string, server?:string, query:string, author?:string, from?:string, until?:string,
  kind?:GalleryKind | '', before?:string, gallery?:boolean
}

// Build each midnight in local time independently, including DST changes.
function midnight(value:string, after=false) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value)
  const day = match ? [match[3], match[2], match[1]].join('-') : value
  const d = new Date(day+'T00:00:00')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(d.getTime()) || d.getDate()!==Number(day.slice(-2))) {
    throw Error('Укажите дату в формате ДД.ММ.ГГГГ')
  }
  if (after) d.setDate(d.getDate()+1)
  return d.toISOString()
}
export function localDates(from:string, through:string) {
  const dates = {from:from ? midnight(from) : undefined, until:through ? midnight(through,true) : undefined}
  if (dates.from && dates.until && dates.from >= dates.until) throw Error('Дата начала позже даты окончания')
  return dates
}
const kinds:Record<string,GalleryKind> = {
  картинка:'pictures', картинки:'pictures', фото:'pictures', gif:'gif', гиф:'gif', гифка:'gif',
  ссылка:'links', ссылки:'links', файл:'files', файлы:'files'
}
export function searchRequest(input:string, current:Channel, channels:Channel[], filters:{
  channel:string,author:string,from:string,through:string,kind:GalleryKind|''
}):SearchRequest {
  let {channel,author,from,through,kind} = filters
  const query = input.replace(/(?:^|\s)(от|в|с|до|есть):(?:"([^"]+)"|(\S+))/giu, (_, name:string, quoted:string, raw:string) => {
    const value = (quoted || raw).trim()
    switch (name.toLowerCase()) {
      case 'от': author=value; break
      case 'с': from=value; break
      case 'до': through=value; break
      case 'в': {
        const target = channels.find(c=>c.name.toLowerCase()===value.replace(/^#/,'').toLowerCase())
        if (!target || current.kind==='dm') throw Error('Канал не найден на этом сервере')
        channel=target.id
        break
      }
      case 'есть': {
        const key=value.toLowerCase()
        if (!Object.hasOwn(kinds,key)) throw Error('Укажите тип — картинка, GIF, ссылка или файл')
        kind=kinds[key]
      }
    }
    return ' '
  }).trim()
  author=author.trim()
  if (!query && !author && !kind && !from && !through) throw Error('Введите текст или выберите фильтр')
  if (query.split(/\s+/).length>20) throw Error('Укажите не больше 20 слов')
  const scope = current.kind==='dm' ? {channel:current.id} : channel ? {channel} : {server:current.server_id || 'home'}
  return {...scope,query,author,kind,...localDates(from,through)}
}
