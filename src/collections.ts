import {archive} from './archive'
import type {Desk} from './main'
import {$,$$,esc,btn,i,modal,dismiss,ask,confirmAction,toast,menu,emoji,native,fail} from './ui'
import {blockPicker,getBlock,quoteOf} from './knowledge'
import {resolveBlock} from './transfers'
import {uid,nameOf,fresh,visit,type Note} from './model'
type Column={id:string,format?:string,calculation?:string,name:string,type:string,choices:string[],target?:string,reverse?:Column}
type Entry={doc:string,fields:Record<string,string>}
import {satisfied,columns,editRules,type Rules} from './viewRules'
type Settings=Rules&{view:string,sort?:string,descending?:boolean,filter?:string,query?:string,group?:string,hidden?:string[]}
type Saved=Settings&{id:string,name:string}
export type Collection=Settings&{id:string,name:string,columns:Column[],entries:Entry[],views?:Saved[]}
const settings=(c:Settings):Settings=>({filters:structuredClone(c.filters||[]),sorts:structuredClone(c.sorts||[]),order:[...c.order||[]],widths:{...c.widths},view:c.view,sort:c.sort,descending:c.descending,filter:c.filter,query:c.query,group:c.group,hidden:[...c.hidden||[]]})
function items(s?:string):string[]{
  if(s)try{const v=JSON.parse(s);if(Array.isArray(v))return v.filter(k=>typeof k==='string')}catch{}
  return []
}
function csv(rows:string[][]){
  return rows.map(row=>row.map(value=>{
    const safe=/^\s*[=+@-]/.test(value)&&!/^[-+]\d+(\.\d+)?$/.test(value)?"'"+value:value
    return '"'+safe.replaceAll('"','""')+'"'
  }).join(',')).join('\r\n')
}
function unlink(all:Collection[],id:string,doc?:string){
  for(const source of all)for(const col of source.columns){
    if(col.type!=='relation'||col.target!==id)continue
    for(const e of source.entries){
      if(!doc)delete e.fields[col.id]
      else if(e.fields[col.id])e.fields[col.id]=JSON.stringify(items(e.fields[col.id]).filter(k=>k!==doc))
    }
    if(!doc)source.columns=source.columns.filter(f=>f!==col)
  }
}
type Row={e:Entry,n:Note}
const types:Record<string,string>={text:'文本',select:'单选',multi:'多选',relation:'关联合集',block:'关联内容块',number:'数字',date:'日期',check:'复选框',url:'网址'}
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
    <label id="formatRow">数字格式<select id="numFormat">${[['number','数值'],['CNY','人民币'],['USD','美元'],['EUR','欧元'],['percent','百分比 · 0.25 显示为 25%']].map(([k,v])=>option(k,v,existing?.format)).join('')}</select></label>
    <label>计算行<select id="calculation">${[['none','不显示'],['count','非空计数'],['sum','求和'],['average','平均值']].map(([k,v])=>option(k,v,existing?.calculation)).join('')}</select></label>
    <select id="targetSet" aria-label="关联合集" ${existing?'disabled':''}>${(d.db.collections||[]).map(a=>option(a.id,a.name,existing?.target)).join('')}</select>
    <input id="choices" class="field" placeholder="选项，用逗号分隔" value="${esc(existing?.choices.join('，'))}">
    <footer>${existing?'<button type="button" id="delCol" class="red">删除字段</button>':''}<button type="button" data-cmd="cancel">取消</button><button class="primary">保存</button></footer></form>`)
  const type=$<HTMLSelectElement>('#fieldType',el),choices=$<HTMLInputElement>('#choices',el)
  const target=$<HTMLSelectElement>('#targetSet',el)
  function change(){
    const numeric=type.value==='number'
    $('#formatRow',el).hidden=!numeric
    $$('#calculation option',el).slice(2).forEach(o=>o.hidden=!numeric)
    if(!numeric&&$<HTMLSelectElement>('#calculation',el).selectedIndex>1)$<HTMLSelectElement>('#calculation',el).selectedIndex=0
    choices.hidden=!['select','multi'].includes(type.value);target.hidden=type.value!=='relation'}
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
    if(['select','multi'].includes(type.value)&&!values.length)return toast('请至少填写一个选项')
    if(existing){
      const used=c.entries.map(e=>e.fields[existing.id]).filter(Boolean)
      if(existing.type==='multi'&&used.flatMap(items).some(x=>!values.includes(x)))return toast('请保留正在使用的选项')
      if(existing.type==='select'&&used.some(x=>!values.includes(x)))return toast('请保留正在使用的选项，或先修改对应条目。')
      existing.name=name;existing.choices=values
    }else c.columns.push({...col(name,type.value,values),target:type.value==='relation'?target.value:undefined})
    const field=existing||c.columns.at(-1)!
    field.calculation=$<HTMLSelectElement>('#calculation',el).value
    if(field.type==='number')field.format=$<HTMLSelectElement>('#numFormat',el).value
    finish()
  }
}
export function display(f:Column,v:string){
  if(f.type!=='number'||v===''||!Number.isFinite(+v))return v
  const kind=f.format||'number'
  if(kind==='percent')return (+v).toLocaleString('zh-CN',{style:'percent',maximumFractionDigits:3})
  if(['CNY','USD','EUR'].includes(kind))return (+v).toLocaleString('zh-CN',{style:'currency',currency:kind})
  return v
}
export function summaryRow(rows:Row[],visible:Column[],show:(f:Column,e:Entry)=>string,extra=false){
  if(!visible.some(f=>f.calculation&&f.calculation!=='none'))return ''
  return `<tfoot><tr><td>${rows.length} 条记录</td>${visible.map(f=>{
    const op=f.calculation
    if(!op||op==='none')return '<td></td>'
    const values=rows.map(r=>show(f,r.e)).filter(v=>v.trim()!=='')
    if(op==='count')return `<td>计数 ${values.length}</td>`
    const nums=values.map(Number).filter(Number.isFinite)
    const sum=nums.reduce((a,v)=>a+v,0)
    const value=op==='average'?sum/nums.length:sum
    return `<td>${op==='average'?'平均':'合计'} ${Number.isFinite(value)?esc(display(f,String(+value.toPrecision(13)))):'—'}</td>`
  }).join('')}${extra?'<td></td>':''}</tr></tfoot>`
}
export function cell(f:Column,e:Entry,show:(f:Column,e:Entry)=>string){
  const v=e.fields[f.id]||'',attrs=`data-col="${f.id}" aria-label="${esc(f.name)}"`
  if(f.type==='block')return `<div class="block-cell"><button class="cut" data-link-block="${f.id}">${esc(show(f,e))||'＋ 选择内容块'}</button>${v?`<button data-open-block="${f.id}" title="跳到原文">${i('ArrowUpRight',15)}</button><button data-clear-block="${f.id}" title="移除关联">${i('X',13)}</button>`:''}</div>`
  if(f.type==='multi'||f.type==='relation')return `<button class="pick-values" data-pick="${f.id}">${esc(show(f,e))||'＋ 选择'}</button>`
  if(f.type==='select')return `<select ${attrs}>${option('','未设置',v)}${f.choices.map(a=>option(a,a,v)).join('')}</select>`
  if(f.type==='check')return `<input ${attrs} type="checkbox" ${v==='✓'?'checked':''}>`
  if(f.type==='number')return `<label class="number-cell"><span>${esc(display(f,v))||'—'}</span><input ${attrs} type="number" step="any" value="${esc(v)}" placeholder="—"></label>`
  return `<input ${attrs} type="${f.type}" value="${esc(v)}" placeholder="—">`
}
export function cover(n:Note){
  let src=n.cover?.startsWith('folio-image:')?n.cover:''
  if(!src)visit(n.body,b=>{if(!src&&b.type==='image')src=b.attrs?.src})
  return src?`<img src="${esc(src)}">`:`<div class="miniCover ${esc(n.cover||'haze')}">${emoji(n.icon,31)}</div>`
}
export function dataset(d:Desk,c:Collection){
  const all=d.db.collections||[]
  const reverse=all.flatMap(a=>a.columns.filter(f=>f.type==='relation'&&f.target===c.id).map(f=>({
    ...f,name:a.name+' · '+f.name+' ↩',id:'reverse_'+f.id,target:a.id,reverse:f
  })))
  const cols:Column[]=[...c.columns,...reverse],visible=cols.filter(f=>!c.hidden?.includes(f.id))
  const rank=new Map(c.order?.map((id,j)=>[id,j]))
  visible.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity))
  const target=(f:Column)=>all.find(a=>a.id===f.target)
  const chosen=(f:Column,e:Entry)=>f.reverse?(target(f)?.entries||[]).filter(r=>items(r.fields[f.reverse!.id]).includes(e.doc)).map(r=>r.doc):items(e.fields[f.id])
  const show=(f:Column,e:Entry)=>{
    if(f.type==='block'){
      const [doc,bid]=items(e.fields[f.id])
      if(!doc||!bid)return ''
      const {target,block}=resolveBlock(d.db,doc,bid)
      const n=d.get(target)
      return n&&getBlock(n,block)?nameOf(n)+' · '+quoteOf(n,block).slice(0,100):'原内容已移除'
    }
    if(f.type==='multi')return chosen(f,e).join('、')
    if(f.type==='relation')return chosen(f,e).map(id=>d.get(id)).filter((n):n is Note=>!!n&&!n.deleted).map(nameOf).join('、')
    return e.fields[f.id]||''
  }
  const groups=cols.filter(f=>f.type==='select'),group=groups.find(f=>f.id===c.group)||groups[0]
  function records(){
    const rows=c.entries.map(e=>({e,n:d.get(e.doc)})).filter(r=>!!r.n) as Row[]
    const val=(r:Row,key:string)=>{
      const f=cols.find(f=>f.id===key)
      return f?show(f,r.e):nameOf(r.n)
    }
    const exists=(key:string)=>key==='title'||cols.some(f=>f.id===key)
    const filtered=rows.filter(r=>{
      if(c.query&&!(c.filter?val(r,c.filter):[nameOf(r.n),...cols.map(f=>show(f,r.e))].join(' ')).toLowerCase().includes(c.query.toLowerCase()))return false
      return (c.filters||[]).every(rule=>!exists(rule.key)||satisfied(rule,val(r,rule.key),cols.find(f=>f.id===rule.key)))
    })
    const sorts=[{key:c.sort||'',op:c.descending?'desc':'asc'},...c.sorts||[]].filter(s=>exists(s.key))
    if(sorts.length)filtered.sort((r,t)=>{
      for(const {key,op} of sorts){
        const a=val(r,key),b=val(t,key)
        const diff=cols.find(f=>f.id===key)?.type==='number'?Number(a)-Number(b):a.localeCompare(b,'zh-CN',{numeric:true})
        if(diff)return op==='desc'?-diff:diff
      }
      return 0
    })
    return {filtered,rows,val}
  }
  function bind(target:HTMLElement,e:Entry,now:boolean,body:()=>void){
    const assign=(key:string,value:string)=>{
      e.fields[key]=value;d.persist()
      if(now)body()
      else{
        const box=$('[data-link-block="'+key+'"]',target).parentElement!
        box.outerHTML=cell(cols.find(f=>f.id===key)!,e,show)
        bind(target,e,false,body)
      }
    }
    $$('[data-link-block]',target).forEach(b=>b.onclick=()=>blockPicker(d.live(),(n,bid)=>assign(b.dataset.linkBlock!,JSON.stringify([n.id,bid])),!now,true))
    $$('[data-open-block]',target).forEach(b=>b.onclick=()=>{
      const [id,bid]=items(e.fields[b.dataset.openBlock!])
      if(!now)dismiss()
      d.jump(id,bid)
    })
    $$('[data-clear-block]',target).forEach(b=>b.onclick=()=>assign(b.dataset.clearBlock!,''))
    $$('[data-pick]',target).forEach(b=>b.onclick=()=>{
      const f=cols.find(f=>f.id===b.dataset.pick)!
      const records=all.find(a=>a.id===f.target)?.entries||[]
      const options=f.type==='multi'?f.choices.map(s=>[s,s]):records.flatMap(row=>{
        const n=d.get(row.doc)
        return n&&!n.deleted?[[row.doc,nameOf(n)]]:[]
      })
      const selected=chosen(f,e)
      const box=modal(`<h2>${esc(f.name)}</h2><div class="choice-list">${options.map(([id,title])=>`<label><input type="checkbox" ${selected.includes(id)?'checked':''}>${esc(title)}${f.type==='relation'?`<button data-related="${id}" title="打开文档">${i('ArrowUpRight',15)}</button>`:''}</label>`).join('')||'请先在目标合集中添加条目'}</div>
        <footer><button data-cmd="cancel">取消</button><button class="primary">完成</button></footer>`,'edit-values',!now)
      $$('[data-related]',box).forEach(link=>link.onclick=ev=>{ev.preventDefault();dismiss();if(!now)dismiss();d.go(link.dataset.related!)})
      $('.primary',box).onclick=()=>{
        const next=options.filter((_,j)=>($$('input',box)[j] as HTMLInputElement).checked).map(([id])=>id)
        if(f.reverse){
          const k=f.reverse.id
          for(const row of records){
            if(selected.includes(row.doc)===next.includes(row.doc))continue
            const ids=new Set(items(row.fields[k]))
            if(next.includes(row.doc))ids.add(e.doc);else ids.delete(e.doc)
            row.fields[k]=JSON.stringify([...ids])
          }
        }else e.fields[f.id]=JSON.stringify([...next,...selected.filter(id=>!options.some(([key])=>key===id))])
        dismiss();d.persist();b.textContent=show(f,e)||'＋ 选择';if(now)body()
      }
    })
    $$('[data-col]',target).forEach(node=>{
      const input=node as HTMLInputElement
      input.onchange=()=>{
        const f=cols.find(f=>f.id===input.dataset.col)!
        e.fields[f.id]=input.type==='checkbox'?(input.checked?'✓':''):input.value
        d.persist()
        if(input.parentElement?.classList.contains('number-cell'))$('span',input.parentElement).textContent=display(f,input.value)||'—'
        if(now&&(c.sort||c.sorts?.length||c.query||c.filters?.length||f.calculation&&f.calculation!=='none'))body()
      }
    })
  }
  return {visible,cols,show,groups,group,records,bind}
}
export function showCollection(d:Desk,id:string){active=id;d.go('sets')}
export function collections(d:Desk){
  const all=d.db.collections||[],c=all.find(it=>it.id===active)||all[0]
  d.section('合集',`<button id="newSet" class="primary">${i('Plus',15)}新建合集</button>`,`<div id="sets"></div>`)
  $('.section').classList.add('sets')
  $('#newSet').onclick=()=>add(d)
  const root=$('#sets')
  if(!c){root.innerHTML=`<div class="empty">${i('Table2',36)}<b>把文档整理成一张表</b><small>建立读书清单或跟踪项目，随时切换看板与画廊。</small></div>`;return}
  active=c.id
  const {visible,cols,show,groups,group,records,bind}=dataset(d,c)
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
    <div class="view-links">${(c.views||[]).map(v=>`<button data-saved="${v.id}" class="${JSON.stringify(settings(v))===JSON.stringify(settings(c))?'current':''}">${esc(v.name)}</button>`).join('')}
      <button id="save-view">＋ 保存视图</button><button id="advancedRules">组合条件 ${(c.filters?.length||0)+(c.sorts?.length||0)||""}</button><button id="field-visibility">显示字段</button>
      <button id="exportEntries">导出条目…</button><button id="csv">${i('FileDown',14)}CSV</button></div><div id="rows"></div>`
  $('#save-view').onclick=()=>ask('保存当前视图','',name=>{
    if(!name)return
    const existing=c.views?.find(v=>v.name===name)
    if(existing)return confirmAction('更新「'+name+'」？','使用当前的展示方式、字段、分组、排序和筛选。','更新',()=>{Object.assign(existing,settings(c));redraw()})
    ;(c.views??=[]).push({name,id:uid(),...settings(c)});redraw()
  },'例如 按状态分组','保存')
  $$('[data-saved]',root).forEach((b,j)=>{
    const v=c.views![j]
    b.onclick=()=>{Object.assign(c,settings(v));redraw()}
    b.title='点按切换，右键管理'
    b.oncontextmenu=e=>{e.preventDefault();menu(b,[
      ['PenLine','重命名视图',()=>ask('重命名视图',v.name,name=>{if(name){v.name=name;redraw()}})],
      ['Trash2','删除视图',()=>confirmAction('删除该视图？','条目和文档会全部保留。','删除',()=>{c.views=c.views!.filter(view=>view!==v);redraw()})]
    ])}
  })
  $('#advancedRules').onclick=()=>editRules(c,cols,redraw)
  $('#field-visibility').onclick=()=>{
    const box=modal(`<h2>显示字段</h2><div class="choice-list">${cols.map(f=>`<label><input type="checkbox" ${visible.includes(f)?'checked':''}>${esc(f.name)}</label>`).join('')}</div><footer><button data-cmd="cancel">取消</button><button class="primary">完成</button></footer>`)
    $('.primary',box).onclick=()=>{c.hidden=cols.filter((f,j)=>!($$('input',box)[j] as HTMLInputElement).checked).map(f=>f.id);dismiss();redraw()}
  }
  const choose=(id:string,fn:(value:string)=>void)=>{const el=$<HTMLSelectElement>('#'+id);el.onchange=()=>{fn(el.value);redraw()}}
  choose('pickset',s=>active=s);choose('sort',s=>c.sort=s);choose('filter',s=>c.filter=s)
  if($('#group'))choose('group',s=>c.group=s)
  $('#order').onclick=()=>{c.descending=!c.descending;redraw()}
  $('#addfield').onclick=()=>field(d,c)
  const more=$('[data-cmd=setmenu]')
  more.onclick=()=>menu(more,[['PenLine','重命名合集',()=>ask('重命名合集',c.name,s=>{if(s){c.name=s;redraw()}})],
    ['Trash2','移除合集',()=>confirmAction('移除合集？','文档会保留，此合集和指向它的关联字段会删除。','移除',()=>{unlink(all,c.id);d.db.collections=all.filter(a=>a!==c);redraw()})]])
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
    const {filtered,rows,val}=records()
    $('#exportEntries').onclick=()=>archive(d,undefined,{name:c.name,id:c.id,notes:filtered.map(r=>r.n)})
    $('#csv').onclick=()=>native('exportCSV',csv([['文档',...visible.map(f=>f.name)],...filtered.map(({n,e})=>[nameOf(n),...visible.map(f=>show(f,e))])]),{name:c.name})
      .then(ok=>{if(ok)toast('已导出 '+filtered.length+' 条记录');return ok}).catch(fail)
    const into=$('#rows'),title=(n:Note)=>`<button data-cmd="go" data-id="${n.id}" class="rowtitle">${emoji(n.icon)}<span class="cut">${esc(nameOf(n))}</span></button>`
    const card=({e,n}:Row)=>`<article class="record" draggable="true" data-entry="${n.id}">${c.view==='gallery'?cover(n):''}${title(n)}
      ${visible.filter(f=>show(f,e)).map(f=>`<small>${esc(f.name)}　${esc(display(f,show(f,e)))}</small>`).join('')}
      <button data-editrow>编辑属性</button></article>`
    if(c.view==='board')into.innerHTML=group?`<div class="board">${['',...group.choices].map((v,j)=>{
      const arr=filtered.filter(r=>val(r,group.id)===v)
      return `<div data-group="${j}"><h4>${esc(v||'未设置')}　${arr.length}<button title="添加条目">${i('Plus',15)}</button></h4>${arr.map(card).join('')}</div>`
    }).join('')}</div>`:'<p class="hint">请先新建一个单选字段作为看板分组。</p>'
    else if(c.view==='gallery')into.innerHTML=`<div class="collgallery">${filtered.map(card).join('')}</div>`
    else into.innerHTML=`<table><thead><tr><th>文档</th>${visible.map(f=>`<th><button data-fieldkey="${f.id}">${esc(f.name)} ${i('ChevronDown',13)}</button></th>`).join('')}<th></th></tr></thead><tbody>
      ${filtered.map(({n,e})=>`<tr data-entry="${n.id}"><td>${title(n)}</td>${visible.map(f=>`<td>${cell(f,e,show)}</td>`).join('')}<td><button data-editrow>${i('Ellipsis',16)}</button></td></tr>`).join('')}</tbody>${summaryRow(filtered,visible,show,true)}</table>`
    columns(c,visible,into,redraw,()=>d.persist())
    if(!filtered.length)into.insertAdjacentHTML('beforeend','<p class="hint">暂无条目，点右上角「＋ 条目」添加文档。</p>')
    $$('[data-fieldkey]').forEach((b,j)=>b.onclick=()=>visible[j].reverse?toast('反向关联，请到来源合集编辑字段'):field(d,c,visible[j]))
    $$('[data-entry]',into).forEach(el=>{
      const {e,n}=filtered.find(r=>r.n.id===el.dataset.entry)!
      bind(el,e,true,body)
      el.ondragstart=ev=>ev.dataTransfer?.setData('application/x-folio-row',n.id)
      $('[data-editrow]',el).onclick=()=>{
        const dialog=modal(`<h2>${esc(nameOf(n))}</h2><div class="plusform">${cols.map(f=>`<label>${esc(f.name)}${cell(f,e,show)}</label>`).join('')}</div>
          <footer><button class="red" id="unhook">移出合集</button><button class="primary">完成</button></footer>`)
        bind(dialog,e,false,body)
        $('.primary',dialog).onclick=()=>{dismiss();body()}
        $('#unhook').onclick=()=>confirmAction('从合集移除？','文档保留，该条目的字段值会清除。','移出',()=>{unlink(all,c.id,e.doc);c.entries=c.entries.filter(x=>x!==e);redraw()})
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
