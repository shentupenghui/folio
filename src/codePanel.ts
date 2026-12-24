import {Extension} from '@tiptap/core'
import type {Node} from '@tiptap/pm/model'
import {Plugin} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import hl from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import swift from 'highlight.js/lib/languages/swift'
import java from 'highlight.js/lib/languages/java'
import go from 'highlight.js/lib/languages/go'
import sql from 'highlight.js/lib/languages/sql'
import bash from 'highlight.js/lib/languages/bash'
import json from 'highlight.js/lib/languages/json'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import rust from 'highlight.js/lib/languages/rust'
import cpp from 'highlight.js/lib/languages/cpp'
import yaml from 'highlight.js/lib/languages/yaml'
import {$,esc,i,native,toast,fail,modal,dismiss} from './ui'

const languages={javascript,typescript,python,swift,java,go,sql,bash,json,xml,css,rust,cpp,yaml}
for(const [name,def] of Object.entries(languages))hl.registerLanguage(name,def)
function paint(text:string,language:string){
  if(!language||!hl.getLanguage(language)||text.length>60000)return esc(text)
  try{return hl.highlight(text,{language,ignoreIllegals:true}).value}catch{return esc(text)}
}
const cache=new WeakMap<Node,{from:number,to:number,cls:string}[]>()
function spans(node:Node){
  const saved=cache.get(node)
  if(saved)return saved
  const box=document.createElement('div'),list:{from:number,to:number,cls:string}[]=[]
  box.innerHTML=paint(node.textContent,node.attrs.language)
  let off=0
  function walk(el:ChildNode,cls:string){
    if(el.nodeType===3){
      const end=off+(el.textContent?.length||0)
      if(end>off&&cls)list.push({from:off,to:end,cls})
      off=end
    }else if(el instanceof HTMLElement)el.childNodes.forEach(child=>walk(child,el.className||cls))
  }
  box.childNodes.forEach(n=>walk(n,''))
  cache.set(node,list);return list
}
const copy=(s:string)=>native('copyRef',s).then(()=>toast('已复制代码')).catch(fail)
function expand(text:string,language:string,save:(text:string)=>void,editable:boolean){
  const el=modal(`<div class="detail-head">${i('CodeXml')}<strong>${esc(language||'纯文本')}</strong>
    <button class="copy-code">复制代码</button><button data-cmd="cancel">关闭</button></div>
    <pre tabindex="0"><code>${paint(text,language)}</code></pre>
    <textarea hidden spellcheck="false" aria-label="代码">${esc(text)}</textarea>
    <footer><button class="primary" ${editable?'':'hidden'}>编辑</button></footer>`,'full-code')
  const input=$<HTMLTextAreaElement>('textarea',el),button=$('.primary',el)
  input.value=text
  $('.copy-code',el).onclick=()=>copy(input.value)
  button.onclick=()=>{
    if(input.hidden){input.hidden=false;$('pre',el).hidden=true;button.textContent='保存';input.focus();return}
    dismiss();if(input.value!==text)save(input.value)
  }
  $('pre',el).focus()
}
export const CodePanel=Extension.create({
  name:'codePanel',
  addProseMirrorPlugins(){
    return [new Plugin({props:{
      decorations({doc}){
        const all:Decoration[]=[]
        doc.descendants((node,pos)=>{
          if(node.type.name==='codeBlock'&&node.attrs.language){
            for(const s of spans(node))all.push(Decoration.inline(pos+1+s.from,pos+1+s.to,{class:s.cls}))
          }
          return !node.isTextblock
        })
        return DecorationSet.create(doc,all)
      },
      nodeViews:{codeBlock(initial,view,getPos){
        const dom=document.createElement('div')
        dom.className='code-panel'
        dom.innerHTML=`<div contenteditable="false" class="code-actions"><select aria-label="代码语言">
          <option value="">纯文本</option>${Object.keys(languages).map(k=>`<option value="${k}">${k==='xml'?'HTML / XML':hl.getLanguage(k)?.name||k}</option>`).join('')}
          </select><button title="复制代码" aria-label="复制代码">${i('Files',15)}</button>
          <button title="全屏查看" aria-label="全屏查看">${i('Maximize2',15)}</button></div><pre><code></code></pre>`
        const bar=$('.code-actions',dom),contentDOM=$('code',dom),select=$<HTMLSelectElement>('select',bar)
        let current=initial
        function update(node:Node){
          if(node.type!==initial.type)return false
          current=node
          const name=node.attrs.language||''
          if(name&&![...select.options].some(opt=>opt.value===name))select.add(new Option(name,name))
          select.value=name
          if(node.attrs.remindAt)dom.dataset.reminder=node.attrs.remindAt
          else delete dom.dataset.reminder
          return true
        }
        update(initial)
        select.onchange=()=>{
          const p=getPos()
          if(p!=null&&view.editable)view.dispatch(view.state.tr.setNodeAttribute(p,'language',select.value||null))
          else update(current)
        }
        $('button',bar).onclick=()=>copy(current.textContent)
        $('button:last-child',bar).onclick=()=>expand(current.textContent,current.attrs.language,text=>{
          if(view.isDestroyed||!view.editable)return
          const p=getPos()
          if(p!=null)view.dispatch(view.state.tr.insertText(text,p+1,p+current.nodeSize-1))
        },view.editable)
        return {dom,contentDOM,update,stopEvent:e=>bar.contains(e.target as HTMLElement),
          ignoreMutation:m=>bar.contains(m.target)||m.type==='attributes'&&m.target===dom}
      }}
    }})]
  }
})
