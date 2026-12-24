import {$,$$,esc,dismiss,modal} from './ui'
import {dayKey} from './model'

type Field={id:string,name:string,type:string,choices:string[]}
type Rule={key:string,op:string,value:string}
export type Rules={filters?:Rule[],sorts?:Rule[],order?:string[],widths?:Record<string,number>}
export function satisfied(rule:Rule,value:string,field?:Field){
  const term=rule.value.toLocaleLowerCase(),text=value.toLocaleLowerCase()
  const compare=field?.type==='number'?Number(value)-Number(term):text.localeCompare(term,'zh-CN',{numeric:true})
  switch(rule.op){
    case 'empty':return !value
    case 'filled':return !!value
    case 'any':return term.split(/[,，、|]/).some(s=>text.split('、').includes(s.trim()))
    case 'is':return term===text
    case 'not':return term!==text
    case 'before':return !!value&&compare<0
    case 'after':return !!value&&compare>0
    case 'week':{
      const now=new Date()
      now.setDate(now.getDate()-(now.getDay()+6)%7)
      const start=dayKey(now)
      now.setDate(now.getDate()+7)
      return value>=start&&value<dayKey(now)
    }
    default:return text.includes(term)
  }
}
export function editRules(c:Rules,cols:Field[],save:()=>void){
  const fields=[{id:'title',name:'文档标题',type:'text',choices:[]},...cols]
  const filters=structuredClone(c.filters||[]),sorts=structuredClone(c.sorts||[])
  const box=modal(`<h2>筛选与排序</h2><p>同时满足以下条件。「任一」可用逗号分隔多个值。</p>
    <div id="rules"></div><button id="addRule">＋ 筛选条件</button>
    <p>主排序相同时，依次使用以下排序。</p><div id="levels"></div><button id="addSort">＋ 次级排序</button>
    <footer><button data-cmd="cancel">取消</button><button class="primary">应用</button></footer>`,'criteria')
  const option=(key:string,name:string,v:string)=>`<option value="${esc(key)}" ${key===v?'selected':''}>${esc(name)}</option>`
  const render=(rules:Rule[],list:HTMLElement,sort=false)=>{
    list.innerHTML=rules.map((r,j)=>{
      const field=fields.find(f=>f.id===r.key)
      const ops:Record<string,string>=sort?{asc:'升序',desc:'降序'}:{contains:'包含',is:'等于',any:'任一',not:'不等于',empty:'为空',filled:'有值',before:'小于 / 早于',after:'大于 / 晚于',...(field?.type==='date'?{week:'本周'}:{})}
      const input=!(sort||['empty','filled','week'].includes(r.op))
      const type=field&&['date','number'].includes(field.type)&&!['any','contains'].includes(r.op)?field.type:'text'
      return `<div class="condition"><select aria-label="字段">${fields.map(f=>option(f.id,f.name,r.key)).join('')}</select>
        <select aria-label="条件">${Object.keys(ops).map(k=>option(k,ops[k],r.op)).join('')}</select>
        ${input?`<input type="${type}" list="values${j}" placeholder="输入值" value="${esc(r.value)}"><datalist id="values${j}">${field?.choices.map(v=>`<option value="${esc(v)}">`).join('')||''}</datalist>`:''}
        <button aria-label="删除条件">×</button></div>`
    }).join('')
    $$('.condition',list).forEach((el,j)=>{
      const [key,op]=$$('select',el) as HTMLSelectElement[],value=$<HTMLInputElement>('input',el)
      const refresh=()=>render(rules,list,sort)
      key.onchange=()=>{rules[j]={key:key.value,op:sort?'asc':'is',value:''};refresh()}
      op.onchange=()=>{rules[j].op=op.value;refresh()}
      if(value)value.oninput=()=>rules[j].value=value.value
      $('button',el).onclick=()=>{rules.splice(j,1);refresh()}
    })
  }
  function draw(){render(filters,$('#rules',box));render(sorts,$('#levels',box),true)}
  draw()
  $('#addRule').onclick=()=>{filters.push({key:'title',op:'contains',value:''});draw()}
  $('#addSort').onclick=()=>{sorts.push({key:'title',op:'asc',value:''});draw()}
  $('.primary',box).onclick=()=>{
    const valid=(r:Rule)=>fields.some(f=>f.id===r.key)
    c.filters=filters.filter(valid);c.sorts=sorts.filter(valid);dismiss();save()
  }
}
export function columns(c:Rules,fields:Field[],container:HTMLElement,save:()=>void,persist:()=>void){
  const table=$('table',container)
  if(!table)return
  const headers=$$('thead th',table)
  let from=''
  fields.forEach((f,j)=>{
    const th=headers[j+1]
    th.draggable=true
    th.ondragstart=e=>{if(e.dataTransfer){from=f.id;e.dataTransfer.setData('application/x-folio-column',f.id)}}
    th.ondragover=e=>{if(from)e.preventDefault()}
    th.ondrop=e=>{
      if(!from||from===f.id)return
      e.preventDefault()
      const next=fields.map(v=>v.id)
      next.splice(next.indexOf(from),1);next.splice(j,0,from)
      c.order=next;save()
    }
    th.ondragend=()=>from=''
    const handle=document.createElement('span')
    handle.className='column-resize';handle.title='拖动更改列宽，双击恢复'
    th.append(handle)
    const set=(size:number)=>{
      const width=Math.min(680,Math.max(95,size))
      th.style.width=th.style.minWidth=width+'px'
      for(const row of $$('tbody tr',table)){
        const cell=row.children[j+1] as HTMLElement
        cell.style.width=cell.style.maxWidth=cell.style.minWidth=width+'px'
      }
      return width
    }
    if(c.widths?.[f.id])set(c.widths[f.id])
    handle.ondblclick=()=>{delete c.widths?.[f.id];save()}
    handle.onpointerdown=e=>{
      e.preventDefault();th.draggable=false
      const start=e.clientX,w=th.offsetWidth
      handle.setPointerCapture(e.pointerId)
      handle.onpointermove=event=>(c.widths??={})[f.id]=set(w+event.clientX-start)
      handle.onlostpointercapture=()=>{th.draggable=true;handle.onpointermove=null;persist()}
    }
  })
}
