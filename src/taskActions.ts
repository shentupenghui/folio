import {$,$$,btn,dismiss,esc,fail,i,modal,native,toast} from './ui'
import {dayKey,identify,p,type Note} from './model'
import {needsDuePermission,requestDueAlerts} from './dueReminder'
import {inboxNote,info,meta,setMeta,taskBlock,type Task} from './taskTree'
import type {Desk} from './main'

export function batchPlan(items:Task[],save:()=>void,offset?:number){
  const keys=['day','due','alert'] as const
  const panel=modal(`<h2>安排 ${items.length} 个任务</h2>
    ${keys.map((key,j)=>`<label class="batch-date" data-key="${key}">${['计划日期','截止日期','提醒时间'][j]}
      <select aria-label="${['计划','截止','提醒'][j]}操作"><option value="keep">保留原值</option><option value="set">改为</option><option value="clear">清除</option></select>
      <input type="${j===2?'datetime-local':'date'}" aria-label="新${['计划日期','截止日期','提醒时间'][j]}" value="${dayKey()+(j===2?'T09:00':'')}" disabled></label>`).join('')}
    <p class="batch-hint">保留每个任务的重复规则。已结束的任务不会发送提醒。</p><div class="batch-error" role="alert"></div>
    <footer><button data-cmd="cancel">取消</button><button class="primary" disabled>应用</button></footer>`,'batch-panel')
  const done=$<HTMLButtonElement>('.primary',panel)
  const controls=keys.map(key=>({key,mode:$<HTMLSelectElement>(`[data-key=${key}] select`,panel),value:$<HTMLInputElement>(`[data-key=${key}] input`,panel)}))
  function validate(){
    for(const c of controls)c.value.disabled=c.mode.value!=='set'
    const next=items.map(t=>{
      const a={...info(t.block)}
      for(const {key,mode,value} of controls){
        if(mode.value==='clear')delete a[key]
        if(mode.value==='set')a[key]=value.value
      }
      if(controls[2].mode.value==='clear')a.quiet=true
      if(controls[2].mode.value==='set')delete a.quiet
      if((a.day||a.due)!==(info(t.block).day||info(t.block).due))delete a.anchor
      return a
    })
    const invalid=next.filter(a=>a.day&&a.due&&a.day>a.due).length
    $('.batch-error',panel).textContent=invalid?`${invalid} 个任务的截止日会早于计划日，请调整日期。`:''
    const past=controls[2].mode.value==='set'&&Date.parse(controls[2].value.value)<=Date.now()
    if(past)$('.batch-error',panel).textContent='请选择未来的提醒时间'
    done.disabled=past||!!invalid||controls.every(c=>c.mode.value==='keep')||controls.some(c=>!c.value.disabled&&!c.value.value)
    return next
  }
  if(offset!==undefined){
    const day=new Date();day.setDate(day.getDate()+offset)
    controls[0].mode.value='set';controls[0].value.value=dayKey(day);validate()
  }
  panel.onchange=validate
  done.onclick=async()=>{
    const next=validate()
    if(done.disabled)return
    if(controls[2].mode.value==='set'){
      try{
        if(!await native('askAlerts'))return toast('请在系统设置中允许通知',true)
      }catch(e){return fail(e)}
      if(!panel.isConnected)return
    }
    if(next.some((a,j)=>!items[j].block.attrs?.checked&&needsDuePermission(a,info(items[j].block))))requestDueAlerts()
    items.forEach((t,j)=>t.block.attrs={...t.block.attrs,plan:next[j]})
    dismiss();save()
  }
}

type Reminder={id:string,title:string,list:string,notes:string,due:string,time:string}
export async function importReminders(d:Desk,added:(notes:Note[])=>void){
  const el=modal(`<div class="detail-head">${i('ListChecks',20)}<strong>Apple 提醒事项</strong>${btn('X','cancel','关闭')}</div>
    <p>选择未完成的提醒，将标题、备注和到期时间复制到任务收件箱。不会修改系统原件，也不会重复发送通知。</p>
    <div class="rem-filter"><select aria-label="列表"><option value="">全部列表</option></select><button disabled>全选</button></div>
    <div class="rem-items">正在读取…</div>
    <footer><button data-cmd="cancel">取消</button><button class="primary" disabled>导入</button></footer>`,'reminders')
  const list=$('.rem-items',el),filter=$<HTMLSelectElement>('select',el),save=$<HTMLButtonElement>('.primary',el)
  const all=$<HTMLButtonElement>('.rem-filter button',el)
  let rows:Reminder[]
  try{rows=await native('reminders')}catch(error){
    list.textContent='无法读取提醒事项。请在系统设置的「隐私与安全性 → 提醒事项」中允许折页访问。'
    if(el.isConnected)fail(error)
    return
  }
  if(!el.isConnected)return
  const existing=()=>new Set(d.tasks().map(t=>meta(t.block).apple).filter(Boolean))
  const imported=existing(),selected=new Set<string>()
  rows=[...new Map(rows.filter(r=>r.id).map(r=>[r.id,r])).values()]
  for(const title of new Set(rows.map(r=>r.list)))filter.add(new Option(title,title))
  const shown=()=>rows.filter(r=>!filter.value||r.list===filter.value)
  function state(){
    const candidates=shown().filter(r=>!imported.has(r.id))
    all.disabled=!candidates.length
    all.textContent=candidates.length&&candidates.every(r=>selected.has(r.id))?'取消全选':'全选'
    save.disabled=!selected.size
    save.textContent=selected.size?'导入 '+selected.size+' 项':'导入'
  }
  function draw(){
    const visible=shown()
    list.innerHTML=visible.map(r=>`<label><input type="checkbox" ${selected.has(r.id)?'checked':''} ${imported.has(r.id)?'disabled':''}>
      <span>${esc(r.title)}<small>${esc([r.list,r.due,r.time,imported.has(r.id)?'已导入':''].filter(Boolean).join(' · '))}</small></span></label>`).join('')||'没有未完成的提醒事项'
    $$('input',list).forEach((b,j)=>b.onchange=()=>{
      const id=visible[j].id
      if((b as HTMLInputElement).checked)selected.add(id);else selected.delete(id)
      state()
    })
    state()
  }
  all.onclick=()=>{
    const pick=all.textContent==='全选'
    for(const r of shown())if(!imported.has(r.id))pick?selected.add(r.id):selected.delete(r.id)
    draw()
  }
  filter.onchange=draw
  save.onclick=()=>{
    const seen=existing()
    const notes=rows.filter(r=>selected.has(r.id)&&!seen.has(r.id)).map(r=>{
      const title=r.title.trim()||'未命名提醒'
      const b=taskBlock(title,r.due?{due:r.due,quiet:true}:undefined)
      setMeta(b,{apple:r.id})
      const note=[r.notes,r.time&&'原到期时间 '+r.time].filter(Boolean).join('\n')
      if(note){
        const paragraph=p()
        paragraph.content=note.split(/\r?\n/).flatMap((line,j)=>[...(j?[{type:'hardBreak'}]:[]),...p(line).content||[]])
        b.content!.push(identify(paragraph))
      }
      return inboxNote(title,b)
    })
    dismiss()
    if(!notes.length)return toast('已导入这些提醒事项')
    added(notes)
    toast('已导入 '+notes.length+' 个任务')
  }
  draw()
}
