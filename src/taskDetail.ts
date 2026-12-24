import {Editor,Node,type JSONContent as Block} from '@tiptap/core'
import {resolveBlock} from './transfers'
import {alertAt,dueKey} from './dueReminder'
import {DateMention} from './dates'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import type {Desk} from './main'
import {$,$$,btn,dismiss,esc,fail,i,modal,native,toast} from './ui'
import {inlineMath} from './formula'
import {doc,identify,nameOf,p,textOf} from './model'
import {attach,safeURL} from './media'
import {splitTags} from './knowledge'
import {addChild,completed,info,label,meta,plans,repeatText,renameTask,setMeta,taskIndex,trail,type Task} from './taskTree'
import {toggle} from './planner'
import {openTaskPicker} from './taskPicker'

export function rich(block:Block,d:Desk):string{
  if(block.type==='inlineMath')return esc(block.attrs?.latex)
  if(block.type==='hardBreak')return ' · '
  if(block.type==='dateMention')return `<span class="mention" data-date="${esc(block.attrs?.date)}">@${esc(block.attrs?.date)}</span>`
  if(block.type==='noteLink')return `<span class="task-ref">${esc(nameOf(d.get(resolveBlock(d.db,block.attrs?.target,block.attrs?.block).target)))}</span>`
  if(block.type==='pdfRef')return `<span class="task-ref">${esc(block.attrs?.name)} · ${esc(block.attrs?.page)}</span>`
  if(block.type!=='text')return (block.content||[]).map(b=>rich(b,d)).join('')
  let html=esc(block.text)
  const tags:Record<string,string>={bold:'strong',italic:'em',strike:'s',underline:'u',code:'code',highlight:'mark'}
  for(const mark of block.marks||[]){
    const tag=tags[mark.type]
    if(mark.type==='link'&&safeURL(mark.attrs?.href))html=`<span class="task-ref" data-url="${esc(mark.attrs?.href)}" title="${esc(mark.attrs?.href)}">${html}</span>`
    else if(mark.type==='highlight'&&/^#[0-9a-f]{6}$/i.test(mark.attrs?.color))html=`<mark style="background:${mark.attrs?.color}">${html}</mark>`
    else if(typeof tag==='string')html=`<${tag}>${html}</${tag}>`
  }
  return html
}
const files=(b:Block)=>(b.content||[]).filter(c=>['image','attachment','siteCard'].includes(c.type||''))
export function preview(b:Block,detail=false){
  const media=files(b)
  if(!media.length)return ''
  const limit=detail?media.length:2
  return media.slice(0,limit).map((f,j)=>{
    const a=f.attrs||{},image=f.type==='image',title=a.name||a.alt||a.title||'预览'
    const icon=image?`<img loading="lazy" alt="" src="${esc(a.src)}">`:i(f.type==='siteCard'?'Globe':'Paperclip',13)
    return `<button type="button" data-media="${j}" title="${esc(title)}">${icon}<span class="cut">${esc(title)}</span></button>`
  }).join('')+(media.length>limit?'+'+(media.length-limit):'')
}
export function openMedia(block:Block,index:number){
  const b=files(block)[index],a=b?.attrs
  if(!a)return
  if(b.type==='siteCard'){
    const url=safeURL(a.url)
    if(url)native('url',url.href).catch(fail)
  }else if(b.type==='image'){
    modal(`<div class="task-photo"><img src="${esc(a.src)}" alt="${esc(a.alt)}">${btn('X','cancel','关闭图片')}</div>`,'task-zoom',true)
  }else native('preview',a.src,{name:a.name}).catch(fail)
}
// A single paragraph with the same inline nodes and marks as the document.
// Only its content is replaced, so block links and other paragraphs survive.
export function titleEditor(el:HTMLElement,block:Block,d:Desk,onKey?:(e:KeyboardEvent)=>boolean){
  const ref=Node.create({
    name:'noteLink',group:'inline',inline:true,atom:true,
    addAttributes:()=>({target:{default:''},block:{default:''}}),
    renderHTML:({node})=>['span',{class:'task-ref'},nameOf(d.get(node.attrs.target))]
  })
  const pdf=Node.create({
    name:'pdfRef',group:'inline',inline:true,atom:true,
    addAttributes:()=>({src:{default:''},page:{default:1},name:{default:'PDF'}}),
    renderHTML:({node})=>['span',{class:'task-ref'},node.attrs.name+' · '+node.attrs.page]
  })
  const ed=new Editor({element:el,content:doc(block),extensions:[
    DateMention,StarterKit.configure({document:false,heading:false,blockquote:false,codeBlock:false,bulletList:false,listItem:false,orderedList:false,listKeymap:false,horizontalRule:false,link:{openOnClick:false}}),
    Node.create({name:'doc',topNode:true,content:'paragraph'}),Highlight.configure({multicolor:true}),ref,pdf,inlineMath
  ],editorProps:{attributes:{'aria-label':el.getAttribute('aria-label')||'任务标题',class:'task-rich'},
    handleKeyDown:(view,e)=>{
      if(e.isComposing||e.keyCode===229)return false
      if(onKey?.(e))return true
      if(e.key!=='Enter'||e.metaKey)return false
      view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.nodes.hardBreak.create()))
      return true
    }
  }})
  return {ed,read:()=>({...block,content:ed.getJSON().content?.[0]?.content||[]})}
}
export const validTitle=(b:Block)=>!!textOf(b).trim()||!!b.content?.some(c=>c.type==='noteLink'||c.type==='pdfRef')

