import {Extension,type JSONContent} from '@tiptap/core'
import {Plugin} from '@tiptap/pm/state'
import {alertAt,dueKey} from './dueReminder'
import {dailyEvents} from './calendar'
import {agendaDrag,dailyList,dateHint} from './today'
import {cancelTasks} from './projectTasks'
import {revision} from './transfers'
import {batchPlan} from './taskActions'
import {hasPendingChild,deepestFirst,taskBlock} from './taskTree'
import {$,$$,ask,esc,i,toast,menu,confirmAction} from './ui'
import {dayKey,identify,visit} from './model'
import type {Desk} from './main'
import {openTaskPicker} from './taskPicker'
import {plans,repeatText,info,label,trail,meta,type Task,type Plan} from './taskTree'
export {info,label,type Task,type Plan}
function advance(s:string,unit:string,anchor?:number,step=1){
  if(!s)return ''
  const d=new Date(s.slice(0,10)+'T12:00:00')
  if(unit==='month'||unit==='year'){
    const day=anchor||d.getDate();d.setDate(1);d.setMonth(d.getMonth()+step*(unit==='month'?1:12))
    d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()))
  }else{
    d.setDate(d.getDate()+step*(unit==='week'?7:1))
    if(unit==='work')while(!d.getDay()||d.getDay()===6)d.setDate(d.getDate()+1)
  }
  return dayKey(d)+s.slice(10)
}
function regularPlan(b:JSONContent){
  const {deferred,...plan}=info(b)
  if(deferred&&deferred.at===plan.alert){
    plan.alert=deferred.alert
    plan.quiet=deferred.quiet
  }
  return plan
}
function successor(b:JSONContent){
  const a=regularPlan(b),custom=a.repeat==='custom',unit=custom?a.unit:a.repeat
  if(!unit||unit==='none'||!plans[unit]||a.spawned)return
  const step=custom?Math.max(1,Math.min(999,Math.trunc(a.interval||1))):1
  const next=identify(structuredClone(b),true)
  const base=a.day||a.due||dayKey()
  const anchor=a.anchor||Number(base.slice(8,10))
  const weekday=custom&&unit==='week'?a.weekday:undefined
  const offset=weekday==null?0:(weekday-new Date(base+'T12:00:00').getDay()+7)%7
  const later=(value:string,day?:number)=>offset?advance(value,'day',undefined,offset+7*(step-1)):advance(value,unit,day,step)
  const plan={...a,day:later(a.day||(!a.due?base:''),anchor),due:later(a.due||'',a.day===a.due||!a.day?anchor:undefined),alert:later(a.alert||''),anchor}
  next.attrs={...next.attrs,checked:false,plan}
  visit(next,child=>{
    if(child.type!=='taskItem')return
    const todo={...meta(child)}
    delete todo.apple;delete todo.finishedAt;delete todo.cancelled
    child.attrs={...child.attrs,checked:false,todo}
    if(child===next||!child.attrs.plan)return
    const sub=regularPlan(child)
    delete sub.spawned
    for(const key of ['day','due','alert'] as const)if(sub[key])sub[key]=later(sub[key]!)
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
      const unchecked=new Set<string>(),checked=new Set<string>()
      old.doc.descendants(node=>{if(node.type.name==='taskItem'&&node.attrs.bid)(node.attrs.checked?checked:unchecked).add(node.attrs.bid)})
      const tr=state.tr,positions:number[]=[]
      state.doc.descendants((node,pos)=>{if(node.type.name==='taskItem')positions.push(pos)})
      let blocked=false
      // Apply children first. A repeating child can insert a new open sibling.
      for(const pos of positions.reverse()){
        const at=tr.mapping.map(pos),node=tr.doc.nodeAt(at)!
        const done=node.attrs.checked,todo={...node.attrs.todo}
        if(done&&node.childCount>1&&hasPendingChild(node.toJSON())){
          tr.setNodeAttribute(at,'checked',false)
          delete todo.cancelled;delete todo.finishedAt
          tr.setNodeAttribute(at,'todo',todo)
          blocked=true
          continue
        }
        if(!(done?unchecked:checked).has(node.attrs.bid))continue
        if(done)todo.finishedAt=Date.now()
        else {delete todo.cancelled;delete todo.finishedAt}
        tr.setNodeAttribute(at,'todo',todo)
        if(!done)continue
        const next=successor(tr.doc.nodeAt(at)!.toJSON())
        if(!next)continue
        tr.setNodeAttribute(at,'plan',{...node.attrs.plan,spawned:true})
        tr.insert(at+node.nodeSize,state.schema.nodeFromJSON(next))
      }
      if(blocked)toast('还有未完成的子任务，已保留上层任务')
      return tr.steps.length?tr:null
    }})]
  }
})
function toggle(t:Task){
  const b=t.block
  if(!b.attrs?.checked&&hasPendingChild(b)){
    toast('请先完成或取消所有子任务')
    return false
  }
  b.attrs={...b.attrs,checked:!b.attrs?.checked}
  const todo={...meta(b)}
  if(b.attrs.checked)todo.finishedAt=Date.now()
  else {delete todo.cancelled;delete todo.finishedAt}
  b.attrs.todo=todo
  const next=b.attrs.checked?successor(b):undefined
  if(next){
    b.attrs.plan={...info(b),spawned:true}
    const list=t.list.content!
    list.splice(list.indexOf(b)+1,0,next)
  }
  return true
}
export function planEditor(doc:string,b:JSONContent,update:(a:Plan)=>void){
  openTaskPicker(label(b),info(b),plans,update,false,dueKey(doc,b.attrs?.bid))
}
export function countTasks(all:Task[]){
  const count=all.reduce((v,t)=>v+Number(!t.block.attrs?.checked),0)
  $('.mainnav [data-id=tasks] small').textContent=count?String(count):''
}
export function scheduleButton(t:Task,index:number,today:string){
  const plan=info(t.block),a={...plan,alert:alertAt(plan,dueKey(t.n.id,t.block.attrs?.bid))}
  const short=(key:string)=>key===today?'今天':(key.slice(0,4)!==today.slice(0,4)?key.slice(0,4)+'年':'')+Number(key.slice(5,7))+'月'+Number(key.slice(8,10))+'日'
  const due=a.due&&!t.block.attrs?.checked&&a.due<today
  const parts=[
    a.day&&a.day!==a.due&&[i('CalendarDays',14),short(a.day)],
    a.due&&[i('Flag',13),short(a.due)+' 截止'],
    a.alert&&[i('Bell',13),(!plan.alert||a.alert.slice(0,10)===a.day?'':short(a.alert.slice(0,10))+' ')+a.alert.slice(11,16)],
    a.repeat&&a.repeat!=='none'&&[i('Repeat2',14),repeatText(a)]
  ].filter((v):v is string[]=>!!v)
  const full=[a.day&&'计划 '+a.day,a.due&&'截止 '+a.due,a.alert&&'提醒 '+a.alert.replace('T',' '),a.repeat&&a.repeat!=='none'&&repeatText(a)].filter(Boolean).join(' · ')
  return `<button data-plan="${index}" class="plan-link ${parts.length?'scheduled':''} ${due?'overdue':''}"
    title="${esc(full||'安排日期与提醒')}" aria-label="${esc(full||'安排日期与提醒')}">${parts.length?parts.map(([icon,text])=>`<span>${icon}${esc(text)}</span>`).join(''):i('CalendarDays',15)+'<span>安排</span>'}</button>`
}
export {toggle}

