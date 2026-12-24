import {$,$$,esc,native,toast,modal,dismiss,fail} from './ui'
import {waitForDiagrams} from './diagram'
import {nameOf,type Note} from './model'

function snapshot(n:Note){
  const article=$('#scroll article').cloneNode(true) as HTMLElement
  const heading=document.createElement('h1')
  heading.id='printTitle';heading.textContent=nameOf(n)
  $('#title',article).replaceWith(heading)
  $$('#custom,.meta,.daytasks,.backlinks,.ib,#cover button,.ProseMirror-separator,.ProseMirror-trailingBreak+.widget',article).forEach(b=>b.remove())
  $$('[contenteditable]',article).forEach(v=>v.removeAttribute('contenteditable'))
  $$('.embedded-set [data-properties]',article).forEach(el=>el.remove())
  $$('.embedded-set button',article).forEach(el=>{const label=document.createElement('strong');label.textContent=el.textContent;el.replaceWith(label)})
  $$('.embedded-set',article).forEach(el=>el.classList.add('static-set'))
  $$('.is-empty,.match,.selected-block,.ProseMirror-selectednode',article).forEach(v=>v.classList.remove('is-empty','match','selected-block','ProseMirror-selectednode'))
  $$('.fold-body',article).forEach(el=>el.hidden=false)
  $$('.tiptap li[data-checked] label',article).forEach(el=>el.textContent=el.parentElement?.dataset.checked==='true'?'☑':'☐')
  $$('.code-actions,.fold .toggle+button,.attachment small',article).forEach(el=>el.remove())
  $$('.fold .toggle',article).forEach(el=>{
    const label=document.createElement('strong');label.textContent=el.textContent;el.replaceWith(label)
  })
  $$('[data-calc-result]',article).forEach(el=>{el.textContent=el.dataset.calcResult||'';el.removeAttribute('data-calc-result')})
  $$('[data-reminder]',article).forEach(el=>el.removeAttribute('data-reminder'))
  return article
}

const papers={A4:[595.28,841.89],Letter:[612,792],A5:[419.53,595.28]}
export const paperControls=`<div class="paper-options"><label>纸张<select id="paperSize">${Object.keys(papers).map(s=>`<option>${s}</option>`).join('')}</select></label><label>底部页码<input type="checkbox" id="pageNumbers"></label></div>`
export function paperSettings(root:HTMLElement){
  return {paper:$<HTMLSelectElement>('#paperSize',root).value as keyof typeof papers,numbers:$<HTMLInputElement>('#pageNumbers',root).checked}
}
export function pdfOptions(n:Note){
  const root=modal(`<h2>导出分页 PDF</h2>${paperControls}<footer><button data-cmd="cancel">取消</button><button class="primary">导出…</button></footer>`,'arrange')
  $('.primary',root).onclick=()=>{
    const options=paperSettings(root)
    dismiss()
    return printDoc(n,'pdf','',options).catch(fail)
  }
}
export async function printDoc(n:Note,format:'png'|'pdf',batchPath='',options:ReturnType<typeof paperSettings>={paper:'A4',numbers:false}){
  if($('#print'))throw Error('已有导出任务')
  await waitForDiagrams()
  const elem=document.createElement('div')
  elem.id='print';elem.setAttribute('aria-hidden','true');elem.inert=true
  const article=snapshot(n)
  const style=getComputedStyle($('#scroll'))
  for(const key of ['--canvas','--ink','--text','--base','--leading','--accent','--dim','--muted'])elem.style.setProperty(key,style.getPropertyValue(key))
  elem.style.backgroundColor=style.getPropertyValue('--canvas')
  elem.style.backgroundImage=style.backgroundImage
  elem.style.backgroundSize=style.backgroundSize
  $('.tiptap',article).style.fontFamily=getComputedStyle($('#scroll .tiptap')).fontFamily
  $('#printTitle',article).style.fontFamily=getComputedStyle($('#scroll #title')).fontFamily
  elem.append(article);document.body.append(elem)
  document.body.classList.add('printing')
  try{
    await document.fonts.ready
    await Promise.all($$('img',elem).map(async img=>{try{await (img as HTMLImageElement).decode()}catch{throw Error('有图片还未加载，请检查后重试')}}))
    await new Promise(r=>setTimeout(r,110))
    const width=elem.offsetWidth,height=Math.ceil(elem.scrollHeight)
    const cuts=[0],lines:number[][]=[]
    const add=(rect:DOMRect)=>{if(rect.height&&rect.height<900)lines.push([rect.top,rect.bottom])}
    $$('tr,img,.page-card,.attachment,.site-card,h1,h2,h3,#cover,pre,.board-preview,.formula-display',elem).forEach(el=>add(el.getBoundingClientRect()))
    const walker=document.createTreeWalker(elem,NodeFilter.SHOW_TEXT),range=document.createRange()
    while(walker.nextNode()){
      range.selectNodeContents(walker.currentNode)
      for(const r of range.getClientRects())add(r)
    }
    const [pw,ph]=papers[options.paper]
    const limit=Math.floor(width*(ph-57)/pw)
    let start=0
    while(height-start>limit){
      let end=start+limit
      for(const [top,bottom] of lines.sort((a,b)=>b[0]-a[0]))if(top<end&&bottom>end&&top>start+limit*.18)end=Math.floor(top)-1
      cuts.push(end);start=end
    }
    cuts.push(height)
    if(await native('renderDocument',format,{name:nameOf(n),width,height,cuts,batchPath,...options})&&!batchPath)toast(format==='pdf'?'已导出 '+(cuts.length-1)+' 页 PDF':'已导出 PNG 长图')
  }finally{document.body.classList.remove('printing');elem.remove()}
}

