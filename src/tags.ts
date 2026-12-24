import type {JSONContent} from '@tiptap/core'
import type {Note} from './model'

const pattern=/(^|\s)([#＃])([\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*)/gu
export function translated(tag:string,old:string,next:string){
  if(tag===old)return next
  if(tag.startsWith(old+'/'))return next?next+tag.slice(old.length):''
  return tag
}
export function changeList(values:string[],old:string,next:string){
  return [...new Set(values.map(v=>translated(v,old,next)).filter(Boolean))]
}
export function rewriteTags(text:string,fn:(tag:string)=>string){
  return text.replace(pattern,(_,gap,hash,tag)=>{const value=fn(tag);return gap+(value?hash+value:'')})
}
// Run through inline text once. A mark boundary does not end a tag. A code
// span, link or atom cannot supply editable tag text.
function walkTags(block:JSONContent,fn:(tag:string)=>string,write:boolean){
  if(block.type==='codeBlock')return
  const children=block.content
  if(!children)return
  if(block.type==='taskItem'){
    const tags=block.attrs?.todo?.tags
    if(Array.isArray(tags)){
      const values=tags.filter(t=>typeof t==='string').map(fn)
      if(write)block.attrs!.todo.tags=[...new Set(values.filter(Boolean))]
    }
  }
  if(children.some(b=>b.type==='text')){
    let line=''
    const runs:{from:number,to:number,b:JSONContent}[]=[]
    for(const b of children){
      if(b.type!=='text'||b.marks?.some(m=>m.type==='code'||m.type==='link')){
        line+=b.type==='hardBreak'?'\n':'·'
      }else{
        const from=line.length
        line+=b.text
        runs.push({from,to:line.length,b})
      }
    }
    const matches=Array.from(line.matchAll(pattern)).reverse()
    for(const match of matches){
      const next=fn(match[3])
      if(!write||next===match[3])continue
      const from=match.index!+match[1].length,to=from+1+match[3].length
      for(const r of runs)if(r.from<to&&r.to>from){
        const a=Math.max(0,from-r.from),end=Math.min(r.to,to)-r.from
        r.b.text=r.b.text!.slice(0,a)+(r.from<=from&&next?match[2]+next:'')+r.b.text!.slice(end)
      }
    }
    if(write)block.content=children.filter(b=>b.type!=='text'||b.text)
  }else children.forEach(b=>walkTags(b,fn,write))
}
export function inlineTags(n:Note){
  const out=new Set<string>()
  const collect=(v:string)=>{out.add(v);return v}
  rewriteTags(n.title,collect)
  walkTags(n.body,collect,false)
  return [...out]
}
export function replaceTag(n:Note,old:string,next:string){
  const fn=(v:string)=>translated(v,old,next)
  if(n.tags)n.tags=changeList(n.tags,old,next)
  n.title=rewriteTags(n.title,fn)
  walkTags(n.body,fn,true)
}
