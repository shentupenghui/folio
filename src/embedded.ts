import {Node,type JSONContent} from '@tiptap/core'
import type {Desk} from './main'
import {dataset,display,cell,cover,summaryRow,showCollection} from './collections'
import {nameOf} from './model'
import {$,$$,esc,dismiss,i,modal,toast} from './ui'

type Source={collection:string,viewId:string}
function resolve(d:Desk,attrs:Source){
  const c=d.db.collections?.find(v=>v.id===attrs.collection)
  if(!c)return
  if(!attrs.viewId)return c
  const view=c.views?.find(v=>v.id===attrs.viewId)
  if(!view)return
  return {...c,...view,id:c.id,name:c.name+' / '+view.name}
}

export function pickCollection(d:Desk,insert:(block:JSONContent)=>void){
  const sets=d.db.collections||[]
  if(!sets.length)return toast('请先在侧边栏创建合集')
  const el=modal(`<h2>插入合集视图</h2>
    <label>合集<select id="embedSet">${sets.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
    <label>视图<select id="embedView"></select></label>
    <p>共享原合集数据。编辑条目会同步到其他视图。</p>
    <footer><button data-cmd="cancel">取消</button><button class="primary">插入</button></footer>`,'arrange')
  const pick=$<HTMLSelectElement>('#embedSet',el),view=$<HTMLSelectElement>('#embedView',el)
  const update=()=>{
    view.innerHTML='<option value="">跟随合集当前视图</option>'+(sets[pick.selectedIndex].views||[]).map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('')
  }
  pick.onchange=update;update()
  $('.primary',el).onclick=()=>{
    const attrs={collection:pick.value,viewId:view.value}
    dismiss();insert({type:'collectionView',attrs})
  }
}

function paint(dom:HTMLElement,d:Desk,attrs:Source){
  const c=resolve(d,attrs)
  if(!c){dom.textContent='关联的合集或视图已移除';return}
  const {records,visible,cols,group,bind,show}=dataset(d,c)
  const {filtered}=records()
  const update=()=>window.dispatchEvent(new Event('folio-collection'))
  const title=(row:typeof filtered[number])=>`<button class="embedded-title" data-open="${row.n.id}">${esc(nameOf(row.n))}</button>`
  const details=(row:typeof filtered[number])=>visible.filter(f=>show(f,row.e)).map(f=>`<small>${esc(f.name)}　${esc(display(f,show(f,row.e)))}</small>`).join('')
  const edit=`<button data-properties title="编辑条目属性">${i('Ellipsis',15)}</button>`
  const card=(row:typeof filtered[number])=>`<div class="record" data-record="${row.n.id}">${c.view==='gallery'?cover(row.n):''}${title(row)}${edit}${details(row)}</div>`
  const table=()=>`<table><thead><tr><th>文档</th>${visible.map(f=>`<th>${esc(f.name)}</th>`).join('')}</tr></thead><tbody>${filtered.map(row=>`<tr data-record="${row.n.id}"><td>${title(row)}${edit}</td>${visible.map(f=>`<td>${esc(display(f,show(f,row.e)))}</td>`).join('')}</tr>`).join('')}</tbody>${summaryRow(filtered,visible,show)}</table>`
  const board=()=>group?`<div class="embedded-board">${['',...group.choices].map(value=>`<div><strong>${esc(value||'未设置')}</strong>${filtered.filter(r=>(r.e.fields[group.id]||'')===value).map(card).join('')}</div>`).join('')}</div>`:'请在合集中设置单选分组'
  dom.innerHTML=`<header><button data-collection-open>${i('Table2',15)}${esc(c.name)} ${i('ArrowUpRight',13)}</button><small>${filtered.length} 条记录</small></header>
    <div class="embedded-view">${c.view==='board'?board():c.view==='gallery'?`<div class="collgallery">${filtered.map(card).join('')}</div>`:table()}</div>`
  $('[data-collection-open]',dom).onclick=()=>showCollection(d,c.id)
  $$('[data-open]',dom).forEach(b=>b.onclick=()=>d.go(b.dataset.open!))
  $$('[data-properties]',dom).forEach(b=>b.onclick=()=>{
    const row=filtered.find(r=>r.n.id===b.closest<HTMLElement>('[data-record]')!.dataset.record)
    if(!row)return
    const dialog=modal(`<h2>${esc(nameOf(row.n))}</h2><div class="plusform">${cols.map(f=>`<label>${esc(f.name)}${cell(f,row.e,show)}</label>`).join('')}</div>
      <footer><button class="primary">完成</button></footer>`,'edit-embedded')
    bind(dialog,row.e,false,update)
    dialog.addEventListener('dialogclose',update)
    $('.primary',dialog).onclick=dismiss
  })
}

export function collectionNode(d?:Desk){
  return Node.create({
    name:'collectionView',group:'block',atom:true,selectable:true,
    addAttributes(){return {collection:{default:''},viewId:{default:''}}},
    renderHTML(){return ['section',{'data-collection':''},'合集视图']},
    renderMarkdown(node){
      const c=d&&resolve(d,node.attrs as Source)
      if(!d||!c)return '[合集视图不可用]'
      const {visible,show,records}=dataset(d,c)
      const line=(values:string[])=>'| '+values.map(s=>s.replaceAll('|','\\|').replace(/[\r\n]+/g,' ')).join(' | ')+' |'
      return ['### '+c.name,line(['文档',...visible.map(f=>f.name)]),line(['---',...visible.map(()=>'---')]),
        ...records().filtered.map(r=>line([nameOf(r.n),...visible.map(f=>display(f,show(f,r.e)))]))].join('\n')
    },
    addNodeView(){return ({node})=>{
      const dom=document.createElement('section')
      dom.className='embedded-set';dom.contentEditable='false'
      const update=()=>{if(d)paint(dom,d,node.attrs as Source);else dom.textContent='请在主窗口查看合集视图'}
      update()
      window.addEventListener('folio-collection',update)
      return {dom,stopEvent:()=>true,ignoreMutation:()=>true,destroy:()=>window.removeEventListener('folio-collection',update)}
    }}
  })
}
