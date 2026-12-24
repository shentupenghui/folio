import {resolveBlock} from './transfers'
import type {Desk} from './main'
import { $, $$, i, btn, esc, modal, dismiss } from './ui'
import { nameOf,visit } from './model'

export function graph(d:Desk){
  const notes=d.live()
  const panel=modal(`<div class="vtop">${i('Network')}<h2>关系图谱</h2>${btn('X','cancel','关闭')}</div>
    <div class="graphbar"><input class="field" placeholder="搜索文档名或标签"><button id="neighbors">只看当前文档的关联</button>${btn('ZoomOut','less','缩小')}${btn('ZoomIn','moreGraph','放大')}</div>
    <div class="graphpaper"></div><p class="hint"></p>`,'graph')
  const links=new Map<string,Set<string>>()
  const valid=new Set(notes.map(n=>n.id))
  for(const n of notes){
    const set=new Set<string>()
    visit(n.body,b=>{const to=b.attrs?.target&&resolveBlock(d.db,b.attrs.target,b.attrs.block).target;if(valid.has(to)&&to!==n.id)set.add(to)})
    if(n.parent&&valid.has(n.parent))set.add(n.parent)
    links.set(n.id,set)
  }
  const active=d.current(),input=$<HTMLInputElement>('input',panel)
  let neighbors=false,zoom=1
  function paint(){
    const near=(id:string,other:string)=>links.get(id)?.has(other)||links.get(other)?.has(id)
    const visible=notes.filter(n=>!neighbors||!active||n===active||near(active.id,n.id))
    const term=input.value.trim().toLowerCase()
    const matches=visible.filter(n=>(nameOf(n)+' '+(n.tags||[]).join(' ')).toLowerCase().includes(term))
    const nodes=term?visible.filter(n=>matches.includes(n)||matches.some(m=>near(m.id,n.id))):visible
    nodes.sort((a,b)=>Number(b===active)-Number(a===active)||(links.get(b.id)?.size||0)-(links.get(a.id)?.size||0))
    const width=Math.max(850,Math.sqrt(nodes.length)*175),height=Math.max(460,width*.64)
    const points=nodes.map((n,j)=>{
      const angle=j*2.39996,r=Math.sqrt(j/Math.max(1,nodes.length-1))
      return {x:width*.5+(width*.5-92)*r*Math.cos(angle),y:height*.5+(height*.5-46)*r*Math.sin(angle),n}
    })
    const map=new Map(points.map(v=>[v.n.id,v])),edges:string[]=[]
    for(const pt of points)for(const target of links.get(pt.n.id)||[]){
      const b=map.get(target)
      if(b)edges.push(`<line x1="${pt.x}" y1="${pt.y}" x2="${b.x}" y2="${b.y}" data-edge="${pt.n.id} ${b.n.id}"/>`)
    }
    $('.graphpaper',panel).innerHTML=`<svg viewBox="0 0 ${width} ${height}" style="width:${Math.max(100,width*zoom/8.5)}%;height:auto" xmlns="http://www.w3.org/2000/svg">${edges.join('')}${points.map(({x,y,n})=>`<g role="button" tabindex="0" data-dot="${n.id}" class="${active===n?'origin':''} ${term&&matches.includes(n)?'found':''}" transform="translate(${x},${y})"><title>${esc(nameOf(n))}</title><circle r="${Math.min(17,7+(links.get(n.id)?.size||0))}"/><text y="29" text-anchor="middle">${esc(nameOf(n).slice(0,11))}</text></g>`).join('')}</svg>`
    $('.hint',panel).textContent=nodes.length+' 篇文档 · '+edges.length+' 条引用与父子关系 · 悬停突出连接，点按打开'
    $$('[data-dot]',panel).forEach(b=>{
      const open=()=>{dismiss();d.go(b.dataset.dot!)}
      b.onclick=open;b.onkeydown=e=>{if(e.key==='Enter')open()}
      b.onmouseenter=()=>$$('[data-edge]',panel).forEach(l=>l.classList.toggle('hot',l.dataset.edge!.split(' ').includes(b.dataset.dot!)))
      b.onmouseleave=()=>$$('[data-edge]',panel).forEach(l=>l.classList.remove('hot'))
    })
  }
  input.oninput=paint
  $('#neighbors',panel).hidden=!active
  $('#neighbors',panel).onclick=()=>{neighbors=!neighbors;$('#neighbors',panel).classList.toggle('on',neighbors);paint()}
  $('[data-cmd=less]',panel).onclick=()=>{zoom=Math.max(1,zoom/1.25);paint()}
  $('[data-cmd=moreGraph]',panel).onclick=()=>{zoom=Math.min(4,zoom*1.25);paint()}
  paint()
}
