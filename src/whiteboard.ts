import {Node} from '@tiptap/core'
import {$,$$,esc,i,modal,dismiss,toast} from './ui'
import {uid} from './model'

type Shape={id:string,text:string,x:number,y:number,kind:string,color:number}
type Scene={nodes:Shape[],links:{from:string,to:string}[]}
const colors=['#dceaff','#fff0bf','#d2f1e2','#eae2ff','#ffddd7','#edf0f3']
const clean=(v:Scene|null):Scene=>({
  nodes:(Array.isArray(v?.nodes)?v.nodes:[]).filter(n=>n&&typeof n.id==='string'&&Number.isFinite(n.x)&&Number.isFinite(n.y)).map(n=>({
    id:n.id,x:n.x,y:n.y,text:String(n.text||''),kind:n.kind,color:colors[n.color]?n.color:0})),
  links:(Array.isArray(v?.links)?v.links:[]).filter(l=>l&&typeof l.from==='string'&&typeof l.to==='string').map(l=>({from:l.from,to:l.to}))
})
function bounds(scene:Scene){
  const xs=scene.nodes.map(n=>n.x),ys=scene.nodes.map(n=>n.y)
  if(!xs.length)return [-240,-120,480,240]
  const x=Math.min(...xs)-132,y=Math.min(...ys)-88
  return [x,y,Math.max(...xs)+132-x,Math.max(...ys)+88-y]
}
function draw(scene:Scene,selected=''){
  const positions=new Map(scene.nodes.map(n=>[n.id,n]))
  const paths=scene.links.map(({from,to},j)=>{
    const a=positions.get(from),b=positions.get(to)
    if(!a||!b)return ''
    const dx=b.x-a.x,dy=b.y-a.y
    const angle=Math.atan2(dy,dx)
    const fit=(n:Shape)=>n.kind==='diamond'?Math.abs(dx)/100+Math.abs(dy)/64:Math.max(Math.abs(dx)/91,Math.abs(dy)/44)
    if(fit(b)<1)return ''
    const ex=b.x-dx/fit(b),ey=b.y-dy/fit(b)
    return `<g data-edge="${j}"><line x1="${a.x}" y1="${a.y}" x2="${ex}" y2="${ey}" stroke="#8395af" stroke-width="2.4"/><line x1="${a.x}" y1="${a.y}" x2="${ex}" y2="${ey}" stroke="transparent" stroke-width="14"/>
      <path d="M0,0 L-11,-5 L-11,5Z" fill="#8395af" transform="translate(${ex},${ey}) rotate(${angle*180/Math.PI})"/></g>`
  }).join('')
  return paths+scene.nodes.map(n=>{
    const fill=colors[n.color],diamond=n.kind==='diamond',active=n.id===selected
    const shape=diamond?'<path d="M0,-64 L100,0 L0,64 L-100,0Z"':`<rect x="-91" y="-44" width="182" height="88" rx="${n.kind==='memo'?4:18}"`
    const lines:string[]=[]
    for(const line of n.text.split('\n')){
      let s='',width=0
      for(const ch of line){
        const weight=ch.codePointAt(0)!<128 ? .59 : 1
        if(width+weight>(diamond?7:11)){lines.push(s);s='';width=0}
        width+=weight;s+=ch
      }
      lines.push(s)
    }
    if(lines.length>3){lines.length=3;lines[2]=lines[2].slice(0,-1)+'…'}
    return `<g transform="translate(${n.x},${n.y})" data-shape="${esc(n.id)}">
      ${shape} fill="${fill}" stroke="${active?'#3175ea':'#536789'}" stroke-opacity="${active?1:.21}" stroke-width="${active?3:1}"/>
      <title>${esc(n.text)}</title>${lines.map((s,j)=>`<text y="${5+(j-(lines.length-1)/2)*19}" fill="#26374c" font-size="14" font-weight="500" text-anchor="middle">${esc(s)}</text>`).join('')}</g>`
  }).join('')
}
function svg(scene:Scene){
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds(scene).join(' ')}">${draw(scene)}</svg>`
}

