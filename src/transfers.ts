import type {JSONContent} from '@tiptap/core'
import type {Desk} from './main'
import {identify,uid,visit,p,type Note,type Workspace} from './model'
import {getBlock} from './knowledge'
import {$,toast} from './ui'

type Location={target:string,block:string}
// The original location wins if an editor undo or a version restore brought it back.
export function resolveBlock(db:Pick<Workspace,"notes"|"blockMoves">,target:string,block=''):Location {
  if(!block||!db.blockMoves)return {target,block}
  const visited=new Set<string>()
  while(block){
    const key=target+':'+block,next=db.blockMoves?.[key]
    if(!next||visited.has(key))break
    const source=db.notes.find(n=>n.id===target&&!n.deleted)
    if(source&&getBlock(source,block))break
    visited.add(key)
    target=next.target;block=next.block
  }
  return {target,block}
}
export function recordChild(d:Desk,n:Note,child:Note){
  const ids=new Set<string>()
  visit(n.body,b=>{if(b.attrs?.bid)ids.add(b.attrs.bid)})
  visit(child.body,b=>{
    const block=b.attrs?.bid
    if(ids.has(block))(d.db.blockMoves??={})[n.id+':'+block]={target:child.id,block}
  })
  d.persist()
}

// Capture only changed documents and retain one guarded workspace undo.
// Refuse to overwrite subsequent edits from a second window.
export function revision(d:Desk){
  const db=d.db,before=new Map<Note,string|null>(),moves=JSON.stringify(db.blockMoves||{})
  function track(n:Note,created=false){
    if(!before.has(n))before.set(n,created?null:JSON.stringify(n))
  }
  function commit(message:string){
    const after=new Map<Note,string>()
    for(const n of before.keys()){d.persist(n);after.set(n,JSON.stringify(n))}
    const changed=JSON.stringify(db.blockMoves||{})
    if(moves!==changed)d.persist()
    toast(message,false,12000)
    const btn=document.createElement('button')
    btn.textContent='撤销';btn.id='undoChange'
    $('#toast').append(btn)
    btn.onclick=()=>{
      if(d.db!==db||changed!==JSON.stringify(db.blockMoves||{})||
        [...after].some(([n,value])=>!db.notes.includes(n)||JSON.stringify(n)!==value))return toast('相关文档已更改，无法安全撤销',true)
      for(const [n,value] of before){
        if(value===null)db.notes=db.notes.filter(v=>v!==n)
        else {
          const original=JSON.parse(value)
          for(const key of Object.keys(n) as (keyof Note)[])if(!(key in original))delete n[key]
          Object.assign(n,original)
        }
        d.persist(n,false)
      }
      db.blockMoves=JSON.parse(moves);d.persist()
      d.render();toast('已撤销')
    }
  }
  return {track,commit}
}
export function relocation(d:Desk,to:Note,created=false){
  const rev=revision(d),used=new Set<string>(),changes=new Map<string,Location>()
  rev.track(to,created)
  visit(to.body,b=>{if(b.attrs?.bid)used.add(b.attrs.bid)})
  function prepare(n:Note,tree:JSONContent){
    rev.track(n)
    if(n===to)return
    visit(tree,b=>{
      if(!b.attrs?.bid)return
      const old=b.attrs.bid
      if(used.has(old))b.attrs.bid=uid()
      used.add(b.attrs.bid)
      changes.set(n.id+':'+old,{target:to.id,block:b.attrs.bid})
    })
  }
  function finish(message='已移动任务和子任务'){
    identify(to.body)
    if(changes.size){
      const map=d.db.blockMoves??={}
      for(const [key,value] of changes){
        delete map[value.target+':'+value.block]
        map[key]=value
      }
      for(const n of d.db.notes)visit(n.body,b=>{
        if(b.type!=='noteLink'||!b.attrs?.block)return
        const loc=changes.get(b.attrs.target+':'+b.attrs.block)
        if(loc){rev.track(n);Object.assign(b.attrs,loc)}
      })
    }
    rev.commit(message)
  }
  return {prepare,finish}
}

export function moveBlocks(d:Desk,source:Note,ids:string[],choose:(done:(dest:Note)=>void)=>void){
  const editor=d.ed,initial=editor?.state.doc
  if(!editor||!initial)return
  const selected=new Set(ids)
  choose(dest=>{
    if(editor.isDestroyed||editor.state.doc!==initial||source!==d.current()||dest!==d.get(dest.id)||dest===source)
      return toast('文档已变化，请重新选择',true)
    const content=editor.getJSON().content||[]
    const rows=content.filter(b=>selected.has(b.attrs?.bid))
    if(rows.length!==ids.length||selected.size!==ids.length||!ids.every(Boolean))return toast('请重新选择完整内容块',true)
    if(rows.some(b=>b.type==='pageCard'&&b.attrs?.target===dest.id))return toast('不能把页面卡片移入它自身',true)
    const change=relocation(d,dest)
    const keep=content.filter(b=>!selected.has(b.attrs?.bid))
    for(const row of rows){
      change.prepare(source,row)
      visit(row,b=>{
        const src=b.attrs?.src
        if(src&&source.annotations?.[src]){
          const target=dest.annotations??={}
          target[src]??=structuredClone(source.annotations[src])
        }
      })
    }
    source.body=identify({type:'doc',content:keep.length?keep:[p()]})
    dest.body.content!.push(...rows)
    change.finish('已移动 '+rows.length+' 个内容块')
    d.render()
  })
}
