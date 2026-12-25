export const statusLabels = {
  online:'В сети', idle:'Отошёл', dnd:'Не беспокоить', invisible:'Невидимый', offline:'Не в сети'
}
export type Mode = Exclude<keyof typeof statusLabels,'offline'>
export const modes:Mode[] = ['online','idle','dnd','invisible']
export function statusOf(person?:{online:boolean,status?:keyof typeof statusLabels}) {
  return person?.online ? person.status ?? 'online' : 'offline'
}
