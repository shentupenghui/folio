import type {Editor} from '@tiptap/core'
import {Fragment,type Node} from '@tiptap/pm/model'
import {TableMap} from '@tiptap/pm/tables'
import {resultsFor} from './calculations'
import {$,$$,modal,dismiss,toast} from './ui'

function context(ed:Editor){
  const {$from}=ed.state.selection
  for(let k=$from.depth;k>0;k--)if($from.node(k).type.name==='table'){
    const table=$from.node(k),start=$from.start(k),map=TableMap.get(table)
    const cell=$from.before(k+2)-start
    const col=map.findCell(cell).left
    return {table,start,map,cell,col}
  }
}
export function numberFormat(ed:Editor){
  const ctx=context(ed)
  if(!ctx)return
  const {table,start,cell,map,col}=ctx
  const current=table.nodeAt(cell)?.attrs.numberFormat||''
  const panel=modal(`<h2>数字格式</h2><div class="shelf-ops">${[['','自动'],['number','1,234.50'],['cny','¥1,234.50'],['usd','$1,234.50'],['percent','12.50%'],['plain','原始数字']].map(([k,v])=>`<button data-number="${k}" aria-pressed="${k===current}">${v}</button>`).join('')}</div>
    <label><input id="wholeColumn" type="checkbox" ${table.nodeAt(cell)?.type.name==='tableHeader'?'checked':''}> 应用到整列</label>
    <footer><button data-cmd="cancel">取消</button></footer>`,'arrange')
  $$('[data-number]',panel).forEach(b=>b.onclick=()=>{
    if(ed.isDestroyed||ed.state.doc.nodeAt(start-1)!==table)return toast('表格已更改，请重新选择',true)
    const all=$<HTMLInputElement>('#wholeColumn',panel).checked
    const offsets=all?new Set(map.map.filter((_,j)=>j%map.width===col)):new Set([cell])
    const tr=ed.state.tr
    for(const off of offsets)tr.setNodeAttribute(start+off,'numberFormat',b.dataset.number||null)
    dismiss()
    ed.view.dispatch(tr)
  })
}
export function sortColumn(ed:Editor,dir:number){
  const ctx=context(ed)
  if(!ctx)return
  const {table,start,col,map}=ctx
  if(new Set(map.map).size!==map.map.length)return toast('请先拆分合并单元格，再进行排序')
  const pinned:Node[]=[],rows:{row:Node,value:string}[]=[]
  const results=new Map(resultsFor(table).map(r=>[r.off,r.raw]))
  table.forEach((row,_,j)=>{
    if(!rows.length&&row.firstChild?.type.name==='tableHeader'){pinned.push(row);return}
    const off=map.map[j*map.width+col]
    rows.push({row,value:results.get(off)??table.nodeAt(off)!.textContent.trim()})
  })
  const compare=new Intl.Collator('zh-CN',{numeric:true})
  rows.sort(({value:a},{value:b})=>{
    if(!a||!b)return Number(!a)-Number(!b)
    const x=Number(a),y=Number(b)
    return dir*(Number.isFinite(x)&&Number.isFinite(y)?x-y:compare.compare(a,b))
  })
  const replacement=table.copy(Fragment.fromArray([...pinned,...rows.map(r=>r.row)]))
  ed.view.dispatch(ed.state.tr.replaceWith(start-1,start-1+table.nodeSize,replacement))
}
