import {alertAt,needsDuePermission,dueTime,requestDueAlerts} from './dueReminder'
import {dayKey} from './model'
import {repeatText,type Plan} from './taskTree'
import {$,$$,btn,dismiss,esc,i,modal,native} from './ui'

type Field='day'|'due'
const fields={day:'计划日期',due:'截止日期'}
const noon=(key:string)=>new Date(key+'T12:00:00')
function move(key:string,days:number){
  const date=noon(key)
  date.setDate(date.getDate()+days)
  return dayKey(date)
}
const minutesFromNow=(n:number)=>new Date(Date.now()+n*60000)
const localTime=(date:Date)=>dayKey(date)+'T'+date.toTimeString().slice(0,5)
function describe(key:string){
  const today=dayKey(),date=noon(key)
  const prefix=key===today?'今天 · ':key===move(today,1)?'明天 · ':key.slice(0,4)!==today.slice(0,4)?date.getFullYear()+'年':''
  return prefix+(date.getMonth()+1)+'月'+date.getDate()+'日'
}
function dateControl(field:Field){
  return `<div class="pick-field ${field}">
    <button data-field="${field}"><span>${i(field==='day'?'CalendarDays':'Flag',14)}${fields[field]}</span><strong></strong></button>
    <button data-clear="${field}" aria-label="清除${fields[field]}">${i('X',13)}</button>
  </div>`
}

