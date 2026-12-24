import { $, $$, i, esc, btn, modal, toast, dismiss, native, fail } from './ui'
import {dayKey,doc,p,uid,fresh,nameOf,identify,type Note} from './model'
import {loadDueTime} from './dueReminder'
import {resolveBlock} from './transfers'
import {createEditor} from './editor'
import {loadFiles,attach,safeURL,cardData} from './media'
import {applyDesign,insertTemplate} from './design'
import type {JSONContent} from '@tiptap/core'
import {splitTags} from './knowledge'

type Outline=Pick<Note,'id'|'title'|'icon'|'modified'|'folder'>
export type Capture={mode:string,taskTarget?:string,due?:string,title:string,text:string,files:JSONContent[],tags:string[],destination:string,date:string}
export const send=async(op:string,data:object={})=>JSON.parse(await native('owner',JSON.stringify({op,...data})))
export function compose(c:Capture,old?:Note){
  const lines=c.text.trim().split(/\r?\n/)
  const blocks=lines.map(s=>safeURL(s.trim())&&!/\s/.test(s.trim())?cardData(s.trim()):p(s))
  const content:JSONContent[]=c.mode==='task'?[{type:'taskList',content:lines.filter(s=>s.trim()).map(s=>({type:'taskItem',attrs:{checked:false,plan:c.due?{due:c.due}:undefined},content:[p(s)]}))}]:c.text.trim()?blocks:[]
  if(c.mode==='task'&&content[0]?.content?.length)content[0].content[0].content!.push(...c.files)
  else content.push(...c.files)
  const title=c.title.trim()||lines[0].slice(0,42)||c.files[0]?.attrs?.name||'快速记录'
  const target=old||fresh(title,c.mode==='note'?c.destination:'')
  if(!old&&c.mode==='inbox')target.inbox=true
  if(!old&&c.mode==='task')target.taskInbox=true
  if(c.mode==='daily'&&!old){target.date=c.date;target.icon='🗓️';target.title=new Date(c.date+'T12:00:00').toLocaleDateString('zh-CN',{dateStyle:'full'})}
  const original=old?.body.content||[]
  target.body=identify(doc(...original,...content))
  target.tags=[...new Set([...(target.tags||[]),...c.tags])]
  return target
}
function capture(tasksOnly=false){
  document.body.className='capture'
  $('#app').innerHTML=`<section id="capture">
  <header><img src="brand.svg" width="24"><strong>快速记录</strong><div class="switch">${['收件箱','新文档','今日笔记','追加','任务'].map((v,j)=>`<button data-mode="${['inbox','note','daily','append','task'][j]}">${v}</button>`).join('')}</div>${btn('X','close','收起，保留草稿')}</header>
  <div class="capture-to"><input id="ctitle" placeholder="标题（可选）" maxlength="240"><select id="dest" hidden></select><input type="date" id="date" aria-label="日记日期" value="${dayKey()}" hidden><label id="dueLabel" hidden>截止<input id="quickDue" type="date" aria-label="任务截止日期"></label></div>
  <textarea id="draft" placeholder="写点什么，或粘贴截图、网址…" spellcheck="false"></textarea>
  <div class="previews"></div>
  <footer>${btn('Paperclip','add','添加图片或文件')}<input id="ctags" placeholder="# 标签"><button id="discard">清空</button><button class="primary" id="commit">保存　⌘ ↵</button></footer></section>`
  const title=$<HTMLInputElement>('#ctitle'),text=$<HTMLTextAreaElement>('#draft'),dest=$<HTMLSelectElement>('#dest'),date=$<HTMLInputElement>('#date'),tag=$<HTMLInputElement>('#ctags')
  const due=$<HTMLInputElement>('#quickDue')
  if(tasksOnly){
    $('#capture .switch').hidden=true
    $('#capture strong').textContent='新建任务'
    $('#commit').textContent='添加　↵'
  }
  let mode=tasksOnly?'task':'inbox',files:JSONContent[]=[],notes:Outline[]=[],folders:{id:string,path:string}[]=[],busy=false
  let draftTimer=0,loaded=false
  const value=():Capture=>({title:title.value,text:text.value,tags:splitTags(tag.value),files,mode,destination:dest.value,date:date.value,taskTarget:mode==="task"?dest.value:undefined,due:mode==="task"?due.value:undefined})
  async function saveDraft(){
    clearTimeout(draftTimer)
    if(!loaded)return true
    try{
      const dirty=title.value||text.value||tag.value||files.length
      await native('saveDraft',dirty?JSON.stringify(value()):'')
      return true
    }catch(err){fail(err);return false}
  }
  function changed(){clearTimeout(draftTimer);draftTimer=window.setTimeout(saveDraft,500)}
  $('#capture').oninput=changed
  ;(window as any).flushPane=async()=>!busy&&await saveDraft()
  function paint(){
    $$('[data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode===mode))
    title.hidden=['daily','append','task'].includes(mode)
    $('#dueLabel').hidden=mode!=='task'
    dest.hidden=!['note','append','task'].includes(mode)
    date.hidden=mode!=='daily'
    const previous=dest.value
    const task=mode==='task'
    dest.setAttribute('aria-label',task?'添加任务至':'保存到')
    dest.innerHTML=mode==='append'||task?(task?'<option value="">任务收件箱</option><option value="@journal">每日笔记</option>':'')+notes.map(n=>`<option value="${n.id}">${esc(nameOf(n as Note))}</option>`).join(''):'<option value="">我的空间</option>'+folders.map(f=>`<option value="${f.id}">${esc(f.path)}</option>`).join('')
    if([...dest.options].some(o=>o.value===previous))dest.value=previous
    else if(previous&&task){
      dest.add(new Option('原位置已移除，请重新选择',previous));dest.value=previous
    }
    date.hidden=mode!=='daily'&&!(task&&dest.value==='@journal')
    text.placeholder=tasksOnly?'输入任务，回车添加，Shift + 回车换行…':mode==='task'?'每行一个待办事项…':'写点什么，或粘贴截图、网址…'
    $('.previews').innerHTML=files.map((b,j)=>`<button data-del="${j}" class="cut">${b.type==='image'?'📷':'📎'} ${esc(b.attrs?.alt||b.attrs?.name)} ×</button>`).join('')
    $$('[data-del]').forEach((b,j)=>b.onclick=()=>{files.splice(j,1);paint();changed()})
    text.focus()
  }
  const refresh=async()=>{
    const info=await send('list')
    notes=info.notes;folders=info.folders
    document.documentElement.dataset.theme=info.theme
    if(!loaded){
      const raw=await native('getDraft')
      if(raw){
        const draft=JSON.parse(raw) as Capture
        title.value=draft.title;text.value=draft.text;files=draft.files;mode=draft.mode
        tag.value=draft.tags.join(' ');date.value=draft.date
        due.value=draft.due||''
        paint()
        const target=mode==='task'?draft.taskTarget||'':draft.destination
        if(target&&![...dest.options].some(o=>o.value===target))dest.add(new Option('原位置已移除，请重新选择',target))
        dest.value=target
      }
      loaded=true
    }
    if(!text.value&&!files.length)date.value=dayKey()
    paint()
  }
  ;(window as any).activateCapture=refresh
  dest.onchange=()=>{date.hidden=mode!=='daily'&&!(mode==='task'&&dest.value==='@journal');changed()}
  $$('[data-mode]').forEach(b=>b.onclick=()=>{dest.value='';mode=b.dataset.mode!;paint();changed()})
  const add=(values:JSONContent[])=>{files.push(...values);paint();changed()}
  $('[data-cmd=add]').onclick=()=>attach(add)
  function clear(){text.value=title.value=tag.value=due.value='';files=[];if(mode==='task')dest.value='';paint()}
  $('#discard').onclick=()=>{clear();saveDraft()}
  async function commit(){
    if(busy)return
    if(!text.value.trim()&&!files.length)return toast('先写点内容或添加文件')
    if(mode==='append'&&!dest.value)return toast('请选择文档')
    if(mode==='task'&&!text.value.trim())return toast('请输入待办事项')
    if(!date.hidden&&!date.value)return toast('请选择日期')
    busy=true
    try{
      const capture=value()
      $('#capture').inert=true
      const result=await send('capture',{capture})
      if(!result.ok)throw Error(result.error)
      clear();await saveDraft();await native('closePane')
    }catch(e){fail(e)}finally{busy=false;$('#capture').inert=false}
  }
  $('#commit').onclick=commit
  $('[data-cmd=close]').onclick=()=>native('closePane')
  document.addEventListener('paste',e=>{
    if(e.clipboardData?.files.length){
      e.preventDefault();loadFiles([...e.clipboardData.files]).then(add).catch(fail)
    }
  })
  document.ondragover=e=>e.preventDefault()
  document.ondrop=e=>{e.preventDefault();if(e.dataTransfer?.files.length)loadFiles([...e.dataTransfer.files]).then(add).catch(fail)}
  document.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Escape')native('closePane')
    if(e.key==='Enter'&&(e.metaKey||(tasksOnly&&!e.shiftKey&&e.target===text))){e.preventDefault();commit()}
  }
  window.addEventListener('unhandledrejection',e=>fail(e.reason))
  return refresh()
}