export function editBoard(original:Scene|null,save:(scene:Scene)=>void){
  let scene=clean(original),active='',wire='',z=1,x=0,y=0
  const el=modal(`<div class="board-bar"><b>${i('Network')} 白板</b>
    <button data-add="memo">＋ 便签</button><button data-add="box">▢ 步骤</button><button data-add="diamond">◇ 判断</button>
    <button class="board-branch">添加分支</button><button class="wire">连线</button>
    <button class="board-back" title="撤销">${i('Undo2',16)}</button><button class="board-next" title="重做">${i('Redo2',16)}</button>
    <span></span><button data-cmd="cancel">取消</button><button class="primary">完成</button></div>
    <div class="viewport"><svg xmlns="http://www.w3.org/2000/svg"></svg>
      <div class="board-zoom"><button>−</button><button title="适应窗口">100%</button><button>＋</button></div></div>
    <div class="board-tools"><small>拖动空白处移动画布，滚轮缩放。双击空白处添加便签，双击连线删除。</small>
      <input class="field" placeholder="节点文字" maxlength="200" aria-label="节点文字">
      ${colors.map((c,j)=>`<button data-color="${j}" style="background:${c}" aria-label="颜色 ${j+1}"></button>`).join('')}
      <button class="red remove-shape">删除</button></div>`,'board-editor')
  const area=$('.viewport',el),canvas=$('svg',area),input=$<HTMLInputElement>('input',el)
  const history:string[]=[],future:string[]=[],zoom=$$('.board-zoom button',el)
  const node=()=>scene.nodes.find(n=>n.id===active)
  const width=()=>area.clientWidth,height=()=>area.clientHeight
  function remember(){
    history.push(JSON.stringify(scene));if(history.length>80)history.shift()
    future.length=0
  }
  function step(stack:string[],other:string[]){
    if(!stack.length)return
    other.push(JSON.stringify(scene));scene=JSON.parse(stack.pop()!);active=wire='';render()
  }
  function position(){
    canvas.setAttribute('viewBox',[x,y,width()/z,height()/z].join(' '))
    area.style.backgroundSize=24*z+'px '+24*z+'px'
    area.style.backgroundPosition=-x*z+'px '+-y*z+'px'
    zoom[1].textContent=Math.round(z*100)+'%'
  }
  function fit(){
    const [left,top,w,h]=bounds(scene)
    z=Math.max(.01,Math.min(width()/w,height()/h,1.25))
    x=left+(w-width()/z)/2;y=top+(h-height()/z)/2;position()
  }
  function scale(change:number,cx=width()/2,cy=height()/2){
    const old=z
    z=Math.min(4,Math.max(.01,z*change))
    x+=cx/old-cx/z;y+=cy/old-cy/z;position()
  }
  function render(redraw=true){
    if(redraw)canvas.innerHTML=draw(scene,active)
    else $$('[data-shape]',canvas).forEach(group=>{
      const selected=group.dataset.shape===active
      const shape=group.firstElementChild!
      shape.setAttribute('stroke',selected?'#3175ea':'#536789')
      shape.setAttribute('stroke-opacity',selected?'1':'.21')
      shape.setAttribute('stroke-width',selected?'3':'1')
    })
    const selected=node()
    $('.board-tools',el).classList.toggle('selected',!!selected)
    if(selected&&input.value!==selected.text)input.value=selected.text
    for(const [sel,disabled] of [['.board-branch',!selected],['.wire',!selected],['.board-back',!history.length],['.board-next',!future.length]] as const)
      $<HTMLButtonElement>(sel,el).disabled=disabled
    $('.wire',el).textContent=wire?'选择终点…':'连线'
  }
  function add(kind:string,from?:Shape,cx=x+width()/z/2,cy=y+height()/z/2){
    remember()
    if(from){cx=from.x+260;cy=from.y}
    while(scene.nodes.some(n=>Math.abs(n.x-cx)<196&&Math.abs(n.y-cy)<120))cy+=144
    active=uid();wire=''
    scene.nodes.push({id:active,x:cx,y:cy,kind,color:from?.color??(kind==='memo'?1:0),text:from?'分支':kind==='memo'?'便签':kind==='box'?'步骤':'条件'})
    if(from)scene.links.push({from:from.id,to:active})
    render()
    if((cx-x+100)*z>width()||(cy-y+64)*z>height())fit()
    input.focus();input.select()
  }
  function remove(){
    if(!active)return
    remember();scene.nodes=scene.nodes.filter(n=>n.id!==active)
    scene.links=scene.links.filter(l=>l.from!==active&&l.to!==active)
    active=wire='';render()
  }
  $$('.board-bar [data-add]',el).forEach(b=>b.onclick=()=>add(b.dataset.add!))
  $('.board-branch',el).onclick=()=>add('box',node())
  $('.wire',el).onclick=()=>{wire=wire?'':active;render()}
  $('.board-back',el).onclick=()=>step(history,future)
  $('.board-next',el).onclick=()=>step(future,history)
  $('.remove-shape',el).onclick=remove
  zoom[0].onclick=()=>scale(.8);zoom[1].onclick=fit;zoom[2].onclick=()=>scale(1.25)
  $$('[data-color]',el).forEach((b,j)=>b.onclick=()=>{const n=node();if(n){remember();n.color=j;render()}})
  let typing=''
  input.onfocus=()=>typing=''
  input.oninput=()=>{
    const n=node();if(!n)return
    if(typing!==active){remember();typing=active}
    n.text=input.value;render()
  }
  const target=(e:MouseEvent,key:string)=>(e.target as Element).closest<SVGElement>('['+key+']')?.getAttribute(key)
  canvas.ondblclick=e=>{
    const edge=target(e,'data-edge'),rect=canvas.getBoundingClientRect()
    if(edge!=null){remember();scene.links.splice(Number(edge),1);render()}
    else if(target(e,'data-shape')){input.focus();input.select()}
    else add('memo',undefined,x+(e.clientX-rect.left)/z,y+(e.clientY-rect.top)/z)
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0)return
    const id=target(e,'data-shape')||''
    if(wire&&id&&wire!==id){
      if(!scene.links.some(l=>l.from===wire&&l.to===id)){remember();scene.links.push({from:wire,to:id})}
      active=id;wire='';render();return
    }
    if(!id)wire=''
    active=id
    const n=node(),ox=n?.x??x,oy=n?.y??y
    let moved=false
    render(false)
    canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove=ev=>{
      const dx=(ev.clientX-e.clientX)/z,dy=(ev.clientY-e.clientY)/z
      if(n){
        if(!moved){remember();moved=true}
        n.x=ox+dx;n.y=oy+dy;render()
      }else{x=ox-dx;y=oy-dy;position()}
    }
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{canvas.onpointermove=null}
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    const rect=canvas.getBoundingClientRect()
    scale(Math.exp(-e.deltaY*.002),e.clientX-rect.left,e.clientY-rect.top)
  }
  el.onkeydown=e=>{
    if(e.target===input)return
    if(e.metaKey&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey)step(future,history);else step(history,future)}
    if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();remove()}
  }
  const observer=new ResizeObserver(position)
  observer.observe(area);el.addEventListener('dialogclose',()=>observer.disconnect())
  $('.primary',el).onclick=()=>{
    if(!scene.nodes.length)return toast('请先添加节点')
    dismiss();save(scene)
  }
  fit();render();el.tabIndex=-1;el.focus()
}

export const Whiteboard=Node.create({
  name:'whiteboard',group:'block',atom:true,
  addAttributes:()=>({scene:{default:null,parseHTML:el=>{try{return clean(JSON.parse(el.dataset.board||''))}catch{return null}}}}),
  parseHTML:()=>[{tag:'div[data-board]'}],
  renderHTML:({node})=>['div',{'data-board':JSON.stringify(node.attrs.scene)},'白板'],
  renderMarkdown:node=>clean(node.attrs?.scene).nodes.map(n=>'- '+n.text).join('\n'),
  addNodeView(){return ({node,getPos,editor})=>{
    const dom=document.createElement('div')
    dom.className='board-preview';dom.title='打开白板';dom.innerHTML=svg(clean(node.attrs.scene))
    dom.onclick=()=>{
      if(!editor.isEditable)return
      editBoard(node.attrs.scene,scene=>{
        if(editor.isDestroyed)return
        const p=getPos()
        if(p!=null)editor.view.dispatch(editor.state.tr.setNodeAttribute(p,'scene',scene))
      })
    }
    return {dom,stopEvent:()=>true}
  }}
})
