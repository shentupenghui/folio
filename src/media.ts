import {Node,type Editor,type JSONContent} from '@tiptap/core'
import ImageBlock from '@tiptap/extension-image'
import { $, $$, btn, i, esc, modal, toast, native, dismiss, fail } from './ui'
import {nameOf,p,visit,type Note} from './model'

const size=(bytes:number)=>bytes>1048576?(bytes/1048576).toFixed(1)+' MB':Math.ceil(bytes/1024)+' KB'
export const safeURL=(s:string)=>{
  try{const u=new URL(s);if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password)return u}catch{}
}
export function cardData(input:string,heading='',description=''):JSONContent{
  const url=safeURL(input)
  if(!url)throw Error('请输入有效的 http 或 https 网页地址')
  let path=url.pathname.split('/').filter(Boolean).pop()||''
  try{path=decodeURIComponent(path).replace(/[-_]/g,' ')}catch{}
  return {type:'siteCard',attrs:{url:url.href,title:heading.trim()||path||url.hostname,description}}
}
export function webForm(done:(node:JSONContent)=>void,attrs?:Record<string,any>){
  const panel=modal(`<div class="vtop">${i('Bookmark')}<h2>网页收藏</h2>${btn('X','cancel','关闭')}</div>
    <form class="clip-form"><label>网页链接<input class="field" placeholder="https://…" type="url" required value="${esc(attrs?.url)}"></label>
    <label>标题<button type="button" id="fetchTitle">${i('Globe',14)}访问网页获取标题</button><input class="field" placeholder="可选" value="${esc(attrs?.title)}"></label>
    <label>摘录或备注<textarea class="field" placeholder="粘贴要保存的网页选段">${esc(attrs?.description)}</textarea></label>
    <footer><button type="button" data-cmd="cancel">取消</button><button class="primary">保存卡片</button></footer></form>`)
  const [url,title]=$$('input',panel) as HTMLInputElement[]
  const excerpt=$<HTMLTextAreaElement>('textarea',panel)
  url.focus()
  $('#fetchTitle',panel).onclick=async()=>{
    const previous=url.value
    const result=await native('linkTitle',previous)
    if(result&&url.value===previous)title.value=result
    else toast('无法读取标题，可以手动填写')
  }
  $('form',panel).onsubmit=e=>{
    e.preventDefault()
    try{const b=cardData(url.value,title.value,excerpt.value);dismiss();done(b)}catch(err){fail(err)}
  }
}
export const SiteCard=Node.create({
  name:'siteCard',group:'block',atom:true,
  addAttributes(){return {url:{default:''},title:{default:''},description:{default:''}}},
  parseHTML(){return [{tag:'section[data-web]'}]},
  renderHTML({node,HTMLAttributes}){return ['section',{...HTMLAttributes,'data-web':''},node.attrs.title+' · '+node.attrs.url]},
  renderMarkdown(n){return '['+n.attrs?.title+']('+n.attrs?.url+')'+(n.attrs?.description?'\n\n> '+n.attrs.description:'')},
  addNodeView(){return ({node,editor,getPos})=>{
    const dom=document.createElement('div')
    const {url,title,description}=node.attrs
    dom.className='site-card';dom.contentEditable='false'
    dom.innerHTML=`<span>${i('Globe',22)}</span><div><b class="cut">${esc(title)}</b>${description?`<p>${esc(description)}</p>`:''}<small class="cut">${esc(url)}</small></div>${btn('PenLine','edit-card','编辑收藏',16)}${i('ArrowUpRight',16)}`
    dom.onclick=e=>{
      e.stopPropagation()
      if((e.target as Element).closest('button'))webForm(card=>{
        const pos=getPos()
        if(!editor.isDestroyed&&pos!==undefined)editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...node.attrs,...card.attrs}))
      },node.attrs)
      else if(safeURL(url))native('url',url)
    }
    return {dom,stopEvent:()=>true}
  }}
})
export const Attachment=Node.create({
  name:'attachment',group:'block',atom:true,
  addOptions(){return {openPDF:undefined as undefined|((src:string,name:string)=>void)}},
  addAttributes(){return {src:{default:''},name:{default:'附件'},bytes:{default:0}}},
  parseHTML(){return [{tag:'section[data-file]'}]},
  renderHTML({node,HTMLAttributes}){return ['section',{...HTMLAttributes,'data-file':''},'📎 '+node.attrs.name]},
  renderMarkdown(n){return '📎 '+n.attrs?.name},
  addNodeView(){return ({node})=>{
    const dom=document.createElement('div')
    dom.className='attachment';dom.contentEditable='false'
    const {name,src,bytes}=node.attrs
    dom.innerHTML=`<span>${i('Paperclip',21)}</span><div><b class="cut">${esc(name)}</b><small>${size(bytes)} · 点按预览</small></div>${btn('Download','saveFile','另存附件',17)}`
    dom.onclick=e=>{
      e.stopPropagation()
      if(!(e.target as Element).closest('button')&&/\.pdf$/i.test(src)&&this.options.openPDF)return this.options.openPDF(src,name)
      native((e.target as Element).closest('button')?'saveFile':'preview',src,{name}).catch(fail)
    }
    return {dom,stopEvent:()=>true}
  }}
})
export async function loadFiles(files:File[]){
  const nodes:JSONContent[]=[]
  for(const file of files){
    if(file.size>64*1024*1024)throw Error('单个附件上限为 64 MB')
    const data=await new Promise<string>((ok,no)=>{
      const reader=new FileReader()
      reader.onload=()=>ok(String(reader.result))
      reader.onerror=()=>no(Error('文件读取失败'))
      reader.readAsDataURL(file)
    })
    if(/^image\/(png|jpeg|gif|webp)$/.test(file.type)&&file.size<=25_000_000){
      const src=await native('addImage',data)
      nodes.push({type:'image',attrs:{src,alt:file.name}})
    }else{
      const src=await native('addFile',data.slice(data.indexOf(',')+1),{name:file.name})
      nodes.push({type:'attachment',attrs:{src,name:file.name,bytes:file.size}})
    }
  }
  return nodes
}
export function attach(done:(nodes:JSONContent[])=>void){
  const f=$<HTMLInputElement>('#attach')
  f.value=''
  f.onchange=()=>{if(f.files?.length)loadFiles([...f.files]).then(done).catch(fail)}
  f.click()
}
export const picture=ImageBlock.extend({
  addAttributes(){return {...this.parent?.(),scale:{default:100,renderHTML:a=>({style:'max-width:'+Math.max(15,Math.min(100,Number(a.scale)||100))+'%'})}}}
})

