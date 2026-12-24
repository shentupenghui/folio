import type {Desk} from './main'
import {plans} from './taskTree'
import {openTaskPicker} from './taskPicker'
import {$,$$,ask,esc,i,native,modal,dismiss,toast,type Icon} from './ui'
import {dayKey,doc,fresh,identify,nameOf,p,textOf,type Note} from './model'
import {newJournal} from './design'
import {trail,progress} from './taskTree'
import {countTasks,info,label,planEditor,toggle,type Task} from './planner'

type Meeting={id:string,title:string,start:number,end:number,place:string,allDay:boolean}
const localDate=(key:string)=>new Date(key+'T12:00:00')
const shortDate=(date:Date)=>(date.getMonth()+1)+'月'+date.getDate()+'日'
const weekday=(date:Date)=>'星期'+'日一二三四五六'[date.getDay()]
const clock=(ms:number)=>new Date(ms).toTimeString().slice(0,5)
const control=(icon:Icon,id:string,title:string)=>`<button id="${id}" class="ib" title="${title}" aria-label="${title}">${i(icon,17)}</button>`
let selected=dayKey()
let connected=false
export function selectDate(date:string){
  if(/^\d{4}-\d\d-\d\d$/.test(date)&&dayKey(localDate(date))===date)selected=date
}

// Only explicit writes create dated notes. Calendar navigation is read-only.
function journal(d:Desk,date:string){
  const found=d.live().find(n=>n.date===date)
  if(found)return found
  const value=newJournal(d.db,date)
  if(value.body.content?.length===1&&value.body.content[0].type==='paragraph'&&!value.body.content[0].content?.length)value.body.content=[]
  d.db.notes.unshift(value)
  return value
}
function openMeeting(d:Desk,event:Meeting){
  const existing=d.live().find(n=>n.meeting===event.id)
  if(existing)return d.go(existing.id)
  const date=dayKey(new Date(event.start))
  const daily=journal(d,date)
  const time=event.allDay?'全天':clock(event.start)+' – '+clock(event.end)
  const note={...fresh(event.title,'',doc(p([date,time,event.place].filter(Boolean).join(' · ')),p('会议记录'),p())),meeting:event.id,icon:'📅'}
  daily.body.content!.push({type:'pageCard',attrs:{target:note.id,tint:'sky'}})
  identify(daily.body)
  d.persist(daily)
  d.create('',note)
}
function eventTime(event:Meeting,date:string){
  if(event.allDay)return '全天'
  const start=dayKey(new Date(event.start)),end=dayKey(new Date(event.end))
  return (start===date?clock(event.start):'00:00')+' – '+(end===date?clock(event.end):'24:00')
}

