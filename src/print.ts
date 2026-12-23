import {$,$$,native,toast} from './ui'
import {nameOf,type Note} from './model'

export async function printDoc(n:Note,format:'png'|'pdf'){
  if($('#print'))return
  const elem=document.createElement('div')
  elem.id='print';elem.setAttribute('aria-hidden','true');elem.inert=true
  const article=$('#scroll article').cloneNode(true) as HTMLElement
  const heading=document.createElement('h1')
  heading.id='printTitle';heading.textContent=nameOf(n)
  $('#title',article).replaceWith(heading)
  $$('#custom,.meta,.backlinks,.ib,#cover button,.ProseMirror-trailingBreak+.widget',article).forEach(b=>b.remove())
  $$('[contenteditable]',article).forEach(v=>v.removeAttribute('contenteditable'))
  $$('.is-empty,.match,.selected-block,.ProseMirror-selectednode',article).forEach(v=>v.classList.remove('is-empty','match','selected-block','ProseMirror-selectednode'))
  $$('.fold-body',article).forEach(el=>el.hidden=false)
  $$('.tiptap li[data-checked] label',article).forEach(el=>el.textContent=el.parentElement?.dataset.checked==='true'?'☑':'☐')
  const style=getComputedStyle($('#scroll'))
  for(const key of ['--canvas','--ink','--text','--base','--leading','--accent','--dim','--muted'])elem.style.setProperty(key,style.getPropertyValue(key))
  elem.style.backgroundColor=style.getPropertyValue('--canvas')
  elem.style.backgroundImage=style.backgroundImage
  elem.style.backgroundSize=style.backgroundSize
  $('.tiptap',article).style.fontFamily=getComputedStyle($('#scroll .tiptap')).fontFamily
  heading.style.fontFamily=getComputedStyle($('#scroll #title')).fontFamily
  elem.append(article);document.body.append(elem)
  document.body.classList.add('printing')
  try{
    await document.fonts.ready
    await Promise.all($$('img',elem).map(async img=>{try{await (img as HTMLImageElement).decode()}catch{throw Error('有图片还未加载，请检查后重试')}}))
    await new Promise(r=>setTimeout(r,110))
    const width=elem.offsetWidth,height=Math.ceil(elem.scrollHeight)
    const cuts=[0],lines:number[][]=[]
    const add=(rect:DOMRect)=>{if(rect.height&&rect.height<900)lines.push([rect.top,rect.bottom])}
    $$('tr,img,.page-card,.attachment,.site-card,h1,h2,h3,#cover,pre',elem).forEach(el=>add(el.getBoundingClientRect()))
    const walker=document.createTreeWalker(elem,NodeFilter.SHOW_TEXT),range=document.createRange()
    while(walker.nextNode()){
      range.selectNodeContents(walker.currentNode)
      for(const r of range.getClientRects())add(r)
    }
    const limit=Math.floor(width*(841.89-57)/595.28)
    let start=0
    while(height-start>limit){
      let end=start+limit
      for(const [top,bottom] of lines.sort((a,b)=>b[0]-a[0]))if(top<end&&bottom>end&&top>start+limit*.18)end=Math.floor(top)-1
      cuts.push(end);start=end
    }
    cuts.push(height)
    if(await native('renderDocument',format,{name:nameOf(n),width,height,cuts}))toast(format==='pdf'?'已导出 '+(cuts.length-1)+' 页 PDF':'已导出 PNG 长图')
  }finally{document.body.classList.remove('printing');elem.remove()}
}
