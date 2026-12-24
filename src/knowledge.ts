import type {Editor,JSONContent} from '@tiptap/core'
import { $, $$, btn, esc, i, emoji, modal, dismiss, toast } from './ui'
import {nameOf,textOf,visit,type Note,type Workspace} from './model'

export function folderChain(db:Workspace,id:string){
  const seen=new Set<string>(),path=[]
  for(let f=db.folders.find(it=>it.id===id);f&&!seen.has(f.id);f=db.folders.find(it=>it.id===f!.parent)){
    seen.add(f.id);path.unshift(f)
  }
  return path
}
export const folderPath=(db:Workspace,id:string)=>folderChain(db,id).map(f=>f.name).join(' / ')
export function branches(db:Workspace,note:(n:Note)=>string){
  const seen=new Set<string>()
  function group(id?:string,depth=0):string{
    return db.folders.filter(f=>!seen.has(f.id)&&(f.parent||undefined)===id).map(f=>{
      seen.add(f.id)
      const kids=f.closed?'':group(f.id,depth+1)
      const docs=f.closed?'':db.notes.filter(n=>!n.deleted&&n.folder===f.id&&!db.notes.some(p=>p.id===n.parent&&!p.deleted&&p.folder===f.id)).map(note).join('')
      return `<section data-folder="${f.id}" class="${depth>4?'deep':''}"><div class="row folder" title="${esc(folderPath(db,f.id))}" data-cmd="toggle"><span class="disclose">${i(f.closed?'ChevronRight':'ChevronDown',13,2.2)}</span><span class="foldericon ${esc(f.color)}">${i(f.closed?'Folder':'FolderOpen',18)}</span><span class="cut">${esc(f.name)}</span><span data-cmd="folderMenu" title="文件夹操作" class="extra">${i('Ellipsis',16)}</span><span data-cmd="newIn" title="在这里新建文档" class="extra">${i('Plus',16)}</span></div>
      ${f.closed?'':`<div class="branch">${kids+docs}</div>`}</section>`
    }).join('')
  }
  return group()
}
export function splitTags(input:string){
  return [...new Set(input.trim().split(/[\s，,＃#]+/).map(v=>v.replace(/^\/+|\/+$/g,'').replace(/\/+/g,'/')).filter(Boolean))]
}
export function inlineTags(note:Note){
  const s=note.title+' '+textOf(note.body)
  return [...new Set([...s.matchAll(/(?:^|\s)[#＃]([\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*)/gu)].map(m=>m[1]))]
}
export const tags=(n:Note)=>[...new Set([...(n.tags||[]),...inlineTags(n)])]
export const matchesTag=(n:Note,tag:string)=>tags(n).some(t=>t===tag||t.startsWith(tag+'/'))
export function tagEditor(n:Note,notes:Note[],save:(v:string[])=>void){
  const all=[...new Set(notes.flatMap(tags))].sort()
  const el=modal(`<div class="vtop">${i('Tags')}<h2>文档标签</h2>${btn('X','cancel','关闭')}</div><form>
    <input class="field" placeholder="例如 工作/项目  旅行" value="${esc(n.tags?.join(' '))}">
    <p>空格分隔标签，斜杠创建层级。正文中以 # 开头的标签会自动收录。</p>
    <div class="tagchoices">${all.map((t,j)=>`<button type="button" data-tagindex="${j}"># ${esc(t)}</button>`).join('')}</div>
    <footer><button type="button" data-cmd="cancel">取消</button><button class="primary">完成</button></footer></form>`,'tagdialog')
  const field=$<HTMLInputElement>('input',el);field.focus()
  $$('[data-tagindex]',el).forEach((b,j)=>b.onclick=()=>{
    const used=splitTags(field.value)
    field.value=(used.includes(all[j])?used.filter(t=>t!==all[j]):[...used,all[j]]).join(' ')
    field.focus()
  })
  $('form',el).onsubmit=e=>{e.preventDefault();dismiss();save(splitTags(field.value))}
}
export function getBlock(n:Note,id:string){
  let item:JSONContent|undefined
  visit(n.body,b=>{if(b.attrs?.bid===id)item=b})
  return item
}
export function quoteOf(n:Note,id:string){
  const b=getBlock(n,id)
  return b?(textOf(b).trim()||b.attrs?.label||'内容块'):'已移除的内容块'
}
export function blockPicker(notes:Note[],done:(n:Note,bid:string)=>void,nested=false,deep=false){
  const panel=modal(`<div class="query">${i('Link')}<input placeholder="搜索段落、清单或文档名"><kbd>esc</kbd></div><div class="results"></div>`,'searchbox',nested)
  const f=$<HTMLInputElement>('input',panel),out=$('.results',panel)
  const blocks=(n:Note)=>{
    if(!deep)return n.body.content||[]
    const entries:JSONContent[]=[]
    visit(n.body,b=>{if(b.attrs?.bid&&!['doc','table','tableRow','tableCell','tableHeader','taskList','bulletList','orderedList'].includes(b.type!))entries.push(b)})
    return entries
  }
  const rows=notes.flatMap(n=>blocks(n).filter(b=>b.attrs?.bid).map(b=>({n,id:b.attrs!.bid,s:textOf(b).trim()||b.attrs!.label||({image:'图片',horizontalRule:'分隔线',pageCard:'文档卡片'} as Record<string,string>)[b.type||'']}))).filter(r=>r.s)
  function update(){
    const data=rows.filter(r=>(r.s+' '+nameOf(r.n)).toLowerCase().includes(f.value.trim().toLowerCase()))
    out.innerHTML='<label>引用内容块 · '+data.length+'</label>'+data.map(({n,s})=>`<button class="result">${emoji(n.icon,18)}<div><b class="cut">${esc(s)}</b><small class="cut">${esc(nameOf(n))}</small></div>${i('CornerDownLeft',15)}</button>`).join('')
    $$('.result',out).forEach((b,j)=>b.onclick=()=>{dismiss();done(data[j].n,data[j].id)})
  }
  f.oninput=update;update();f.focus()
  f.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('.result',out)?.click()}
}
export function locate(ed:Editor,bid:string){
  let hit=-1
  const tr=ed.state.tr
  ed.state.doc.descendants((node,pos)=>{
    if(node.attrs?.bid===bid)hit=pos
    if(node.type.name==='fold'&&node.attrs.closed){
      let inside=false
      node.descendants(b=>{if(b.attrs.bid===bid)inside=true})
      if(inside)tr.setNodeAttribute(pos,'closed',false)
    }
  })
  if(hit<0)return toast('引用的内容块已移除',true)
  if(tr.steps.length)ed.view.dispatch(tr)
  const row=ed.view.nodeDOM(hit) as HTMLElement
  if(row){
    row.scrollIntoView({block:'center'})
    row.animate([{backgroundColor:'#f7c64d88',outline:'2px solid #ecbd43'},{backgroundColor:'transparent',outline:'2px solid transparent'}],{duration:2100})
  }
}
export function previewLinks(root:HTMLElement,get:(id:string)=>Note|undefined){
  const preview=document.createElement('div');preview.className='ref-preview';preview.hidden=true
  document.body.append(preview)
  let timer=0
  const hide=()=>{clearTimeout(timer);preview.hidden=true}
  root.addEventListener('mouseover',e=>{
    const a=(e.target as Element).closest<HTMLElement>('[data-reference]')
    if(!a)return
    hide()
    timer=window.setTimeout(()=>{
      const n=get(a.getAttribute('target')||'')
      if(!n||!a.isConnected)return
      const rect=a.getBoundingClientRect()
      const block=a.dataset.block
      preview.innerHTML=`<b>${emoji(n.icon)} ${esc(nameOf(n))}</b><p>${esc((block?quoteOf(n,block):textOf(n.body)).slice(0,170))}</p>`
      preview.hidden=false
      preview.style.left=Math.max(8,Math.min(rect.left,innerWidth-310))+'px'
      preview.style.top=(rect.bottom+preview.offsetHeight+12<innerHeight?rect.bottom+5:rect.top-preview.offsetHeight-6)+'px'
    },320)
  })
  root.addEventListener('mouseout',hide)
  return ()=>{hide();preview.remove()}
}
