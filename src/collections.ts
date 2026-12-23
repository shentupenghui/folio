import type {Desk} from './main'
import {$,$$,esc,btn,i,modal,dismiss,ask,confirmAction,toast,menu,emoji} from './ui'
import {uid,nameOf,fresh,visit,type Note} from './model'
type Column={id:string,name:string,type:string,choices:string[]}
type Entry={doc:string,fields:Record<string,string>}
export type Collection={id:string,name:string,view:string,columns:Column[],entries:Entry[],sort?:string,descending?:boolean,filter?:string,query?:string,group?:string}
type Row={e:Entry,n:Note}
const types:Record<string,string>={text:'文本',select:'单选',number:'数字',date:'日期',check:'复选框',url:'网址'}
const option=(id:string,label:string,value?:string)=>`<option value="${esc(id)}" ${id===value?'selected':''}>${esc(label)}</option>`
const col=(name:string,type:string,choices:string[]=[]):Column=>({id:uid(),name,type,choices})
let active=''
function add(d:Desk){
  ask('新建合集','',name=>{
    if(!name)return
    const status=col('状态','select',['待开始','进行中','已完成'])
    const c:Collection={id:uid(),name,view:'table',columns:[status,col('日期','date'),col('备注','text')],entries:[],group:status.id}
    ;(d.db.collections??=[]).push(c);active=c.id;d.persist();collections(d)
  },'例如 读书清单、项目跟进','创建')
}
function field(d:Desk,c:Collection,existing?:Column){
  const el=modal(`<h2>${existing?'编辑字段':'新建字段'}</h2><form class="plusform"><input id="fieldName" class="field" value="${esc(existing?.name)}" placeholder="字段名" required>
    <label>类型<select id="fieldType" ${existing?'disabled':''}>${Object.entries(types).map(([k,v])=>option(k,v,existing?.type)).join('')}</select></label>
    <input id="choices" class="field" placeholder="选项，用逗号分隔" value="${esc(existing?.choices.join('，'))}">
    <footer>${existing?'<button type="button" id="delCol" class="red">删除字段</button>':''}<button type="button" data-cmd="cancel">取消</button><button class="primary">保存</button></footer></form>`)
  const type=$<HTMLSelectElement>('#fieldType',el),choices=$<HTMLInputElement>('#choices',el)
  function change(){choices.hidden=type.value!=='select'}
  change();type.onchange=change
  const finish=()=>{dismiss();d.persist();collections(d)}
  if(existing)$('#delCol').onclick=()=>confirmAction('删除字段？','本列的值会同时删除。','删除',()=>{
    c.columns=c.columns.filter(f=>f.id!==existing.id)
    c.entries.forEach(e=>delete e.fields[existing.id])
    if(c.sort===existing.id)c.sort=''
    if(c.filter===existing.id){c.filter='';c.query=''}
    finish()
  })
  $('form',el).onsubmit=e=>{
    e.preventDefault()
    const name=$<HTMLInputElement>('#fieldName').value.trim()
    if(!name)return
    const values=[...new Set(choices.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean))]
    if(type.value==='select'&&!values.length)return toast('请至少填写一个选项')
    if(existing){
      const used=c.entries.map(e=>e.fields[existing.id]).filter(Boolean)
      if(existing.type==='select'&&used.some(x=>!values.includes(x)))return toast('请保留正在使用的选项，或先修改对应条目。')
      existing.name=name;existing.choices=values
    }else c.columns.push(col(name,type.value,values))
    finish()
  }
}
function cell(f:Column,e:Entry){
  const v=e.fields[f.id]||'',attrs=`data-col="${f.id}" aria-label="${esc(f.name)}"`
  if(f.type==='select')return `<select ${attrs}>${option('','未设置',v)}${f.choices.map(a=>option(a,a,v)).join('')}</select>`
  if(f.type==='check')return `<input ${attrs} type="checkbox" ${v==='✓'?'checked':''}>`
  return `<input ${attrs} type="${f.type}" value="${esc(v)}" placeholder="—">`
}
function cover(n:Note){
  let src=n.cover?.startsWith('folio-image:')?n.cover:''
  if(!src)visit(n.body,b=>{if(!src&&b.type==='image')src=b.attrs?.src})
  return src?`<img src="${esc(src)}">`:`<div class="miniCover ${esc(n.cover||'haze')}">${emoji(n.icon,31)}</div>`
}
export function collections(d:Desk){
  const all=d.db.collections||[],c=all.find(it=>it.id===active)||all[0]
  d.section('合集',`<button id="newSet" class="primary">${i('Plus',15)}新建合集</button>`,`<div id="sets"></div>`)
  $('.section').classList.add('sets')
  $('#newSet').onclick=()=>add(d)
  const root=$('#sets')
  if(!c){root.innerHTML=`<div class="empty">${i('Table2',36)}<b>把文档整理成一张表</b><small>建立读书清单或跟踪项目，随时切换看板与画廊。</small></div>`;return}
  active=c.id
  const cols=c.columns,groups=cols.filter(f=>f.type==='select'),group=groups.find(f=>f.id===c.group)||groups[0]
  function redraw(){d.persist();collections(d)}
  function select(id:string,selected='',first='全部字段',fields=cols,title=true){
    return `<select id="${id}">${first?option('',first,selected):''}${title?option('title','标题',selected):''}${fields.map(f=>option(f.id,f.name,selected)).join('')}</select>`
  }
  root.innerHTML=`<div class="sethead"><select id="pickset">${all.map(a=>option(a.id,a.name,c.id)).join('')}</select>
    ${btn('Ellipsis','setmenu','管理合集')}<div class="switch">${[['table','表格'],['board','看板'],['gallery','画廊']].map(([key,v])=>`<button data-view="${key}" class="${c.view===key?'on':''}">${v}</button>`).join('')}</div>
    <button id="addrow" class="primary">${i('Plus',15)}条目</button></div>
    <div class="setopts">${select('filter',c.filter)}<input class="field" id="term" placeholder="筛选内容" value="${esc(c.query)}">
    ${select('sort',c.sort,'默认顺序')}<button id="order" title="切换排序">${i(c.descending?'ArrowDown':'ArrowUp',16)}</button>
    ${c.view==='board'&&group?'分组 '+select('group',group.id,'',groups,false):''}<button id="addfield">${i('Plus',14)}字段</button></div>
    <div id="rows"></div>`
  const choose=(id:string,fn:(value:string)=>void)=>{const el=$<HTMLSelectElement>('#'+id);el.onchange=()=>{fn(el.value);redraw()}}
  choose('pickset',s=>active=s);choose('sort',s=>c.sort=s);choose('filter',s=>c.filter=s)
  if($('#group'))choose('group',s=>c.group=s)
  $('#order').onclick=()=>{c.descending=!c.descending;redraw()}
  $('#addfield').onclick=()=>field(d,c)
  const more=$('[data-cmd=setmenu]')
  more.onclick=()=>menu(more,[['PenLine','重命名合集',()=>ask('重命名合集',c.name,s=>{if(s){c.name=s;redraw()}})],
    ['Trash2','移除合集',()=>confirmAction('移除合集？','文档会保留，合集中的字段和配置会删除。','移除',()=>{d.db.collections=all.filter(a=>a!==c);redraw()})]])
  $$('[data-view]').forEach(b=>b.onclick=()=>{c.view=b.dataset.view!;redraw()})
  function attach(n:Note,value=''){
    if(c.entries.some(e=>e.doc===n.id))return
    c.entries.push({doc:n.id,fields:group?{[group.id]:value}:{}})
    dismiss();redraw()
  }
  function insert(value=''){
    const notes=d.live().filter(n=>!c.entries.some(e=>e.doc===n.id))
    const el=modal(`<h2>添加到「${esc(c.name)}」</h2><form><input class="field" placeholder="输入新条目标题，或筛选已有文档" required>
      <div class="results"></div><footer><button type="button" data-cmd="cancel">取消</button><button class="primary">创建新文档并加入</button></footer></form>`)
    const input=$<HTMLInputElement>('input',el);input.focus()
    const paint=()=>{
      const items=notes.filter(n=>nameOf(n).toLowerCase().includes(input.value.toLowerCase()))
      $('.results',el).innerHTML=items.map(n=>`<button class="result" type="button">${emoji(n.icon)} ${esc(nameOf(n))}</button>`).join('')
      $$('.result',el).forEach((b,j)=>b.onclick=()=>attach(items[j],value))
    }
    input.oninput=paint;paint()
    $('form',el).onsubmit=e=>{e.preventDefault();if(!input.value.trim())return;const n=fresh(input.value.trim());d.db.notes.unshift(n);d.persist(n);d.sidebar();attach(n,value)}
  }
  $('#addrow').onclick=()=>insert()
  $$('[data-view]').forEach(b=>b.title='切换视图')
  const term=$<HTMLInputElement>('#term')
  term.oninput=()=>{c.query=term.value;d.persist();body()}
  function body(){
    const rows=c.entries.map(e=>({e,n:d.get(e.doc)})).filter(r=>!!r.n) as Row[]
    const val=(r:Row,key:string)=>key==='title'?nameOf(r.n):r.e.fields[key]||''
    const filtered=rows.filter(r=>!c.query||(c.filter?val(r,c.filter):[nameOf(r.n),...Object.values(r.e.fields)].join(' ')).toLowerCase().includes(c.query.toLowerCase()))
    const sort=c.sort
    if(sort)filtered.sort((r,t)=>{
      const a=val(r,sort),b=val(t,sort)
      return (c.descending?-1:1)*(cols.find(f=>f.id===sort)?.type==='number'?Number(a)-Number(b):a.localeCompare(b,'zh-CN',{numeric:true}))
    })
    const into=$('#rows'),title=(n:Note)=>`<button data-cmd="go" data-id="${n.id}" class="rowtitle">${emoji(n.icon)}<span class="cut">${esc(nameOf(n))}</span></button>`
    const card=({e,n}:Row)=>`<article class="record" draggable="true" data-entry="${n.id}">${c.view==='gallery'?cover(n):''}${title(n)}
      ${cols.filter(f=>e.fields[f.id]).map(f=>`<small>${esc(f.name)}　${esc(e.fields[f.id])}</small>`).join('')}
      <button data-editrow>编辑属性</button></article>`
    if(c.view==='board')into.innerHTML=group?`<div class="board">${['',...group.choices].map((v,j)=>{
      const arr=filtered.filter(r=>val(r,group.id)===v)
      return `<div data-group="${j}"><h4>${esc(v||'未设置')}　${arr.length}<button title="添加条目">${i('Plus',15)}</button></h4>${arr.map(card).join('')}</div>`
    }).join('')}</div>`:'<p class="hint">请先新建一个单选字段作为看板分组。</p>'
    else if(c.view==='gallery')into.innerHTML=`<div class="collgallery">${filtered.map(card).join('')}</div>`
    else into.innerHTML=`<table><thead><tr><th>文档</th>${cols.map(f=>`<th><button data-fieldkey="${f.id}">${esc(f.name)} ${i('ChevronDown',13)}</button></th>`).join('')}<th></th></tr></thead><tbody>
      ${filtered.map(({n,e})=>`<tr data-entry="${n.id}"><td>${title(n)}</td>${cols.map(f=>`<td>${cell(f,e)}</td>`).join('')}<td><button data-editrow>${i('Ellipsis',16)}</button></td></tr>`).join('')}</tbody></table>`
    if(!filtered.length)into.insertAdjacentHTML('beforeend','<p class="hint">暂无条目，点右上角「＋ 条目」添加文档。</p>')
    $$('[data-fieldkey]').forEach((b,j)=>b.onclick=()=>field(d,c,cols[j]))
    function bind(target:HTMLElement,e:Entry,now:boolean){
      $$('[data-col]',target).forEach(node=>{
        const input=node as HTMLInputElement
        input.onchange=()=>{e.fields[input.dataset.col!]=input.type==='checkbox'?(input.checked?'✓':''):input.value;d.persist();if(now&&(sort||c.query))body()}
      })
    }
    $$('[data-entry]',into).forEach(el=>{
      const {e,n}=filtered.find(r=>r.n.id===el.dataset.entry)!
      bind(el,e,true)
      el.ondragstart=ev=>ev.dataTransfer?.setData('application/x-folio-row',n.id)
      $('[data-editrow]',el).onclick=()=>{
        const dialog=modal(`<h2>${esc(nameOf(n))}</h2><div class="plusform">${cols.map(f=>`<label>${esc(f.name)}${cell(f,e)}</label>`).join('')}</div>
          <footer><button class="red" id="unhook">移出合集</button><button class="primary">完成</button></footer>`)
        bind(dialog,e,false)
        $('.primary',dialog).onclick=()=>{dismiss();body()}
        $('#unhook').onclick=()=>confirmAction('从合集移除？','文档保留，该条目的字段值会清除。','移出',()=>{c.entries=c.entries.filter(x=>x!==e);redraw()})
      }
    })
    if(group)$$('[data-group]').forEach((el,j)=>{
      const value=['',...group.choices][j]
      $('h4 button',el).onclick=()=>insert(value)
      el.ondragover=e=>e.preventDefault()
      el.ondrop=event=>{event.preventDefault();const row=rows.find(r=>r.n.id===event.dataTransfer?.getData('application/x-folio-row'));if(row){row.e.fields[group.id]=value;d.persist();body()}}
    })
  }
  body()
}