export function showCalendar(d:Desk){
  d.section('日历',`<button class="ib" data-cmd="exportDays" title="按日期导出日记" aria-label="按日期导出日记">${i('FileDown',17)}</button><div class="event-controls glass"></div>`,`<div class="calendar-body">
    <section class="month-grid sheet" aria-label="月份">
      <div class="month-head"><h2 aria-live="polite"></h2><div class="month-nav glass">${control('ChevronLeft','prevMonth','上个月')}<button id="goToday">今天</button>${control('ChevronRight','nextMonth','下个月')}</div></div>
      <div class="weekdays">${[...'一二三四五六日'].map(x=>'<span>'+x+'</span>').join('')}</div>
      <div class="dates"></div>
      <div class="cal-key"><span><i class="has-journal"></i>笔记</span><span><i class="has-task"></i>任务</span><span class="event-key"><i class="has-event"></i>日程</span></div>
    </section>
    <section class="agenda sheet" aria-label="当天安排"></section>
    <details class="overview sheet"><summary></summary><div></div></details>
    <section class="recent-journals sheet"></section>
  </div>`)
  const root=$('#scroll .section')
  root.classList.add('planning','calendar')
  const dates=$('.dates',root),agenda=$('.agenda',root),controls=$('.event-controls',root)
  const overview=$<HTMLDetailsElement>('.overview',root),recent=$('.recent-journals',root)
  const entries=new Map<string,Note>(),links=new Set<string>()
  const byDate=new Map<string,Task[]>(),meetings=new Map<string,Meeting[]>()
  let waiting=false,error='',request=0,journals:Note[]=[],limit=6
  function indexNotes(){
    const live=d.live()
    entries.clear();links.clear()
    for(const note of live){
      if(note.date)entries.set(note.date,note)
      if(note.meeting)links.add(note.meeting)
    }
    journals=[...entries.values()].sort((a,b)=>a.date!<b.date!?1:-1)
    recent.hidden=!journals.length
    recent.innerHTML=`<h3>最近的每日笔记</h3><div></div><button class="older">更多笔记${i('ChevronDown',14)}</button>`
    const older=$('.older',recent)
    function append(start:number){
      $('div',recent).insertAdjacentHTML('beforeend',journals.slice(start,limit).map(n=>{
        const date=localDate(n.date!)
        const dateLabel=(date.getFullYear()===new Date().getFullYear()?'':date.getFullYear()+'年')+shortDate(date)
        return `<button data-id="${n.id}" data-cmd="go" title="${esc(nameOf(n))}">
          <span>${dateLabel}<small>${weekday(date)}</small></span>
          <b class="cut">${esc(textOf(n.body).trim().slice(0,80)||nameOf(n))}</b>${i('ChevronRight',14)}</button>`
      }).join(''))
      older.hidden=limit>=journals.length
    }
    older.onclick=()=>{limit+=20;append(limit-20)}
    append(0)
  }
  function indexTasks(){
    const all=d.tasks()
    countTasks(all)
    byDate.clear()
    for(const t of all){
      const {day,due}=info(t.block)
      for(const key of [day,due===day?undefined:due]){
        if(!key)continue
        const items=byDate.get(key)
        if(items)items.push(t);else byDate.set(key,[t])
      }
    }
  }
  function save(n:Note){
    d.persist(n)
    if(n.date)indexNotes()
    indexTasks()
    paintMonth();paintAgenda()
  }
  function move(key:string,focus=false){
    const changed=key.slice(0,7)!==selected.slice(0,7)
    selectDate(key)
    if(changed){
      meetings.clear();error=''
      if(connected||waiting)void readEvents()
      else{paintMonth();paintAgenda()}
    }else{
      const previous=$('[aria-pressed=true]',dates)
      previous.setAttribute('aria-pressed','false')
      previous.tabIndex=-1
      const next=$('[data-day="'+selected+'"]',dates)
      next.setAttribute('aria-pressed','true')
      next.tabIndex=0
      paintAgenda()
    }
    if(focus)$('[aria-pressed=true]',dates)?.focus({preventScroll:true})
  }
  function adjacent(offset:number){
    const dt=localDate(selected),day=dt.getDate()
    dt.setDate(1)
    dt.setMonth(dt.getMonth()+offset)
    dt.setDate(Math.min(day,new Date(dt.getFullYear(),dt.getMonth()+1,0).getDate()))
    return dayKey(dt)
  }
  const step=(offset:number)=>move(adjacent(offset))
  $('#prevMonth',root).onclick=()=>step(-1)
  $('#nextMonth',root).onclick=()=>step(1)
  $('#goToday',root).onclick=()=>move(dayKey())
  dates.onclick=e=>{
    const key=(e.target as Element).closest('button')?.dataset.day
    if(key)move(key,true)
  }
  dates.onkeydown=e=>{
    const delta:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}
    if(!delta[e.key]||e.metaKey||e.ctrlKey||e.altKey)return
    e.preventDefault()
    const dt=localDate(selected)
    dt.setDate(dt.getDate()+delta[e.key])
    move(dayKey(dt),true)
  }
  function paintControls(){
    controls.innerHTML=`<button id="connect" ${waiting?'disabled':''}>${i(connected?'RotateCcw':'CalendarDays',16)}${waiting?'读取中…':connected?'刷新日历':'连接 Apple 日历'}</button>${connected?control('Settings2','calendarSources','选择日历来源')+control('X','hideEvents','停止显示 Apple 日程'):''}`
    $('#connect',controls).onclick=readEvents
    if(connected)$('#calendarSources',controls).onclick=()=>chooseSources(readEvents)
    if(connected)$('#hideEvents',controls).onclick=()=>{
      request++;connected=false;meetings.clear();waiting=false
      paintControls();paintMonth();paintAgenda()
    }
    $('.event-key',root).hidden=!connected
  }
  async function readEvents(){
    const serial=++request
    const date=localDate(selected)
    const start=new Date(date.getFullYear(),date.getMonth(),1),end=new Date(date.getFullYear(),date.getMonth()+1,1)
    waiting=true;error=''
    paintControls();paintMonth();paintAgenda()
    try{
      const rows:Meeting[]=await native('events','',{start:start.getTime(),end:end.getTime()})
      if(!root.isConnected||serial!==request)return
      meetings.clear()
      for(const event of rows){
        // The end is exclusive. Step by calendar days so DST and midnight endings work.
        const cursor=new Date(Math.max(start.getTime(),event.start))
        cursor.setHours(0,0,0,0)
        const until=Math.min(end.getTime(),Math.max(event.start+1,event.end))
        while(cursor.getTime()<until){
          const key=dayKey(cursor)
          const items=meetings.get(key)
          if(items)items.push(event);else meetings.set(key,[event])
          cursor.setDate(cursor.getDate()+1)
        }
      }
      connected=true
    }catch(e){
      if(serial!==request||!root.isConnected)return
      error=e instanceof Error?e.message:String(e)
      connected=false;meetings.clear()
    }finally{
      if(root.isConnected&&serial===request){
        waiting=false
        paintControls();paintMonth();paintAgenda()
      }
    }
  }
  function paintMonth(){
    const dt=localDate(selected),year=dt.getFullYear(),m=dt.getMonth()
    const shift=(new Date(year,m,1).getDay()+6)%7
    const last=new Date(year,m+1,0).getDate(),today=dayKey()
    const focused=dates.contains(document.activeElement)
    const busy:string[]=[]
    $('.month-head h2',root).textContent=year+'年'+(m+1)+'月'
    const weeks=Math.ceil((shift+last)/7)
    dates.style.setProperty('--weeks',String(weeks))
    dates.innerHTML=Array.from({length:weeks*7},(_,j)=>{
      const num=j-shift+1,date=new Date(year,m,num,12),key=dayKey(date)
      const off=num<1||num>last,active=key===selected
      const pending=byDate.get(key)?.some(t=>!t.block.attrs?.checked)
      if(!off&&(pending||meetings.has(key)))busy.push(key)
      const flags=[entries.has(key)?'journal':'',pending?'task':'',meetings.has(key)?'event':''].filter(Boolean)
      const hint=[shortDate(date),weekday(date),...flags.map(f=>f==='journal'?'有笔记':f==='event'?'有日程':'有待办')].join(' ')
      return `<button data-day="${key}" class="${off?'outside':''}" aria-label="${hint}" aria-pressed="${active}" tabindex="${active?0:-1}" ${key===today?'aria-current="date"':''}>
        <b>${date.getDate()}</b><span>${flags.map(f=>' <i class="has-'+f+'"></i>').join('')}</span></button>`
    }).join('')
    if(focused)$('[aria-pressed=true]',dates).focus({preventScroll:true})
    overview.hidden=!busy.length
    const summary=$('summary',overview)
    summary.innerHTML='本月安排<small>'+busy.length+' 天</small>'+i('ChevronDown',16)
    const items=$('div',overview)
    function expand(){
      items.innerHTML=busy.map(key=>{
        const date=localDate(key)
        const rows=[...(meetings.get(key)||[]).map(event=>eventTime(event,key)+' '+event.title),
          ...(byDate.get(key)||[]).filter(t=>!t.block.attrs?.checked).map(t=>(info(t.block).due===key?'截止 · ':'')+label(t.block))]
        return `<button data-agenda="${key}"><small>${shortDate(date)} ${weekday(date)}</small><span>${rows.map(text=>'<span class="cut">'+esc(text)+'</span>').join('')}</span>${i('ChevronRight',14)}</button>`
      }).join('')
    }
    if(overview.open)expand();else items.replaceChildren()
    summary.onclick=()=>{if(!overview.open&&!items.childElementCount)expand()}
    items.onclick=e=>{
      const key=(e.target as Element).closest('button')?.dataset.agenda
      if(key){move(key,true);agenda.scrollIntoView({block:'nearest'})}
    }
  }
  let drag:Task|undefined
  function reschedule(task:Task,key:string){
    const old={...info(task.block)},next={...old,day:key}
    if(old.day===key)return
    delete next.anchor
    const apply=(plan:typeof old)=>{
      const original=selected
      task.block.attrs={...task.block.attrs,plan}
      save(task.n)
      move(plan.day||plan.due||key)
      toast('已更新任务安排',false,6500)
      const bar=$('#toast')
      bar.insertAdjacentHTML('beforeend','<button class="undo-plan">撤销</button>')
      $('.undo-plan',bar).onclick=()=>{
        if(!root.isConnected||info(task.block)!==plan)return toast('任务已有更改，无法撤销')
        task.block.attrs={...task.block.attrs,plan:old}
        save(task.n);move(original);bar.hidden=true
      }
    }
    const check=()=>{
      if(next.due&&next.due<key||next.alert&&next.alert!==old.alert&&new Date(next.alert).getTime()<=Date.now())
        openTaskPicker(label(task.block),next,plans,apply)
      else apply(next)
    }
    if(!old.alert)return check()
    const date=localDate(old.alert.slice(0,10)),start=localDate(old.day||old.due||selected)
    date.setDate(date.getDate()+Math.round((localDate(key).getTime()-start.getTime())/86400000))
    const shifted=dayKey(date)+old.alert.slice(10)
    const el=modal(`<h2>同时移动提醒？</h2><p>计划日期改为 ${key}，原提醒是 ${esc(old.alert.replace('T',' '))}。</p>
      <footer><button data-cmd="cancel">取消</button><button data-keep>保留提醒</button><button class="primary">改为 ${esc(shifted.replace('T',' '))}</button></footer>`)
    $('[data-keep]',el).onclick=()=>{dismiss();check()}
    $('.primary',el).onclick=()=>{dismiss();next.alert=shifted;check()}
  }
  const clearHover=()=>$('.drop-day',root)?.classList.remove('drop-day')
  for(const [selector,offset] of [['#prevMonth',-1],['#nextMonth',1]] as const){
    const button=$(selector,root)
    button.ondragover=e=>{if(drag){e.preventDefault();button.classList.add('drop-day')}}
    button.ondragleave=clearHover
    button.ondrop=e=>{
      if(!drag)return
      e.preventDefault();clearHover()
      const task=drag;drag=undefined
      reschedule(task,adjacent(offset))
    }
  }
  dates.ondragover=e=>{
    if(!drag)return
    const day=(e.target as Element).closest('[data-day]')
    clearHover()
    if(day){e.preventDefault();day.classList.add('drop-day');if(e.dataTransfer)e.dataTransfer.dropEffect='move'}
  }
  dates.ondragleave=clearHover
  dates.ondrop=e=>{
    const key=(e.target as Element).closest<HTMLElement>('[data-day]')?.dataset.day
    if(!drag||!key)return
    e.preventDefault();clearHover()
    const task=drag;drag=undefined
    reschedule(task,key)
  }
  function paintAgenda(){
    const dt=localDate(selected),note=entries.get(selected)
    const planned=(byDate.get(selected)||[]).slice().sort((a,b)=>Number(!!a.block.attrs?.checked)-Number(!!b.block.attrs?.checked))
    const events=meetings.get(selected)||[]
    const desc=note?textOf(note.body).trim().slice(0,100):''
    agenda.innerHTML=`<div class="date-head"><h2>${shortDate(dt)}</h2><span>${weekday(dt)}</span>${selected===dayKey()?'<small>今天</small>':''}</div>
      <button id="openJournal"><span class="source-icon">${i(note?'BookOpen':'SquarePen',18)}</span><span><b class="cut">${note?'打开每日笔记':'写每日笔记'}</b>${note?`<small class="cut">${esc(desc||nameOf(note))}</small>`:''}</span>${i('ChevronRight',15)}</button>
      <div class="agenda-head"><h3>任务</h3>${control('Plus','addDayTask','添加当天任务')}</div>
      ${planned.map((t,j)=>taskRow(t,j)).join('')||`<p class="cal-empty">${!connected&&!error?i('CircleCheckBig',31,1.45):''}当天没有安排任务</p>`}
      ${error?`<p class="cal-error">${esc(error)}</p>`:''}
      ${connected?`<div class="agenda-head"><h3>日程</h3></div>
       ${events.map((e,j)=>`<button class="event-row" data-meeting="${j}"><span><small>${eventTime(e,selected)} ${esc(e.place)}</small><b>${esc(e.title)}</b></span><small>${links.has(e.id)?'打开笔记':'创建会议笔记'}${i('ChevronRight',13)}</small></button>`).join('')||`<p class="cal-empty">${waiting?'正在读取…':'当天没有日程'}</p>`}`:''}`
    $('#openJournal',agenda).onclick=()=>d.daily(selected)
    $('#addDayTask',agenda).onclick=()=>{
      const key=selected
      ask('添加任务 · '+shortDate(dt),'',title=>{
        if(!title)return
        const n=journal(d,key)
        n.body.content!.push({type:'taskList',content:[{type:'taskItem',attrs:{checked:false,plan:{day:key}},content:[p(title)]}]})
        identify(n.body)
        save(n)
      },'任务会写入当天的每日笔记','添加')
    }
    $$('.calendar-task',agenda).forEach((row,j)=>{
      if(planned[j].block.attrs?.checked)return
      row.draggable=true
      row.ondragstart=e=>{
        if(!e.dataTransfer)return
        drag=planned[j];e.dataTransfer.effectAllowed='move'
        e.dataTransfer.setData('application/x-folio-calendar',drag.key)
      }
      row.ondragend=()=>{clearHover();drag=undefined}
    })
    $$('[data-check]',agenda).forEach((b,j)=>b.onchange=()=>{const task=planned[j];toggle(task);save(task.n)})
    $$('[data-arrange]',agenda).forEach((b,j)=>b.onclick=()=>{
      const task=planned[j]
      planEditor(task.block,plan=>{task.block.attrs={...task.block.attrs,plan};save(task.n)})
    })
    $$('[data-meeting]',agenda).forEach((b,j)=>b.onclick=()=>openMeeting(d,events[j]))
  }
  function taskRow(t:Task,j:number){
    const done=!!t.block.attrs?.checked,plan=info(t.block)
    const text=label(t.block),suffix=plan.due===selected?'截止 · ':''
    return `<div class="calendar-task ${done?'done':''}">
      <input type="checkbox" data-check="${j}" aria-label="${esc(text)}" ${done?'checked':''}>
      <button class="task-source" data-cmd="locate" data-id="${t.n.id}" data-bid="${esc(t.block.attrs?.bid)}"><b>${esc(text)}</b><small class="cut">${suffix}${esc([nameOf(t.n),trail(t),progress(t)].filter(Boolean).join(" › "))}</small></button>
      <button class="ib" data-arrange="${j}" title="调整日期与提醒" aria-label="调整日期与提醒">${i('CalendarDays',16)}</button>
    </div>`
  }
  indexNotes();indexTasks()
  if(connected)void readEvents()
  else{paintControls();paintMonth();paintAgenda()}
}