export function inspectImage(editor:Editor,src:string,pos:number){
  const node=editor.state.doc.nodeAt(pos)
  if(node?.type.name!=='image')return
  const panel=modal(`<div class="vtop">${i('Image')}<h2 class="cut">${esc(node.attrs.alt||'图片预览')}</h2>${btn('X','cancel','关闭')}</div>
    <section class="magnify"><div class="frame"><img draggable="false" src="${esc(src)}"><div class="crop" hidden></div></div></section>
    <div class="imtools">${btn('ZoomOut','smaller','缩小')}<button id="scale">适应窗口</button>${btn('ZoomIn','larger','放大')}<span></span>
    <label>正文宽度 <select id="width">${[25,50,75,100].map(s=>`<option ${node.attrs.scale===s?'selected':''} value="${s}">${s}%</option>`).join('')}</select></label>
    ${src.startsWith('folio-image:')?`<button id="crop">${i('Crop',15)}裁剪</button><button id="ocr">${i('ScanText',16)}识别文字</button>${btn('Download','download','另存图片',16)}`:''}</div>
    <div class="output" hidden><textarea readonly></textarea><button class="primary">插入到图片下方</button></div>`,'lightbox')
  const img=$<HTMLImageElement>('img',panel),frame=$('.frame',panel),crop=$('.crop',panel)
  const box=$('.magnify',panel),label=$('#scale',panel)
  let zoom=1,mode=false,rect:number[]=[]
  const change=(value:number)=>{
    zoom=Math.max(.25,Math.min(6,value))
    const fitted=Math.min(box.clientWidth/img.naturalWidth,box.clientHeight/img.naturalHeight,1)
    img.style.width=img.naturalWidth*fitted*zoom+'px'
    label.textContent=Math.round(zoom*100)+'%'
  }
  img.onload=()=>change(1)
  if(img.complete&&img.naturalWidth)change(1)
  label.onclick=()=>change(1)
  $('[data-cmd=smaller]',panel).onclick=()=>change(zoom/1.25)
  $('[data-cmd=larger]',panel).onclick=()=>change(zoom*1.25)
  const update=(a:Record<string,any>)=>{
    if(editor.isDestroyed)return
    const current=editor.state.doc.nodeAt(pos)
    if(current&&current.attrs.bid===node.attrs.bid)editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...current.attrs,...a}))
  }
  const width=$<HTMLSelectElement>('#width',panel)
  width.onchange=()=>update({scale:Number(width.value)})
  if(!src.startsWith('folio-image:'))return
  $('[data-cmd=download]',panel).onclick=()=>native('saveFile',src,{name:'折页图片.'+src.split('.').pop()})
  $('#crop',panel).onclick=async()=>{
    if(!mode){mode=true;frame.classList.add('cropping');$('#crop',panel).textContent='应用裁剪';toast('在图片上拖出要保留的区域');return}
    if(rect.length!==4||rect[2]<.01||rect[3]<.01)return toast('请先拖出裁剪区域')
    const value=await native('crop',src,{rect})
    update({src:value});dismiss()
  }
  frame.onpointerdown=e=>{
    if(!mode)return
    e.preventDefault()
    frame.setPointerCapture(e.pointerId)
    const bounds=frame.getBoundingClientRect()
    const x=(e.clientX-bounds.left)/bounds.width,y=(e.clientY-bounds.top)/bounds.height
    frame.onpointermove=ev=>{
      const u=Math.min(1,Math.max(0,(ev.clientX-bounds.left)/bounds.width))
      const v=Math.min(1,Math.max(0,(ev.clientY-bounds.top)/bounds.height))
      rect=[Math.min(x,u),Math.min(y,v),Math.abs(u-x),Math.abs(v-y)]
      crop.hidden=false
      const [left,top,w,h]=rect.map(s=>s*100+'%')
      Object.assign(crop.style,{left,top,width:w,height:h})
    }
    frame.onpointerup=()=>frame.onpointermove=null
  }
  $('#ocr',panel).onclick=async()=>{
    const output=$('.output',panel),text=$<HTMLTextAreaElement>('textarea',output)
    output.hidden=false;text.value='正在本机识别…'
    const result=await native('ocr',src)
    text.value=result||'未识别到文字'
    $('button',output).onclick=()=>{
      if(result&&!editor.isDestroyed){editor.chain().focus().insertContentAt(pos+node.nodeSize,result.split('\n').map((s:string)=>p(s))).run();dismiss()}
    }
  }
}

