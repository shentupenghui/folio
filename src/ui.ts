import { Bell, Flag, Repeat2, Tags, Hash, Pin, Crop, ZoomIn, ZoomOut, ScanText, Globe, Bookmark, Zap, Link, Network, PanelLeftClose, ArrowUpRight, BookOpen, Bold, CalendarDays, CalendarCheck, Check, CheckCheck, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Circle, CircleCheck, CircleCheckBig, CircleHelp, Clock3, Code, CodeXml, Columns2, Copy, CornerDownLeft, Download, Ellipsis, FileDown, FilePlus2, FileText, Folder, FolderOpen, FolderPlus, FolderInput, GripVertical, Heading1, Heading2, Heading3, Highlighter, Image, Italic, Link2, List, ListChecks, ListOrdered, ListTree, Menu, Minus, Moon, PanelLeft, Plus, Quote, Redo2, RotateCcw, Search, Settings2, Settings, Share, Smile, SquareCheck, SquarePen, Star, Strikethrough, Sun, Table2, Trash2, Type, Underline, Undo2, Upload, X, Laptop, ExternalLink, ArchiveRestore, AlertCircle, AlignLeft, Files, SquareArrowOutUpRight, Palette, Paperclip, Maximize2, PenLine, IndentIncrease, IndentDecrease, TextQuote, ArrowDown, ArrowUp, MinusCircle, Inbox, Rows3, PanelRight, Book, Calendar, AArrowUp, CheckSquare } from 'lucide'
const icons={Bell,Flag,Repeat2,Tags, Hash, Pin, Crop, ZoomIn, ZoomOut, ScanText, Globe, Bookmark, Zap, Link, Network, PanelLeftClose, ArrowUpRight, BookOpen, Bold, CalendarDays, CalendarCheck, Check, CheckCheck, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Circle, CircleCheck, CircleCheckBig, CircleHelp, Clock3, Code, CodeXml, Columns2, Copy, CornerDownLeft, Download, Ellipsis, FileDown, FilePlus2, FileText, Folder, FolderOpen, FolderPlus, FolderInput, GripVertical, Heading1, Heading2, Heading3, Highlighter, Image, Italic, Link2, List, ListChecks, ListOrdered, ListTree, Menu, Minus, Moon, PanelLeft, Plus, Quote, Redo2, RotateCcw, Search, Settings2, Settings, Share, Smile, SquareCheck, SquarePen, Star, Strikethrough, Sun, Table2, Trash2, Type, Underline, Undo2, Upload, X, Laptop, ExternalLink, ArchiveRestore, AlertCircle, AlignLeft, Files, SquareArrowOutUpRight, Palette, Paperclip, Maximize2, PenLine, IndentIncrease, IndentDecrease, TextQuote, ArrowDown, ArrowUp, MinusCircle, Inbox, Rows3, PanelRight, Book, Calendar, AArrowUp, CheckSquare}
export type Icon=keyof typeof icons
export const $=<T extends HTMLElement=HTMLElement>(s:string,root:ParentNode=document)=>root.querySelector<T>(s)!
export const $$=(s:string,root:ParentNode=document)=>Array.from(root.querySelectorAll<HTMLElement>(s))
export function esc(s:unknown){return String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")}
const iconCache=new Map<string,string>()
export function i(key:Icon, size=18,weight=1.8){
  const name=key+':'+size+':'+weight
  const hit=iconCache.get(name)
  if(hit)return hit
  const svg=`<svg class="i" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" fill="none">${icons[key].map(([tag,a])=>`<${tag} ${Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')}/ >`.replace('/ >','/>')).join('')}</svg>`
  iconCache.set(name,svg)
  return svg
}
export const btn=(icon:Icon,cmd:string,label:string,size=18,cls='')=>`<button type="button" class="ib ${cls}" data-cmd="${cmd}" title="${esc(label)}" aria-label="${esc(label)}">${i(icon,size)}</button>`
export const emoji=(s?:string,size=17)=>s?`<span class="emoji" style="font-size:${size}px">${esc(s)}</span>`:i('FileText',size)
export const native= (action:string,value='',args:object={}):Promise<any> => (window as any).webkit.messageHandlers.folio.postMessage({action,value,...args})

let timer=0
export function toast(message:string,err=false,duration=err?5800:2200){
  const el=$('#toast')
  el.hidden=false
  el.innerHTML=i(err?'AlertCircle':'Check',16)+esc(message)
  clearTimeout(timer)
  timer=window.setTimeout(()=>el.hidden=true,duration)
}
export const fail=(e:any)=>toast(e.message||String(e),true)

export type Anchor = HTMLElement | {left:number,top:number,bottom:number,right?:number}
export type Item = [Icon,string,()=>void,string?,string?] | null
const popup=$('#popup'),layer=$('#layer')
export function closePop(){popup.hidden=true;popup.innerHTML='';popup.className='';popup.onclick=null;popup.onmousedown=null}
export function position(el:HTMLElement,anchor:Anchor,right=false) {
  const r=anchor instanceof HTMLElement?anchor.getBoundingClientRect():anchor
  const x=right?(r.right??r.left)-el.offsetWidth:r.left
  const y=r.bottom+6+el.offsetHeight>innerHeight-8 ? r.top-6-el.offsetHeight : r.bottom+6
  el.style.left=Math.max(9,Math.min(x,innerWidth-el.offsetWidth-9))+'px'
  el.style.top=Math.max(9,Math.min(y,innerHeight-el.offsetHeight-9))+'px'
}
export function pop(anchor:Anchor,html:string,css='',right=false){
  closePop()
  popup.className=css
  popup.innerHTML=html
  popup.hidden=false
  position(popup,anchor,right)
  return popup
}
export function menu(anchor:Anchor,items:Item[],right=false){
  const el=pop(anchor,items.map((it,j)=>it?`<button data-item="${j}" class="option ${it[4]||''}">${i(it[0],16)}<span class="cut">${esc(it[1])}</span><kbd>${esc(it[3])}</kbd></button>`:'<hr>').join(''),'menu',right)
  el.onclick=e=>{
    const b=(e.target as Element).closest<HTMLElement>('[data-item]')
    if(b){closePop();items[Number(b.dataset.item)]?.[2]()}
  }
}
export function dismiss(){
  layer.lastElementChild?.dispatchEvent(new Event('dialogclose'))
  layer.lastElementChild?.remove()
  if(layer.lastElementChild){
    const previous=layer.lastElementChild as HTMLElement
    previous.hidden=false
    previous.querySelector<HTMLElement>('[data-resume]')?.focus()
    return
  }
  layer.hidden=true;layer.onclick=null;layer.onkeydown=null
}
export function closeDialogs(){while(layer.lastElementChild)dismiss()}
export function modal(html:string,css='',nested=false){
  closePop()
  $('#tools').hidden=true
  if(!nested)closeDialogs()
  else if(layer.lastElementChild)(layer.lastElementChild as HTMLElement).hidden=true
  layer.hidden=false
  layer.insertAdjacentHTML('beforeend',`<div class="dialog ${css}" role="dialog" aria-modal="true">${html}</div>`)
  layer.onclick=e=>{if(e.target===layer)dismiss()}
  return layer.lastElementChild as HTMLElement
}
export function ask(title:string,value:string,done:(s:string)=>void,placeholder='输入名称',label='确定'){
  const el=modal(`<form><h2>${esc(title)}</h2><input class="field" maxlength="300" placeholder="${esc(placeholder)}" value="${esc(value)}"><footer><button type="button" data-cmd="cancel">取消</button><button class="primary">${label}</button></footer></form>`,'small')
  const f=$<HTMLInputElement>('input',el);f.focus();f.select()
  $('form',el).onsubmit=e=>{e.preventDefault();const s=f.value.trim();dismiss();done(s)}
}
export function confirmAction(title:string,info:string,label:string,done:()=>void) {
  const el=modal(`<h2>${esc(title)}</h2><p>${esc(info)}</p><footer><button data-cmd="cancel">取消</button><button class="danger">${label}</button></footer>`,'small')
  $('.danger',el).onclick=()=>{dismiss();done()}
  $('button',el).focus()
}
document.addEventListener('mousedown',e=>{
  if(!popup.hidden&&!popup.contains(e.target as Element))closePop()
},true)
window.addEventListener('resize',()=>{closePop();$('#tools').hidden=true;$('#handle').hidden=true})