async function chooseSources(refresh:()=>void){
  const sources:{id:string,title:string,selected:boolean}[]=await native('calendarSources')
  const panel=modal(`<h2>显示日历</h2><div class="cal-sources">${sources.map(v=>`<label><input type="checkbox" ${v.selected?'checked':''}>${esc(v.title)}</label>`).join('')}</div><p>选择保存在此 Mac 上，同时用于每日笔记。</p>
    <footer><button data-cmd="cancel">取消</button><button class="primary">应用</button></footer>`,'arrange')
  $('.primary',panel).onclick=async()=>{
    const selected=$$('input',panel).flatMap((el,i)=>(el as HTMLInputElement).checked?[sources[i].id]:[])
    if(!selected.length)return toast('请至少选择一个日历，或关闭日程显示')
    await native('calendarSources','',{selected,all:selected.length===sources.length})
    dismiss();refresh()
  }
}
export async function dailyEvents(d:Desk,date:string,el:HTMLElement){
  if(!connected)return
  const start=new Date(date+'T00:00:00'),end=new Date(start)
  end.setDate(end.getDate()+1)
  try{
    const events:Meeting[]=await native('events','',{start:+start,end:+end})
    if(!el.isConnected||!connected)return
    el.innerHTML=events.map(e=>`<button>${i('CalendarDays',15)}${eventTime(e,date)} <b class="cut">${esc(e.title)}</b><small>${d.live().some(n=>n.meeting===e.id)?'打开笔记':'创建会议笔记'}</small></button>`).join('')
    $$('button',el).forEach((b,j)=>b.onclick=()=>openMeeting(d,events[j]))
  }catch{el.textContent='暂时无法读取日程'}
}
