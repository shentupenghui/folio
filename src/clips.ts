import type {Desk} from './main'
import {$,$$,esc,i,btn,toast,native,modal,dismiss,fail} from './ui'
import {safeURL,cardData} from './media'
import {nameOf,doc,p,fresh,visit,type Note} from './model'
import type {JSONContent} from '@tiptap/core'

export type MarkPDF={page:number,boxes:number[][],text:string,comment:string}
export type PDFInfo={src:string,id:string,name:string,marks:MarkPDF[],insert:boolean}
export function openPdf(d:Desk,id:string,src:string,name:string,page=1){
  const n=d.get(id)
  if(!n)return toast('原文档不可用',true)
  return native('pdfReader',src,{id,name,page,marks:n.annotations?.[src]||[]})
}
export async function markPdf(d:Desk,info:PDFInfo){
  const n=d.get(info.id)
  if(!n||!info.marks.length)return false
  const current=(n.annotations??={})
  ;(current[info.src]??=[]).push(...info.marks)
  const first=info.marks[0]
  if(info.insert){
    const items:JSONContent[]=[{type:'blockquote',content:[p(first.text)]}]
    if(first.comment)items.push(p(first.comment))
    items.push({type:'paragraph',content:[{type:'pdfRef',attrs:{src:info.src,page:first.page,name:info.name}}]})
    if(n===d.current()&&d.ed)d.ed.commands.insertContentAt(d.ed.state.doc.content.size,items)
    else n.body.content!.push(...items)
  }
  d.persist(n)
  return d.flushNotes()
}
type Hit={note:Note,page:number,text:string,name:string,src:string,bid:string}
export async function searchAssets(d:Desk,q:string,root:HTMLElement,valid:()=>boolean){
  if(!q||!valid())return
  const files:{note:Note,src:string,name:string,bid:string}[]=[]
  for(const note of d.live())visit(note.body,b=>{
    const a=b.attrs
    if(a&&['image','attachment'].includes(b.type||'')&&/^folio-(image|file):/.test(a.src)){
      files.push({note,src:a.src,name:a.name||a.alt||'图片',bid:a.bid})
    }
  })
  if(!files.length)return
  const box=document.createElement('div')
  root.append(box)
  box.className='deepsearch'
  const found:Hit[]=[]
  let failed=0
  const paint=(count:number)=>{
    box.innerHTML=`<label>附件全文 · ${found.length} 处${count<files.length?'　正在索引 '+count+' / '+files.length:failed?'　'+failed+' 项无法读取':''}</label>`+found.map(v=>`<button class="result"><div><b class="cut">${esc(v.name)} · ${esc(nameOf(v.note))} ${/\.pdf$/i.test(v.src)?' · 第 '+v.page+' 页':''}</b><small class="cut">${esc(v.text)}</small></div></button>`).join('')
    $$('.result',box).forEach((b,j)=>b.onclick=()=>{
      const a=found[j];dismiss()
      if(/\.pdf$/i.test(a.src))openPdf(d,a.note.id,a.src,a.name,a.page)
      else d.jump(a.note.id,a.bid)
    })
  }
  paint(0)
  for(let j=0;j<files.length;j++){
    const f=files[j]
    if(!valid()||!box.isConnected)return
    try{
      const hits=await native('examine',f.src,{query:q})
      for(const item of hits)found.push({...f,...item})
    }catch{failed++}
    if(!valid()||!box.isConnected)return
    if(j%5===0||j+1===files.length||found.length)paint(j+1)
  }
  if(found.length)$('.empty',root)?.remove()
}
const bookmark=String.raw`javascript:(async()=>{const a=document.querySelector('article')||document.querySelector('main')||document.body;const s=window.getSelection().toString().trim();const data={url:location.href,title:document.title,text:(s||a.innerText).slice(0,240000),images:s?[]:[...new Set([...a.querySelectorAll('img')].filter(v=>v.naturalWidth>=180).map(v=>v.currentSrc||v.src).filter(x=>x.startsWith('https://')))].slice(0,20)};try{const value=JSON.stringify(data),link=encodeURIComponent(value);await navigator.clipboard.writeText('FOLIO_CLIP_1\n'+value);location.href='folio-notes://clip'+(link.length<26000?'#'+link:'')}catch(e){alert('请允许浏览器写入剪贴板，或在折页中手动粘贴文字。')}})()`
export function clip(d:Desk,preset=''){
  const el=modal(`<div class="vtop">${i('Globe')}<h2>网页剪藏</h2>${btn('X','cancel','关闭')}</div>
   <details><summary>安装 Safari 或 Chrome 书签</summary><p>复制下方代码，在浏览器里添加名为「剪到折页」的书签，把地址替换成代码。在 HTTPS 文章页点书签，选区或正文和图片地址会复制到剪贴板，并尝试唤起折页。若浏览器没有唤起折页，请在这里读取剪贴板。</p>
   <button id="bookmark">复制书签代码</button></details>
   <form class="plusform"><button type="button" id="readclip">读取剪贴板中的网页剪藏</button>
    <input class="field" id="clipurl" type="url" placeholder="网页地址" required>
    <input class="field" id="cliptitle" placeholder="笔记标题">
    <textarea class="field" rows="8" id="cliptext" placeholder="粘贴正文或使用浏览器书签"></textarea>
    <div id="pictures"></div><small id="clipstatus"></small>
    <footer><button type="button" data-cmd="cancel">取消</button><button class="primary">保存到收件箱</button></footer></form>`,'clipbox')
  const input=(id:string)=>$<HTMLInputElement>('#'+id,el)
  let images:string[]=[]
  $('#bookmark',el).onclick=async()=>{await native('copyRef',bookmark);toast('已复制书签代码')}
  async function load(value=''){
    try{
      const data=JSON.parse(value||await native('clipboard'))
      if(!safeURL(data.url)||typeof data.text!=='string')throw Error('剪藏内容格式有误')
      input('clipurl').value=data.url;input('cliptext').value=data.text;input('cliptitle').value=data.title
      images=(Array.isArray(data.images)?data.images:[]).filter((v:string)=>typeof v==='string'&&safeURL(v)?.protocol==='https:').slice(0,20)
      $('#pictures',el).innerHTML=images.length?`<label><input id="getImages" type="checkbox">下载 ${images.length} 张图片到资料库</label><small>会向以下网站发出请求　${esc([...new Set(images.map(v=>new URL(v).host))].join('、'))}</small>`:''
    }catch(e){fail(e)}
  }
  $('#readclip',el).onclick=()=>load()
  if(preset)load(preset)
  $('form',el).onsubmit=async e=>{
    e.preventDefault()
    const url=input('clipurl').value,title=input('cliptitle').value.trim()
    if(!safeURL(url))return toast('请填写有效的网页地址')
    const body=doc(cardData(url,title),...input('cliptext').value.split(/\n+/).filter(Boolean).map(p))
    const submit=$<HTMLButtonElement>('.primary',el)
    submit.disabled=true
    let missing=0
    if(input('getImages')?.checked){
      for(const [j,s] of images.entries()){
        if(!el.isConnected)return
        $('#clipstatus',el).textContent='正在保存图片 '+(j+1)+' / '+images.length
        try{
          const src=await native('clipImage',s)
          body.content!.push({type:'image',attrs:{src,alt:title+' '+(j+1)}})
        }catch{missing++;body.content!.push(p('图片来源 '+s))}
      }
    }
    if(!el.isConnected)return
    const n={...fresh(title||new URL(url).hostname,'',body),inbox:true,icon:'🔖'}
    d.create('',n)
    if(await d.flushNotes())toast(missing?'已保存正文，'+missing+' 张图片保留了来源链接':'已保存到收件箱')
  }
}
