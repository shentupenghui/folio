import type {Desk} from './main'
import {$,$$,ask,esc,menu,modal,dismiss,toast,btn} from './ui'
import {nameOf,uid} from './model'
import {matchesTag} from './knowledge'
import {changeList,replaceTag,translated,rewriteTags} from './tags'

export function tagActions(d:Desk,anchor:HTMLElement,tag:string,refresh:()=>void){
  const pinned=d.db.pinnedTags||[],active=pinned.includes(tag)
  function prepare(next:string){
    if(next===tag)return refresh()
    if(next&&!/^[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*$/u.test(next)){
      toast('请使用文字、数字、横线、下划线或斜杠',true);return refresh()
    }
    const notes=d.live().filter(n=>matchesTag(n,tag)),snapshot=notes.map(n=>JSON.stringify(n))
    const root=modal(`<h2>${next?'重命名':'删除'} #${esc(tag)}</h2>
      <p>${next?'改为 #'+esc(next)+'。':''}包括下级标签、任务属性和文档标签。跳过代码与链接。共影响 ${notes.length} 篇文档。</p>
      <div class="review-rows">${notes.map(n=>`<p>${esc(nameOf(n))}</p>`).join('')}</div>
      <footer><button data-cmd="cancel">取消</button><button class="primary">确认${next?'更名':'删除'}</button></footer>`,'task-review')
    $('.primary',root).onclick=()=>{
      if(notes.some((n,j)=>d.get(n.id)!==n||snapshot[j]!==JSON.stringify(n)))return toast('文档已有修改，请重新预览',true)
      for(const n of notes){replaceTag(n,tag,next);d.persist(n)}
      d.db.pinnedTags=changeList(pinned,tag,next)
      const rewrite=(s:string)=>rewriteTags(s,t=>translated(t,tag,next)).trim()
      d.db.filters=d.db.filters?.flatMap(f=>{
        const query=rewrite(f.query)
        return query?[{...f,query,name:rewrite(f.name)||query}]:[]
      })
      d.persist();d.render();refresh()
    }
  }
  menu(anchor,[
    ['Pin',active?'取消固定':'固定到侧边栏',()=>{d.db.pinnedTags=active?pinned.filter(t=>t!==tag):[...pinned,tag];d.persist();d.sidebar();refresh()}],
    ['PenLine','全局重命名…',()=>ask('重命名标签',tag,next=>next?prepare(next):refresh(),'输入新标签','预览')],
    ['Trash2','全局删除…',()=>prepare('')]
  ],true)
}

export function combineTags(d:Desk,values:string[],run:(q:string,name:string)=>void){
  const el=modal(`<header class="detail-head"><strong>组合筛选</strong>${btn('X','cancel','关闭')}</header>
    <div class="tagchoices">${values.map((t,j)=>`<button aria-pressed="false" data-tagchoice="${j}">#${esc(t)}</button>`).join('')}</div>
    <input class="field" placeholder="关键词、-排除词、regex:表达式">
    <label>任务状态<select><option value="">不限</option><option value="is:open">未完成</option><option value="is:done">已结束</option></select></label>
    <label>本周截止<input type="checkbox"></label><p>同时匹配所选标签和条件。</p>
    <footer><button id="saveRules">保存并查看</button><button class="primary">查看结果</button></footer>`,'arrange')
  $$('[data-tagchoice]',el).forEach(b=>b.onclick=()=>b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true')))
  function apply(save:boolean){
    const query=[...$$('[aria-pressed=true]',el).map(b=>b.textContent),$<HTMLInputElement>('.field',el).value.trim(),$<HTMLSelectElement>('select',el).value,$<HTMLInputElement>('input[type=checkbox]',el).checked?'due:week':''].filter(Boolean).join(' ')
    if(!query)return toast('请选择至少一个条件')
    if(save){(d.db.filters??=[]).push({id:uid(),name:query,query});d.persist()}
    dismiss();run(query,query)
  }
  $('#saveRules',el).onclick=()=>apply(true)
  $('.primary',el).onclick=()=>apply(false)
}