let dayTimer=0
export function dayTasks(d:Desk,date:string,delay=false){
  clearTimeout(dayTimer)
  if(delay){
    dayTimer=window.setTimeout(()=>{if(d.current()?.date===date)dayTasks(d,date)},180)
    return
  }
  const ed=d.ed
  if(!ed)return
  if(!$('.daytasks')){
    $('#body').insertAdjacentHTML('beforebegin','<section class="daytasks"><div class="day-list"></div><div class="meetings"></div></section>')
    void dailyEvents(d,date,$('.daytasks .meetings'))
  }
  const list=$('.day-list'),open=!!$('details[open]',list)
  const all=dailyList(d.db,d.tasks(),date)
  const done=all.filter(t=>t.block.attrs?.checked)
  const count=all.length-done.length,expanded=list.dataset.expanded==='true'
  const limit=expanded?count:Math.min(count,24)
  function row(t:Task,j:number){
    const name=[trail(t),label(t.block)].filter(Boolean).join(' › ')
    return `<div class="day-entry" data-at="${j}"><input type="checkbox" aria-label="${esc(name)}" ${t.block.attrs?.checked?'checked':''}>
      <button class="day-title cut" data-cmd="locate" data-id="${esc(t.n.id)}" data-bid="${esc(t.block.attrs?.bid)}">${esc(name)}</button>
      <button class="day-plan" title="调整日期与提醒">${[meta(t.block).cancelled&&'已取消',esc(dateHint(t,date))].filter(Boolean).join(' · ')} ${i('CalendarDays',13)}</button></div>`
  }
  const rows=all.slice(0,limit).map(row)
  const more=count>24?`<button class="more-agenda">${expanded?'收起':'显示其余 '+(count-limit)+' 项'}${i(expanded?'ChevronUp':'ChevronDown',14)}</button>`:''
  list.innerHTML=`<header>当天安排 · ${all.length-done.length}<button id="dayBulk" aria-label="批量处理当天任务" ${done.length===all.length?'disabled':''}>${i('Ellipsis',16)}批量</button><button id="dayAdd">${i('Plus',15)}添加任务</button></header>${rows.join('')}${more}
    ${done.length?`<details ${open?'open':''}><summary>已结束 · ${done.length}</summary>${done.map((t,j)=>row(t,count+j)).join('')}</details>`:''}`
  if(more)$('.more-agenda',list).onclick=()=>{list.dataset.expanded=String(!expanded);dayTasks(d,date)}
  $('#dayAdd',list).onclick=()=>ask('添加当天任务','',title=>{
    if(title.trim()&&!ed.isDestroyed)ed.commands.insertContentAt(ed.state.doc.content.size,identify({type:'taskList',content:[taskBlock(title,{day:date})]}))
  },'输入任务标题','添加')
  $('#dayBulk',list).onclick=()=>{
    const pending=all.filter(t=>!t.block.attrs?.checked)
    const run=(op:'plan'|'complete',offset?:number)=>{
      const rev=revision(d)
      pending.forEach(t=>rev.track(t.n))
      const commit=(skipped=0)=>{d.render();rev.commit(op==='plan'?'已调整当天安排':skipped?'已保留 '+skipped+' 项仍有未完成子任务的上层任务':'已完成当天任务')}
      if(op==='plan')return batchPlan(pending,commit,offset)
      confirmAction('完成当天全部 '+pending.length+' 项任务？','重复任务将按原规则生成下一次。','全部完成',()=>{const skipped=deepestFirst(pending).filter(t=>!toggle(t)).length;commit(skipped)})
    }
    const now=new Date()
    menu($('#dayBulk',list),[
      ['CalendarDays','全部 '+count+' 项改到明天',()=>run('plan',1)],
      ['CalendarDays','全部改到下周一',()=>run('plan',8-(now.getDay()||7))],
      ['CalendarCheck','指定日期与提醒…',()=>run('plan')],
      ['CheckCheck','全部完成',()=>run('complete')],
      ['X','取消这些任务…',()=>cancelTasks(d,pending,d.render)]
    ],true)
  }
  for(const el of $$('.day-entry',list)){
    const t=all[Number(el.dataset.at)]
    if(date===dayKey())agendaDrag(d,el,t,()=>dayTasks(d,date))
    function change(key:string,value:Plan|boolean){
      if(!ed||ed.isDestroyed)return
      if(t.n===d.current()){
        const tr=ed.state.tr
        ed.state.doc.descendants((node,pos)=>{
          if(node.type.name==='taskItem'&&node.attrs.bid===t.block.attrs?.bid)tr.setNodeAttribute(pos,key,value)
        })
        if(tr.steps.length)ed.view.dispatch(tr)
      }else{
        if(key==='checked'){if(!toggle(t))return dayTasks(d,date)}
        else t.block.attrs={...t.block.attrs,plan:value}
        d.persist(t.n);countTasks(d.tasks())
      }
      dayTasks(d,date)
    }
    $('input',el).onchange=()=>change('checked',!t.block.attrs?.checked)
    $('.day-plan',el).onclick=()=>planEditor(t.n.id,t.block,a=>change('plan',a))
  }
}