export function openTaskPicker(title:string,original:Plan,plans:Record<string,string>,update:(plan:Plan)=>void,nested=false,notificationKey?:string){
  let draft={...original}
  let field:Field=original.due&&!original.day?'due':'day'
  let cursor=draft[field]||dayKey()
  let months=false
  const el=modal(`<div class="pick-title"><h2 id="pick-title" title="${esc(title)}">${esc(title)}</h2>${btn('X','cancel','关闭',17)}</div>
    <div class="pick-fields">${dateControl('day')}${dateControl('due')}</div>
    <div class="pick-bar">
      <button class="pick-month" aria-live="polite"></button>
      <button data-short="today">今天</button><button data-short="tomorrow">明天</button><button data-short="monday">下周一</button>
      <button class="ib" data-shift="-1">${i('ChevronLeft',16)}</button><button class="ib" data-shift="1">${i('ChevronRight',16)}</button>
    </div>
    <div class="pick-grid" role="group"></div>
    <div class="pick-options">
      <div class="pick-alarm">
        <button class="pick-row" aria-expanded="false" aria-controls="alarm-options">${i('Bell',16)}提醒<span></span>${i('ChevronRight',14)}</button>
        <div id="alarm-options" role="group" aria-label="设置提醒" hidden>
          <button data-delay="20">20 分钟后</button><button data-delay="60">1 小时后</button>
          <button data-morning></button>
          <div class="pick-time"><input type="datetime-local" aria-label="自定义提醒时间" required><button data-set>设定</button></div>
          <button data-automatic>按截止日提醒</button><button data-forget>移除提醒</button>
          <div class="pick-warning" role="alert"></div>
        </div>
      </div>
      <label class="pick-row">${i('Repeat2',16)}重复<span></span>${i('ChevronsUpDown',14)}
        <select aria-label="重复" id="repeat">${Object.entries(plans).map(([k,s])=>`<option value="${k}">${s}</option>`).join('')}</select>
      </label>
      <div class="repeat-custom" hidden>每<input type="number" min="1" max="999" step="1" aria-label="重复间隔">
        <select aria-label="周期单位"><option value="day">天</option><option value="week">周</option><option value="month">个月</option><option value="year">年</option></select>
        <select aria-label="重复星期">${[1,2,3,4,5,6,0].map(n=>`<option value="${n}">星期${'日一二三四五六'[n]}</option>`).join('')}</select>
      </div>
    </div>
    <div class="pick-warning" role="alert"></div>
    <div class="pick-actions"><button class="reset">清除安排</button><button class="primary">完成</button></div>`,'planbox',nested)
  el.setAttribute('aria-labelledby','pick-title')
  const grid=$('.pick-grid',el),month=$('.pick-month',el),warning=$(':scope > .pick-warning',el)
  const repeat=$<HTMLSelectElement>('#repeat',el),done=$<HTMLButtonElement>('.primary',el)
  const alarm=$('.pick-alarm .pick-row',el),options=$('#alarm-options',el),time=$<HTMLInputElement>('input',options)
  const custom=$('.repeat-custom',el),interval=$<HTMLInputElement>('input',custom)
  const [unit,weekday]=$$('select',custom) as HTMLSelectElement[]
  const reset=$<HTMLButtonElement>('.reset',el)
  const hasPlan=()=>Boolean(draft.day||draft.due||draft.alert||(draft.repeat&&draft.repeat!=='none'))
  const invalidRange=()=>draft.day&&draft.due&&draft.due<draft.day

  function drawCalendar(){
    const date=noon(cursor),y=date.getFullYear(),m=date.getMonth()
    const first=new Date(y,m,1,12),today=dayKey()
    month.innerHTML=y+'年'+(months?'':(m+1)+'月')+i('ChevronDown',13)
    month.setAttribute('aria-expanded',String(months))
    for(const button of $$('[data-shift]',el)){
      const label=(button.dataset.shift==='1'?'下':'上')+(months?'一年':'个月')
      button.setAttribute('aria-label',label)
      button.title=label
    }
    grid.setAttribute('aria-label',fields[field]+' · '+month.textContent)
    grid.classList.toggle('months',months)
    if(months){
      grid.innerHTML=Array.from({length:12},(_,k)=>`<button data-month="${k+1}" aria-pressed="${m===k}">${k+1}月</button>`).join('')
      return
    }
    const offset=(first.getDay()+6)%7
    const start=move(dayKey(first),-offset)
    const weeks=Math.ceil((offset+new Date(y,m+1,0).getDate())/7)
    grid.style.setProperty('--weeks',String(weeks))
    const {day,due}=draft
    let html=[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')
    for(let j=0;j<weeks*7;j++){
      const key=move(start,j),d=noon(key)
      const edge=key===draft[field]?field:key===day?'day':key===due?'due':''
      const range=day&&due&&day<due&&key>=day&&key<=due
      const classes=[edge,d.getMonth()!==m?'adjacent':'',range?'in-range':''].join(' ')
      const label=key+(key===day?' 计划日期':'')+(key===due?' 截止日期':'')
      html+=`<button class="${classes}" data-date="${key}" tabindex="${key===cursor?0:-1}" aria-label="${esc(label)}"
        ${key===today?'aria-current="date"':''} aria-pressed="${key===draft[field]}"><span>${d.getDate()}</span></button>`
    }
    grid.innerHTML=html
  }
  function render(){
    for(const key of ['day','due'] as const){
      const button=$('[data-field='+key+']',el),value=draft[key]
      button.setAttribute('aria-pressed',String(key===field))
      $('strong',button).textContent=value?describe(value):'未设置'
      $('[data-clear='+key+']',el).hidden=!value
    }
    repeat.value=draft.repeat||'none'
    custom.hidden=repeat.value!=='custom'
    if(!custom.hidden){
      if(document.activeElement!==interval)interval.value=String(draft.interval??1)
      unit.value=draft.unit||'day'
      weekday.hidden=unit.value!=='week'
      weekday.value=String(draft.weekday??noon(draft.day||draft.due||dayKey()).getDay())
    }
    $('label.pick-row span',el).textContent=repeatText(draft)
    repeat.parentElement!.classList.toggle('configured',repeat.value!=='none')
    const when=alertAt(draft,notificationKey)
    const soon=needsDuePermission(draft,original)&&Date.parse(alertAt(draft))<=Date.now()
    $('span',alarm).textContent=soon?'约 1 分钟后':when?(draft.alert?describe(when.slice(0,10)):'截止日')+' '+when.slice(11,16):draft.quiet?'不提醒':'未设置'
    alarm.classList.toggle('configured',!!when)
    reset.disabled=!hasPlan()
    warning.textContent=invalidRange()?'截止日期不能早于计划日期':''
    done.disabled=!!invalidRange()
    drawCalendar()
  }
  function select(key:string){
    draft[field]=cursor=key
    months=false
    render()
  }
  function shift(amount:number){
    const date=noon(cursor),n=date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth()+amount)
    date.setDate(Math.min(n,new Date(date.getFullYear(),date.getMonth()+1,0).getDate()))
    cursor=dayKey(date)
    drawCalendar()
  }
  grid.onkeydown=e=>{
    const step=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7} as Record<string,number>)[e.key]
    if(months||!step)return
    e.preventDefault()
    cursor=move(cursor,step)
    drawCalendar()
    $('[tabindex="0"]',grid).focus()
  }

  let editingTime=false
  time.oninput=()=>{editingTime=true}
  function showAlarm(open:boolean){
    editingTime=false
    options.hidden=!open
    alarm.setAttribute('aria-expanded',String(open))
    if(!open)return
    alarm.focus()
    $('.pick-warning',options).textContent=''
    const today=dayKey(),planned=draft.day||draft.due
    const morning=planned&&planned>today?planned:move(today,1)
    const shortcut=$('[data-morning]',options)
    shortcut.dataset.morning=morning+'T09:00'
    shortcut.textContent=(morning===move(today,1)?'明天':draft.day?'计划日':'截止日')+'上午 9:00'
    const auto=$('[data-automatic]',options)
    auto.hidden=!(draft.due&&dueTime()&&(draft.quiet||draft.alert))
    auto.textContent='按截止日 '+dueTime()+' 提醒'
    $('[data-forget]',options).hidden=!alertAt(draft)
    time.value=draft.alert||(planned&&planned>today?shortcut.dataset.morning:localTime(minutesFromNow(60)))
  }
  function setAlarm(value:string){
    if(value&&!(new Date(value).getTime()>Date.now())){
      $('.pick-warning',options).textContent='请选择未来的时间'
      return
    }
    if(value)delete draft.quiet
    else draft.quiet=true
    draft.alert=value
    showAlarm(false)
    render()
    alarm.focus()
  }
  repeat.onchange=()=>{
    draft.repeat=repeat.value
    delete draft.unit;delete draft.weekday;delete draft.interval
    if(repeat.value==='custom'){draft.interval=2;draft.unit='week';draft.weekday=noon(draft.day||draft.due||dayKey()).getDay()}
    render()
  }
  function updatePattern(){
    draft.unit=unit.value;draft.interval=Number(interval.value)
    draft.weekday=unit.value==='week'?Number(weekday.value):undefined
    render()
  }
  interval.oninput=updatePattern;unit.onchange=weekday.onchange=updatePattern
  function closeAlarmOutside(e:Event){
    if(!options.hidden&&!(e.target as Element).closest('.pick-alarm,.pick-actions .primary'))showAlarm(false)
  }
  el.onmousedown=closeAlarmOutside
  el.onkeydown=e=>{
    if(e.key==='Escape'&&!options.hidden){
      e.stopPropagation();e.preventDefault();showAlarm(false);alarm.focus()
    }else if(e.key==='Enter'&&e.target===time){
      e.preventDefault();if(time.reportValidity())setAlarm(time.value)
    }else if(e.key==='Tab'){
      const focusable=$$('button:not(:disabled),input,select',el).filter(b=>b.tabIndex>=0&&b.offsetWidth)
      const first=focusable[0],last=focusable[focusable.length-1]
      if(e.shiftKey&&e.target===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&e.target===last){e.preventDefault();first.focus()}
    }
  }
  el.addEventListener('focusin',closeAlarmOutside)
  el.onclick=e=>{
    const target=(e.target as Element).closest('button')
    if(!target)return
    const data=target.dataset
    if(data.field||data.clear){
      field=(data.field||data.clear) as Field
      if(data.clear)delete draft[field]
      cursor=draft[field]||draft.day||draft.due||cursor
      months=false
      render()
    }else if(data.date)select(data.date)
    else if(data.short){
      const today=dayKey()
      select(move(today,data.short==='today'?0:data.short==='tomorrow'?1:7-(noon(today).getDay()+6)%7))
    }else if(target===month){months=!months;drawCalendar()}
    else if(data.shift)shift(Number(data.shift)*(months?12:1))
    else if(data.month){months=false;shift(Number(data.month)-noon(cursor).getMonth()-1)}
    else if(target===alarm)showAlarm(options.hidden)
    else if(data.delay)setAlarm(localTime(minutesFromNow(Number(data.delay))))
    else if(data.morning)setAlarm(data.morning)
    else if(data.set!==undefined&&time.reportValidity())setAlarm(time.value)
    else if(data.automatic!==undefined){
      draft.quiet=false;delete draft.alert
      showAlarm(false);render();alarm.focus()
    }
    else if(data.forget!==undefined)setAlarm('')
    else if(target===reset){
      draft={};field='day';cursor=dayKey();months=false
      render()
    }
    if(target.matches('[data-date],[data-month]'))$('[tabindex="0"]',grid)?.focus()
  }
  done.onclick=async()=>{
    if(invalidRange()||done.disabled)return
    if(!custom.hidden&&(!interval.value||!interval.reportValidity())){interval.focus();return}
    if(editingTime){
      if(!time.reportValidity())return
      setAlarm(time.value)
      if(!options.hidden)return
    }
    showAlarm(false)
    const next:Plan={...draft}
    if(next.day!==original.day||(!next.day&&next.due!==original.due)||next.repeat!==original.repeat||next.unit!==original.unit)delete next.anchor
    if(next.alert&&next.alert!==original.alert){
      if(!(new Date(next.alert).getTime()>Date.now())){
        warning.textContent='请选择未来的提醒时间'
        return
      }
      el.inert=true
      try{
        if(!await native('askAlerts')){
          warning.textContent='请在系统设置中允许通知，或移除提醒'
          return
        }
      }catch{
        warning.textContent='无法启用通知，请稍后重试'
        return
      }finally{el.inert=false}
      if(!el.isConnected)return
    }
    const request=needsDuePermission(next,original)
    dismiss()
    update(hasPlan()?next:{})
    if(request)requestDueAlerts()
  }
  render()
  $('[data-field='+field+']',el).focus()
}
