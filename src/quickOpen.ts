import {$,$$,esc,modal,emoji,dismiss,i,native} from './ui'
import {dayKey,nameOf,textOf,visit,type Note} from './model'
import {folderPath} from './knowledge'
import {taskIndex,trail} from './taskTree'
import {selectDate} from './calendar'
import {searchAssets} from './clips'
import type {Desk} from './main'

export function parseQuery(input:string){
  const yes:string[]=[],no:string[]=[]
  for(const m of input.trim().matchAll(/(-?)(?:"([^"]+)"|“([^”]+)”|([^\s"]+))/gu)){
    const word=(m[2]||m[3]||m[4]||'').toLowerCase()
    if(word)(m[1]?no:yes).push(word)
  }
  return {yes,no}
}
function excerpt(text:string,terms:string[]){
  const q=text.toLowerCase(),hits=terms.map(s=>q.indexOf(s)).filter(n=>n>=0)
  const start=Math.max(0,(hits.length?Math.min(...hits):0)-24)
  const end=Math.min(text.length,start+128)
  let out=start?'…':''
  for(let j=start;j<end;){
    const hit=terms.find(s=>q.startsWith(s,j))
    if(hit){out+='<mark>'+esc(text.slice(j,j+hit.length))+'</mark>';j+=hit.length}
    else out+=esc(text[j++])
  }
  return out+(end<text.length?'…':'')
}
export function dateQuery(q:string){
  const offset:Record<string,number>={'今天':0,'明天':1,'昨天':-1,today:0,tomorrow:1,yesterday:-1}
  const d=new Date()
  if(typeof offset[q]==='number'){d.setDate(d.getDate()+offset[q]);return dayKey(d)}
  const m=q.match(/^(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})日?$/)
  if(!m)return
  const key=[m[1]||d.getFullYear(),m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')
  if(dayKey(new Date(key+'T12:00:00'))===key)return key
}
type Action={title:string,tip:string,icon:string,expand?:boolean,run:(row:HTMLElement)=>void}
export function quickOpen(d:Desk,clean:()=>boolean,folder:(id:string)=>void,jump:(n:Note,bid:string,terms:string[])=>void){
  const el=modal(`<div class="query">${i('Search',20)}<input placeholder="搜索正文、任务，或输入日期和文件夹名" spellcheck="false"><kbd>esc</kbd></div><div class="results"></div><div class="search-foot">↑ ↓ 选择　↵ 打开　 <span>“精确短语”　-排除词</span></div>`,'searchbox global-find')
  const input=$<HTMLInputElement>('input',el),out=$('.results',el)
  let active=0,rev=0,timer=0
  const select=(index:number)=>{
    const items=$$('.result',out)
    if(!items.length)return
    items[active]?.classList.remove('hot');active=(index+items.length)%items.length
    items[active].classList.add('hot');items[active].scrollIntoView({block:'nearest'})
  }
  input.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return
    if(e.key==='Enter'){$$('.result',out)[active]?.click();e.preventDefault()}
    if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();select(active+(e.key==='ArrowDown'?1:-1))}
  }
  async function update(){
    const version=++rev,valid=()=>version===rev&&el.isConnected
    clearTimeout(timer)
    out.replaceChildren()
    const q=input.value.trim().toLowerCase(),{yes,no}=parseQuery(q)
    const route:Action[]=[],results:Action[]=[]
    const date=dateQuery(q)
    if(date)route.push({title:'每日笔记',icon:i('CalendarDays'),tip:date,run:()=>{
      const n=d.live().find(n=>n.date===date)
      selectDate(date);d.go(n?.id||'days')
    }})
    if(q){
      for(const [title,id] of [['任务','tasks'],['日历','days'],['所有文档','all'],['收件箱','inbox'],['收藏','favorites'],['合集','sets']]){
        if(title.includes(q)||id===q)route.push({title,icon:i('ArrowUpRight'),tip:'打开视图',run:()=>d.go(id)})
      }
      for(const f of d.db.folders)if(f.name.toLowerCase().includes(q))route.push({title:f.name,icon:i('Folder'),tip:folderPath(d.db,f.id),run:()=>folder(f.id)})
    }
    let candidates:Set<string>|undefined
    if(clean()&&yes.length){
      try{candidates=new Set<string>(await native('lookup',yes.reduce((a,b)=>a.length>b.length?a:b)))}catch{}
      if(!valid())return
      if(!clean())candidates=undefined
    }
    const sorted=d.live().sort((a,b)=>{
      const priority=(n:Note)=>yes.length&&yes.every(s=>n.title.toLowerCase().includes(s))?1:0
      return priority(b)-priority(a)||b.modified-a.modified
    })
    const matches:{n:Note,preview:string}[]=[]
    for(const n of sorted){
      if(candidates&&!candidates.has(n.id))continue
      const preview=textOf(n.body)
      const s=[n.title,preview,...(n.tags||[]).map(tag=>'#'+tag)].join(' ').toLowerCase()
      if(yes.every(t=>s.includes(t))&&!no.some(t=>s.includes(t)))matches.push({n,preview})
    }
    const render=(r:Action,index:number)=>`<button class="result" data-hit="${index}">${r.icon}<div><b class="cut">${excerpt(r.title,yes)}</b><small class="cut">${excerpt(r.tip,yes)}</small></div>${i('CornerDownLeft',14)}</button>`
    let loaded=0
    function append(){
      $('.load-results',out)?.remove()
      const end=Math.min(matches.length,loaded+40)
      const from=results.length
      for(;loaded<end;loaded++){
        const {n,preview}=matches[loaded]
        const hits:{bid:string,s:string}[]=[]
        const paths=new Map(yes.length?taskIndex([n]).map(t=>[t.block.content?.[0],trail(t)]):[])
        if(yes.length)visit(n.body,b=>{
          if(!b.attrs?.bid||!['paragraph','heading','codeBlock','siteCard','image','attachment','formula','whiteboard','diagram'].includes(b.type||''))return
          const s=textOf(b)
          const lower=s.toLowerCase()
          if(yes.some(t=>lower.includes(t)))hits.push({bid:b.attrs.bid,s:paths.get(b)?paths.get(b)+' › '+s:s})
        })
        function chunk(start:number,count:number){
          const rows=hits.length?hits.slice(start,start+count):[{bid:'',s:preview||'空白文档'}]
          rows.forEach(({bid,s},j)=>results.push({title:nameOf(n)+(hits.length>1?'　'+(start+j+1)+' / '+hits.length:''),icon:emoji(n.icon,20),tip:s,run:()=>jump(n,bid,yes)}))
          const next=start+count
          if(hits.length>next)results.push({title:'查看其余 '+(hits.length-next)+' 处匹配',tip:nameOf(n),icon:i('ChevronDown'),expand:true,run:row=>{
            const old=results.length,idx=$$('.result',out).indexOf(row)
            chunk(next,20)
            row.outerHTML=results.slice(old).map((r,j)=>render(r,route.length+old+j)).join('')
            select(idx)
          }})
        }
        chunk(0,3)
      }
      out.insertAdjacentHTML('beforeend',results.slice(from).map((r,j)=>render(r,route.length+from+j)).join('')+(loaded<matches.length?'<button class="load-results">显示更多文档</button>':''))
      const more=$('.load-results',out)
      if(more)more.onclick=append
    }
    out.innerHTML=(route.length?'<label>快速打开</label>'+route.map(render).join(''):'')+`<label>${q?matches.length+' 篇文档':'最近编辑'}</label>`
    append()
    active=0;out.scrollTop=0;$('.result',out)?.classList.add('hot')
    out.onclick=e=>{
      const row=(e.target as Element).closest<HTMLElement>('[data-hit]')
      if(!row||!valid())return
      const item=[...route,...results][Number(row.dataset.hit)]
      if(!item.expand)dismiss()
      item.run(row)
    }
    if(yes.length===1&&!no.length)timer=window.setTimeout(()=>{if(valid())searchAssets(d,yes[0],out,valid)},230)
  }
  input.oninput=update;input.focus();void update()
}
