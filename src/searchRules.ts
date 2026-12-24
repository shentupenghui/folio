import {dayKey,textOf,type Note} from './model'
import {inlineTags} from './tags'
import {completed,info,taskIndex,taskTags} from './taskTree'

export function parseQuery(input:string){
  const yes:string[]=[],no:string[]=[],patterns:string[]=[]
  for(const m of input.trim().matchAll(/(-?)(?:"([^"]+)"|“([^”]+)”|([^\s"]+))/gu)){
    const raw=m[2]||m[3]||m[4]||''
    if(raw.startsWith('regex:')&&!m[1])patterns.push(raw.slice(6))
    else if(raw)(m[1]?no:yes).push(raw.toLowerCase())
  }
  const tags=yes.filter(t=>/^[#＃].+/.test(t)).map(t=>t.slice(1))
  const state=yes.includes('is:open')?'open':yes.includes('is:done')?'done':''
  const week=yes.includes('due:week')
  return {yes:yes.filter(t=>!/^([#＃].+|is:open|is:done|due:week)$/.test(t)),no,patterns,tags,state,week}
}
export function findNotes(notes:Note[],rule:ReturnType<typeof parseQuery>){
  const {yes,no,patterns,tags,state,week}=rule
  const advanced=tags.length||state||week||patterns.length||no.some(t=>t.startsWith('#'))
  const now=new Date();now.setDate(now.getDate()-(now.getDay()||7)+1)
  const start=dayKey(now);now.setDate(now.getDate()+7)
  const end=dayKey(now)
  const rows:{n:Note,preview:string,search:string,bid?:string}[]=[]
  for(const n of notes){
    const preview=textOf(n.body)
    const values=advanced?[...n.tags||[],...inlineTags(n)]:n.tags||[]
    const search=[n.title,preview,...values.map(tag=>'#'+tag)].join(' ')
    const s=search.toLowerCase()
    if(!yes.every(t=>s.includes(t))||no.some(t=>s.includes(t)))continue
    const hasAll=(list:string[])=>tags.every(tag=>list.some(v=>v.toLowerCase()===tag||v.toLowerCase().startsWith(tag+'/')))
    if(!hasAll(values))continue
    if(state||week){
      const t=taskIndex([n]).find(t=>{
        const date=info(t.block).due
        return (!state||completed(t)===(state==='done'))&&(!week||date&&date>=start&&date<end)&&hasAll(taskTags(t))
      })
      if(t)rows.push({n,preview:textOf(t.block),search,bid:t.block.attrs?.bid})
    }else rows.push({n,preview,search})
  }
  return rows
}
// Arbitrary patterns run in a disposable worker with a hard deadline. Never
// evaluate a user expression on the editor's event loop.
export async function evaluate(notes:Note[],rule:ReturnType<typeof parseQuery>){
  const rows=findNotes(notes,rule)
  if(!rule.patterns.length)return rows
  const src=`onmessage=({data})=>{
    try{
      const patterns=data.patterns.map(s=>new RegExp(s,'iu'))
      postMessage(data.values.map(text=>patterns.every(p=>p.test(text))))
    }catch{postMessage(null)}
  }`
  const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}))
  let worker:Worker|undefined,timer=0
  try{
    const accepted=await new Promise<boolean[]>((resolve,reject)=>{
      timer=window.setTimeout(()=>reject(Error('正则匹配超时，请简化表达式')),1500)
      worker=new Worker(url)
      worker.onmessage=e=>e.data?resolve(e.data):reject(Error('正则表达式无效'))
      worker.onerror=e=>{e.preventDefault();reject(Error('无法执行正则搜索'))}
      worker.postMessage({patterns:rule.patterns,values:rows.map(r=>r.search)})
    })
    return rows.filter((_,j)=>accepted[j])
  }finally{clearTimeout(timer);worker?.terminate();URL.revokeObjectURL(url)}
}
