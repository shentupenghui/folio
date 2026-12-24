// One active range (the visible month or the open journal). No event body
// is written to the library. EventKit supplies the current on-device snapshot.
import {native} from './ui'
type Mode={connected:boolean,minutes:number}
let mode:Mode={connected:false,minutes:5}
let timer=0,watcher:{owner:HTMLElement,load:()=>Promise<void>}|undefined
export function calendarMode(){return mode}
export function initializeCalendar(value:Mode){
  mode={connected:value.connected,minutes:value.minutes}
}
export function setCalendar(delta:Partial<Mode>){
  mode={...mode,...delta}
  schedule()
  return native('calendarPrefs','',delta)
}
export function leaveCalendar(){
  clearTimeout(timer)
  watcher=undefined
}
export function watchCalendar(owner:HTMLElement,load:()=>Promise<void>){
  leaveCalendar()
  watcher={owner,load}
  schedule()
}
function schedule(ms=mode.minutes*60000){
  clearTimeout(timer)
  if(!watcher||!mode.connected||!mode.minutes||document.hidden)return
  const current=watcher
  timer=window.setTimeout(async()=>{
    if(current!==watcher||!current.owner.isConnected||document.hidden)return
    try{await current.load()}
    finally{if(current===watcher&&timer===id)schedule()}
  },ms)
  const id=timer
}
export function calendarChanged(){schedule(450)}
document.addEventListener('visibilitychange',calendarChanged)
Object.assign(window,{folioCalendarChanged:calendarChanged})
