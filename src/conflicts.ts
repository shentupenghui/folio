import type {Desk} from './main'
import {nameOf,parseSpace,textOf,uid,visit,type Note,type Workspace} from './model'
import {$,$$,esc,i,fail,modal,native,toast,btn} from './ui'

type Choice='local'|'remote'|'both'
type Change={id:string,local:boolean,remote:boolean}
type Preview={token:string,changes:Change[],remote:string}
const metadata=['folders','collections','blockMoves','templates','styles','dailyTemplate','taskPins','taskInboxOrder','todayOrder','pinnedTags','filters','reminders','reminderShelf'] as const
const labels=['文件夹','合集','移动记录','模板','样式','日记模板','置顶任务','收件箱顺序','今日顺序','固定标签','筛选','提醒','提醒记录']

function describe(n?:Note){
  if(!n)return '<p>此版本中没有这篇笔记</p>'
  const lines=(n.body.content||[]).map(b=>textOf(b)||b.attrs?.name||b.type).join('\n')
  return `<strong>${esc(nameOf(n))}</strong><small>${n.deleted?'最近删除 · ':''}${esc(new Date(n.modified).toLocaleString())}</small><pre>${esc(lines)}</pre>`
}
// Duplicate identities such as a journal date or a meeting must remain unique.
// A conflict copy is for review and must not double the user's reminders.
function copyOf(source:Note){
  const n=structuredClone(source)
  n.id=uid();n.title=nameOf(source)+' · 文件夹副本'
  delete n.meeting;delete n.eventInfo;delete n.date;delete n.deleted
  delete n.inbox;delete n.taskInbox
  visit(n.body,b=>{
    if(!b.attrs)return
    if(b.attrs.remindAt)delete b.attrs.remindAt
    if(b.type==='taskItem'&&b.attrs.plan)b.attrs.plan={...b.attrs.plan,alert:'',quiet:true}
    if(b.attrs.target===source.id)b.attrs.target=n.id
  })
  return n
}
// Discovery never imports files or replaces an open editor.
let timer=0,busy=false,again=false,waiting=0,muted=''
export function watchFolder(d:Desk){
  const bar=document.createElement('aside')
  bar.id='folderNotice';bar.hidden=true
  bar.setAttribute('role','status');document.body.append(bar)
  function request(){clearTimeout(timer);timer=window.setTimeout(scan,1100)}
  async function scan(){
    if(busy){again=true;return}
    busy=true
    try{
      const result=await native('scanFolder')
      if(result.waiting){
        if(++waiting<3){request();return}
      }else waiting=0
      if(!result.changed&&!result.waiting){muted='';bar.hidden=true;return}
      const stamp=result.stamp||'waiting'
      if(stamp===muted)return
      const summary=['新增 '+result.added,'修改 '+result.updated,'移除 '+result.removed]
      bar.innerHTML=`<button class="review">${i('Folder',15)}${result.waiting?'文件夹未就绪 · 等待同步':'文件夹有变化 · '+(result.added+result.updated+result.removed?summary.join(' · '):'索引或设置')}　${result.waiting?'重新检查':'比较'}</button><button aria-label="稍后查看">${i('X',14)}</button>`
      bar.hidden=false
      $('.review',bar).onclick=()=>result.waiting?request():compareFolder(d)
      $('button:last-child',bar).onclick=()=>{muted=stamp;bar.hidden=true}
    }catch{ /* Transient native or folder failure. The next scan retries. */ }
    finally{busy=false;if(again){again=false;request()}}
  }
  Object.assign(window,{folioFolderEvent:request})
  window.addEventListener('focus',request)
  window.addEventListener('folio-rescan',request)
  window.setInterval(request,45000)
  request()
}
export async function compareFolder(d:Desk){
  try{
    if(!await native('flushPanes')||!await d.flushNotes())throw Error('请先保存所有窗口')
    const preview:Preview=await native('compareFolder')
    const remote=parseSpace(preview.remote),a=new Map(d.db.notes.map(n=>[n.id,n])),b=new Map(remote.notes.map(n=>[n.id,n]))
    const choices=new Map<string,Choice>()
    const ordered=(value:unknown)=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
    const fields=metadata.filter(key=>ordered(d.db[key])!==ordered(remote[key]))
    const changes=preview.changes.sort((x,y)=>Number(y.local&&y.remote)-Number(x.local&&x.remote))
    if(!changes.length&&!fields.length){
      const state=await native('retryFolder')
      d.folderStatus(state)
      if(!state.problem)window.dispatchEvent(new Event('folio-rescan'))
      if(!state.problem)return toast('笔记内容一致')
    }
    const removed=changes.filter(c=>!a.has(c.id)&&c.local||!b.has(c.id)&&c.remote||!!a.get(c.id)?.deleted!==!!b.get(c.id)?.deleted)
    const affected=new Set<string>()
    for(const c of changes){
      const collect=(n?:Note)=>{
        const values:string[]=[]
        if(n&&!n.deleted)visit(n.body,item=>{
          const a=item.attrs
          if(!a||a.checked)return
          const time=a.remindAt||a.plan?.alert||(!a.plan?.quiet&&a.plan?.due)
          if(time)values.push(a.bid+' '+time)
        })
        return values.sort().join('|')
      }
      if(collect(a.get(c.id))!==collect(b.get(c.id)))affected.add(c.id)
    }
    const safe=!removed.length&&!changes.some(c=>c.local&&c.remote)&&!fields.length
    const root=modal(`<header class="detail-head"><strong>比较笔记文件夹</strong>${btn('X','cancel','关闭')}</header>
      <p>${changes.length} 篇有差异，${changes.filter(c=>c.local&&c.remote).length} 篇双方都改过。其中 ${removed.length} 篇涉及删除，${affected.size} 篇的提醒或截止安排不同。展开查看两边的正文。</p>
      ${!changes.length&&!fields.length?'<p>正文一致，仅索引或偏好不同。应用后将使用本机顺序和偏好。</p>':''}
      <div class="merge-rows">${changes.map(({id,local,remote},j)=>{
        const x=a.get(id),y=b.get(id)
        const removing=removed.some(c=>c.id===id)
        const pick:Choice=local&&remote?(x&&y?'both':x?'local':'remote'):local?'local':'remote'
        choices.set(id,pick)
        const reason=local&&remote?'双方修改':!x||!y?(!x?'文件夹新增':'本机新增'):'仅'+(local?'本机':'文件夹')+'修改'
        const status=!x&&local?'本机已删除':!y&&remote?'文件夹已删除':reason
        return `<div class="merge-entry"><details><summary>${esc(nameOf(x||y))}<small>${status}${affected.has(id)?' · 提醒变化':''}</small></summary></details>
          <select data-merge="${j}" aria-label="${esc(nameOf(x||y))} 的保留版本">${removing?'<option value="" selected disabled>确认删除或保留…</option>':''}${[['local',x?'本机版本':'按本机删除'],['remote',y?'文件夹版本':'按文件夹删除'],...(x&&y?[['both','两版都保留']]:[])].map(([k,v])=>`<option value="${k}" ${!removing&&k===pick?'selected':''}>${v}</option>`).join('')}</select></div>`
      }).join('')}
      ${fields.map(k=>`<label class="merge-actions">${labels[metadata.indexOf(k)]}有差异<select data-field-choice="${k}"><option value="local">本机版本</option><option value="remote">文件夹版本</option></select></label>`).join('')}</div>
      <p>应用前在本机保存双方完整备份（未加密，保留最近 5 次）。保留两版时，文件夹副本的提醒静音。请先等同步完成。</p>
      <footer><button data-cmd="cancel">取消</button><button class="primary" id="mergeApply">${safe?'应用无冲突修改':'应用选择'}</button></footer>`,'merge-panel')
    $$('details',root).forEach((el,j)=>{
      el.ontoggle=()=>{
        if(!el.hasAttribute('open')||$('.compare-fields',el))return
        const {id}=changes[j]
        el.insertAdjacentHTML('beforeend',`<div class="compare-fields"><div>本机${describe(a.get(id))}</div><div>笔记文件夹${describe(b.get(id))}</div></div>`)
      }
    })
    $$('[data-merge]',root).forEach((el,j)=>el.onchange=()=>choices.set(changes[j].id,(el as HTMLSelectElement).value as Choice))
    $('#mergeApply',root).onclick=async()=>{
      const missing=$$('[data-merge]',root).find(b=>!(b as HTMLSelectElement).value)
      if(missing){missing.focus();return toast('请逐篇确认涉及删除的版本',true)}
      root.inert=true
      try{
        if(await native('hasPanes'))throw Error('请先关闭独立编辑窗口和分屏')
        if(!await d.flushNotes()||!root.isConnected)return
        const next=structuredClone(d.db),updated=new Set<string>()
        const local=new Map(next.notes.map(n=>[n.id,n]))
        for(const [id,choice] of choices){
          if(choice==='local')continue
          const other=b.get(id)
          if(choice==='both'&&other){
            const copy=copyOf(other)
            updated.add(copy.id);local.set(copy.id,copy)
          }else{
            updated.add(id)
            if(other)local.set(id,other)
            else local.delete(id)
          }
        }
        next.notes=[...local.values()]
        for(const k of fields){
          if($<HTMLSelectElement>('[data-field-choice="'+k+'"]',root).value==='remote'){
            if(remote[k]===undefined)delete next[k]
            else Object.assign(next,{[k]:remote[k]})
          }
        }
        // Imports must not become invisible if their folder was added remotely.
        const folders=new Set(next.folders.map(f=>f.id))
        for(const n of next.notes)if(updated.has(n.id)){
          if(n.folder&&!folders.has(n.folder))n.folder=''
          if(n.parent&&!local.has(n.parent))delete n.parent
        }
        await d.replace(parseSpace(JSON.stringify(next)),false,{ids:updated,token:preview.token})
        window.dispatchEvent(new Event('folio-rescan'))
      }catch(e){fail(e)}
      finally{root.inert=false}
    }
  }catch(e){fail(e)}
}
