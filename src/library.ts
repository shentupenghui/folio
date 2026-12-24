import { Editor,type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import {TableKit} from '@tiptap/extension-table'
import {Markdown} from '@tiptap/markdown'
import {$,$$,esc,i,btn,native,modal,toast,dismiss,confirmAction,fail} from './ui'
import {picture} from './media'
import {dayKey,fresh,parseSpace,identify,p,uid,nameOf,visit,type Note,type Workspace} from './model'
import type {Desk} from './main'
export type FolderStatus={ready:boolean,recovery?:boolean,problem:string,folder:string,displayPath:string,count:number,documents:number,trashed:number}

async function ready(d:Desk){
  if(!await native('flushPanes')||!await d.flushNotes())throw Error('还有改动未保存，请先重试保存。')
}
async function replace(d:Desk,next:Workspace,folder:boolean){
  if(await native('hasPanes'))return toast('请关闭分屏和独立编辑窗口后重试',true)
  await ready(d)
  await d.replace(next,folder)
}
// The native picker examines the directory before deciding whether a switch needs confirmation.
export async function chooseFolder(d:Desk){
  await ready(d)
  const result=await native('chooseFolder')
  if(!result)return
  if(result.kind==='existing'){
    const next=parseSpace(result.content)
    const count=next.notes.filter(n=>!n.deleted).length
    confirmAction('切换到“'+next.name+'”？',result.folder+' 中有 '+count+' 篇笔记。切换会替换本机笔记并清除单篇历史，原文件夹会保留。请先确认同步已完成。','切换笔记文件夹',()=>replace(d,next,true))
    return
  }
  d.folderStatus(result.state)
  toast(result.kind==='current'?'已在使用这个文件夹':'已切换笔记文件夹，原文件已保留')
}

async function exportBackup(d:Desk,key?:string){
  await ready(d)
  const name=(key?'折页加密备份 ':'折页备份 ')+dayKey()
  if(await native('backup',JSON.stringify(d.db),{name,password:key})){
    toast(key?'加密备份已导出':'备份已导出')
    return true
  }
  return false
}

export type BackupStatus={enabled:boolean,folder:string,updated:number,pending:boolean,busy:boolean,error:string}
export function backupLabel(state:BackupStatus){
  return state.error?'自动备份失败':state.busy?'正在备份…':state.enabled?'自动备份已开启':'自动备份已关闭'
}
export async function backups(d:Desk){
  const el=modal(`<header class="settings-header">${btn('ChevronLeft','settings','返回设置',19)}<h2>备份与恢复</h2>${btn('X','cancel','关闭')}</header>
    <section class="pref-group">
      <div class="pref-row"><span>导出备份</span>
        <label class="encrypt"><input type="checkbox" id="encrypt">密码加密</label>
        <button class="pref-action" id="exportBackup">导出…</button></div>
      <div class="pref-row"><span>恢复备份</span><button class="pref-action" id="restoreBackup">选取文件…</button></div>
    </section>
    <p class="pref-tip">备份包含笔记、最近删除和附件。恢复时可选择单篇或全部笔记。</p>
    <section class="pref-group" id="automatic"><div class="pref-row">正在检查自动备份…</div></section>
    <p class="pref-tip">自动备份每天保留一份，最多 7 份。文件未加密，请选择私人文件夹。</p>`,'settings backups')
  $('#exportBackup',el).onclick=async()=>{
    if($<HTMLInputElement>('#encrypt',el).checked){
      password(true,async key=>{if(await exportBackup(d,key))await backups(d)})
    }else await exportBackup(d)
  }
  $('#restoreBackup',el).onclick=()=>openBackup(d)
  const area=$('#automatic',el)
  async function update(action='folderStatus'){
    const controls=$$('button',area) as HTMLButtonElement[]
    controls.forEach(b=>b.disabled=true)
    try{
      if(action==='runBackup'||action==='pickBackup')await ready(d)
      const state:BackupStatus=await native(action)
      if(!el.isConnected)return
      const {folder,updated,enabled,busy,error}=state
      const note=error||(busy?'正在备份…':state.pending?'等待备份':updated?'上次备份 '+new Date(updated).toLocaleString('zh-CN'):'')
      area.innerHTML=`<div class="pref-row">自动备份
        <button role="switch" class="pref-toggle" aria-label="自动备份" aria-checked="${enabled}" data-auto="${enabled?'stopBackup':'pickBackup'}"></button></div>
        ${enabled?`<div class="pref-row"><span>备份位置</span><span class="pref-path cut" title="${esc(folder)}">${esc(folder)}</span><button class="pref-action" data-auto="pickBackup">更改…</button></div>
        <div class="pref-row"><small class="${error?'pref-error':''}">${esc(note)}</small>
          <button class="pref-action" data-auto="runBackup" ${busy?'disabled':''}>立即备份</button></div>`:''}`
      $$('[data-auto]',area).forEach(b=>b.onclick=()=>update(b.dataset.auto))
      if(busy||state.pending)window.setTimeout(()=>{if(el.isConnected&&!$('button:disabled[role=switch]',area))update()},busy?1200:5000)
    }catch(e){fail(e)}
    finally{controls.forEach(b=>b.disabled=false)}
  }
  await update()
}
function password(create:boolean,done:(s:string)=>Promise<void>){
  const el=modal(`<h2>${create?'设置备份密码':'解锁加密备份'}</h2><form class="plusform">
    <input type="password" class="field" placeholder="备份密码" autocomplete="off" required>
    ${create?'<input type="password" class="field" placeholder="再次输入密码" autocomplete="off" required><p>至少 10 个字符。请保存好密码，丢失后无法找回。</p>':''}
    <footer><button data-cmd="cancel" type="button">取消</button><button class="primary">${create?'选择导出位置':'解锁并校验'}</button></footer></form>`)
  const [a,b]=$$('input',el) as HTMLInputElement[];a.focus()
  $('form',el).onsubmit=async e=>{
    e.preventDefault()
    if(create&&(a.value.length<10||a.value!==b.value))return toast('密码长度不足或输入不一致',true)
    const btn=$<HTMLButtonElement>('.primary',el)
    btn.disabled=true
    try{await done(a.value)}catch(e){fail(e)}finally{btn.disabled=false}
  }
}
export async function openBackup(d:Desk){
  const status=await native('archive')
  if(!status)return
  const inspect=async(key:string)=>{
    const result=await native('decodeArchive',key,{inspect:true})
    const w=parseSpace(result.raw)
    const el=modal(`<div class="vtop">${i('CircleCheck')}<h2>${result.verified?'完整性校验通过':'旧版备份 · 文件结构可读'}</h2>${btn('X','cancel','关闭')}</div>
     <p>${w.notes.length} 篇文档。点一篇文档可单独恢复为新副本。${result.verified?'':'旧备份不含校验值。'}</p>
     <input class="field" placeholder="查找要恢复的标题"><div class="results"></div><footer><button id="replaceAll">恢复全部笔记…</button><button data-cmd="cancel" class="primary">完成</button></footer>`)
    const q=$<HTMLInputElement>('input',el)
    const paint=()=>{
      const list=w.notes.filter(n=>nameOf(n).toLowerCase().includes(q.value.toLowerCase()))
      $('.results',el).innerHTML=list.map(n=>`<button class="result">${i('FileText',15)}<span class="cut">${esc(nameOf(n))}</span><small>恢复副本</small></button>`).join('')
      $$('.result',el).forEach((button,j)=>button.onclick=async()=>{
        const a=parseSpace(await native('decodeArchive',key,{single:list[j].id})).notes[0]
        const id=uid()
        visit(a.body,b=>{if(b.attrs?.target===a.id)b.attrs!.target=id})
        const n={...a,id,title:nameOf(a)+' · 恢复副本',folder:'',deleted:undefined,parent:undefined,date:undefined,meeting:undefined,inbox:false}
        d.db.notes.unshift(n);d.persist(n);d.go(n.id)
        if(await d.flushNotes())toast('已恢复单篇副本')
      })
    }
    paint();q.oninput=paint
    $('#replaceAll').onclick=()=>confirmAction('用备份替换当前笔记？','将替换文档并清除原单篇历史。替换前保留本机快照。','恢复全部',async()=>replace(d,parseSpace(await native('decodeArchive',key)),false))
  }
  if(status.encrypted)password(false,inspect)
  else await inspect('')
}
type FileDoc={key:string,text:string}
function resolve(base:string,href:string){
  let dest=href.split(/[?#]/)[0]
  try{dest=decodeURIComponent(dest)}catch{}
  const pieces=base.split('/').slice(0,-1)
  for(const part of dest.split('/')){
    if(!part||part==='.')continue
    if(part==='..')pieces.pop()
    else pieces.push(part)
  }
  return pieces.join('/').normalize()
}
export async function bulkImport(d:Desk,input?:FileDoc[]){
  const files:FileDoc[]=input||await native('bulk')
  if(!files)return
  if(!files.length)return toast('没有找到 Markdown 或 TextBundle 文档。')
  const roots=new Map<string,string>()
  const entries=files.map(f=>{
    const full=f.key.split('/'),name=full.pop()!,bundle=/\.textbundle$/i.test(full.at(-1)||'')
    const file=bundle?full.pop()!.replace(/\.textbundle$/i,''):name.replace(/\.[^.]+$/,'')
    const heading=(f.text.replace(/^\uFEFF/,'')).match(/^#\s+([^\n]+)\n*/)
    const n=fresh(heading?.[1].trim()||file)
    for(const alias of [f.key,f.key.replace(/\.[^./]+$/,''),file,n.title,bundle?f.key.split('/').slice(0,-1).join('/'):''])if(alias&&!roots.has(alias))roots.set(alias,n.id)
    return {f,n,full,body:f.text.replace(/^\uFEFF/,'').slice(heading?.[0].length||0)}
  })
  const links:{key:string,target?:string,raw:string}[]=[]
  const parse=new Editor({element:null,extensions:[StarterKit,TaskList,TaskItem.configure({nested:true}),TableKit,picture,Markdown]})
  try{
    for(const it of entries){
      const source=it.body.replace(/(!?)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,(_,b,a,l)=>b+'['+(l||a)+']('+a+')').replace(/(!?\[[^\]]*\])\(([^)\n]+)\)/g,(all,label,href)=>{
        if(/^([a-zA-Z]+:|#)/.test(href))return all
        const raw=href.trim().replace(/^<|>$/g,''),key=resolve(it.f.key,raw)
        const index=links.push({key,raw,target:roots.get(key)||roots.get(raw)})-1
        return label+'(https://folio.invalid/'+index+')'
      })
      it.n.body=parse.markdown!.parse(source)
    }
  }finally{parse.destroy()}
  const keys=[...new Set(links.filter(l=>!l.target).map(l=>l.key))]
  const el=modal(`<div class="vtop">${i('FolderInput')}<h2>导入预览</h2>${btn('X','cancel','关闭')}</div><p>${files.length} 篇文档 · ${keys.length} 个本地资源引用。导入时将保留子文件夹，复制所选目录内的附件。相同名称的文档会保留为两篇。</p>
    <div class="results">${files.map(f=>`<div class="result cut">${esc(f.key)}</div>`).join('')}</div>
    <footer><button data-cmd="cancel">取消</button><button class="primary">开始导入</button></footer>`)
  const button=$<HTMLButtonElement>('.primary',el)
  button.onclick=async()=>{
    button.disabled=true
    let assets:Record<string,{src:string,bytes:number,name:string}>
    try{assets=await native('assetsForImport','',{keys})}catch(e){button.disabled=false;return fail(e)}
    if(!el.isConnected)return
    const missing=keys.filter(k=>!assets[k])
    function commit(){
      for(const {n,full} of entries){
        let parent=''
        for(const name of full){
          let folder=d.db.folders.find(f=>f.name===name&&(f.parent||'')===parent)
          if(!folder){folder={name,id:uid(),parent,color:'blue'};d.db.folders.push(folder)}
          parent=folder.id
        }
        n.folder=parent
        function convert(node:JSONContent):JSONContent[]{
          const url=String(node.type==='image'?node.attrs?.src:node.marks?.find(m=>m.type==='link')?.attrs?.href)
          const hit=url.match(/^https:\/\/folio\.invalid\/(\d+)$/)
          if(hit&&links[Number(hit[1])]){
            const link=links[Number(hit[1])],a=assets[link.key]
            if(link.target)return [{type:'noteLink',attrs:{target:link.target}}]
            if(!a)return [node.type==='image'?p('缺少本地资源 · '+link.raw):{type:'text',text:node.text||link.raw}]
            return a.src.startsWith('folio-image:')?[{type:'image',attrs:{src:a.src,alt:a.name}}]:[{type:'attachment',attrs:a}]
          }
          if(node.type==='image'&&/^https?:/i.test(url))return [p(url)]
          if(!node.content)return [node]
          const children=node.content.flatMap(convert)
          if(['paragraph','heading'].includes(node.type||'')&&children.some(b=>b.type==='attachment'||b.type==='image')){
            const out:JSONContent[]=[]
            let line:JSONContent[]=[]
            function cut(){if(line.length){out.push({...node,content:line});line=[]}}
            for(const b of children){if(b.type==='attachment'||b.type==='image'){cut();out.push(b)}else line.push(b)}
            cut();return out
          }
          if(node.type==='doc'){
            node.content=children.map(b=>b.type==='noteLink'?{type:'paragraph',content:[b]}:b)
            if(!node.content.length)node.content=[p()]
          }else node.content=children
          return [node]
        }
        convert(n.body);identify(n.body)
        d.db.notes.unshift(n);d.persist(n)
      }
      d.persist();d.go(entries[0].n.id);native('endImport')
      d.flushNotes().then(ok=>{if(ok)toast('已导入 '+entries.length+' 篇文档')})
    }
    if(missing.length)return confirmAction('有 '+missing.length+' 个资源未找到',missing.slice(0,5).join('、')+'。继续将保留文字提示，原文件不会改变。','继续导入',commit)
    commit()
  }
}
