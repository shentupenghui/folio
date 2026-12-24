import type {Editor,JSONContent} from '@tiptap/core'
import type {Desk} from './main'
import {$,$$,btn,esc,i,dismiss,modal,fail,native,toast} from './ui'
import {uid,dayKey,nameOf,textOf,visit,type Workspace} from './model'
import {alertAt,loadDueTime,dueTime,dueKey,readRegistrations} from './dueReminder'
import {getBlock} from './knowledge'
import {resolveBlock} from './transfers'
import {dayTasks,toggle} from './planner'
import {hasPendingChild,info,label} from './taskTree'

export type Reminder={id:string,title:string,at:string}
type Row={doc:string,block:string,text:string,at:string,when:number,from:string,item?:JSONContent,task?:boolean,automatic?:boolean}
export function reminders(db:Workspace){
  const rows:Row[]=[],now=new Date()
  for(const r of db.reminders||[])rows.push({doc:'@reminders',block:r.id,text:r.title,at:r.at,when:Date.parse(r.at),from:'独立提醒'})
  for(const n of db.notes)if(!n.deleted)visit(n.body,item=>{
    const task=item.type==='taskItem'
    const at=task?!item.attrs?.checked&&alertAt(info(item),dueKey(n.id,item.attrs?.bid),now):item.attrs?.remindAt
    const automatic=task&&!info(item).alert
    if(!at||!item.attrs?.bid)return
    rows.push({doc:n.id,block:item.attrs.bid,text:task?label(item):textOf(item).trim().slice(0,160)||'内容块',from:(automatic?'截止日':task?'任务':'段落')+' · '+nameOf(n),at,when:Date.parse(at),item,task,automatic})
  })
  return rows.filter(r=>Number.isFinite(r.when)).sort((a,b)=>a.when-b.when)
}
let last='',flight:Promise<void>|undefined,notified=false
export function scheduleAlerts(db:Workspace,force=false){
  const now=Date.now()
  const rows=reminders(db).filter(r=>r.when>now).map(({doc,block,when,text,automatic,task})=>({
    doc,block,when,text,task:!!task,key:automatic?dueKey(doc,block):undefined,kind:automatic?'今天截止':task?'待办提醒':'提醒'
  }))
  const stamp=JSON.stringify(rows)
  if(!force&&stamp===last)return flight
  const changed=stamp!==last
  last=stamp
  flight=native('alerts','',{rows}).then(({count,allowed,dueLog})=>{
    readRegistrations(dueLog)
    if(last!==stamp)return
    if(allowed)notified=false
    if(!allowed&&!notified&&rows.length){
      notified=true
      toast('有待发提醒，请在任务页的提醒中心开启系统通知',true)
    }
    if(changed&&allowed&&count<rows.length)toast('系统已安排最近的 '+count+' 个提醒，将自动补充')
  }).catch(e=>{if(last===stamp){last='';fail(e)}})
  return flight
}
export async function refreshPermission(){
  const status=$('#noticeStatus')
  if(!status)return
  const {state,banners,sound}=await native('notificationSettings')
  if(!status.isConnected)return
  const allowed=state==='allowed',denied=state==='denied'
  const action=$<HTMLButtonElement>('#noticeAction')
  status.textContent=denied?'通知已关闭，请在系统设置中允许折页通知':!allowed?'允许系统通知后，待办和提醒才会按时送达':
    !banners?'已获授权，请检查系统的提醒样式':!sound?'通知已开启 · 系统声音已关闭':'通知已开启'
  action.textContent=denied?'系统设置':allowed?'发送测试':'开启通知'
  action.disabled=false
  action.onclick=async()=>{
    try{
      if(denied){
        if(!await native('notificationPanel'))toast('在系统设置 → 通知 → 折页中启用通知')
      }else if(allowed){
        await native('testNotification')
        toast('已安排测试通知，约 3 秒后送达')
      }else{
        await native('askAlerts')
        window.dispatchEvent(new Event('folio-alert-permission'))
      }
    }catch(e){fail(e)}
  }
}
function later(minutes:number){
  const d=new Date(Date.now()+minutes*60000)
  return dayKey(d)+'T'+d.toTimeString().slice(0,5)
}
function edit(title:string,at:string,standalone:boolean,commit:(at:string,title:string)=>void,saveLater?:(title:string)=>void){
  const el=modal(`<h2>${at?'编辑提醒':'新建提醒'}</h2>
    ${standalone?`<input class="field rem-name" placeholder="提醒内容" maxlength="300" value="${esc(title)}">`:`<p class="cut">${esc(title)}</p>`}
    <div class="rem-short">${['20 分钟后','1 小时后','明天此时'].map((v,j)=>`<button data-delay="${[20,60,1440][j]}">${v}</button>`).join('')}</div>
    <input class="field" type="datetime-local" value="${esc(at||later(60))}" required aria-label="提醒时间">
    <footer>${saveLater?'<button id="saveLater">暂不安排</button>':''}${at?'<button class="red remove-rem">移除提醒</button>':''}<button data-cmd="cancel">取消</button><button class="primary">保存</button></footer>`,'edit-rem')
  const input=$<HTMLInputElement>('[type=datetime-local]',el),name=$<HTMLInputElement>('.rem-name',el)
  ;(name||input).focus()
  $$('[data-delay]',el).forEach(b=>b.onclick=()=>input.value=later(Number(b.dataset.delay)))
  if(saveLater)$('#saveLater',el).onclick=()=>{
    if(!name.value.trim())return name.focus()
    dismiss();saveLater(name.value.trim())
  }
  if(at)$('.remove-rem',el).onclick=()=>{dismiss();commit('',title)}
  $('.primary',el).onclick=async()=>{
    if(name&&!name.value.trim())return name.focus()
    if(!(Date.parse(input.value)>Date.now()))return toast('请选择未来时间',true)
    try{
      if(!await native('askAlerts'))return toast('请在系统设置中允许折页通知',true)
      if(el.isConnected){dismiss();commit(input.value,name?.value.trim()||title)}
    }catch(e){fail(e)}
  }
}
export function remindBlock(ed:Editor,bid:string){
  let text='',at=''
  ed.state.doc.descendants(node=>{if(node.attrs.bid===bid){text=node.textContent;at=node.attrs.remindAt||''}})
  edit(text||'当前内容块',at,false,time=>{
    if(ed.isDestroyed)return
    const tr=ed.state.tr
    ed.state.doc.descendants((node,pos)=>{if(node.attrs.bid===bid)tr.setNodeAttribute(pos,'remindAt',time||null)})
    if(tr.steps.length){ed.view.dispatch(tr);toast(time?'已设置段落提醒':'已移除提醒')}
  })
}
let previousTime='09:00'
export function reminderCenter(d:Desk,tab='active'){
  if(dueTime())previousTime=dueTime()
  const root=modal(`<div class="detail-head">${i('Bell',19)}<strong>提醒中心</strong>${btn('X','cancel','关闭')}</div>
    <div class="notice-options">
      <div><span>${i('Bell',14)}<span id="noticeStatus" role="status">正在检查系统通知…</span></span><button id="noticeAction" disabled>检查中</button></div>
      <div><label><input type="checkbox" id="autoDue" ${dueTime()?'checked':''}>截止日当天提醒</label>
        <input type="time" id="defaultDueTime" aria-label="截止日默认提醒时间" value="${previousTime}" ${dueTime()?'':'disabled'}></div>
      <small>单独设过提醒的待办按指定时间通知。只有计划日期的待办不提醒。</small>
    </div>
    <div class="shelf-tabs">${[['active','待提醒'],['saved','暂不安排'],['done','已解决']].map(([v,t])=>`<button data-shelf="${v}" aria-pressed="${v===tab}">${t}</button>`).join('')}</div><div class="rem-list"></div><footer><button class="primary">${i('Plus',15)}新建提醒</button></footer>`,'rem-center')
  void refreshPermission().catch(fail)
  const enabled=$<HTMLInputElement>('#autoDue',root),time=$<HTMLInputElement>('#defaultDueTime',root)
  enabled.onchange=time.onchange=async()=>{
    if(enabled.checked&&(!time.value||!time.validity.valid))return
    const next=enabled.checked?time.value:''
    if(next===dueTime())return
    try{
      const settings=await native('setDueTime',next)
      loadDueTime(settings)
      window.dispatchEvent(new Event('folio-due-change'))
      if(next)await native('askAlerts')
      await scheduleAlerts(d.db,true)
      if(!root.isConnected)return
      if(d.page==='tasks')d.render()
      reminderCenter(d)
    }catch(e){fail(e)}
  }
  const entries=reminders(d.db).filter(r=>!r.automatic||r.at.slice(0,10)>=dayKey())
  const list=$('.rem-list',root)
  const now=Date.now()
  entries.sort((a,b)=>a.when<now&&b.when<now?b.when-a.when:a.when<now?1:b.when<now?-1:a.when-b.when)
  $$('[data-shelf]',root).forEach(b=>b.onclick=()=>reminderCenter(d,b.dataset.shelf))
  const shelf=(d.db.reminderShelf||[]).filter(r=>r.done===(tab==='done'))
  list.innerHTML=tab==='active'?entries.map((r,j)=>`<div class="rem-line">
    <button data-open="${j}"><strong class="cut">${esc(r.text)}</strong><small class="cut">${esc(r.from)}</small></button>
    <button data-change="${j}" class="${r.when<now?'past':''}" title="编辑或移除提醒">${r.when<now?'已过 · ':''}${esc(r.at.replace('T',' '))}${i('PenLine',14)}</button>
    <button data-more="${j}" aria-label="提醒操作">${i('Ellipsis',16)}</button></div>`).join('')||'<p>还没有安排提醒。</p>':
    shelf.map((r,j)=>`<div class="rem-line"><button data-visit="${j}" class="cut">${esc(r.title)}</button><button data-resume="${j}">重新安排</button><button data-trash="${j}">移除</button></div>`).join('')||'<p>这里还没有记录。</p>'
  function change(row?:Row,saved?:SavedReminder){
    const source=row||saved
    edit(row?.text||saved?.title||'',row?.at||'',!source||source.doc==='@reminders',(at,title)=>{
      if(!apply(d,source||{doc:'@reminders',block:uid()},at,title))return toast('原任务已结束或内容已移除',true)
      if(saved)remove(saved)
      reminderCenter(d)
    },source?undefined:title=>{
      ;(d.db.reminderShelf??=[]).unshift({id:uid(),title,doc:'@reminders',block:uid(),done:false})
      d.persist()
      reminderCenter(d,'saved')
    })
  }
  function remove(r:SavedReminder){
    d.db.reminderShelf=d.db.reminderShelf?.filter(s=>s.id!==r.id)
    d.persist()
  }
  $('.primary',root).onclick=()=>change()
  $$('[data-visit]',list).forEach((b,j)=>b.onclick=()=>{
    const r=shelf[j]
    if(r.doc==='@reminders')change(undefined,r)
    else {dismiss();d.jump(r.doc,r.block)}
  })
  $$('[data-resume]',list).forEach((b,j)=>b.onclick=()=>change(undefined,shelf[j]))
  $$('[data-trash]',list).forEach((b,j)=>b.onclick=()=>{remove(shelf[j]);reminderCenter(d,tab)})
  $$('[data-open]',list).forEach((b,j)=>b.onclick=()=>{const row=entries[j];if(row.item){dismiss();d.jump(row.doc,row.block)}else change(row)})
  $$('[data-change]',list).forEach((b,j)=>b.onclick=()=>change(entries[j]))
  $$('[data-more]',list).forEach((b,j)=>b.onclick=()=>{
    const r=entries[j]
    const panel=modal(`<h2 class="cut">${esc(r.text)}</h2><div class="shelf-ops">${[
      ['later','10 分钟后'],['evening','今晚 20:00'],['morning','明早 09:00'],['save','暂不安排'],['resolve','标记提醒已解决'],...(r.task?[['complete','完成待办']]:[])
    ].map(([k,v])=>`<button data-action="${k}">${v}</button>`).join('')}</div><footer><button id="shelfBack">返回</button></footer>`,'shelf-panel')
    $('#shelfBack',panel).onclick=()=>reminderCenter(d)
    $$('[data-action]',panel).forEach(el=>el.onclick=async()=>{
      const action=el.dataset.action!
      if(await alertAction(d,{doc:r.doc,block:r.block,action,when:String(r.when)}))reminderCenter(d,action==='save'?'saved':action==='resolve'?'done':'active')
    })
  })
}

