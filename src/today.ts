import {dayKey,type Workspace} from './model'
import {completed,defaults,info,visibleRows,type Task} from './taskTree'
import type {Desk} from './main'

export function dailyList(db:Workspace,all:Task[],date:string,today=dayKey()){
  const exact=all.filter(t=>{const a=info(t.block);return a.day===date||a.due===date})
  if(date!==today)return exact.sort((a,b)=>Number(completed(a))-Number(completed(b)))
  const opt={...defaults,...db.taskViews?.todayTasks,group:'none' as const}
  return visibleRows(all,'todayTasks',opt,new Set(),today,db.todayOrder).map(r=>r.t).concat(exact.filter(completed))
}
export function reorderToday(d:Desk,from:Task,to:Task,after:boolean){
  const order=dailyList(d.db,d.tasks(),dayKey()).filter(t=>!completed(t)).map(t=>t.key)
  if(from.key===to.key||!order.includes(from.key)||!order.includes(to.key))return
  order.splice(order.indexOf(from.key),1)
  order.splice(order.indexOf(to.key)+Number(after),0,from.key)
  d.db.todayOrder=order
  ;(d.db.taskViews??={}).todayTasks={group:'none',sort:'manual'}
  d.persist()
}
export function agendaDrag(d:Desk,row:HTMLElement,t:Task,refresh:()=>void){
  if(completed(t))return
  row.draggable=true
  row.addEventListener('dragstart',e=>e.dataTransfer?.setData('application/x-folio-today',t.key))
  row.ondragover=e=>{
    if(!e.dataTransfer?.types.includes('application/x-folio-today'))return
    e.preventDefault()
    const r=row.getBoundingClientRect()
    row.dataset.place=e.clientY>r.top+r.height/2?'after':'before'
  }
  row.ondragleave=()=>delete row.dataset.place
  row.ondrop=e=>{
    const key=e.dataTransfer?.getData('application/x-folio-today')
    if(!key)return
    e.preventDefault()
    const from=d.tasks().find(v=>v.key===key)
    if(from)reorderToday(d,from,t,row.dataset.place==='after')
    delete row.dataset.place
    refresh()
  }
}
export function dateHint(t:Task,date:string){
  const {day,due}=info(t.block)
  return [day===date?'计划':day&&day<date?'原计划 '+day:'',due===date?'截止':due&&due<date?'已逾期 '+due:'',day&&due&&day>due?'计划晚于截止':''].filter(Boolean).join(' · ')
}
