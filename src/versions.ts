import {DOMSerializer} from '@tiptap/pm/model'
import type {Editor} from '@tiptap/core'
import { $, $$, esc, i, btn, modal, confirmAction, native, toast, dismiss } from './ui'
import {type Note,nameOf,count} from './model'

type Version={id:string,date:string,kind:string,title:string}
export async function versions(note:Note,ed:Editor,flush:()=>Promise<boolean>,apply:(n:Note,copy:boolean)=>void){
  if(!await flush()||ed.isDestroyed)return
  const list:Version[]=JSON.parse(await native('history',note.id))
  if(ed.isDestroyed)return
  const panel=modal(`<div class="vtop">${i('Clock3')}<h2>历史版本</h2>${btn('X','cancel','关闭')}</div>
  <div class="revisions"><aside><button class="snapshot">${i('Plus',15)}保存当前版本</button><div class="stamp-list"></div></aside>
  <section><div class="version-body"></div><footer><button class="fork">另存为副本</button><button class="primary revert">恢复此版本</button></footer></section></div>`,'versions')
  list.unshift({id:'',date:String(note.modified),kind:'当前文档',title:nameOf(note)})
  const dates=new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
  $('.stamp-list',panel).innerHTML=list.map(v=>`<button class="stamp"><strong>${esc(v.kind)}</strong><small>${dates.format(Number(v.date))}</small></button>`).join('')+
    '<p>自动记录编辑前的版本，连续修改每 3 分钟留一份。每篇保留最近 50 份。</p>'
  let seq=0
  async function select(index:number){
    const token=++seq
    const item=list[index]
    const target:Note=index===0?note:JSON.parse(await native('version',note.id,{key:item.id}))
    if(token!==seq||!panel.isConnected)return
    $$('.stamp',panel).forEach((b,j)=>b.classList.toggle('on',j===index))
    const preview=$('.version-body',panel)
    preview.innerHTML=`<small>${count(target.body)} 字</small><h1>${esc(target.icon)} ${esc(nameOf(target))}</h1><div class="tiptap"></div>`
    if(target.cover){
      const cover=document.createElement('div')
      cover.className='cover '+target.cover
      cover.style.height='120px'
      if(target.cover.startsWith('folio-image://local/'))cover.style.backgroundImage=`url("${target.cover}")`
      preview.prepend(cover)
    }
    const content=$('.tiptap',preview)
    const doc=ed.schema.nodeFromJSON(target.body)
    content.append(DOMSerializer.fromSchema(ed.schema).serializeFragment(doc.content))
    content.inert=true
    preview.scrollTop=0
    $('footer',panel).hidden=index===0
    $('.fork',panel).onclick=()=>{dismiss();apply(target,true)}
    $('.revert',panel).onclick=()=>confirmAction('恢复此版本？','会先保存当前文档，再恢复标题、正文与样式。其他文档不会改变。','恢复版本',async()=>{
      if(ed.isDestroyed||!await flush())return
      await native('checkpoint',note.id,{kind:'恢复前'})
      if(ed.isDestroyed)return
      apply(target,false)
      if(await flush())toast('已恢复此版本')
    })
  }
  $$('.stamp',panel).forEach((b,j)=>b.onclick=()=>select(j))
  $('.snapshot',panel).onclick=async()=>{
    await native('checkpoint',note.id)
    toast('已保存当前版本')
    await versions(note,ed,flush,apply)
  }
  await select(0)
}