export type SavedReminder={id:string,title:string,doc:string,block:string,done:boolean}
type Source={doc:string,block:string}
function apply(d:Desk,src:Source,at:string,title:string,complete=false,snooze=false){
  if(src.doc==='@reminders'){
    if(complete)return false
    const data=d.db.reminders=(d.db.reminders||[]).filter(r=>r.id!==src.block)
    if(at)data.push({id:src.block,title,at})
    d.persist()
    return true
  }
  const {target,block}=resolveBlock(d.db,src.doc,src.block)
  const n=d.get(target),item=n&&getBlock(n,block)
  if(!n||!item?.attrs)return false
  const task=item.type==='taskItem'
  if(task&&item.attrs.checked||complete&&!task)return false
  if(complete&&hasPendingChild(item)){toast('请先完成或取消所有子任务');return false}
  const attr=complete?'checked':task?'plan':'remindAt'
  const plan=info(item)
  const prior=plan.deferred&&plan.deferred.at===plan.alert?plan.deferred:plan
  const deferred=snooze?{at,alert:prior.alert,quiet:prior.quiet}:undefined
  const value=complete?true:task?{...plan,alert:at,quiet:!at,deferred}:at||null
  if(d.current()===n&&d.ed){
    const ed=d.ed,tr=ed.state.tr
    ed.state.doc.descendants((node,pos)=>{
      if(node.attrs.bid===block)tr.setNodeAttribute(pos,attr,value)
    })
    if(!tr.steps.length)return false
    ed.view.dispatch(tr)
  }else{
    if(complete){
      const t=d.tasks([n]).find(t=>t.block===item)
      if(!t)return false
      toggle(t)
    }else item.attrs[attr]=value
    d.persist(n)
    const active=d.current()
    if(active){
      d.sidebar()
      if(active.date)dayTasks(d,active.date)
    }else if(!$('.dialog:not(.shelf-panel):not(.rem-center)'))d.render()
  }
  return true
}

