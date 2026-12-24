import {$,$$,esc,i,menu,pop,confirmAction,toast,native,fail,closePop,type Icon} from './ui'
import {dayKey,nameOf,type Note} from './model'
import type {Desk} from './main'
import {toggle,scheduleButton,planEditor} from './planner'
import {addChild,deepestFirst,canMove,completed,counts,defaults,grouping,inboxNote,inboxOrder,isTaskInbox,info,label,meta,moveTask,progress,renameTask,setMeta,sorting,tabs,taskTags,trail,visibleRows,type Options,type Placement,type Row,type Tab,type Task} from './taskTree'
import {openMedia,preview,rich,taskDetail,titleEditor,validTitle} from './taskDetail'
import {sendTasks,cancelTasks,groupTask,projectOptions} from './projectTasks'
import {relocation} from './transfers'
import {batchPlan,importReminders} from './taskActions'

import {review,duplicateTasks} from './taskReview'
import {reorderToday} from './today'
let tab:Tab='pending'
const opt:Options={...defaults}
const folded=new Set<string>(),collapsed=new Set<string>()
const keys=Object.keys(tabs) as Tab[]
const pageSize=24
let active:{dispose:()=>void,filter:(mode:Tab)=>void}|undefined
export function leaveTaskView(){active?.dispose();active=undefined}
const action=(op:string,icon:Icon,name:string,extra='',size=15)=>`<button type="button" class="ib" data-op="${op}" title="${esc(name)}" aria-label="${esc(name)}" ${extra}>${i(icon,size)}</button>`

function line(row:Row,j:number,today:string,d:Desk,selected:boolean){
  const {t,depth,expandable}=row,b=t.block,title=esc(label(b)),done=completed(t)
  const count=progress(t),pinned=!!meta(b).pin,context=depth?'':trail(t)
  const tags=taskTags(t),memo=b.content?.[1],media=preview(b)
  const details=memo?.type==='paragraph'?rich(memo,d):''
  const source=opt.group!=='doc'&&!isTaskInbox(t.n)?nameOf(t.n):''
  const path=[source,context].filter(Boolean).join(' › ')
  return `<div class="planrow${done?' done':''}${selected?' selected':''}" data-row="${j}" data-level="${depth}" style="--level:${Math.min(6,depth)}">
    <button class="ib task-grip" data-op="select" draggable="true" title="${tab==='todayTasks'?'调整今天的显示顺序，点按多选':'拖动排序或嵌套，点按多选'}" aria-pressed="${selected}" aria-label="选择任务">${i(selected?'CheckSquare':'GripVertical',15)}</button>
    ${expandable?action('branch','ChevronDown','展开或折叠子任务',`aria-expanded="${!collapsed.has(t.key)}"`,14):'<span class="branch-gap"></span>'}
    <input type="checkbox" data-task="${j}" aria-label="${title}" ${done?'checked':''}>
    <div class="task-copy">
      ${done?`<div class="task-trail">${meta(b).cancelled?'已取消':'已完成'}${meta(b).finishedAt?' · '+new Date(meta(b).finishedAt!).toLocaleString('zh-CN',{hour12:false}):''}</div>`:''}
      ${path?`<div class="task-trail cut">${esc(path)}</div>`:''}
      <div class="task-primary">${pinned?i('Pin',13):''}<button class="task-title" data-op="detail" title="查看详情 · 双击编辑">${rich(b.content![0],d)||title}</button>
      ${count?`<button class="task-progress" data-op="details" title="已完成 ${count} 个直接子任务">${count}</button>`:''}</div>
      ${details?`<div class="task-note cut">${details}</div>`:''}
      ${tags.length?`<div class="task-tags">${tags.map(tag=>`<button data-tag="${esc(tag)}" class="cut">#${esc(tag)}</button>`).join('')}</div>`:''}
      ${media?`<div class="task-media">${media}</div>`:''}
    </div>
    <div class="task-tools">${action('add','Plus','添加子任务','',16)}
      <button class="ib task-source" data-op="source" title="定位到原文" aria-label="定位到原文">${i('ArrowUpRight',15)}</button>
      ${action('more','Ellipsis','更多任务操作','',16)}</div>
    ${scheduleButton(t,j,today)}
  </div>`
}

