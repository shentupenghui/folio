import type {JSONContent as Block} from '@tiptap/core'
import {dayKey,doc,fresh,identify,nameOf,p,textOf,type Note} from './model'

export type Plan={day?:string,due?:string,alert?:string,quiet?:boolean,deferred?:{at:string,alert?:string,quiet?:boolean},repeat?:string,spawned?:boolean,anchor?:number,interval?:number,unit?:string,weekday?:number}
export type TaskMeta={tags?:string[],pin?:boolean,apple?:string,cancelled?:boolean,finishedAt?:number}
export type Task={
  n:Note,block:Block,list:Block,container:Block,parent?:Task,children:Task[],key:string
}
export const plans:Record<string,string>={none:'不重复',day:'每天',week:'每周',month:'每月',year:'每年',work:'工作日',custom:'自定义'}
export function repeatText(a:Plan){
  if(a.repeat!=='custom')return plans[a.repeat||'none']
  const unit=({day:'天',week:'周',month:'个月',year:'年'} as Record<string,string>)[a.unit||'day']
  return '每 '+(a.interval||1)+' '+unit+(a.unit==='week'&&a.weekday!=null?' · 周'+'日一二三四五六'[a.weekday]:'')
}
export function info(b:Block):Plan{
  const plan:Plan=b.attrs?.plan||{}
  // Existing Apple imports still belong to Reminders unless opted in here.
  return b.attrs?.todo?.apple&&plan.quiet===undefined&&!plan.alert?{...plan,quiet:true}:plan
}
export const meta=(b:Block):TaskMeta=>b.attrs?.todo||{}
export const label=(b:Block)=>textOf(b.content?.[0]||b)||'无标题任务'
// Single-purpose task documents created by 1.10 also belong here. Do not
// change their stored inbox flag or silently move mixed notes.
export function isTaskInbox(n:Note){
  return !!n.taskInbox||!!(n.inbox&&n.body.content?.[0]?.type==='taskList'&&n.body.content.every(b=>['taskList','attachment','image'].includes(b.type||'')))
}
export const completed=(t:Task)=>!!t.block.attrs?.checked
// An open descendant keeps every containing task open, including through
// folds, callouts and other non-task wrappers.
export function hasPendingChild(block:Block):boolean{
  return !!block.content?.some(b=>(b.type==='taskItem'&&!b.attrs?.checked)||hasPendingChild(b))
}
export function restoreParents(root:Block){
  let restored=0
  function walk(b:Block):boolean{
    let open=false
    for(const child of b.content||[])if(walk(child))open=true
    if(b.type!=='taskItem')return open
    if(open&&b.attrs?.checked){
      b.attrs.checked=false
      const todo={...meta(b)}
      delete todo.finishedAt;delete todo.cancelled
      b.attrs.todo=todo
      restored++
    }
    return !b.attrs?.checked
  }
  walk(root)
  return restored
}
export function deepestFirst(items:Task[]){
  const depth=(t:Task)=>{let level=0;for(let a=t.parent;a;a=a.parent)level++;return level}
  return items.slice().sort((a,b)=>depth(b)-depth(a))
}
export const planned=(t:Task)=>info(t.block).day||info(t.block).due||''
export function setMeta(b:Block,delta:TaskMeta){
  b.attrs={...b.attrs,todo:{...meta(b),...delta}}
}
export function taskTags(t:Task){
  const tags=meta(t.block).tags
  const inline=Array.from(label(t.block).matchAll(/(?:^|\s)[#＃]([\p{L}\p{N}_/-]+)/gu),m=>m[1])
  return [...new Set([...(Array.isArray(tags)?tags.filter(s=>typeof s==='string'):[]),...inline,...t.n.tags||[]])]
}
export function trail(t:Task){
  const path:string[]=[]
  for(let a=t.parent;a;a=a.parent)path.unshift(label(a.block))
  return path.join(' › ')
}
export function taskIndex(notes:Note[]){
  const out:Task[]=[]
  for(const n of notes){
    function scan(b:Block,container:Block,parent?:Task){
      for(const child of b.content||[]){
        if(child.type==='taskItem'&&b.type==='taskList'){
          const t:Task={n,block:child,list:b,container,parent,children:[],key:n.id+':'+child.attrs?.bid}
          out.push(t)
          parent?.children.push(t)
          scan(child,b,t)
        }else if(child.content)scan(child,b,parent)
      }
    }
    scan(n.body,n.body)
  }
  return out
}
export const taskBlock=(title:string,plan?:Plan):Block=>identify({type:'taskItem',attrs:{checked:false,plan:plan||null},content:[p(title)]})
export function inboxNote(title:string,block=taskBlock(title)){
  const note=fresh(title.slice(0,42),'',identify(doc({type:'taskList',content:[block]})))
  note.taskInbox=true
  return note
}
function nestedList(block:Block){
  const content=block.content!
  let list=content.findLast(b=>b.type==='taskList')
  if(!list){list=identify({type:'taskList',content:[]});content.push(list)}
  return list
}
export function addChild(block:Block,title:string){
  const child=taskBlock(title)
  nestedList(block).content!.push(child)
  return child
}
export function progress(t:Task){
  return t.children.length?t.children.filter(completed).length+'/'+t.children.length:''
}
export function renameTask(t:Task,paragraph:Block){
  const previous=label(t.block)
  t.block.content![0]=paragraph
  if(isTaskInbox(t.n)&&!t.parent&&t.n.title===previous.slice(0,42))t.n.title=label(t.block).slice(0,42)
}
export type Placement='before'|'after'|'inside'
export function canMove(t:Task,target:Task){
  for(let a:Task|undefined=target;a;a=a.parent)if(a.block===t.block)return false
  return t.list.content?.includes(t.block)&&target.list.content?.includes(target.block)
}
// Move the actual task subtree. Keep the first paragraph in every task and
// repair the old parent when removing the final item from a nested list.
export function moveTask(t:Task,target:Task,where:Placement){
  if(!canMove(t,target))return false
  const from=t.list.content!
  const to=where==='inside'?nestedList(target.block):target.list
  if(to===t.list&&where==='inside'&&from.at(-1)===t.block)return false
  from.splice(from.indexOf(t.block),1)
  const items=to.content!
  const at=where==='inside'?items.length:items.indexOf(target.block)+Number(where==='after')
  items.splice(at,0,t.block)
  if(!from.length){
    const body=t.container.content!
    body.splice(body.indexOf(t.list),1)
    if(!body.length)body.push(identify(p()))
  }
  if(t.n!==target.n)identify(target.n.body)
  restoreParents(target.n.body)
  return true
}

export const tabs={pending:'待完成',taskInbox:'收件箱',todayTasks:'今天',laterTasks:'即将到来',lateTasks:'已逾期',completed:'已完成'}
export type Tab=keyof typeof tabs
export const grouping={doc:'文档',date:'计划日期',deadline:'截止日期',tag:'标签',none:'不分组'}
export const sorting={manual:'手动顺序',finished:'完成时间',day:'计划日期',due:'截止日期',title:'标题',updated:'最近修改'}
export type Options={group:keyof typeof grouping,sort:keyof typeof sorting,tag:string,query:string,pinned:boolean,showDone:boolean}
export const defaults:Options={group:'doc',sort:'manual',tag:'',query:'',pinned:false,showDone:false}
export function todayPending(t:Task,today:string){
  const {day,due}=info(t.block)
  return !completed(t)&&!!((day&&day<=today)||(due&&due<=today))
}
export function matches(t:Task,tab:Tab,today:string,group:Options['group']='date'){
  if(completed(t))return tab==='completed'
  const date=planned(t)
  switch(tab){
    case 'pending':return true
    case 'taskInbox':return isTaskInbox(t.n)
    case 'todayTasks':return todayPending(t,today)
    case 'laterTasks':return group==='deadline'?(info(t.block).due||'')>today:group==='doc'?date>today||(info(t.block).due||'')>today:date>today
    case 'lateTasks':return (info(t.block).due||'9999')<today
    default:return false
  }
}
export function counts(tasks:Task[],today:string,group?:Options['group']){
  const result={pending:0,taskInbox:0,todayTasks:0,laterTasks:0,lateTasks:0,completed:0}
  for(const t of tasks){
    if(completed(t)){result.completed++;continue}
    result.pending++
    if(isTaskInbox(t.n))result.taskInbox++
    if(todayPending(t,today))result.todayTasks++
    if(matches(t,'laterTasks',today,group))result.laterTasks++
    if((info(t.block).due||'9999')<today)result.lateTasks++
  }
  return result
}
export type Row={t:Task,depth:number,expandable:boolean,group:string,heading:string}
// Top-level inbox tasks can live in different notes. Reordering these rows
// must not move blocks between documents or leave empty notes behind.
export function inboxOrder(tasks:Task[],previous:string[]=[]) {
  const rank=new Map(previous.map((key,j)=>[key,j]))
  return tasks.filter(t=>!t.parent&&isTaskInbox(t.n)).map(t=>t.key)
    .sort((a,b)=>(rank.get(a)??-1)-(rank.get(b)??-1))
}
export function visibleRows(tasks:Task[],tab:Tab,opt:Options,collapsed:Set<string>,today:string,order?:string[]){
  const query=opt.query.trim().toLocaleLowerCase()
  const groups=new Map<string,{title:string,items:Task[]}>()
  const owners=new Map<Task,string>()
  const children=new Map<Task,Task[]>()
  const raised=new Set<Task>()
  for(const t of tasks){
    if(!matches(t,tab,today,opt.group)&&!(opt.showDone&&completed(t)&&(tab==='pending'||(tab==='taskInbox'&&isTaskInbox(t.n)))))continue
    if(opt.pinned&&!meta(t.block).pin)continue
    const tags=opt.tag||opt.group==='tag'||query?taskTags(t):[]
    if(opt.tag&&!tags.includes(opt.tag))continue
    if(query&&![label(t.block),t.n.title,...tags,...(t.block.content||[]).slice(1).filter(b=>b.type!=='taskList').map(textOf)].join(' ').toLocaleLowerCase().includes(query))continue
    let key=isTaskInbox(t.n)?'@inbox':t.n.id,title=isTaskInbox(t.n)?'任务收件箱':nameOf(t.n)
    if(opt.group==='none'){key='*';title='全部任务'}
    if(opt.group==='date'){const at=meta(t.block).finishedAt,day=tab==='completed'?(at?dayKey(new Date(at)):'时间未知'):planned(t);key='date:'+day;title=day===today?'今天':day||'未安排'}
    if(opt.group==='deadline'){const due=info(t.block).due;key='due:'+(due||'');title=due||'无截止日'}
    if(opt.group==='tag'){const tag=opt.tag||tags[0];key='tag:'+(tag||'');title=tag?'#'+tag:'无标签'}
    owners.set(t,key)
    if(tab!=='completed'&&t.parent&&owners.get(t.parent)===key){
      let list=children.get(t.parent)
      if(!list)children.set(t.parent,list=[])
      list.push(t)
    }else{
      let g=groups.get(key)
      if(!g)groups.set(key,g={title,items:[]})
      g.items.push(t)
    }
    if(meta(t.block).pin){
      for(let a:Task|undefined=t;a&&!raised.has(a)&&owners.get(a)===key;a=a.parent)raised.add(a)
    }
  }
  const rank=(t:Task)=>opt.sort==='due'?info(t.block).due||'9999':opt.sort==='day'?planned(t)||'9999':''
  const daily=tab==='todayTasks'&&opt.sort==='manual'&&order?.length?new Map(order.map((key,j)=>[key,j])):undefined
  const sort=(a:Task,b:Task)=>{
    if(daily)return (daily.get(a.key)??Infinity)-(daily.get(b.key)??Infinity)||0
    const pin=Number(raised.has(b))-Number(raised.has(a))
    if(pin)return pin
    if(opt.sort==='finished')return (meta(b.block).finishedAt||0)-(meta(a.block).finishedAt||0)
    if(opt.sort==='updated')return b.n.modified-a.n.modified
    if(opt.sort==='title')return label(a.block).localeCompare(label(b.block),'zh-CN')
    const x=rank(a),y=rank(b)
    return x===y?0:x<y?-1:1
  }
  const ordered=[...groups.entries()]
  if(tab!=='todayTasks'&&order?.length&&opt.sort==='manual'&&groups.has('@inbox')){
    const rank=new Map(order.map((key,j)=>[key,j]))
    groups.get('@inbox')!.items.sort((a,b)=>(rank.get(a.key)??-1)-(rank.get(b.key)??-1))
  }
  for(const [,g] of ordered)g.items.sort(sort)
  ordered.sort(([a,g],[b,h])=>opt.group==='deadline'?(a.slice(4)||'9999').localeCompare(b.slice(4)||'9999'):opt.group==='date'?(tab==='completed'?-1:1)*(a.slice(5)||'9999').localeCompare(b.slice(5)||'9999'):sort(g.items[0],h.items[0]))
  const rows:Row[]=[]
  for(const [group,g] of ordered){
    function add(t:Task,depth:number){
      const nested=children.get(t)
      rows.push({t,group,heading:g.title,depth,expandable:!!nested})
      if(nested&&!collapsed.has(t.key))for(const child of nested.sort(sort))add(child,depth+1)
    }
    for(const t of g.items)add(t,0)
  }
  return rows
}
