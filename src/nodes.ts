import {Extension,Node,Mark} from '@tiptap/core'
import {Plugin} from '@tiptap/pm/state'
import {i,ask} from './ui'
import {uid} from './model'

export const StableIds=Extension.create({
  name:'stableIds',
  addGlobalAttributes(){
    return [
      {types:['paragraph','heading','blockquote','bulletList','orderedList','taskList','taskItem','listItem','codeBlock','horizontalRule','image','table','tableRow','tableCell','tableHeader','pageCard','collectionView','formula','whiteboard','diagram','fold','callout','attachment','siteCard'],
        attributes:{bid:{default:null,rendered:false,keepOnSplit:false}}},
      {types:['paragraph','heading','codeBlock','blockquote','fold','callout'],attributes:{
        remindAt:{default:null,keepOnSplit:false,renderHTML:a=>a.remindAt?{'data-reminder':a.remindAt}:{}}
      }},
      {types:['horizontalRule'],attributes:{motif:{default:'plain',renderHTML:a=>({'data-motif':a.motif}),parseHTML:el=>el.dataset.motif||'plain'}}}
    ]
  },
  addProseMirrorPlugins(){
    return [new Plugin({
      appendTransaction(transactions,_old,state){
        if(!transactions.some(t=>t.docChanged))return null
        const ids=new Set<string>(),tr=state.tr
        state.doc.descendants((node,pos)=>{
          if(node.isInline||!('bid' in node.attrs))return
          let key=node.attrs.bid
          if(!key||ids.has(key)){
            key=uid()
            tr.setNodeAttribute(pos,'bid',key)
          }
          ids.add(key)
        })
        return tr.steps.length?tr.setMeta('addToHistory',false):null
      }
    })]
  }
})
export const Ink=Mark.create({
  name:'ink',
  addAttributes(){return {color:{default:null,parseHTML:el=>el.style.color||null,renderHTML:({color})=>({style:'color:'+color})}}},
  parseHTML(){return [{tag:'span[style*="color"]',getAttrs:el=>el.style.color?{}:false}]},
  renderHTML({HTMLAttributes}){return ['span',HTMLAttributes,0]}
})
export const Fold=Node.create({
  name:'fold',group:'block',content:'block+',defining:true,isolating:true,
  addAttributes(){
    return {label:{default:'折叠内容'},closed:{default:false,parseHTML:el=>el.getAttribute('closed')==='true'}}
  },
  parseHTML(){return [{tag:'div[data-fold]'}]},
  renderHTML({HTMLAttributes}){return ['div',{...HTMLAttributes,'data-fold':''},0]},
  renderMarkdown(node,helpers){return '**'+node.attrs?.label+'**\n\n'+helpers.renderChildren(node.content||[],'\n\n')},
  addNodeView(){return ({node,getPos,editor})=>{
    function updateAttributes(values:Record<string,any>){
      const pos=getPos()
      if(pos!==undefined)editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,undefined,{...node.attrs,...values}))
    }
    const dom=document.createElement('div'),contentDOM=document.createElement('div')
    dom.className='fold'
    if(node.attrs.remindAt)dom.dataset.reminder=node.attrs.remindAt
    const top=document.createElement('div')
    top.contentEditable='false'
    const toggle=document.createElement('button'),edit=document.createElement('button')
    toggle.className='toggle'
    toggle.innerHTML=i('ChevronRight',16,2.3)
    toggle.append(document.createTextNode(node.attrs.label))
    toggle.setAttribute('aria-expanded',String(!node.attrs.closed))
    edit.innerHTML=i('PenLine',14)
    edit.title='修改折叠标题'
    top.append(toggle,edit)
    contentDOM.className='fold-body';contentDOM.hidden=!!node.attrs.closed
    dom.append(top,contentDOM)
    top.onmousedown=e=>e.preventDefault()
    edit.onclick=()=>ask('折叠标题',node.attrs.label,name=>{if(name&&!editor.isDestroyed)updateAttributes({label:name})})
    toggle.onclick=()=>{
      const pos=getPos()
      if(pos===undefined)return
      updateAttributes({closed:!node.attrs.closed})
      if(node.attrs.closed)editor.commands.focus(pos+2)
    }
    return {dom,contentDOM,stopEvent:e=>top.contains(e.target as globalThis.Node)}
  }}
})
export const Callout=Node.create({
  name:'callout',group:'block',content:'block+',defining:true,isolating:true,
  addAttributes(){return {tone:{default:'honey'}}},
  parseHTML(){return [{tag:'aside[data-callout]'}]},
  renderHTML({HTMLAttributes}){return ['aside',{...HTMLAttributes,'data-callout':''},0]},
  renderMarkdown(node,helpers){return helpers.renderChildren(node.content||[],'\n\n').split('\n').map((s:string)=>'> '+s).join('\n')}
})
export const groupTypes=[Fold,Callout,StableIds,Ink]
