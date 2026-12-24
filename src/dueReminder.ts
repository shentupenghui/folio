import {dayKey} from './model'
import type {Plan} from './taskTree'
import {native,toast} from './ui'

let time='09:00'
export const dueTime=()=>time
// Registration is device-specific. Never write a Mac's fallback time to
// a synced task, or reschedule an already registered deadline on restart.
let registered=new Map<string,number>()
const upcoming=new Map<string,number>()
export const dueKey=(doc:string,block:string)=>JSON.stringify([doc,block])
export function readRegistrations(entries:Record<string,number>){
  registered=new Map(Object.entries(entries))
  upcoming.clear()
}
export function loadDueTime(prefs:{dueTime:string,dueLog?:Record<string,number>}){
  time=/^([01]\d|2[0-3]):[0-5]\d$/.test(prefs.dueTime)?prefs.dueTime:''
  if(prefs.dueLog)readRegistrations(prefs.dueLog)
}
export function alertAt(plan:Plan,key?:string,now=new Date()){
  if(plan.alert)return plan.alert
  if(!plan.due||!time||plan.quiet)return ''
  const at=plan.due+'T'+time
  if(!key||plan.due!==dayKey(now))return at
  const previous=registered.get(key)
  const sameDay=previous&&dayKey(new Date(previous))===plan.due
  const regular=Date.parse(at)
  // Never send a second automatic reminder for the same deadline, even
  // when changing the default after the first one went out.
  if(sameDay&&previous<=+now)return local(previous)
  if(regular>+now)return at
  const pending=upcoming.get(key)
  if(pending&&pending>+now)return local(pending)
  // Keep the original catch-up instant on flush, focus and relaunch.
  if(sameDay&&previous>+now&&previous<=+now+60000)return local(previous)
  const end=new Date(now)
  end.setHours(23,59,59,0)
  const soon=Math.min(+now+60000,+end)
  upcoming.set(key,soon)
  return local(soon)
}
function local(ms:number){
  const date=new Date(ms)
  return dayKey(date)+'T'+date.toTimeString().slice(0,8)
}
export function needsDuePermission(plan:Plan,old:Plan){
  const at=alertAt(plan)
  return !!at&&!plan.alert&&at!==alertAt(old)&&(plan.due||'')>=dayKey()
}
export function requestDueAlerts(){
  // A permission denial must not discard a deadline or a batch of changes.
  native('askAlerts').then(allowed=>{
    if(!allowed)toast('已保留截止日期，请在提醒中心开启系统通知',true)
    window.dispatchEvent(new Event('folio-alert-permission'))
  }).catch(()=>toast('截止日期已保存，系统通知暂不可用',true))
}
