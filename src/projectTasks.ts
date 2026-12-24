import {ask,modal,$,esc,dismiss,toast} from './ui'
import {doc,fresh,identify,nameOf,dayKey,type Note} from './model'
import {relocation,revision} from './transfers'
import {completed,deepestFirst,hasPendingChild,info,isTaskInbox,meta,moveTask,taskBlock,setMeta,type Tab,type Task} from './taskTree'
import {toggle} from './planner'
import type {Desk} from './main'

export function projectOptions(d:Desk){
  return d.live().filter(n=>!isTaskInbox(n)).map(n=>`<option value="${esc(n.id)}">${esc(nameOf(n))}${n.date?' · '+esc(n.date):''}</option>`).join('')
}
export function appendTask(n:Note,block:Task['block']){
  let list=n.body.content!.at(-1)
  if(list?.type!=='taskList'){
    list=identify({type:'taskList',content:[]})
    n.body.content!.push(list)
  }
  list.content!.push(block)
  identify(n.body)
}
export function groupTask(d:Desk,group:string,tab:Tab,refresh:()=>void){
  const project=d.get(group)
  const now=new Date()
  if(tab==='laterTasks')now.setDate(now.getDate()+1)
  if(tab==='lateTasks')now.setDate(now.getDate()-1)
  const date=group.startsWith('due:')?group.slice(4):group.startsWith('date:')?group.slice(5):['todayTasks','laterTasks','lateTasks'].includes(tab)?dayKey(now):''
  ask('添加到'+(project?'「'+nameOf(project)+'」':'任务收件箱'),'',title=>{
    if(!title.trim())return
    const b=taskBlock(title,date?(tab==='lateTasks'||group.startsWith('due:')?{due:date}:{day:date}):undefined)
    if(group.startsWith('tag:')&&group.slice(4))setMeta(b,{tags:[group.slice(4)]})
    const n=project||fresh(title.slice(0,42),'',doc())
    if(!project){n.taskInbox=true;d.db.notes.unshift(n)}
    appendTask(n,b);d.persist(n);refresh()
  },'任务标题','添加')
}
export function sendTasks(d:Desk,items:Task[],refresh:()=>void){
  const chosen=new Set(items)
  const roots=items.filter(t=>{
    for(let p=t.parent;p;p=p.parent)if(chosen.has(p))return false
    return true
  })
  const panel=modal(`<h2>移动到</h2><p>移动 ${roots.length} 项及其全部子任务</p>
    <select id="moveTo" aria-label="目标文档"><option value="@inbox">任务收件箱</option><option value="@new">新建文档…</option>${projectOptions(d)}</select>
    <input id="moveTitle" hidden placeholder="新文档标题" maxlength="160">
    <footer><button data-cmd="cancel">取消</button><button class="primary">移动</button></footer>`,'arrange')
  const select=$<HTMLSelectElement>('#moveTo',panel),title=$<HTMLInputElement>('#moveTitle',panel)
  select.onchange=()=>{title.hidden=select.value!=='@new';if(!title.hidden)title.focus()}
  $('.primary',panel).onclick=()=>{
    const inbox=select.value==='@inbox',create=inbox||select.value==='@new'
    if(!inbox&&create&&!title.value.trim())return title.focus()
    const dest=create?fresh(inbox?'任务收件箱':title.value.trim(),'',doc()):d.get(select.value)
    if(!dest||!roots.every(t=>t.list.content?.includes(t.block)))return toast('文档已更改，请重新选择',true)
    const change=relocation(d,dest,create)
    if(inbox)dest.taskInbox=true
    if(create)d.db.notes.unshift(dest)
    const list=identify({type:'taskList',content:[]})
    dest.body.content!.push(list)
    // Temporary sentinel only exists during this synchronous operation.
    const anchor=taskBlock('')
    list.content!.push(anchor)
    const target:Task={block:anchor,list,n:dest,container:dest.body,key:'',children:[]}
    for(const t of roots){change.prepare(t.n,t.block);moveTask(t,target,'before')}
    list.content!.pop()
    dismiss();refresh();change.finish()
  }
}
export function cancelTasks(d:Desk,items:Task[],refresh:()=>void){
  const active=items.filter(t=>!completed(t))
  if(!active.length)return toast('所选任务均已结束')
  const repeats=(t:Task)=>!!info(t.block).repeat&&info(t.block).repeat!=='none'&&!info(t.block).spawned
  const recurring=active.some(repeats)
  const panel=modal(`<h2>取消 ${active.length} 项任务？</h2><p>将停止这些任务的提醒，并保留在已完成记录中。还有未完成子任务的上层任务将保留。</p>
    ${recurring?'<select id="stopRepeat"><option value="skip">重复任务仅跳过本次</option><option value="end">终止重复系列</option></select>':''}
    <footer><button data-cmd="cancel">返回</button><button class="primary">取消任务</button></footer>`,'arrange')
  $('.primary',panel).onclick=()=>{
    const skip=recurring&&$<HTMLSelectElement>('#stopRepeat',panel).value==='skip'
    const rev=revision(d)
    let blocked=0
    for(const t of deepestFirst(active)){
      if(hasPendingChild(t.block)){blocked++;continue}
      rev.track(t.n)
      if(!skip&&repeats(t))t.block.attrs={...t.block.attrs,plan:{...info(t.block),repeat:'none'}}
      toggle(t);setMeta(t.block,{...meta(t.block),cancelled:true})
    }
    dismiss();refresh()
    if(blocked===active.length)return toast('请先完成或取消所有子任务')
    rev.commit(blocked?'已保留 '+blocked+' 项仍有未完成子任务的上层任务':'已取消任务')
  }
}