export function taskDetail(d:Desk,t:Task,save:()=>void){
  const original=JSON.stringify(t.block)
  const draft:Block=structuredClone(t.block)
  const body=draft.content!
  const memo=body[1]?.type==='paragraph'?body[1]:undefined
  const note={...t.n,body:doc({type:'taskList',content:[draft]})}
  const el=modal(`<div class="detail-head">
    <button class="task-origin" title="定位到原文">${i('FileText',15)}<span class="cut">${esc([nameOf(t.n),trail(t)].filter(Boolean).join(' › '))}</span>${i('ChevronRight',13)}</button>
    <button class="ib" data-star title="置顶任务" aria-label="置顶任务">${i('Pin',17)}</button>${btn('X','cancel','取消',17)}
    </div>
    <div class="detail-title task-field" aria-label="任务标题"></div>
    <div class="task-formats">${(['Bold','Italic','Highlighter','Link'] as const).map((k,j)=>`<button class="ib" data-format="${k}" title="${['粗体','斜体','高亮','链接'][j]}">${i(k,15)}</button>`).join('')}
      <button class="ib" data-attach title="添加图片或附件">${i('Paperclip',16)}</button>
    </div>
    <div class="detail-url" hidden><input type="url" placeholder="https://" aria-label="链接地址"><button type="button">应用</button></div>
    <div class="detail-memo task-field" aria-label="备注"></div>
    <div class="task-media"></div>
    <div class="detail-props">
      <label>${i('Tags',16)}标签<input class="detail-tags" placeholder="用空格分隔" value="${esc((meta(draft).tags||[]).join(' '))}"></label>
      <button class="detail-plan" data-resume>${i('CalendarDays',16)}安排<span></span>${i('ChevronRight',15)}</button>
    </div>
    <div class="detail-caption">子任务<small></small></div>
    <div class="detail-children"></div>
    <form class="detail-add">${i('Plus',16)}<input placeholder="添加子任务，回车继续" aria-label="添加子任务" maxlength="500"><button>添加</button></form>
    <footer><button data-cmd="cancel">取消</button><button class="primary">保存</button></footer>`,'task-detail')
  const title=titleEditor($('.detail-title',el),body[0],d)
  const notes=titleEditor($('.detail-memo',el),memo||p(),d)
  const pin=$('[data-star]',el),schedule=$('.detail-plan',el)
  let current=title.ed
  title.ed.on('focus',()=>{current=title.ed})
  notes.ed.on('focus',()=>{current=notes.ed})
  el.addEventListener('dialogclose',()=>{title.ed.destroy();notes.ed.destroy()})
  $('.task-origin',el).onclick=()=>{dismiss();d.jump(t.n.id,t.block.attrs?.bid)}
  const urlBox=$('.detail-url',el),url=$<HTMLInputElement>('input',urlBox)
  for(const button of $$('[data-format]',el)){
    button.onmousedown=e=>e.preventDefault()
    button.onclick=()=>{
      const c=current.chain().focus()
      switch(button.dataset.format){
        case 'Bold':c.toggleBold().run();break
        case 'Italic':c.toggleItalic().run();break
        case 'Highlighter':c.toggleHighlight().run();break
        case 'Link':urlBox.hidden=false;url.value=current.getAttributes('link').href||'';url.focus();url.select()
      }
    }
  }
  function applyURL(){
    const href=safeURL(url.value.trim())?.href
    if(!href&&url.value.trim())return toast('请输入有效的 http 或 https 地址',true)
    if(!href)current.chain().focus().extendMarkRange('link').unsetLink().run()
    else if(current.state.selection.empty&&!current.isActive('link'))current.chain().focus().insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
    else current.chain().focus().extendMarkRange('link').setLink({href}).run()
    urlBox.hidden=true
  }
  $('button',urlBox).onclick=applyURL
  url.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();applyURL()}}
  const media=$('.task-media',el)
  function refresh(){
    const a=info(draft),r=a.repeat
    $('span',schedule).textContent=[a.day&&'计划 '+a.day,a.due&&'截止 '+a.due,alertAt(a,dueKey(t.n.id,draft.attrs?.bid)).replace('T',' '),r&&repeatText(a)].filter(Boolean).join(' · ')||'日期、提醒与重复'
    pin.setAttribute('aria-pressed',String(!!meta(draft).pin))
    media.innerHTML=preview(draft,true)
    const children=taskIndex([note])[0].children
    $('.detail-caption small',el).textContent=children.length?children.filter(completed).length+' / '+children.length:''
    const list=$('.detail-children',el)
    list.innerHTML=children.map(c=>`<label><input type="checkbox" ${completed(c)?'checked':''}><span>${rich(c.block.content![0],d)||'无标题任务'}</span></label>`).join('')
    $$('input',list).forEach((b,j)=>b.onchange=()=>{toggle(children[j]);refresh()})
  }
  pin.onclick=()=>{setMeta(draft,{pin:!meta(draft).pin});refresh()}
  schedule.onclick=()=>openTaskPicker(textOf(title.read())||label(draft),info(draft),plans,plan=>{
    draft.attrs={...draft.attrs,plan};refresh()
  },true,dueKey(t.n.id,draft.attrs?.bid))
  $('[data-attach]',el).onclick=()=>attach(nodes=>{if(el.isConnected){body.push(...nodes);refresh()}})
  media.onclick=e=>{
    const b=(e.target as Element).closest<HTMLElement>('[data-media]')
    if(b)openMedia(draft,Number(b.dataset.media))
  }
  const add=$<HTMLInputElement>('.detail-add input',el)
  function addDraft(){if(add.value.trim()){addChild(draft,add.value.trim());add.value='';refresh()}}
  $('.detail-add',el).onsubmit=e=>{e.preventDefault();addDraft();add.focus()}
  $('.primary',el).onclick=()=>{
    const heading=title.read()
    if(!validTitle(heading)){toast('请输入任务标题',true);title.ed.commands.focus();return}
    if(d.get(t.n.id)!==t.n||!t.list.content?.includes(t.block)||JSON.stringify(t.block)!==original||!taskIndex([t.n]).some(a=>a.block===t.block)){
      toast('原任务已更改，请重新打开后编辑',true);return
    }
    addDraft()
    const remark=notes.read()
    if(memo)body[1]=remark
    else if(remark.content?.length)body.splice(1,0,remark)
    setMeta(draft,{tags:splitTags($<HTMLInputElement>('.detail-tags',el).value)})
    renameTask(t,heading)
    body[0]=heading
    Object.assign(t.block,draft)
    identify(t.n.body)
    dismiss();save()
  }
  el.onkeydown=e=>{if(e.key==='Enter'&&e.metaKey&&!e.isComposing){e.preventDefault();$('.primary',el).click()}}
  refresh()
  title.ed.commands.focus('end')
}
