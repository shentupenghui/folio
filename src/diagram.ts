import {Node} from '@tiptap/core'
import {$,$$,esc,dismiss,modal,native,toast} from './ui'

type Mermaid={initialize:(config:object)=>void,render:(id:string,text:string,container:HTMLElement)=>Promise<{svg:string}>}
const samples=[
  'flowchart LR\n  A[草稿] --> B{审核}\n  B -->|通过| C[发布]\n  B -->|修改| A',
  'sequenceDiagram\n  participant A as 客户端\n  participant B as 服务端\n  A->>B: 查询文档\n  B-->>A: 返回内容',
  'erDiagram\n  PROJECT ||--o{ TASK : includes\n  TASK ||--o{ SUBTASK : contains'
]
let loader:Promise<Mermaid>|undefined
function engine(){
  if(!loader)loader=new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='mermaid.min.js'
    script.onload=()=>{
      try{
        const m=(window as any).mermaid as Mermaid
        m.initialize({startOnLoad:false,securityLevel:'strict',htmlLabels:false,flowchart:{htmlLabels:false},theme:'neutral',suppressErrorRendering:true,maxTextSize:25000,maxEdges:350,fontFamily:'-apple-system, sans-serif'})
        resolve(m)
      }catch(e){reject(e)}
    }
    script.onerror=()=>reject(Error('图表组件加载失败'))
    document.head.append(script)
  })
  return loader
}
const pending=new WeakMap<HTMLElement,Promise<boolean>>()
let serial=0
async function draw(source:string){
  if(!/^\s*(flowchart|graph|sequenceDiagram|erDiagram)\b/i.test(source))throw Error('请以 flowchart、sequenceDiagram 或 erDiagram 开头')
  if(source.length>25000||/%%\s*\{|<|(?:^|[;\n])\s*(?:click|style|classDef|linkStyle|links?)\b|@\s*\{|(?:url\s*\(|(?:https?|file|data|javascript):)/i.test(source.replaceAll('<-','-')))throw Error('仅支持本地图表，请移除外链、配置或自定义样式')
  const m=await engine(),box=document.createElement('div')
  box.className='diagram-measure';document.body.append(box)
  try{
    const {svg}=await m.render('graph'+(++serial),source,box)
    const doc=new DOMParser().parseFromString(svg,'image/svg+xml')
    if(doc.documentElement.localName!=='svg'||doc.querySelector('parsererror,foreignObject,script,iframe,image,object,embed'))throw Error('无法生成安全的图表')
    for(const node of doc.querySelectorAll('*'))for(const a of [...node.attributes]){
      if(/^on/i.test(a.localName)||a.localName==='href'&&!a.value.startsWith('#'))node.removeAttributeNode(a)
    }
    const raw=new XMLSerializer().serializeToString(doc.documentElement)
    const url=await new Promise<string>((ok,no)=>{
      const reader=new FileReader()
      reader.onload=()=>ok(String(reader.result));reader.onerror=no
      reader.readAsDataURL(new Blob([raw],{type:'image/svg+xml'}))
    })
    const img=new Image()
    img.alt='Mermaid 图表';img.src=url
    await img.decode();return img
  }finally{box.remove()}
}
function render(host:HTMLElement,text:string){
  host.textContent='正在生成图表…'
  const job=draw(text).then(img=>{
    if(pending.get(host)===job)host.replaceChildren(img)
    return true
  }).catch(err=>{
    if(pending.get(host)===job)host.textContent=String(err.message||err).slice(0,350)
    return false
  })
  pending.set(host,job);return job
}
export async function waitForDiagrams(){
  for(const host of $$('#body .diagram'))if(!await pending.get(host))throw Error('请先修正图表语法，再导出文档')
}
export function editDiagram(text:string,apply:(text:string)=>void){
  const el=modal(`<h2>Mermaid 图表</h2><div class="diagram-types"><button>流程图</button><button>时序图</button><button>实体关系图</button></div>
    <textarea aria-label="Mermaid 源码" spellcheck="false" maxlength="25000">${esc(text||samples[0])}</textarea><div class="diagram live"></div>
    <footer><button id="copyDiagram">复制源码</button><button data-cmd="cancel">取消</button><button class="primary">${text?'保存':'插入'}</button></footer>`,'diagram-editor')
  const area=$<HTMLTextAreaElement>('textarea',el),host=$('.live',el),save=$<HTMLButtonElement>('.primary',el)
  let timer=0
  const refresh=async()=>{
    const raw=area.value
    save.disabled=true
    const ok=await render(host,raw)
    if(raw===area.value)save.disabled=!ok
  }
  $$('.diagram-types button',el).forEach((b,j)=>b.onclick=()=>{area.value=samples[j];clearTimeout(timer);refresh();area.focus()})
  area.oninput=()=>{save.disabled=true;clearTimeout(timer);timer=window.setTimeout(refresh,240)}
  el.addEventListener('dialogclose',()=>clearTimeout(timer))
  $('#copyDiagram',el).onclick=async()=>{await native('copyRef',area.value);toast('已复制图表源码')}
  save.onclick=()=>{dismiss();apply(area.value)}
  area.focus();refresh()
}
export const Diagram=Node.create({
  name:'diagram',group:'block',atom:true,
  addAttributes:()=>({source:{default:'',parseHTML:el=>el.dataset.diagram}}),
  parseHTML:()=>[{tag:'div[data-diagram]'}],
  renderHTML:({node})=>['div',{'data-diagram':node.attrs.source},'Mermaid'],
  renderMarkdown:node=>'```mermaid\n'+node.attrs?.source+'\n```',
  addNodeView(){return ({node,getPos,editor})=>{
    const dom=document.createElement('div')
    dom.className='diagram';dom.title='编辑 Mermaid 图表'
    void render(dom,node.attrs.source)
    dom.onclick=()=>{
      if(editor.isEditable)editDiagram(node.attrs.source,source=>{
        if(editor.isDestroyed)return
        const pos=getPos()
        if(pos!=null)editor.view.dispatch(editor.state.tr.setNodeAttribute(pos,'source',source))
      })
    }
    return {dom,stopEvent:()=>true}
  }}
})
