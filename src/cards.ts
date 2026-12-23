import type {Editor} from '@tiptap/core'
import { $, $$, btn, i, esc, modal, dismiss, pop, closePop, toast } from './ui'
import {nameOf,textOf,type Note} from './model'
type Attrs=Record<string,any>
const shades=['peach','mint','sky','haze','moss','dawn','ocean','dusk','plain']
const names=['杏子','薄荷','晴空','丁香','林间','落日','海湾','暮色','素白']
export function cardView(a:Attrs,get:(id:string)=>Note|undefined,open:(id:string)=>void,design:()=>void){
  const n=get(a.target)
  const dom=document.createElement('section')
  dom.className='page-card '+(shades.includes(a.tint)?a.tint:'sky')+' layout-'+a.layout+' size-'+a.size
  dom.contentEditable='false'
  const intro=n?.body.content?.map(textOf).find(s=>s.trim()) || '打开文档'
  dom.innerHTML=`<span>${esc(n?.icon||'📄')}${i('ArrowUpRight',16)}</span><b class="cut">${n?esc(nameOf(n)):'页面已移除'}</b><small class="cut">${esc(intro)}</small>${btn('Palette','tile','卡片设计',15)}`
  if(a.image){
    dom.classList.add('with-photo')
    dom.style.backgroundImage=`linear-gradient(0deg,#101322b8 0%,#11162528 100%),url("${a.image==='kyoto'?'kyoto.png':a.image}")`
  }
  dom.onmousedown=e=>e.preventDefault()
  dom.onclick=e=>{
    e.stopPropagation()
    if((e.target as Element).closest('button'))return design()
    if(n)open(n.id)
    else toast('文档已被移除，可以去最近删除中查看',true)
  }
  return {dom,stopEvent:()=>true}
}
export function styleCard(ed:Editor,pos:number,pick:(cb:(src:string)=>void)=>void){
  const n=ed.state.doc.nodeAt(pos)
  if(!n||n.type.name!=='pageCard')return
  const a:Attrs={...n.attrs}
  const original=ed.view.nodeDOM(pos) as HTMLElement
  const panel=modal(`<div class="vtop">${i('Palette')}<h2>卡片设计</h2>${btn('X','cancel','关闭')}</div>
    <div class="tilepreview"></div>
    <div class="lineopt">宽度<div class="switch">${['三分之一','一半','整行'].map((s,j)=>`<button data-size="${['third','half','full'][j]}">${s}</button>`).join('')}</div></div>
    <div class="lineopt">排列<div class="switch"><button data-layout="stack">上下</button><button data-layout="compact">紧凑</button><button data-layout="large">海报</button></div></div>
    <div class="lineopt">背景<div class="chips">${shades.map((s,j)=>`<button data-shade="${s}" class="chip ${s}" title="${names[j]}"></button>`).join('')}</div></div>
    <div class="lineopt">图片<button id="local-photo">${i('Image',15)}选择本机图片</button><button id="autumn">京都</button><button id="no-photo">移除</button></div>
    <footer><button data-cmd="cancel">取消</button><button class="primary" id="apply-tile">应用</button></footer>`,'tiledesign')
  function preview(){
    const sample=cardView(a,()=>undefined,()=>{},()=>{}).dom
    sample.innerHTML=original.innerHTML
    $('.tilepreview',panel).replaceChildren(sample)
    $$('[data-size],[data-layout],[data-shade]',panel).forEach(b=>{
      b.classList.toggle('on',b.dataset.size===a.size||b.dataset.layout===a.layout||(!a.image&&b.dataset.shade===a.tint))
      b.onclick=()=>{
        if(b.dataset.size)a.size=b.dataset.size
        if(b.dataset.layout)a.layout=b.dataset.layout
        if(b.dataset.shade){a.tint=b.dataset.shade;a.image=''}
        preview()
      }
    })
  }
  $('#local-photo',panel).onclick=()=>pick(src=>{a.image=src;preview()})
  $('#autumn',panel).onclick=()=>{a.image='kyoto';preview()}
  $('#no-photo',panel).onclick=()=>{a.image='';preview()}
  $('#apply-tile',panel).onclick=()=>{
    dismiss()
    if(!ed.isDestroyed&&ed.state.doc.nodeAt(pos)?.attrs.bid===a.bid)
      ed.view.dispatch(ed.state.tr.setNodeMarkup(pos,undefined,a))
  }
  preview()
}

const inks=['#667085','#da4343','#cf711e','#198758','#058296','#2b6ddb','#8757cf','#d14881']
const highlights=['#dfe3eb','#ffcfc9','#ffe4ae','#fff0a6','#c6f2d2','#c8e7ff','#e5d7ff','#ffd4ec']
export function colors(ed:Editor,anchor:HTMLElement){
  function row(name:string,values:string[]){
    return `<div class="chips"><button data-kind="${name}" data-color="" title="清除">${i('X',14)}</button>${values.map(s=>`<button class="chip" data-kind="${name}" data-color="${s}" style="background:${s}"></button>`).join('')}<label title="自定义颜色">${i('Palette',16)}<input type="color" value="${values[3]}" data-kind="${name}"></label></div>`
  }
  const panel=pop(anchor,`<small>文字颜色</small>${row('ink',inks)}<small>高亮颜色</small>${row('highlight',highlights)}`,'swatches',true)
  const {from,to}=ed.state.selection
  function apply(type:string,color:string){
    closePop()
    if(ed.isDestroyed)return
    const chain=ed.chain().focus().setTextSelection({from,to})
    if(color)chain.setMark(type,{color}).run()
    else chain.unsetMark(type).run()
  }
  panel.onmousedown=e=>{if(!(e.target instanceof HTMLInputElement))e.preventDefault()}
  $$('button',panel).forEach(b=>b.onclick=()=>apply(b.dataset.kind!,b.dataset.color!))
  $$('input',panel).forEach(f=>f.onchange=()=>apply(f.dataset.kind!,(f as HTMLInputElement).value))
}