export function taskView(d:Desk,mode?:Tab){
  if(mode&&active&&$('.section.tasks'))return active.filter(mode)
  if(mode)tab=mode
  function loadView(){
    const standard=tab==='completed'?{group:'date',sort:'finished'}:tab==='laterTasks'?{group:'date'}:{}
    Object.assign(opt,defaults,standard,d.db.taskViews?.[tab])
    if(tab==='todayTasks')opt.group='none'
  }
  function saveView(){
    (d.db.taskViews??={})[tab]={group:opt.group,sort:opt.sort}
    d.persist()
  }
  loadView()
  leaveTaskView()
  d.section('任务',`<div class="task-actions">
    <button class="ib" data-cmd="reminders" title="提醒中心" aria-label="提醒中心">${i('Bell',16)}</button>
    ${action('review','Clock3','任务回顾', '',17)}
    ${action('import','ListChecks','从 Apple 提醒事项导入','',18)}
    ${action('selectMode','CheckSquare','多选任务','aria-pressed="false"',17)}
    ${action('options','Settings2','排序、分组和筛选','',18)}
    <button class="glass primary-action" id="addTask">${i('Plus',17,2.1)}新建任务</button></div>`,`
    <div class="task-nav"><div class="tasktabs glass" role="group" aria-label="筛选任务">
      <span class="task-lens"></span>
      ${keys.map(k=>`<button data-cmd="${k}" aria-pressed="false">${tabs[k]}<small></small></button>`).join('')}
    </div><div class="bulk glass" hidden>
      <strong></strong><button data-bulk="all">全选</button><button data-bulk="complete">完成</button>
      <button data-bulk="plan">改期与提醒</button><button data-bulk="move">移动</button><button data-bulk="copy">复制</button><button data-bulk="stop">取消任务</button><button data-bulk="cancel">退出多选</button></div></div>
    <div class="active-filters" hidden></div>
    <form class="task-entry sheet" hidden>
      ${i('Circle',18)}<input aria-label="新建任务" autocomplete="off" placeholder="输入任务，回车保存到任务收件箱" maxlength="500" required>
      <button type="button" class="entry-cancel">取消</button><button class="entry-save" type="submit">添加</button>
    </form>
    <div class="task-list"></div>
    <button class="more-tasks" hidden>显示更多任务${i('ChevronDown',14)}</button>`)
  const root=$('#scroll .section'),scroll=$('#scroll')
  root.classList.add('planning','tasks')
  const list=$('.task-list',root),buttons=$$('.tasktabs button',root),more=$('.more-tasks',root)
  const form=$<HTMLFormElement>('.task-entry',root),input=$<HTMLInputElement>('input',form),bulk=$('.bulk',root)
  const selected=new Set<string>()
  let anchor=-1,multi=false,all:Task[]=[],rows:Row[]=[],cursor=0,today=dayKey()
  let clickTimer=0,endEdit:(()=>void)|undefined,dragging:Task|undefined
  function badges(){
    const totals=counts(all,today,tab==='laterTasks'?opt.group:d.db.taskViews?.laterTasks?.group)
    buttons.forEach((b,j)=>{
      const key=keys[j],chosen=key===tab
      b.setAttribute('aria-pressed',String(chosen))
      if(chosen)b.parentElement!.style.setProperty('--chosen',String(j))
      $('small',b).textContent=totals[key]?String(totals[key]):''
    })
    $('.mainnav [data-id=tasks] small').textContent=totals.pending?String(totals.pending):''
  }
  const observer=new IntersectionObserver(entries=>{
    if(!root.isConnected||more.hidden){observer.disconnect();return}
    if(entries.some(e=>e.isIntersecting))appendRows()
  },{root:scroll,rootMargin:'400px'})
  function groupButtons(id:string){
    const pin=opt.group==='doc'&&id!=='@inbox'
    return (pin?action('pinDoc','Pin',d.db.taskPins?.includes(id)?'取消固定项目':'固定项目',`aria-pressed="${!!d.db.taskPins?.includes(id)}"`):'')+
      (tab!=='completed'?action('inGroup','Plus','在分组中新增任务'):'')
  }
  function pinDoc(id:string){
    const ids=new Set(d.db.taskPins)
    if(ids.has(id))ids.delete(id);else if(d.get(id))ids.add(id)
    d.db.taskPins=[...ids];d.persist();render()
  }
  function refresh(){clearSelection();d.sidebar();render(true)}
  function appendRows(limit=pageSize){
    observer.disconnect()
    const end=Math.min(rows.length,cursor+limit)
    while(cursor<end){
      const r=rows[cursor],id=r.group,n=r.t.n
      let html=''
      while(cursor<end&&rows[cursor].group===id){
        html+=line(rows[cursor],cursor,today,d,selected.has(rows[cursor].t.key))
        cursor++
      }
      if(list.lastElementChild?.getAttribute('data-group')===id){
        $('.group-body',list.lastElementChild).insertAdjacentHTML('beforeend',html)
        continue
      }
      const closed=folded.has(id)
      const icon=opt.group==='date'||opt.group==='deadline'?'CalendarDays':opt.group==='tag'?'Hash':opt.group==='none'?'ListChecks':isTaskInbox(n)?'Inbox':n.date?'CalendarDays':'FileText'
      const go=opt.group==='doc'?(isTaskInbox(n)?'data-cmd="taskInbox"':`data-cmd="go" data-id="${esc(n.id)}"`):''
      list.insertAdjacentHTML('beforeend',`<section class="taskgroup sheet" data-group="${esc(id)}">
        <div class="group-head">
          <button class="group-title" ${go||'data-op="fold"'}><span class="source-icon">${i(icon,16)}</span><b class="cut">${esc(r.heading)}</b>${go?i('ChevronRight',13):''}</button>
          ${groupButtons(id)}
          <button class="ib fold"  data-op="fold" aria-expanded="${!closed}" aria-label="展开或折叠任务组">${i('ChevronDown',16)}</button>
        </div>
        <div class="group-body" ${closed?'hidden':''}>${html}</div>
      </section>`)
    }
    more.hidden=cursor>=rows.length
    if(!more.hidden)observer.observe(more)
  }
  function empty(){
    const title={pending:'待办已清空',taskInbox:'任务收件箱已清空',todayTasks:'今天没有待办',laterTasks:'还没有未来的计划',lateTasks:'没有逾期任务',completed:'还没有已完成的任务'}
    list.innerHTML=`<div class="plan-empty">${i('CircleCheckBig',34,1.45)}<b>${opt.tag||opt.query||opt.pinned?'没有符合条件的任务':title[tab]}</b></div>`
  }
  function filters(){
    const el=$('.active-filters',root)
    const rules=[opt.query,opt.tag&&'#'+opt.tag,opt.pinned&&'仅置顶',tab!=='todayTasks'&&opt.group!=='doc'&&grouping[opt.group],opt.sort!=='manual'&&sorting[opt.sort],opt.showDone&&'含已完成'].filter(Boolean)
    el.hidden=!rules.length
    el.innerHTML=`<span class="cut">${esc(rules.join(' · '))}</span><button>重置</button>`
    $('button',el).onclick=()=>{Object.assign(opt,defaults,tab==='todayTasks'?{group:'none'}:{});saveView();reset()}
    $('[data-op=options]',root).setAttribute('aria-pressed',String(!!rules.length))
  }
  function clearSelection(){multi=false;anchor=-1;selected.clear()}
  function paintSelection(){
    root.classList.toggle('multi',multi)
    bulk.hidden=!multi
    $('[data-op=selectMode]',root).setAttribute('aria-pressed',String(multi))
    if(multi){
      $('strong',bulk).textContent='已选 '+selected.size
      const restore=selected.size>0&&rows.every(r=>!selected.has(r.t.key)||completed(r.t))
      $('[data-bulk=complete]',bulk).textContent=restore?'恢复':'完成'
      $$('[data-bulk=copy],[data-bulk=plan],[data-bulk=complete],[data-bulk=move],[data-bulk=stop]',bulk).forEach(b=>(b as HTMLButtonElement).disabled=!selected.size)
    }
    if(!multi&&!$('.selected',list))return
    for(const node of $$('.planrow',list)){
      const chosen=selected.has(rows[Number(node.dataset.row)].t.key)
      if(chosen===node.classList.contains('selected'))continue
      node.classList.toggle('selected',chosen)
      const grip=$('.task-grip',node)
      grip.innerHTML=i(chosen?'CheckSquare':'GripVertical',15)
      grip.setAttribute('aria-pressed',String(chosen))
    }
  }
  function render(reload=false,keep=true){
    clearTimeout(clickTimer);endEdit?.()
    if(reload)all=d.tasks()
    today=dayKey()
    badges();filters()
    rows=visibleRows(all,tab,opt,collapsed,today,tab==='todayTasks'?d.db.todayOrder:d.db.taskInboxOrder)
    const pins=opt.group==='doc'&&tab!=='taskInbox'?(d.db.taskPins||[]).filter(id=>d.get(id)):[]
    if(pins.length){
      const rank=new Map(pins.map((id,j)=>[id,j]))
      rows.sort((a,b)=>(rank.get(a.group)??Infinity)-(rank.get(b.group)??Infinity))
    }
    if(selected.size){
      const visible=new Set(rows.filter(r=>!folded.has(r.group)).map(r=>r.t.key))
      for(const key of selected)if(!visible.has(key))selected.delete(key)
    }
    const limit=keep?Math.max(cursor,pageSize):pageSize
    cursor=0
    list.replaceChildren()
    if(!opt.query&&!opt.pinned&&!opt.tag&&tab==='pending')for(const id of pins)if(!rows.some(r=>r.group===id)){
      list.insertAdjacentHTML('beforeend',`<section class="taskgroup sheet" data-group="${esc(id)}"><div class="group-head"><button class="group-title cut" data-cmd="go" data-id="${esc(id)}">${esc(nameOf(d.get(id)))}</button>${groupButtons(id)}</div></section>`)
    }
    appendRows(limit)
    if(!rows.length&&!list.childElementCount)empty()
    paintSelection()
  }
  function reset(){
    clearSelection();scroll.scrollTop=0
    render(false,false)
  }
  function filter(key:Tab){if(tab!==key){tab=key;loadView();reset()}}
  function save(items:Task[],again=true){
    for(const n of new Set(items.map(t=>t.n)))d.persist(n)
    if(again)render(true)
  }
  function added(notes:Note[],imported=false){
    if(!root.isConnected)return
    d.db.notes.unshift(...notes)
    for(const n of notes)d.persist(n)
    d.sidebar()
    tab=tab==='taskInbox'||imported?'taskInbox':'pending'
    loadView()
    folded.delete('@inbox')
    clearSelection()
    render(true,false)
    scroll.scrollTop=0
  }
  function options(anchor:HTMLElement){
    const tags=[...new Set(all.flatMap(taskTags))].sort((a,b)=>a.localeCompare(b,'zh-CN'))
    const choices=(items:Record<string,string>,chosen:string)=>Object.entries(items).map(([k,v])=>`<option value="${esc(k)}" ${chosen===k?'selected':''}>${esc(v)}</option>`).join('')
    const el=pop(anchor,`<form class="task-options">
      <label>${i('Search',15)}<input type="search" name="query" autocomplete="off" placeholder="查找任务或备注" value="${esc(opt.query)}"></label>
      <label ${tab==='todayTasks'?'hidden':''}>固定项目<select name="project"><option value="">选择文档…</option>${projectOptions(d)}</select></label>
      <label ${tab==='todayTasks'?'hidden':''}>分组<select name="group">${choices(tab==='laterTasks'?grouping:Object.fromEntries(Object.entries(grouping).filter(([k])=>k!=='deadline')),opt.group)}</select></label>
      <label>排序<select name="sort">${choices(sorting,opt.sort)}</select></label>
      <label>标签<select name="tag">${choices(Object.fromEntries([['','全部标签'],...tags.map(s=>[s,'#'+s])]),opt.tag)}</select></label>
      <label>仅置顶任务<input type="checkbox" name="pinned" ${opt.pinned?'checked':''}></label>
      <label>待办和收件箱含已完成<input type="checkbox" name="showDone" ${opt.showDone?'checked':''}></label>
      <footer><button type="button">重置</button><button class="primary">完成</button></footer></form>`,'task-pop',true)
    const form=$<HTMLFormElement>('form',el)
    const apply=()=>{
      const data=new FormData(form)
      opt.query=String(data.get('query')||'').trim()
      opt.tag=String(data.get('tag')||'')
      opt.sort=data.get('sort') as Options['sort'];opt.group=data.get('group') as Options['group']
      opt.pinned=data.has('pinned');opt.showDone=data.has('showDone');saveView()
      reset()
    }
    form.onchange=e=>{
      const field=e.target as HTMLSelectElement
      if(field.name==='project'&&field.value){
        opt.group='doc';saveView();pinDoc(field.value);closePop();return
      }
      apply()
    }
    $('input',form).oninput=apply
    $('button',form).onclick=()=>{Object.assign(opt,defaults,tab==='todayTasks'?{group:'none'}:{});saveView();closePop();reset()}
    form.onsubmit=e=>{e.preventDefault();apply();closePop()}
    $('input',form).focus()
  }
  function choose(j:number,range=false){
    endEdit?.()
    multi=true
    if(range&&anchor>=0){
      for(let k=Math.min(anchor,j);k<=Math.max(anchor,j);k++)if(rows[k].group!=='@removed'&&!folded.has(rows[k].group))selected.add(rows[k].t.key)
    }else{
      const id=rows[j].t.key
      if(selected.has(id))selected.delete(id);else selected.add(id)
      anchor=j
    }
    paintSelection()
  }
  function batch(op:string){
    if(op==='cancel')clearSelection()
    else if(op==='all'){
      multi=true
      for(const row of rows)if(row.group!=='@removed'&&!folded.has(row.group))selected.add(row.t.key)
    }else{
      const items=rows.map(r=>r.t).filter(t=>selected.has(t.key))
      if(!items.length)return
      const commit=()=>{clearSelection();save(items)}
      if(op==='copy')return duplicateTasks(d,items,refresh)
      if(op==='move')return sendTasks(d,items,refresh)
      if(op==='stop')return cancelTasks(d,items,refresh)
      if(op==='plan')return batchPlan(items,commit)
      const restore=items.every(completed)
      for(const t of deepestFirst(items))if(completed(t)===restore)toggle(t)
      return commit()
    }
    paintSelection()
  }
  function close(){form.hidden=true;input.value='';$('#addTask',root).focus()}
  $('#addTask',root).onclick=()=>{endEdit?.();form.hidden=false;input.focus()}
  $('.entry-cancel',form).onclick=close
  form.onkeydown=e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();close()}}
  form.onsubmit=e=>{
    e.preventDefault()
    const title=input.value.trim()
    if(!title)return input.focus()
    close()
    added([inboxNote(title)])
  }
  $('[data-op=options]',root).onclick=e=>options(e.currentTarget as HTMLElement)
  $('[data-op=review]',root).onclick=()=>review(d)
  $('[data-op=import]',root).onclick=()=>importReminders(d,notes=>added(notes,true))
  $('[data-op=selectMode]',root).onclick=()=>{if(multi)clearSelection();else multi=true;paintSelection()}
  bulk.onclick=e=>{const op=(e.target as Element).closest<HTMLElement>('[data-bulk]')?.dataset.bulk;if(op)batch(op)}
  more.onclick=()=>appendRows()

  function detail(t:Task){taskDetail(d,t,()=>save([t]))}
  function edit(node:HTMLElement,t:Task){
    endEdit?.();clearTimeout(clickTimer)
    const title=$('.task-title',node),field=document.createElement('div')
    field.className='task-field task-inline'
    title.hidden=true;title.after(field)
    const inline=titleEditor(field,t.block.content![0],d,e=>{
      if(e.key==='Escape'){stop();return true}
      if(e.key==='Enter'&&!e.shiftKey){commit();return true}
      return false
    })
    const initial=inline.ed.state.doc
    const stop=()=>{
      endEdit=undefined
      inline.ed.destroy()
      field.remove();title.hidden=false
    }
    const commit=()=>{
      const next=inline.read()
      if(!validTitle(next)){toast('任务标题不能为空',true);return}
      stop();renameTask(t,next);save([t])
    }
    endEdit=stop
    inline.ed.on('blur',()=>{
      if(endEdit!==stop)return
      // Preserve the pointer target for the click immediately following blur.
      const next=inline.read()
      if(validTitle(next)&&!inline.ed.state.doc.eq(initial)){
        renameTask(t,next)
        title.innerHTML=rich(next,d)
        save([t],false)
      }
      stop()
    })
    inline.ed.commands.focus('end')
  }
  function subtask(node:HTMLElement,t:Task){
    endEdit?.()
    const el=document.createElement('form')
    el.className='new-child'
    el.style.setProperty('--level',String(Math.min(6,Number(node.dataset.level)+1)))
    el.innerHTML=`${i('CornerDownLeft',15)}<input aria-label="子任务标题" placeholder="添加子任务" maxlength="500" required><button>添加</button>${action('stop','X','取消')}`
    node.after(el)
    const field=$<HTMLInputElement>('input',el)
    const stop=()=>{el.remove();endEdit=undefined}
    endEdit=stop
    $('[data-op=stop]',el).onclick=stop
    el.onkeydown=e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();stop()}}
    el.onsubmit=e=>{
      e.preventDefault()
      if(!field.value.trim())return
      const child=addChild(t.block,field.value.trim())
      collapsed.delete(t.key)
      save([t])
      const at=rows.findIndex(r=>r.t.block===child)
      if(at<0)toast('已添加子任务，可在「待完成」中查看')
      else{
        if(at>=cursor)appendRows(at-cursor+1)
        $(`[data-row="${at}"]`,list)?.scrollIntoView({block:'nearest'})
      }
    }
    field.focus()
  }
  function openMenu(t:Task,node:HTMLElement,anchor:HTMLElement|{left:number,top:number,bottom:number}){
    const where=all.indexOf(t),prev=all.slice(0,where).findLast(a=>a.parent===t.parent&&a.n===t.n)
    menu(anchor,[
      ['SquarePen','任务详情',()=>detail(t)],['PenLine','编辑标题',()=>edit(node,t)],
      ['Plus','添加子任务',()=>subtask(node,t)],
      ['Pin',meta(t.block).pin?'取消置顶':'置顶任务',()=>{setMeta(t.block,{pin:!meta(t.block).pin});save([t])}],
      ['CalendarDays','日期与提醒',()=>schedule(t)],null,
      prev&&tab!=='todayTasks'?['IndentIncrease','缩进为上一项的子任务',()=>move(t,prev,'inside')]:null,
      t.parent&&tab!=='todayTasks'?['IndentDecrease','提升一级',()=>move(t,t.parent!,'after')]:null,
      ['ArrowUpRight','定位到原文',()=>d.jump(t.n.id,t.block.attrs?.bid)],
      ['Copy','复制任务和子任务',()=>duplicateTasks(d,[t],refresh)],
      ['ArrowUpRight','移动到…',()=>sendTasks(d,[t],refresh)],
      completed(t)?null:['X','取消任务',()=>cancelTasks(d,[t],refresh)],
      ['CheckSquare','多选',()=>choose(Number(node.dataset.row))]
    ],true)
  }
  function schedule(t:Task){
    planEditor(t.n.id,t.block,plan=>{t.block.attrs={...t.block.attrs,plan};save([t])})
  }
  const rowAt=(target:EventTarget|null)=>(target as Element).closest<HTMLElement>('[data-row]')
  const item=(node:HTMLElement)=>rows[Number(node.dataset.row)].t
  list.onclick=e=>{
    const target=e.target as Element,button=target.closest('button'),op=button?.dataset.op
    const group=button?.closest<HTMLElement>('.taskgroup')?.dataset.group
    if(group&&op==='pinDoc')return pinDoc(group)
    if(group&&op==='inGroup')return groupTask(d,group,tab,()=>{folded.delete(group);refresh()})
    if(op==='fold'){
      const group=button!.closest<HTMLElement>('.taskgroup')!,id=group.dataset.group!
      const body=$('.group-body',group)
      body.hidden=!body.hidden
      if(body.hidden)folded.add(id);else folded.delete(id)
      $('.fold',group).setAttribute('aria-expanded',String(!body.hidden))
      if(multi){clearSelection();paintSelection()}
      return
    }
    const node=rowAt(target)
    if(!node||target.closest('input,.task-inline'))return
    const j=Number(node.dataset.row),t=item(node)
    clearTimeout(clickTimer)
    if(op==='select'||e.metaKey||e.shiftKey||multi)return choose(j,e.shiftKey)
    const url=target.closest<HTMLElement>('[data-url]')?.dataset.url
    if(url){native('url',url).catch(fail);return}
    if(op==='branch'){
      if(collapsed.has(t.key))collapsed.delete(t.key);else collapsed.add(t.key)
      render();return
    }
    if(op==='source')return d.jump(t.n.id,t.block.attrs?.bid)
    if(op==='add')return subtask(node,t)
    if(op==='more')return openMenu(t,node,button!)
    if(button?.dataset.plan!==undefined)return schedule(t)
    if(button?.dataset.tag){opt.tag=button.dataset.tag;reset();return}
    if(button?.dataset.media!==undefined)return openMedia(t.block,Number(button.dataset.media))
    if(op==='detail'&&e.detail){
      if(e.detail===1)clickTimer=window.setTimeout(()=>{if(node.isConnected)detail(t)},270)
      return
    }
    if(op==='details'||op==='detail'||!button)detail(t)
  }
  list.ondblclick=e=>{
    const node=rowAt(e.target)
    if(node&&(e.target as Element).closest('.task-title')&&!multi){e.preventDefault();edit(node,item(node))}
  }
  list.oncontextmenu=e=>{
    const node=rowAt(e.target)
    if(node&&!(e.target as Element).closest('.task-inline')){
      e.preventDefault();clearTimeout(clickTimer)
      openMenu(item(node),node,{left:e.clientX,top:e.clientY,bottom:e.clientY})
    }
  }
  list.onchange=e=>{
    const box=e.target as HTMLInputElement
    if(box.dataset.task===undefined)return
    const j=Number(box.dataset.task),t=rows[j].t
    const keyboard=box.matches(':focus-visible')
    if(!toggle(t)){box.checked=false;return}
    d.persist(t.n)
    if(t.parent||t.children.length||info(t.block).repeat||opt.showDone||multi||today!==dayKey()){
      render(true)
    }else{
      // Keep the common case local, even when hundreds of rows are mounted.
      badges()
      const group=box.closest<HTMLElement>('.taskgroup')!
      box.closest('.planrow')!.remove()
      if(!$('.planrow',group))group.remove()
      if(!list.childElementCount){if(!more.hidden)appendRows();else empty()}
      // Removed rows keep their DOM indices until the next render.
      rows[j]={...rows[j],group:'@removed'}
    }
    if(keyboard){
      const next=$(`[data-task="${j}"]`,list)||$(`[data-task="${j+1}"]`,list)||$('[data-task]',list)||$('.tasktabs [aria-pressed=true]',root)
      next.focus({preventScroll:true})
    }
  }
  function move(t:Task,target:Task,where:Placement){
    if(tab==='todayTasks'&&where!=='inside'){
      reorderToday(d,t,target,where==='after')
      opt.sort='manual';render();return
    }
    if(!canMove(t,target))return toast('不能移到自身或自己的子任务下',true)
    if(where!=='inside'&&!t.parent&&!target.parent&&isTaskInbox(t.n)&&isTaskInbox(target.n)&&(t.n!==target.n||d.db.taskInboxOrder?.length)){
      const order=inboxOrder(all,d.db.taskInboxOrder).filter(key=>key!==t.key)
      order.splice(order.indexOf(target.key)+Number(where==='after'),0,t.key)
      d.db.taskInboxOrder=order
      d.persist()
      opt.sort='manual';opt.group='doc';saveView()
      folded.delete('@inbox')
      render()
      return
    }
    const run=()=>{
      const change=relocation(d,target.n)
      change.prepare(t.n,t.block)
      if(!moveTask(t,target,where))return
      collapsed.delete(target.key)
      opt.sort='manual'
      opt.group='doc';saveView()
      folded.delete(isTaskInbox(target.n)?'@inbox':target.n.id)
      refresh();change.finish()
    }
    if(t.n===target.n)return run()
    confirmAction('移动到另一篇文档？',`「${label(t.block)}」及全部子任务会从「${nameOf(t.n)}」移到「${nameOf(target.n)}」。`,'移动',run)
  }
  const unmark=()=>{for(const el of $$('[data-drop]',list))delete el.dataset.drop}
  list.ondragstart=e=>{
    const node=rowAt(e.target)
    if(!node||!(e.target as Element).closest('.task-grip')||!e.dataTransfer)return
    dragging=item(node)
    e.dataTransfer.effectAllowed='move'
    e.dataTransfer.setData('application/x-folio-task',dragging.key)
    node.classList.add('moving')
  }
  list.ondragover=e=>{
    const node=rowAt(e.target)
    unmark()
    if(!node||!dragging||(tab==='todayTasks'?dragging===item(node):!canMove(dragging,item(node))))return
    e.preventDefault()
    if(e.dataTransfer)e.dataTransfer.dropEffect='move'
    const rect=node.getBoundingClientRect(),y=(e.clientY-rect.top)/rect.height
    node.dataset.drop=tab==='todayTasks'?(y<.5?'before':'after'):y<.27?'before':y>.73?'after':'inside'
  }
  list.ondragleave=e=>{if(!(e.relatedTarget instanceof Element&&list.contains(e.relatedTarget)))unmark()}
  list.ondragend=()=>{unmark();dragging=undefined;$('.moving',list)?.classList.remove('moving')}
  list.ondrop=e=>{
    const node=rowAt(e.target),where=node?.dataset.drop as Placement
    if(!node||!dragging||!where)return
    e.preventDefault();unmark()
    $('.moving',list)?.classList.remove('moving')
    move(dragging,item(node),where)
    dragging=undefined
  }
  function keyboard(e:KeyboardEvent){
    if(!root.isConnected||e.isComposing||e.defaultPrevented||!$('#layer').hidden||!$('#popup').hidden)return
    if((e.target as Element).closest?.('input,textarea,select,[contenteditable=true]'))return
    if(e.key==='Escape'&&multi){e.preventDefault();batch('cancel')}
    if(e.metaKey&&e.key.toLowerCase()==='d'&&selected.size){e.preventDefault();batch('copy')}
    if(e.metaKey&&e.key.toLowerCase()==='a'){e.preventDefault();batch('all')}
  }
  document.addEventListener('keydown',keyboard)
  active={filter,dispose(){observer.disconnect();clearTimeout(clickTimer);endEdit?.();document.removeEventListener('keydown',keyboard)}}
  render(true,false)
}
