import {Node} from '@tiptap/core'
import katex from 'katex'
import {$,modal,dismiss,esc,toast} from './ui'

function render(source:string,block:boolean){
  return katex.renderToString(source,{displayMode:block,throwOnError:true,trust:false,output:'html',maxExpand:600,maxSize:15})
}
export function editMath(block:boolean,initial:string,save:(source:string)=>void){
  const el=modal(`<h2>${block?'独立公式':'行内公式'}</h2><div class="math-preview"></div>
    <textarea class="field" maxlength="8000" spellcheck="false" placeholder="输入 LaTeX，例如 \\frac{a}{b}">${esc(initial)}</textarea>
    <footer><button data-cmd="cancel">取消</button><button class="primary">${initial?'保存':'插入'}</button></footer>`,'math-editor',true)
  const input=$<HTMLTextAreaElement>('textarea',el),preview=$('.math-preview',el)
  function paint(){
    try{preview.innerHTML=render(input.value||'E=mc^2',block);return true}
    catch(e){preview.textContent=String(e);return false}
  }
  paint();input.focus();input.oninput=paint
  $('.primary',el).onclick=()=>{
    if(!input.value.trim()||!paint())return toast('请先输入有效的 LaTeX 公式',true)
    dismiss();save(input.value.trim())
  }
  input.onkeydown=e=>{if(e.metaKey&&e.key==='Enter')$('.primary',el).click()}
}
function math(block:boolean){
  const tag=block?'div':'span'
  return Node.create({
    name:block?'formula':'inlineMath',group:block?'block':'inline',inline:!block,atom:true,
    addAttributes:()=>({latex:{default:'',parseHTML:el=>el.dataset.latex}}),
    parseHTML:()=>[{tag:tag+'[data-latex]'}],
    renderHTML:({node})=>[tag,{'data-latex':node.attrs.latex},node.attrs.latex],
    renderText:({node})=>node.attrs.latex,
    renderMarkdown(node){const delim=block?'$$\n':'$';return delim+node.attrs?.latex+(block?'\n$$':'$')},
    addNodeView(){return ({editor,node,getPos})=>{
      const dom=document.createElement(tag),source=String(node.attrs.latex)
      dom.className=block?'formula-display':'formula-inline';dom.title=source;dom.setAttribute('aria-label',source)
      try{dom.innerHTML=render(source,block)}catch{dom.textContent=source}
      dom.onclick=()=>{
        if(editor.isEditable)editMath(block,source,s=>{
          if(editor.isDestroyed)return
          const pos=getPos()
          if(pos!=null)editor.view.dispatch(editor.state.tr.setNodeAttribute(pos,'latex',s))
        })
      }
      return {dom,stopEvent:()=>true}
    }}
  })
}
export const inlineMath=math(false),formula=math(true)