export async function remote({id,kind}:{id:string,kind:string}){
  if(kind==='quick')return capture(id==='task')
  document.documentElement.classList.add('remote','collapsed')
  document.body.className='remote-pane'
  $('#bar').innerHTML=`${btn('Search','pick','切换文档')}<b id="remote-title" class="cut"></b><span id="remote-save"></span>${btn('Paperclip','attach','插入文件')}${kind==='window'?btn('Pin','pin','窗口置顶'):btn('ExternalLink','float','在独立窗口打开')}${btn('X','close','关闭')}`
  const titleBar=$('#remote-title'),state=$('#remote-save')
  let moves:import('./model').Workspace['blockMoves']
  let ed:ReturnType<typeof createEditor>|undefined,current:Note|undefined,notes:Note[]=[],timer=0,base='',saving:Promise<boolean>|undefined
  let changed=false,children:Note[]=[],pendingId=''
  const lookup=(key:string)=>notes.find(n=>n.id===key)
  type Appearance={dueTime:string,blockMoves?:import('./model').Workspace['blockMoves'],theme:string,font:string,wide:boolean,size:number}
  function appearance(data:Appearance){
    const root=document.documentElement
    root.dataset.theme=data.theme;root.dataset.font=data.font
    root.classList.toggle('wide',data.wide)
    root.style.setProperty('--base',data.size+'px')
    if(current)applyDesign(current)
  }
  const stamp=(n:Note)=>JSON.stringify([n.title,n.body])
  async function flush():Promise<boolean>{
    clearTimeout(timer)
    if(saving)await saving
    if(saving)return saving
    if(!current||!changed)return true
    const value=current,created=children,mark=stamp(value)
    changed=false;children=[]
    state.textContent='保存中'
    saving=send('commit',{id:value.id,base,body:value.body,title:value.title,children:created}).then(res=>{
      if(!res.ok)throw Error(res.error)
      base=mark
      if(value.id!==res.id){
        value.id=res.id;value.title=res.title
        $<HTMLTextAreaElement>('#title').value=res.title
        titleBar.textContent=res.title
        native('paneTitle',res.title,{id:res.id})
        base=stamp(value)
        toast('检测到并发修改，已保存为独立副本')
      }
      state.textContent='已保存'
      return true
    }).catch(e=>{changed=true;children.unshift(...created);state.textContent='保存失败';fail(e);return false}).finally(()=>saving=undefined)
    const ok=await saving
    return ok&&changed?flush():ok
  }
  function changedDoc(){
    changed=true;state.textContent='保存中'
    clearTimeout(timer);timer=window.setTimeout(flush,180)
  }
  async function choose(done:(n:Note)=>void){
    const info=await send('list')
    const panel=modal(`<div class="query">${i('Search')}<input placeholder="搜索文档"></div><div class="results"></div>`,'searchbox')
    const input=$<HTMLInputElement>('input',panel)
    function paint(){
      const rows=(info.notes as Note[]).filter(n=>nameOf(n).toLowerCase().includes(input.value.trim().toLowerCase()))
      $('.results',panel).innerHTML=rows.map(n=>`<button class="result">${esc(n.icon||'📄')} ${esc(nameOf(n))}</button>`).join('')
      $$('.result',panel).forEach((b,j)=>b.onclick=()=>{dismiss();done(rows[j])})
    }
    input.oninput=paint;input.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')$('.result',panel)?.click()}
    paint();input.focus()
  }
  function paint(n:Note){
    ed?.dispose();current=n;base=stamp(n)
    applyDesign(n)
    titleBar.textContent=nameOf(n)
    native('paneTitle',nameOf(n),{id:n.id})
    state.textContent='已保存'
    $('#scroll').innerHTML=`<article>${n.cover?'<div id="cover" class="cover '+esc(n.cover)+'"></div>':''}<div class="paper"><div class="titleline"><textarea rows="1" placeholder="无标题文档" maxlength="300" id="title"></textarea></div><div id="body"></div></div></article>`
    if(n.cover?.startsWith('folio-image:'))$('#cover').style.backgroundImage=`url("${n.cover}")`
    const field=$<HTMLTextAreaElement>('#title')
    field.value=n.title
    const size=()=>{field.style.height='0';field.style.height=field.scrollHeight+'px'}
    size();window.onresize=size
    field.oninput=()=>{n.title=field.value;titleBar.textContent=nameOf(n);size();changedDoc()}
    field.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'){e.preventDefault();ed?.ed.commands.focus('start')}}
    ed=createEditor(n,{resolve:(id,bid)=>resolveBlock({notes,blockMoves:moves},id,bid),get:lookup,notes:()=>notes,template:async fn=>insertTemplate(await send('templates'),fn),open:switchPage,choose,change:body=>{n.body=body;changedDoc()},child:(title,body)=>{
      const child={...fresh(title,n.folder,identify(body||doc(p()))),parent:n.id}
      children.push(child);notes.unshift(child);changedDoc();return child
    }})
  }
  async function switchPage(key:string,block?:string){
    if(!await flush())return false
    pendingId=key
    const data=await send('snapshot',{id:key,kind})
    if(pendingId!==key)return false
    loadDueTime(data);appearance(data)
    moves=data.blockMoves;notes=data.notes
    const destination=resolveBlock({notes,blockMoves:moves},key,block)
    block=destination.block
    const n=lookup(destination.target)
    if(!n){toast('找不到文档',true);return false}
    paint(n);$('#scroll').scrollTop=0
    if(block)ed?.locate(block)
    return true
  }
  function consume(delta:Appearance&{items:Note[],erased:string[]}){
    loadDueTime(delta);moves=delta.blockMoves;appearance(delta)
    notes=notes.filter(n=>!delta.erased.includes(n.id))
    for(const n of delta.items){
      if(current?.id===n.id&&(changed||saving))continue
      notes=notes.filter(other=>other.id!==n.id)
      if(!n.deleted)notes.unshift(n)
      if(current?.id===n.id&&!n.deleted&&(base!==stamp(n)||JSON.stringify(current.style)!==JSON.stringify(n.style)||current.cover!==n.cover)){
        const top=$('#scroll').scrollTop
        paint(n);$('#scroll').scrollTop=top
      }
    }
    if(current&&(!lookup(current.id)||delta.erased.includes(current.id))&&!changed&&!saving)native('closePane')
  }
  document.addEventListener('click',async e=>{
    const date=(e.target as Element).closest<HTMLElement>('.mention[data-date]')?.dataset.date
    if(date&&await flush()){
      await send('openDate',{date});await native('showMain')
    }
  })
  const paneCommand=(cmd:string)=>{
    if(cmd==='search'||cmd==='pick')return choose(n=>switchPage(n.id))
    if(cmd==='close')return native('closePane')
    if(cmd==='save')return flush()
    if(cmd==='cancel')return dismiss()
    if(cmd==='pin')return native('pin').then(active=>$('[data-cmd=pin]').classList.toggle('active',active))
    if(cmd==='float')return flush().then(ok=>ok&&native('pane',current?.id,{kind:'window'}))
    if(cmd==='find'){
      const el=modal(`<form><h2>查找</h2><input class="field"><footer><button class="primary">查找</button></footer></form>`,'small')
      const f=$<HTMLInputElement>('input',el);f.focus()
      $('form',el).onsubmit=e=>{e.preventDefault();ed?.find(f.value,0);dismiss()}
      return
    }
    ed?.format(cmd)
  }
  document.addEventListener('click',e=>{const k=(e.target as Element).closest<HTMLElement>('[data-cmd]')?.dataset.cmd;if(k)paneCommand(k)})
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){dismiss();ed?.find('',0)}})
  window.addEventListener('blur',flush)
  window.addEventListener('unhandledrejection',e=>fail(e.reason))
  $('#scroll').onscroll=()=>{$('#handle').hidden=true;$('#tools').hidden=true}
  Object.assign(window,{flushPane:flush,switchPage,consume,paneCommand})
  await switchPage(id)
}
