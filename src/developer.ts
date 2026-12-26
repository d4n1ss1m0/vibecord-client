import type {Member} from './chat'

export type Notice = {body:string,version:number}
export type Account = Member & {
  created_at:string, suspended:boolean, limited_until?:string,
  sessions:{id:string,created_at:string,expires_at:string,current:boolean}[]
}
export type Dashboard = {
  users:Account[],servers:{id:string,name:string,owner:string,members:number,channels:number}[],
  activity:{online:number,voice:number,streams:number},invites:number,messages:number,
  attachments:number,quota:number,free:number|null,database:number,announcement:Notice
}
export type Command =
  | {action:'announce',body:string,version:number}
  | {action:'unlock'|'revoke',user:string,session?:string}
  | {action:'suspend'|'resume'|'password',user:string,confirm:string,password?:string}

export function developerError(e:unknown){
  const msg=String(e)
  if (msg.includes('confirmation_failed')) return 'Неверный пароль администратора.'
  if (msg.includes('HTTP 403')) return 'Недостаточно прав для этого действия.'
  if (msg.includes('HTTP 409')) return 'Объявление уже изменено. Обновите данные и проверьте текст.'
  if (msg.includes('HTTP 429')) return 'Слишком много попыток. Повторите позже.'
  if (msg.includes('HTTP 400')) return 'Проверьте введённые данные. Новый пароль должен отличаться от вашего.'
  if (/HTTP 40[45]/.test(msg)) return 'Объект недоступен. Для панели нужен сервер VibeCord 0.15.0 или новее.'
  return 'Не удалось получить подтверждение от сервера. Обновите данные.'
}