const pageCSS=`body{margin:0;color:#202531;font:17px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
article{max-width:750px;margin:auto;padding:5vw 6vw 12vh;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.35;margin:1.6em 0 .45em}article>img{max-height:320px;width:100%;object-fit:cover}
img,svg{max-width:100%;height:auto;border-radius:12px}p{margin:.48em 0;white-space:pre-wrap}
a{color:#2166cc}blockquote{padding-left:1em;margin-left:0;border-left:3px solid #aac4eb}
pre,section,.board-preview,.callout{padding:1em;background:#f5f7fa;border-radius:12px;margin:1.2em 0}
pre,.formula-display,.tableWrapper{overflow:auto}pre{font:14px/1.6 Menlo,monospace}pre code{font:inherit}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #dde2ea;padding:4px 12px}
th{background:#f5f7fa}li:has(>label){list-style:none}li>label{float:left;margin-left:-1.45em}
.hljs-keyword,.hljs-built_in,.hljs-literal{color:#873ba4}.hljs-string,.hljs-title{color:#087368}
.hljs-number,.hljs-attr{color:#ab5021}.hljs-comment{color:#6b7787}`
export async function exportHTML(n:Note){
  await waitForDiagrams()
  const article=snapshot(n),name=nameOf(n),title=esc(name),cover=n.cover
  const math=$('.katex',article)?await native('mathCSS'):''
  $$('#cover,.page-card small,svg.i,.ProseMirror-trailingBreak',article).forEach(el=>el.remove())
  $$('#docicon',article).forEach(b=>{
    const strong=document.createElement('strong');strong.textContent=b.textContent;b.replaceWith(strong)
  })
  $$('.site-card',article).forEach(card=>{
    const link=document.createElement('a');link.href=$('small',card)?.textContent||''
    link.textContent=card.textContent;card.replaceChildren(link)
  })
  $$('button,input,textarea,script,style,object,form,iframe',article).forEach(b=>b.remove())
  if(cover==='kyoto'||cover?.startsWith('folio-image://local/')){
    const img=document.createElement('img')
    img.src=await native('htmlImage',cover);article.prepend(img)
  }
  for(const img of $$('img',article)){
    const src=img.getAttribute('src')||''
    if(src.startsWith('folio-image://local/'))img.setAttribute('src',await native('htmlImage',src))
    else if(img.closest('.diagram')&&/^data:image\/svg\+xml;base64,/i.test(src))continue
    else if(!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(src))img.replaceWith(img.getAttribute('alt')||'图片')
  }
  // Keep only document content. Drop private attributes, edit controls and local URLs.
  const tags=new Set('p br h1 h2 h3 h4 strong b i em a span u s del mark div section img hr blockquote ul li ol label pre code table thead tbody tr td th colgroup col sub sup small svg g path line rect text title'.split(' '))
  for(const el of $$('*',article)){
    const tag=el.localName
    if(!tags.has(tag)){el.replaceWith(...Array.from(el.childNodes));continue}
    const generated=el.closest('.katex,.board-preview')
    for(const {name,value} of Array.from(el.attributes)){
      if(name==='class'||name==='colspan'||name==='rowspan'||name==='start')continue
      if(tag==='col'&&name==='style'&&/^\s*(?:min-)?width:\s*[0-9.]+px;?\s*$/.test(value))continue
      if(tag==='img'&&['src','alt'].includes(name))continue
      if(tag==='a'&&name==='href'&&/^(https?:\/\/|mailto:)/i.test(value))continue
      if(generated&&/^(viewBox|xmlns|x|y|x1|x2|y1|y2|d|fill|stroke|stroke-width|stroke-opacity|width|height|transform|rx|font-size|font-weight|text-anchor|preserveAspectRatio)$/.test(name)&&!value.includes('url('))continue
      if(generated&&name==='style'&&!/url\s*\(/i.test(value))continue
      el.removeAttribute(name)
    }
  }
  const html=`<!doctype html><html lang="zh-Hans"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${title}</title><style>${pageCSS}${math}</style></head><body>${article.outerHTML}</body></html>`
  const saved=await native('exportHTML',html,{name})
  if(saved)toast('已导出离线网页')
  return saved
}
