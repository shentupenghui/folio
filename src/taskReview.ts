import type {Desk} from './main'
import {identify,nameOf,visit} from './model'
import {completed,info,label,meta,trail,type Task} from './taskTree'
import {revision} from './transfers'
import {$,$$,btn,dismiss,esc,i,modal,toast} from './ui'
import {folderChain} from './knowledge'

export function duplicateTasks(d:Desk,items:Task[],refresh:()=>void){
  const chosen=new Set(items)
  const roots=items.filter(t=>{
    for(let a=t.parent;a;a=a.parent)if(chosen.has(a))return false
    return true
  })
  if(!roots.length||roots.some(t=>!t.list.content?.includes(t.block)||d.get(t.n.id)!==t.n))return toast('请重新选择任务')
  const rev=revision(d)
  for(const t of roots){
    rev.track(t.n)
    const copy=identify(structuredClone(t.block),true)
    visit(copy,b=>{
      if(!b.attrs)return
      delete b.attrs.remindAt
      if(b.type!=='taskItem')return
      const plan={...info(b)},todo={...meta(b)}
      delete plan.spawned;delete plan.deferred;delete plan.alert
      delete todo.finishedAt;delete todo.cancelled;delete todo.apple
      Object.assign(b.attrs,{checked:false,todo,plan:{...plan,quiet:true}})
    })
    const list=t.list.content!
    list.splice(list.indexOf(t.block)+1,0,copy)
  }
  refresh();rev.commit('已复制 '+roots.length+' 组任务，副本提醒已静音')
}

export function review(d:Desk){
  const all=d.tasks(),start=new Date()
  start.setHours(0,0,0,0);start.setDate(start.getDate()-(start.getDay()||7)+1)
  const end=new Date(start);end.setDate(start.getDate()+7)
  const notes=[...new Set(all.map(t=>t.n))]
  const root=modal(`<header class="detail-head"><strong>任务回顾</strong>${btn('X','cancel','关闭')}</header>
    <select aria-label="项目范围"><option value="">全部项目</option>${d.db.folders.map(f=>`<option value="f:${f.id}">文件夹 · ${esc(f.name)}</option>`).join('')}${notes.map(n=>`<option value="n:${n.id}">${esc(nameOf(n))}</option>`).join('')}</select>
    <p>本周一至周日 · 子任务单独计数</p><div class="review-tabs"></div><div class="review-rows"></div>`,'task-review')
  const select=$<HTMLSelectElement>('select',root)
  let mode=0
  function paint(){
    const scope=select.value
    const tasks=all.filter(t=>!scope||scope==='n:'+t.n.id||folderChain(d.db,t.n.folder).some(f=>'f:'+f.id===scope))
    const finished=tasks.filter(completed).sort((a,b)=>(meta(b.block).finishedAt||0)-(meta(a.block).finishedAt||0))
    const week=finished.filter(t=>{const at=meta(t.block).finishedAt||0;return at>=+start&&at<+end})
    const groups=[week.filter(t=>!meta(t.block).cancelled),week.filter(t=>meta(t.block).cancelled),tasks.filter(t=>!completed(t)),finished.filter(t=>!meta(t.block).cancelled)]
    $('.review-tabs',root).innerHTML=['本周完成','本周取消','剩余','累计完成'].map((v,j)=>`<button aria-pressed="${mode===j}">${v} <b>${groups[j].length}</b></button>`).join('')
    $$('.review-tabs button',root).forEach((b,j)=>b.onclick=()=>{mode=j;paint()})
    const list=groups[mode],rows=$('.review-rows',root)
    rows.innerHTML=list.map(t=>{
      const stamp=meta(t.block).finishedAt
      return `<button><b class="cut">${esc(label(t.block))}</b><small class="cut">${esc([nameOf(t.n),trail(t),stamp&&new Date(stamp).toLocaleString()].filter(Boolean).join(' › '))}</small>${i('ChevronRight',14)}</button>`
    }).join('')||'<p>该范围内暂无记录</p>'
    $$('button',rows).forEach((b,j)=>b.onclick=()=>{dismiss();d.jump(list[j].n.id,list[j].block.attrs?.bid)})
  }
  select.onchange=paint;paint()
}
