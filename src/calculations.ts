import {Extension} from '@tiptap/core'
import type {Node} from '@tiptap/pm/model'
import {Plugin} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {TableMap} from '@tiptap/pm/tables'

// Cell coordinates include the heading row. Never evaluate user input as JS.
function calculate(table:Node){
  const map=TableMap.get(table),values=new Map<number,string>()
  table.forEach((row,start)=>row.forEach((cell,off)=>{
    if(cell.childCount===1&&cell.firstChild?.isTextblock)
      values.set(start+off+1,cell.textContent.trim())
  }))
  const stack=new Set<number>(),memo=new Map<number,number|string>()
  const fail=(s='#错误'):never=>{throw new Error(s)}
  function point(token:string){
    const m=/^([A-Z]+)([1-9]\d*)$/.exec(token)
    if(!m)return fail('#引用')
    const col=[...m[1]].reduce((a,b)=>a*26+b.charCodeAt(0)-64,0)-1,row=Number(m[2])-1
    if(col>=map.width||row>=map.height)return fail('#引用')
    return {row,col}
  }
  const ref=(p:ReturnType<typeof point>)=>map.map[p.row*map.width+p.col]
  function read(id:number):number{
    const cached=memo.get(id)
    if(typeof cached==='string')return fail(cached)
    if(cached!==undefined)return cached
    if(stack.has(id))return fail('#循环')
    if(stack.size>80)return fail('#过深')
    const text=values.get(id)||''
    if(!text.startsWith('='))return Number.isFinite(Number(text))?Number(text):fail('#数值')
    if(text.length>1024)return fail('#过长')
    const tokens=text.slice(1).toUpperCase().match(/[A-Z]+\d*|\d+(?:\.\d*)?|\.\d+|[^\s]/g)||[]
    let i=0
    const take=(s:string)=>tokens[i]===s?(i++,true):false
    function atom():number{
      if(take('-'))return -atom()
      if(take('+'))return atom()
      if(take('(')){const n=expr();if(!take(')'))fail();return n}
      const t=tokens[i++]||''
      if(/^\d|^\./.test(t))return Number(t)
      if(/^[A-Z]+\d+$/.test(t))return read(ref(point(t)))
      if(!['SUM','AVERAGE','MAX','MIN'].includes(t)||!take('('))return fail()
      const nums:number[]=[]
      do{
        if(tokens[i+1]!==':'){nums.push(expr());continue}
        const a=point(tokens[i]);i+=2
        const b=point(tokens[i++]),seen=new Set<number>()
        for(let row=Math.min(a.row,b.row);row<=Math.max(a.row,b.row);row++)
          for(let col=Math.min(a.col,b.col);col<=Math.max(a.col,b.col);col++){
            const key=ref({row,col}),raw=values.get(key)
            if(!raw||seen.has(key)||(!raw.startsWith('=')&&!Number.isFinite(Number(raw))))continue
            seen.add(key);nums.push(read(key))
          }
      }while(take(','))
      if(!take(')'))fail()
      if(!nums.length&&t!=='SUM')return fail('#空值')
      if(t==='MIN'||t==='MAX')return nums.reduce((a,b)=>t==='MIN'?Math.min(a,b):Math.max(a,b))
      return nums.reduce((a,b)=>a+b,0)/(t==='AVERAGE'?nums.length:1)
    }
    function product(){
      let n=atom()
      for(;;){
        if(take('*'))n*=atom()
        else if(take('/')){const b=atom();if(!b)fail('#除零');n/=b}
        else return n
      }
    }
    function expr(){
      let n=product()
      for(;;){
        if(take('+'))n+=product()
        else if(take('-'))n-=product()
        else return n
      }
    }
    stack.add(id)
    try{
      const n=expr()
      if(i!==tokens.length||!Number.isFinite(n))return fail()
      memo.set(id,n);return n
    }catch(e){memo.set(id,e instanceof Error?e.message:'#错误');throw e}
    finally{stack.delete(id)}
  }
  const result:{off:number,size:number,value:string,title:string,raw:string}[]=[]
  values.forEach((title,off)=>{
    const cell=table.nodeAt(off)!
    const header=table.nodeAt(map.map[map.findCell(off).left])
    const format=cell.attrs.numberFormat||(header?.type.name==='tableHeader'&&header.attrs.numberFormat)
    const formula=title.startsWith('=')
    if(!formula&&(!format||format==='plain'||!title||!Number.isFinite(Number(title))))return
    let raw=title
    if(formula)try{raw=String(Number(read(off).toPrecision(12)))}catch(e){raw=e instanceof Error?e.message:'#错误'}
    const number=Number(raw)
    const value=Number.isFinite(number)&&formats.has(format)?formats.get(format)!.format(number):raw
    result.push({off,size:cell.nodeSize,value,title,raw})
  })
  return result
}
const cache=new WeakMap<Node,ReturnType<typeof calculate>>()
const precision={minimumFractionDigits:2,maximumFractionDigits:2}
const formats=new Map([
  ['number',new Intl.NumberFormat('zh-CN',precision)],
  ['cny',new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',...precision})],
  ['usd',new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',...precision})],
  ['percent',new Intl.NumberFormat('zh-CN',{style:'percent',...precision})]
])
export function resultsFor(node:Node){
  const result=cache.get(node)??calculate(node)
  cache.set(node,result)
  return result
}
export const Calculations=Extension.create({
  addGlobalAttributes(){return [{types:['tableCell','tableHeader'],attributes:{numberFormat:{default:null,rendered:false}}}]},
  name:'calculations',
  addProseMirrorPlugins(){
    return [new Plugin({props:{decorations({doc,selection}){
      const decorations:Decoration[]=[]
      doc.descendants((node,pos)=>{
        if(node.isTextblock)return false
        if(node.type.name!=='table')return
        const results=resultsFor(node)
        for(const {off,size,value,title} of results){
          const p=pos+1+off,edit=selection.from>p&&selection.from<p+size
          decorations.push(Decoration.node(p,p+size,{'data-calc-result':value,title,class:edit?'calc-edit':'calc-value'}))
        }
        return false
      })
      return DecorationSet.create(doc,decorations)
    }}})]
  }
})