export async function alertAction(d:Desk,info:Source&{action:string,when?:string}){
  const {action}=info
  if(action==='open'){d.jump(info.doc,info.block);return true}
  if(!['complete','later','evening','morning','save','resolve'].includes(action))return false
  try{
    if(!await native('flushPanes'))throw Error('请先保存其他窗口中的修改')
    const {target,block}=resolveBlock(d.db,info.doc,info.block)
    const r=reminders(d.db).find(v=>v.doc===target&&v.block===block&&v.when===Number(info.when))
    if(!r){toast('提醒已经处理或改期',true);return false}
    const save=action==='save'||action==='resolve'
    let at=''
    if(action==='later'){
      const t=new Date(Date.now()+600000)
      at=dayKey(t)+'T'+t.toTimeString().slice(0,8)
    }else if(action==='evening'||action==='morning'){
      const date=new Date()
      if(action==='morning')date.setDate(date.getDate()+1)
      at=dayKey(date)+(action==='morning'?'T09:00':'T20:00')
      if(Date.parse(at)<=Date.now()){toast('今晚 20:00 已过，请选择其他时间');return false}
    }
    if(!apply(d,r,at,r.text,action==='complete',!!at))return false
    if(save){
      ;(d.db.reminderShelf??=[]).unshift({id:uid(),title:r.text,doc:r.doc,block:r.block,done:action==='resolve'})
      d.persist()
    }
    if(!await d.flushNotes())return false
    await scheduleAlerts(d.db)
    if($('.rem-center'))reminderCenter(d)
    toast(at?'已改为 '+at.slice(0,16).replace('T',' '):save?'已更新提醒':'待办已完成')
    return true
  }catch(e){fail(e);return false}
}
