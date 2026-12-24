import type {Desk} from './main'
import {nameOf,type Note} from './model'
import {revision} from './transfers'
import {Transform} from '@tiptap/pm/transform'
import type {Node} from '@tiptap/pm/model'
import {closeHistory} from '@tiptap/pm/history'
import {$,esc,toast} from './ui'

type Hit={id:string,from:number,to:number,old:string,next:string,preview:string}
type Span={id:string,from:number,text:string}
type Job={spans:Span[],query:string,replacement:string,regex:boolean,sensitive:boolean}
// Self-contained for the disposable regex worker. A slow pattern cannot hang the editor.
function scan(job:Job){
  const pattern=job.regex?job.query:job.query.replace(/[.*+?^$\{}()|[\]\\]/g,'\\$&')
  const re=new RegExp(pattern,job.sensitive?'gu':'giu'),out:Hit[]=[]
  let size=0
  for(const {id,from,text} of job.spans){
    for(const m of text.matchAll(re)){
      if(!m[0].length)continue
      const at=m.index!,after=at+m[0].length
      const next=job.regex?job.replacement.replace(/\$(\$|&|\d{1,2})/g,(all,k)=>k==='$'?'$':k==='&'?m[0]:Number(k)<m.length?m[Number(k)]||'':all):job.replacement
      size+=next.length
      if(out.length>=30000||size>5000000)throw Error('请缩小查找范围')
      out.push({id,from:from+at,to:from+after,old:m[0],next,preview:text.slice(Math.max(0,at-18),after+18)})
    }
  }
  return out
}
function spans(id:string,doc:Node,out:Span[]){
  doc.descendants((node,pos)=>{
    if(node.type.spec.code||(['tableCell','tableHeader'].includes(node.type.name)&&node.textContent.trimStart().startsWith('=')))return false
    if(!node.isTextblock)return
    let group:Span|undefined,href:string|undefined
    node.forEach((child,offset)=>{
      if(!child.isText||child.marks.some(m=>m.type.name==='code')){group=undefined;return}
      const link=child.marks.find(m=>m.type.name==='link')?.attrs.href
      if(href!==link){group=undefined;href=link}
      if(!group){group={id,from:pos+1+offset,text:''};out.push(group)}
      group.text+=child.text
    })
    return false
  })
}
export function replacePanel(d:Desk,box:HTMLElement,field:HTMLInputElement,paint:(ranges:{from:number,to:number}[],index:number)=>void){
  const ed=d.ed!,root=d.current()!,pane=$('.replace-pane',box)
  const input=(key:string)=>$<HTMLInputElement>('#'+key,pane)
  const preview=$('.replace-preview',pane),counter=$('small',box)
  let hits:Hit[]=[],idx=0,job:Worker|undefined,timeout=0
  const sources=new Map<string,{note:Note,doc:Node,snapshot:string}>()
  function clear(){
    job?.terminate();job=undefined;clearTimeout(timeout);hits=[];idx=0
    counter.textContent='0 / 0';preview.textContent=''
    if(!ed.isDestroyed)paint([],0)
  }
  function show(delta=0){
    if(ed.isDestroyed||!hits.length)return
    idx=(idx+delta+hits.length)%hits.length
    const hit=hits[idx],source=sources.get(hit.id)!
    const local=hits.filter(h=>h.id===root.id)
    paint(local,local.indexOf(hit))
    counter.textContent=(idx+1)+' / '+hits.length
    preview.innerHTML=`<strong>${esc(nameOf(source.note))}</strong><div>${esc(hit.preview)}</div><del>${esc(hit.old)}</del> → <ins>${esc(hit.next||'删除')}</ins>`
    if(input('replaceList').checked){
      const start=Math.max(0,idx-5)
      const list=document.createElement('div')
      list.className='hits-list'
      hits.slice(start,start+15).forEach((h,j)=>{
        const b=document.createElement('button')
        b.className='cut';b.textContent=nameOf(sources.get(h.id)!.note)+' · '+h.preview+' → '+h.next
        b.onclick=()=>{idx=start+j;show()}
        list.append(b)
      })
      preview.append(list)
    }
  }
  function run(index=0){
    clear();sources.clear()
    if(!field.value||ed.isDestroyed)return
    const notes=[root],seen=new Set([root.id])
    if(input('replaceChildren').checked){
      const children=new Map<string,Note[]>()
      for(const it of d.live())if(it.parent){
        const group=children.get(it.parent)||[]
        group.push(it);children.set(it.parent,group)
      }
      for(const n of notes)for(const it of children.get(n.id)||[]){
        if(!seen.has(it.id)){notes.push(it);seen.add(it.id)}
      }
    }
    const request:Job={spans:[],query:field.value,replacement:input('replaceText').value,regex:input('replaceRegex').checked,sensitive:input('replaceCase').checked}
    try{
      for(const note of notes){
        const doc=note===root?ed.state.doc:ed.schema.nodeFromJSON(note.body)
        sources.set(note.id,{note,doc,snapshot:JSON.stringify(note.body)})
        spans(note.id,doc,request.spans)
      }
      const finish=(values:Hit[])=>{
        if(ed.isDestroyed||!pane.isConnected||box.hidden)return
        hits=values;idx=Math.max(0,Math.min(index,hits.length-1));show()
      }
      if(!request.regex)return finish(scan(request))
      const code='onmessage=e=>{try{postMessage(('+scan.toString()+')(e.data))}catch(err){postMessage(String(err.message))}}'
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
      const worker=job=new Worker(url)
      URL.revokeObjectURL(url);counter.textContent='…'
      worker.onmessage=e=>{
        if(job!==worker)return
        clear()
        if(typeof e.data==='string')preview.textContent='正则错误 · '+e.data
        else finish(e.data)
      }
      worker.onerror=()=>{clear();preview.textContent='正则表达式无法执行'}
      timeout=window.setTimeout(()=>{clear();preview.textContent='匹配超时，请简化正则表达式'},1200)
      worker.postMessage(request)
    }catch(e){preview.textContent=String(e)}
  }
  function replace(all:boolean){
    if(!hits.length||ed.isDestroyed)return
    const chosen=all?hits:[hits[idx]],groups=new Map<string,Hit[]>()
    for(const h of chosen){
      const set=groups.get(h.id)||[]
      set.push(h);groups.set(h.id,set)
    }
    const local=groups.size===1&&groups.has(root.id)
    const changes=new Map<Note,Node>(),tr=closeHistory(ed.state.tr)
    for(const [id,ranges] of groups){
      const {note,doc,snapshot}=sources.get(id)!
      if(d.get(id)!==note||JSON.stringify(note.body)!==snapshot){
        run();return toast('内容已变化，请检查最新预览',true)
      }
      const tx=local?tr:new Transform(doc)
      for(const {from,to,next} of ranges.reverse()){
        if(next)tx.replaceWith(from,to,ed.schema.text(next,doc.resolve(from).nodeAfter?.marks||[]))
        else tx.delete(from,to)
      }
      changes.set(note,tx.doc)
    }
    if(local){
      ed.view.dispatch(tr);ed.view.dispatch(closeHistory(ed.state.tr))
      toast('已替换 '+chosen.length+' 处，可按 ⌘Z 撤销')
      run(idx)
    }else{
      const rev=revision(d)
      for(const [n,value] of changes){rev.track(n);n.body=value.toJSON()}
      clear();d.render();rev.commit('已替换 '+chosen.length+' 处')
    }
  }
  input('replaceText').oninput=()=>run(idx)
  pane.onchange=e=>{if(e.target!==input('replaceText'))run(idx)}
  $('#replaceOne',box).onclick=()=>replace(false)
  $('#replaceAll',box).onclick=()=>replace(true)
  return {run,show,clear}
}
export const controls=`<div class="replace-pane" hidden>
  <input id="replaceText" placeholder="替换为…  留空以删除" maxlength="2000"><button id="replaceOne">替换</button><button id="replaceAll">全部替换</button>
  <div class="replace-flags"><label><input id="replaceCase" type="checkbox">区分大小写</label>
    <label><input id="replaceRegex" type="checkbox">正则</label><label><input id="replaceChildren" type="checkbox">子页面</label>
    <label><input id="replaceList" type="checkbox">预览列表</label></div><div class="replace-preview"></div></div>`
