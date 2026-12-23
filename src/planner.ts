import {Extension,type JSONContent} from '@tiptap/core'
import {Plugin} from '@tiptap/pm/state'
import {$,$$,esc,i,native,toast,fail} from './ui'
import {dayKey,doc,fresh,identify,nameOf,p,visit,textOf,type Note} from './model'
import type {Desk} from './main'
import {openTaskPicker} from './taskPicker'
export type Plan={day?:string,due?:string,alert?:string,repeat?:string,spawned?:boolean,anchor?:number}
type Task={n:Note,block:JSONContent}
const plans:Record<string,string>={none:'不重复',day:'每天',week:'每周',month:'每月',year:'每年',work:'工作日'}
const info=(b:JSONContent):Plan=>b.attrs?.plan||{}
const label=(b:JSONContent)=>textOf(b.content?.[0]||b)||'无标题任务'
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
  visit(next,child=>{if(child.type==='taskItem')child.attrs!.checked=false})
  return next
}
export const schedule=Extension.create({
  name:'plannedTasks',
  addGlobalAttributes(){return [{types:['taskItem'],attributes:{plan:{default:null,rendered:false,keepOnSplit:false}}}]},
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
    const parents:JSONContent[]=[]
    visit(t.n.body,node=>{if(node.content?.includes(b))parents.push(node)})
    for(const parent of parents)parent.content!.splice(parent.content!.indexOf(b)+1,0,next)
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
let tab='pending'
const tabs:Record<string,string>={pending:'待完成',todayTasks:'今天',laterTasks:'即将到来',lateTasks:'已逾期',completed:'已完成'}
const planned=(t:Task)=>info(t.block).day||info(t.block).due||''
const pageSize=40
const groupKey=(t:Task)=>t.n.inbox?'@inbox':t.n.id
const filters=new WeakMap<HTMLElement,(key:string)=>void>()
let pageObserver:IntersectionObserver|undefined
export function leaveTaskView(){
  pageObserver?.disconnect()
  pageObserver=undefined
}
export function countTasks(all:Task[]){
  const count=all.reduce((v,t)=>v+Number(!t.block.attrs?.checked),0)
  $('.mainnav [data-id=tasks] small').textContent=count?String(count):''
}
function scheduleButton(t:Task,index:number,today:string){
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
function taskLine(t:Task,index:number,today:string){
  const title=esc(label(t.block)),checked=!!t.block.attrs?.checked
  return `<div class="planrow ${checked?'done':''}">
    <input type="checkbox" data-task="${index}" aria-label="${title}" ${checked?'checked':''}>
    <button class="task-source" data-cmd="locate" data-id="${t.n.id}" data-bid="${esc(t.block.attrs?.bid)}">${title}</button>
    ${scheduleButton(t,index,today)}
  </div>`
}

export function taskView(d:Desk,mode=''){
  const mounted=$('.section.tasks')
  if(mode&&mounted&&filters.has(mounted))return filters.get(mounted)!(mode)
  if(mode)tab=mode
  leaveTaskView()
  d.section('任务',`<button class="glass primary-action" id="addTask">${i('Plus',17,2.1)}新建任务</button>`,`
    <div class="task-nav"><div class="tasktabs glass" style="--chosen:${Object.keys(tabs).indexOf(tab)}" role="group" aria-label="筛选任务">
      <span class="task-lens"></span>
      ${Object.entries(tabs).map(([k,title])=>`<button data-cmd="${k}" aria-pressed="false">${title}<small></small></button>`).join('')}
    </div></div>
    <form class="task-entry sheet" hidden>
      ${i('Circle',18)}<input aria-label="新建任务" autocomplete="off" placeholder="输入任务，回车保存到收件箱" maxlength="500" required>
      <button type="button" class="entry-cancel">取消</button><button class="entry-save" type="submit">添加</button>
    </form>
    <div class="task-list"></div>
    <button class="more-tasks" hidden>显示更多任务${i('ChevronDown',14)}</button>`)
  const root=$('#scroll .section')
  root.classList.add('planning','tasks')
  const list=$('.task-list',root),buttons=$$('.tasktabs button',root),more=$('.more-tasks',root)
  const form=$<HTMLFormElement>('.task-entry',root),input=$<HTMLInputElement>('input',form)
  const folded=new Set<string>()
  let all:Task[]=[],rows:Task[]=[],cursor=0,today=dayKey()
  function collect(regroup:boolean){
    today=dayKey()
    const totals:Record<string,number>={pending:0,todayTasks:0,laterTasks:0,lateTasks:0,completed:0}
    const groups=new Map<string,Task[]>()
    for(const t of all){
      const date=planned(t),due=info(t.block).due
      const checked=!!t.block.attrs?.checked
      const relevant=checked?['completed']:['pending',date?(date<=today?'todayTasks':'laterTasks'):'',due&&due<today?'lateTasks':'']
      for(const key of relevant)if(key)totals[key]++
      if(!regroup||!relevant.includes(tab))continue
      const id=groupKey(t)
      let group=groups.get(id)
      if(!group)groups.set(id,group=[])
      group.push(t)
    }
    buttons.forEach((b,j)=>{
      const key=b.dataset.cmd!,selected=key===tab
      b.setAttribute('aria-pressed',String(selected))
      if(selected)b.parentElement!.style.setProperty('--chosen',String(j))
      $('small',b).textContent=totals[key]?String(totals[key]):''
    })
    $('.mainnav [data-id=tasks] small').textContent=totals.pending?String(totals.pending):''
    return groups
  }
  // Keep long lists bounded at first paint, including a single very long document.
  const observer=new IntersectionObserver(entries=>{
    if(!root.isConnected||more.hidden){observer.disconnect();return}
    if(entries.some(e=>e.isIntersecting))appendRows()
  },{root:$('#scroll'),rootMargin:'400px'})
  pageObserver=observer
  function appendRows(limit=pageSize){
    observer.disconnect()
    const end=Math.min(rows.length,cursor+limit)
    while(cursor<end){
      const first=cursor,n=rows[first].n,id=groupKey(rows[first])
      let html=''
      while(cursor<end&&groupKey(rows[cursor])===id){
        html+=taskLine(rows[cursor],cursor,today)
        cursor++
      }
      if(first&&list.lastElementChild?.getAttribute('data-group')===id){
        $('.group-body',list.lastElementChild).insertAdjacentHTML('beforeend',html)
        continue
      }
      const collapsed=folded.has(id)
      const icon=n.inbox?'Inbox':n.date?'CalendarDays':'FileText'
      const title=n.inbox?'收件箱':nameOf(n)
      list.insertAdjacentHTML('beforeend',`<section class="taskgroup sheet" data-group="${id}">
        <div class="group-head">
          <button class="group-title" data-cmd="${n.inbox?'inbox':'go'}" data-id="${n.id}" title="打开${esc(title)}"><span class="source-icon">${i(icon,16)}</span><b class="cut">${esc(title)}</b>${i('ChevronRight',13)}</button>
          <button class="ib fold" aria-expanded="${!collapsed}" aria-label="展开或折叠任务组">${i('ChevronDown',16)}</button>
        </div>
        <div class="group-body" ${collapsed?'hidden':''}>${html}</div>
      </section>`)
    }
    more.hidden=cursor>=rows.length
    if(!more.hidden)observer.observe(more)
  }
  function empty(){
    const title:Record<string,string>={pending:'待办已清空',todayTasks:'今天没有待办',laterTasks:'还没有未来的计划',lateTasks:'没有逾期任务',completed:'还没有已完成的任务'}
    list.innerHTML=`<div class="plan-empty">${i('CircleCheckBig',34,1.45)}<b>${title[tab]}</b></div>`
  }
  function refreshTasks(){
    all=d.tasks()
    all.sort((a,b)=>{
      const x=planned(a)||'9999',y=planned(b)||'9999'
      return x===y?0:x<y?-1:1
    })
  }
  function render(keep=false,created?:Note){
    if(!all.length||keep||created)refreshTasks()
    const groups=collect(true)
    const inbox=groups.get('@inbox')
    if(created&&inbox){
      const index=inbox.findIndex(t=>t.n===created)
      if(index>0)inbox.unshift(...inbox.splice(index,1))
      groups.delete('@inbox')
      folded.delete('@inbox')
    }
    rows=(created&&inbox?[inbox,...groups.values()]:[...groups.values()]).flat()
    const limit=keep?Math.max(pageSize,cursor):pageSize
    cursor=0
    list.replaceChildren()
    appendRows(limit)
    if(!rows.length)empty()
  }
  filters.set(root,key=>{
    if(tab===key)return
    tab=key
    $('#scroll').scrollTop=0
    render()
  })
  more.onclick=()=>appendRows()
  list.onclick=e=>{
    const button=(e.target as Element).closest('button')
    if(button?.classList.contains('fold')){
      const group=button.closest<HTMLElement>('.taskgroup')!,id=group.dataset.group!
      const body=$('.group-body',group)
      body.hidden=!body.hidden
      if(body.hidden)folded.add(id);else folded.delete(id)
      button.setAttribute('aria-expanded',String(!body.hidden))
    }else if(button?.dataset.plan!==undefined){
      const t=rows[Number(button.dataset.plan)]
      planEditor(t.block,plan=>{
        t.block.attrs={...t.block.attrs,plan}
        d.persist(t.n)
        render(true)
      })
    }
  }
  list.onchange=e=>{
    const box=e.target as HTMLInputElement
    if(box.dataset.task===undefined)return
    const t=rows[Number(box.dataset.task)],repeat=info(t.block).repeat
    const keyboard=box.matches(':focus-visible')
    toggle(t)
    d.persist(t.n)
    if((repeat&&repeat!=='none')||dayKey()!==today){render(true);return}
    collect(false)
    const group=box.closest<HTMLElement>('.taskgroup')!
    const line=box.closest<HTMLElement>('.planrow')!
    const sibling=line.nextElementSibling||line.previousElementSibling
    line.remove()
    if(!$('.planrow',group))group.remove()
    if(!list.childElementCount){
      if(!more.hidden)appendRows()
      else empty()
    }
    if(keyboard){
      const next=sibling?.querySelector<HTMLElement>('input')||$('[data-task]',root)||$('.tasktabs [aria-pressed=true]',root)
      next.focus({preventScroll:true})
    }
  }
  function close(){form.hidden=true;input.value='';$('#addTask',root).focus()}
  $('#addTask',root).onclick=()=>{form.hidden=false;input.focus()}
  $('.entry-cancel',form).onclick=close
  form.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();close()}
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const title=input.value.trim()
    if(!title)return input.focus()
    const note=fresh(title.slice(0,42),'',identify(doc({type:'taskList',content:[{type:'taskItem',attrs:{checked:false},content:[p(title)]}]})))
    note.inbox=true
    d.db.notes.unshift(note)
    d.persist(note)
    d.sidebar()
    tab='pending'
    close()
    render(false,note)
    $('#scroll').scrollTop=0
  }
  render()
}
export function onDate(t:Task,date:string){
  const plan=info(t.block)
  return plan.day===date||plan.due===date
}
export {toggle,info,label,type Task}
export function dayTasks(d:Desk,date:string){
  const today=d.tasks().filter(t=>!t.block.attrs?.checked&&onDate(t,date))
  if(today.length)$('#body').insertAdjacentHTML('beforebegin',`<div class="daytasks"><small>当天安排</small>${today.map(t=>`<button data-cmd="locate" data-id="${t.n.id}" data-bid="${esc(t.block.attrs?.bid)}">${i('Circle',14)}${esc(label(t.block))}</button>`).join('')}</div>`)
}
