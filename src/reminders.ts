import type {Editor,JSONContent} from '@tiptap/core'
import type {Desk} from './main'
import {$,$$,btn,esc,i,dismiss,modal,fail,native,toast} from './ui'
import {uid,dayKey,nameOf,textOf,visit,type Workspace} from './model'
import {info,label} from './taskTree'

export type Reminder={id:string,title:string,at:string}
type Row={doc:string,block:string,text:string,at:string,when:number,from:string,item?:JSONContent,task?:boolean}
export function reminders(db:Workspace){
  const rows:Row[]=[]
  for(const r of db.reminders||[])rows.push({doc:'@reminders',block:r.id,text:r.title,at:r.at,when:Date.parse(r.at),from:'独立提醒'})
  for(const n of db.notes)if(!n.deleted)visit(n.body,item=>{
    const task=item.type==='taskItem'
    const at=task?!item.attrs?.checked&&info(item).alert:item.attrs?.remindAt
    if(!at||!item.attrs?.bid)return
    rows.push({doc:n.id,block:item.attrs.bid,text:task?label(item):textOf(item).trim().slice(0,160)||'内容块',from:(task?'任务':'段落')+' · '+nameOf(n),at,when:Date.parse(at),item,task})
  })
  return rows.filter(r=>Number.isFinite(r.when)).sort((a,b)=>a.when-b.when)
}
let last=''
export function scheduleAlerts(db:Workspace){
  const rows=reminders(db).filter(r=>r.when>Date.now()).map(({doc,block,when,text})=>({doc,block,when,text}))
  const stamp=JSON.stringify(rows)
  if(stamp===last)return
  last=stamp
  native('alerts','',{rows}).then(n=>{if(n<rows.length&&last===stamp)toast('系统已安排最近的 '+n+' 个提醒')}).catch(e=>{last='';fail(e)})
}
function later(minutes:number){
  const d=new Date(Date.now()+minutes*60000)
  return dayKey(d)+'T'+d.toTimeString().slice(0,5)
}
function edit(title:string,at:string,standalone:boolean,commit:(at:string,title:string)=>void){
  const el=modal(`<h2>${at?'编辑提醒':'新建提醒'}</h2>
    ${standalone?`<input class="field rem-name" placeholder="提醒内容" maxlength="300" value="${esc(title)}">`:`<p class="cut">${esc(title)}</p>`}
    <div class="rem-short">${['20 分钟后','1 小时后','明天此时'].map((v,j)=>`<button data-delay="${[20,60,1440][j]}">${v}</button>`).join('')}</div>
    <input class="field" type="datetime-local" value="${esc(at||later(60))}" required aria-label="提醒时间">
    <footer>${at?'<button class="red remove-rem">移除提醒</button>':''}<button data-cmd="cancel">取消</button><button class="primary">保存</button></footer>`,'edit-rem')
  const input=$<HTMLInputElement>('[type=datetime-local]',el),name=$<HTMLInputElement>('.rem-name',el)
  ;(name||input).focus()
  $$('[data-delay]',el).forEach(b=>b.onclick=()=>input.value=later(Number(b.dataset.delay)))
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
export function reminderCenter(d:Desk){
  const root=modal(`<div class="detail-head">${i('Bell',19)}<strong>提醒中心</strong>${btn('X','cancel','关闭')}</div>
    <div class="rem-list"></div><footer><button class="primary">${i('Plus',15)}新建提醒</button></footer>`,'rem-center')
  const entries=reminders(d.db)
  const list=$('.rem-list',root)
  const now=Date.now()
  entries.sort((a,b)=>a.when<now&&b.when<now?b.when-a.when:a.when<now?1:b.when<now?-1:a.when-b.when)
  list.innerHTML=entries.map((r,j)=>`<div class="rem-line">
    <button data-open="${j}"><strong class="cut">${esc(r.text)}</strong><small class="cut">${esc(r.from)}</small></button>
    <button data-change="${j}" class="${r.when<now?'past':''}" title="编辑或移除提醒">${r.when<now?'已过 · ':''}${esc(r.at.replace('T',' '))}${i('PenLine',14)}</button></div>`).join('')||'<p>可在内容块菜单里添加提醒，也可以在这里新建独立提醒。</p>'
  function change(row?:Row){
    edit(row?.text||'',row?.at||'',!row?.item,(at,title)=>{
      if(row?.item){
        const n=d.get(row.doc)
        if(!n)return toast('原文档已移除',true)
        if(d.current()===n&&d.ed){
          const ed=d.ed,tr=ed.state.tr
          ed.state.doc.descendants((node,pos)=>{
            if(node.attrs.bid!==row.block)return
            if(row.task)tr.setNodeAttribute(pos,'plan',{...node.attrs.plan,alert:at})
            else tr.setNodeAttribute(pos,'remindAt',at||null)
          })
          if(tr.steps.length)ed.view.dispatch(tr)
        }else{
          visit(n.body,b=>{
            if(b.attrs?.bid!==row.block)return
            if(row.task)b.attrs!.plan={...info(b),alert:at}
            else b.attrs!.remindAt=at||null
          })
          d.persist(n);d.render()
        }
      }else{
        const data=d.db.reminders=(d.db.reminders||[]).filter(r=>r.id!==row?.block)
        if(at)data.push({id:row?.block||uid(),title,at})
        d.persist()
      }
      reminderCenter(d)
    })
  }
  $('.primary',root).onclick=()=>change()
  $$('[data-open]',list).forEach((b,j)=>b.onclick=()=>{const row=entries[j];if(row.item){dismiss();d.jump(row.doc,row.block)}else change(row)})
  $$('[data-change]',list).forEach((b,j)=>b.onclick=()=>change(entries[j]))
}