export function assets(notes:Note[],jump:(id:string,block?:string)=>void){
  const items:{note:Note,b:JSONContent}[]=[]
  for(const note of notes)visit(note.body,b=>{if(['attachment','siteCard','image'].includes(b.type||''))items.push({note,b})})
  const panel=modal(`<div class="vtop">${i('Paperclip')}<h2>附件与收藏</h2>${btn('X','cancel','关闭')}</div><div class="assetsearch"><input placeholder="搜索文件、网页或所属文档"><select><option value="">全部</option><option value="image">图片</option><option value="attachment">附件</option><option value="siteCard">网页</option></select></div><div class="assetlist"></div>`,'assetbox')
  const f=$<HTMLInputElement>('input',panel),s=$<HTMLSelectElement>('select',panel)
  function paint(){
    const out=$('.assetlist',panel)
    out.innerHTML=items.map(({note,b},j)=>{
      const a=b.attrs!,title=a.name||a.title||a.alt||'图片'
      if((s.value&&s.value!==b.type)||!(title+' '+nameOf(note)+' '+(a.url||'')).toLowerCase().includes(f.value.toLowerCase()))return ''
      return `<div class="file"><button class="filemain" data-jump="${j}">${b.type==='image'?`<img src="${esc(a.src)}">`:i(b.type==='siteCard'?'Globe':'Paperclip')}<div><b class="cut">${esc(title)}</b><span class="cut">${esc(nameOf(note))}</span></div></button><button data-preview="${j}">${i(b.type==='siteCard'?'ExternalLink':'Maximize2',16)}</button></div>`
    }).join('')||'<p>没有匹配的附件或网页收藏</p>'
    $$('[data-jump]',out).forEach(b=>b.onclick=()=>{const it=items[Number(b.dataset.jump)];dismiss();jump(it.note.id,it.b.attrs?.bid)})
    $$('[data-preview]',out).forEach(b=>b.onclick=()=>{const it=items[Number(b.dataset.preview)].b,a=it.attrs!;native(it.type==='siteCard'?'url':'preview',a.url||a.src,{name:a.name||a.alt||'图片'}).catch(fail)})
  }
  f.oninput=paint;s.onchange=paint;paint();f.focus()
}
