import {Extension,type JSONContent} from '@tiptap/core'
import {Plugin} from '@tiptap/pm/state'
import {$,esc,i,native,toast,fail} from './ui'
import {dayKey,identify,visit} from './model'
import type {Desk} from './main'
import {openTaskPicker} from './taskPicker'
import {plans,info,label,trail,meta,type Task,type Plan} from './taskTree'
export {info,label,type Task,type Plan}
function advance(s:string,unit:string,anchor?:number){
  if(!s)return ''
  const d=new Date(s.slice(0,10)+'T12:00:00')
  if(unit==='month'||unit==='year'){
    const day=anchor||d.getDate();d.setDate(1);d.setMonth(d.getMonth()+(unit==='month'?1:12))
    d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
  }else{
    d.setDate(d.getDate()+(unit==='week'?7:1))
    if(unit==='work')while(!d.getDay()||d.getDay()===6)d.setDate(d.getDate()+1)
  }
  return dayKey(d)+s.slice(10)
}
function successor(b:JSONContent){
  const a=info(b),unit=a.repeat
  if(!unit||unit==='none'||!plans[unit]||a.spawned)return
  const next=identify(structuredClone(b),true)
  const anchor=a.anchor||Number((a.day||a.due||dayKey()).slice(8,10))
  const start=a.day||(!a.due?dayKey():'')
  const plan={day:advance(start,unit,anchor),due:advance(a.due||'',unit,a.day===a.due||!a.day?anchor:undefined),alert:advance(a.alert||'',unit),repeat:unit,anchor}
  next.attrs={...next.attrs,checked:false,plan}
  visit(next,child=>{
    if(child.type!=='taskItem')return
    const todo={...meta(child)}
    delete todo.apple
    child.attrs={...child.attrs,checked:false,todo}
    if(child===next||!child.attrs.plan)return
    const sub={...info(child)}
    delete sub.spawned
    for(const key of ['day','due','alert'] as const)if(sub[key])sub[key]=advance(sub[key]!,unit)
    child.attrs.plan=sub
  })
  return next
}
export const schedule=Extension.create({
  name:'plannedTasks',
  addGlobalAttributes(){return [{types:['taskItem'],attributes:{todo:{default:null,rendered:false,keepOnSplit:false},plan:{default:null,rendered:false,keepOnSplit:false}}}]},
  addProseMirrorPlugins(){
    return [new Plugin({appendTransaction(steps,old,state){
      if(!steps.some(s=>s.docChanged))return null
      const unchecked=new Set<string>()
      old.doc.descendants(node=>{if(node.type.name==='taskItem'&&!node.attrs.checked&&node.attrs.bid)unchecked.add(node.attrs.bid)})
      const tr=state.tr
      state.doc.descendants((node,pos)=>{
        if(node.type.name!=='taskItem'||!node.attrs.checked||!unchecked.has(node.attrs.bid))return
        const next=successor(node.toJSON())
        if(!next)return
        tr.setNodeAttribute(tr.mapping.map(pos),'plan',{...node.attrs.plan,spawned:true})
        tr.insert(tr.mapping.map(pos+node.nodeSize),state.schema.nodeFromJSON(next))
        return false
      })
      return tr.steps.length?tr:null
    }})]
  }
})
function toggle(t:Task){
  const b=t.block
  b.attrs={...b.attrs,checked:!b.attrs?.checked}
  const next=b.attrs.checked?successor(b):undefined
  if(next){
    b.attrs.plan={...info(b),spawned:true}
    const list=t.list.content!
    list.splice(list.indexOf(b)+1,0,next)
  }
}
export function planEditor(b:JSONContent,update:(a:Plan)=>void){
  openTaskPicker(label(b),info(b),plans,update)
}
let lastAlerts=''
export function scheduleAlerts(tasks:Task[]){
  const rows=tasks.filter(t=>!t.block.attrs?.checked&&info(t.block).alert).map(({n,block})=>({doc:n.id,block:block.attrs?.bid,when:new Date(info(block).alert!).getTime(),text:label(block)})).filter(a=>a.when>Date.now()).sort((a,b)=>a.when-b.when)
  const value=JSON.stringify(rows)
  if(value===lastAlerts)return
  lastAlerts=value
  native('alerts','',{rows}).then(n=>{if(n<rows.length)toast('系统已安排最近的 '+n+' 个提醒')}).catch(e=>{lastAlerts='';fail(e)})
}
export function countTasks(all:Task[]){
  const count=all.reduce((v,t)=>v+Number(!t.block.attrs?.checked),0)
  $('.mainnav [data-id=tasks] small').textContent=count?String(count):''
}
export function scheduleButton(t:Task,index:number,today:string){
  const a=info(t.block)
  const short=(key:string)=>key===today?'今天':(key.slice(0,4)!==today.slice(0,4)?key.slice(0,4)+'年':'')+Number(key.slice(5,7))+'月'+Number(key.slice(8,10))+'日'
  const due=a.due&&!t.block.attrs?.checked&&a.due<today
  const parts=[
    a.day&&a.day!==a.due&&[i('CalendarDays',14),short(a.day)],
    a.due&&[i('Flag',13),short(a.due)+' 截止'],
    a.alert&&[i('Bell',13),(a.alert.slice(0,10)===a.day?'':short(a.alert.slice(0,10))+' ')+a.alert.slice(11,16)],
    a.repeat&&a.repeat!=='none'&&[i('Repeat2',14),plans[a.repeat]]
  ].filter((v):v is string[]=>!!v)
  const full=[a.day&&'计划 '+a.day,a.due&&'截止 '+a.due,a.alert&&'提醒 '+a.alert.replace('T',' '),a.repeat&&a.repeat!=='none'&&plans[a.repeat]].filter(Boolean).join(' · ')
  return `<button data-plan="${index}" class="plan-link ${parts.length?'scheduled':''} ${due?'overdue':''}"
    title="${esc(full||'安排日期与提醒')}" aria-label="${esc(full||'安排日期与提醒')}">${parts.length?parts.map(([icon,text])=>`<span>${icon}${esc(text)}</span>`).join(''):i('CalendarDays',15)+'<span>安排</span>'}</button>`
}
export function onDate(t:Task,date:string){
  const plan=info(t.block)
  return plan.day===date||plan.due===date
}
export {toggle}
export function dayTasks(d:Desk,date:string){
  const today=d.tasks().filter(t=>!t.block.attrs?.checked&&onDate(t,date))
  if(today.length)$('#body').insertAdjacentHTML('beforebegin',`<div class="daytasks"><small>当天安排</small>${today.map(t=>`<button data-cmd="locate" data-id="${t.n.id}" data-bid="${esc(t.block.attrs?.bid)}">${i('Circle',14)}${esc([trail(t),label(t.block)].filter(Boolean).join(' › '))}</button>`).join('')}</div>`)
}
