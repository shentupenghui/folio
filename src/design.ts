import { $, $$, btn, esc, i, emoji, modal, ask, confirmAction, toast, dismiss } from './ui'
import { fresh,doc,p,nameOf,uid,identify,textOf,visit,type Workspace,type Note,type Design,type Template } from './model'
import type {JSONContent} from '@tiptap/core'

const themes=[
  ['paper','素笺','#ffffff','#25272e','#3773db','#1d1e21','#ecedf1'],
  ['cream','羊皮纸','#fcf6e9','#49382a','#b67132','#29251f','#eee3cb'],
  ['green','松林','#eff6f0','#203f38','#298165','#192a25','#d6eee6'],
  ['mist','海盐','#eff5fc','#233b57','#3875bd','#192633','#dae7f9'],
  ['rose','蔷薇','#fcf1f2','#552f42','#bf5876','#302228','#f3dce4'],
  ['purple','暮紫','#f4f1fc','#3f385d','#7964c5','#252338','#ebe2ff']
]
export function applyDesign(n?:Note){
  const area=$('#scroll')
  for(const key of ['--accent','--ink','--text','--canvas','--base','--max','--leading','--muted','--dim'])area.style.removeProperty(key)
  delete area.dataset.face;delete area.dataset.texture
  if(!n?.style)return
  const a=n.style,base=themes.find(it=>it[0]===a.theme)||themes[0]
  const dark=document.documentElement.dataset.theme==='dark'&&!a.background
  const bg=a.background||base[dark?5:2],ink=a.ink||base[dark?6:3]
  const muted=(opacity:number)=>`color-mix(in srgb,${ink} ${opacity}%,${bg})`
  const vars:Record<string,string>={'--canvas':bg,'--ink':ink,'--text':ink,'--muted':muted(58),'--dim':muted(75),
    '--accent':a.accent||base[4],'--leading':String(a.spacing||1.83)}
  if(a.size)vars['--base']=a.size+'px'
  if(a.wide!==undefined)vars['--max']=a.wide?'1150px':'820px'
  for(const [k,v] of Object.entries(vars))area.style.setProperty(k,v)
  if(a.font)area.dataset.face=a.font
  area.dataset.texture=a.texture||'plain'
}
type Save=(n?:Note)=>void
export function design(n:Note,db:Workspace,save:Save,resize:()=>void){
  const a={...n.style}
  const items=(field:string,values:string[],labels:string[],selected:string)=>`<div class="switch">${values.map((v,j)=>`<button data-field="${field}" data-value="${v}" class="${selected===v?'on':''}">${labels[j]}</button>`).join('')}</div>`
  const base=themes.find(it=>it[0]===a.theme)||themes[0]
  const panel=modal(`<div class="vtop">${i('Palette')}<h2>页面设计</h2>${btn('X','cancel','关闭')}</div>
    <div class="design-row"><b>文档主题</b><button id="resetstyle">恢复默认</button></div>
    <div class="papers">${themes.map(([id,title,bg,ink,accent])=>`<button class="${base[0]===id?'on':''}" data-theme-id="${id}"><span style="background:${bg};color:${ink}">Aa <em style="background:${accent}"></em></span>${title}</button>`).join('')}</div>
    <div class="lineopt">自定义配色<div class="colors">${['background','ink','accent'].map((field,j)=>`<label><input type="color" data-color-key="${field}" value="${esc((a as any)[field]||base[2+j])}">${['纸张','文字','强调'][j]}</label>`).join('')}</div></div>
    <div class="lineopt">纸张纹理${items('texture',['plain','grid','dotted','ruled'],['无','方格','点阵','横线'],a.texture||'plain')}</div>
    <div class="lineopt">字体${items('font',['sans','serif','round','mono'],['黑体','宋体','圆体','等宽'],a.font||db.font)}</div>
    <div class="lineopt">字号${items('size',['15','16','18','20'],['15','16','18','20'],String(a.size||db.size))}</div>
    <div class="lineopt">行距${items('spacing',['1.55','1.83','2.1'],['紧凑','标准','宽松'],String(a.spacing||1.83))}</div>
    <div class="lineopt">页面${items('wide',['false','true'],['标准','宽版'],String(a.wide??db.wide))}</div>
    <div class="design-row"><b>我的样式</b><button id="save-style">${i('Plus',14)}保存为样式</button></div>
    ${db.styles?.map(s=>`<div class="preset"><button data-style-id="${s.id}">${i('Palette',15)}<span class="cut">${esc(s.name)}</span></button><button data-drop-style="${s.id}">${i('Trash2',15)}</button></div>`).join('')||'<p>保存后，可在其他文档中重复使用。</p>'}
    <footer><button id="template-save">存为文档模板</button><button data-cmd="cancel" class="primary">完成</button></footer>`,'designer')
  function apply(style?:Design,refresh=true){
    n.style=style
    if(style)Object.assign(a,style)
    save(n);applyDesign(n);resize()
    if(refresh)design(n,db,save,resize)
  }
  $('#resetstyle',panel).onclick=()=>apply()
  $$('[data-theme-id]',panel).forEach(b=>b.onclick=()=>apply({...a,theme:b.dataset.themeId,background:undefined,ink:undefined,accent:undefined}))
  $$('[data-field]',panel).forEach(b=>b.onclick=()=>{
    const k=b.dataset.field!,v=b.dataset.value!
    apply({...a,[k]:k==='wide'?v==='true':k==='size'||k==='spacing'?Number(v):v})
  })
  $$('[data-color-key]',panel).forEach(b=>b.oninput=()=>apply({...n.style,[b.dataset.colorKey!]:(b as HTMLInputElement).value},false))
  $('#save-style',panel).onclick=()=>ask('保存为样式','',value=>{
    if(value){
      const style={font:db.font,size:db.size,wide:db.wide,...n.style}
      ;(db.styles??=[]).push({id:uid(),name:value,style});save()
    }
    design(n,db,save,resize)
  },'例如：工作周报','保存')
  $$('[data-style-id]',panel).forEach((b,j)=>b.onclick=()=>apply({...db.styles![j].style}))
  $$('[data-drop-style]',panel).forEach((b,j)=>b.onclick=()=>confirmAction('删除样式？','已经应用到文档上的样式会保留。','删除',()=>{
    db.styles!.splice(j,1);save();design(n,db,save,resize)
  }))
  $('#template-save',panel).onclick=()=>saveTemplate(n,db,save)
}
function h(text:string){return {...p(text),type:'heading',attrs:{level:2}}}
const todo=(...items:string[]):JSONContent=>({type:'taskList',content:items.map(t=>({type:'taskItem',attrs:{checked:false},content:[p(t)]}))})
const tip=(text:string):JSONContent=>({type:'callout',attrs:{tone:'honey'},content:[p(text)]})
const builtins:Template[]=[
  {id:'meeting',name:'会议纪要',icon:'🗒️',style:{theme:'mist'},body:doc(p('时间　　｜　　参会人'),h('讨论议题'),p(),h('结论'),tip('记录今天确定的事项'),h('下一步'),todo('负责人 · 行动项 · 截止日期'))},
  {id:'week',name:'每周计划',icon:'🗓️',style:{theme:'purple',texture:'dotted'},body:doc(h('本周最重要的事'),todo('重点一','重点二','重点三'),h('本周安排'),p(),h('周末复盘'),p('什么值得继续？'))},
  {id:'book',name:'读书手记',icon:'📚',style:{theme:'cream',font:'serif',spacing:2.1},body:doc(p('书名　　｜　　作者'),h('摘录'),{type:'blockquote',content:[p('最想记住的一段话')]},h('我的思考'),p(),h('可以尝试'),todo('下一步'))},
  {id:'project',name:'项目简报',icon:'🎯',style:{theme:'green',wide:true},body:doc(h('目标'),tip('怎样才算完成？'),h('里程碑'),todo('明确范围','完成第一版','验收与复盘'),{type:'fold',attrs:{label:'参考资料'},content:[p('链接和附件')]})},
  {id:'daily',name:'晨间日记',icon:'🌤️',style:{theme:'rose',texture:'ruled'},body:doc(h('此刻的感受'),p(),h('今天的期待'),p(),h('留给自己的时间'),todo('去户外走走'))},
  {id:'travel',name:'旅行计划',icon:'🏕️',style:{theme:'cream'},cover:'kyoto',body:doc(h('目的地'),p(),h('行程安排'),{type:'fold',attrs:{label:'第一天'},content:[p('抵达与入住')]},h('出发之前'),todo('订票和住宿','整理行李'))}
]
export function saveTemplate(n:Note,db:Workspace,save:Save){
  ask('保存为文档模板',nameOf(n),name=>{
    if(!name)return
    const template={id:uid(),name,style:structuredClone(n.style),icon:n.icon,cover:n.cover,body:structuredClone(n.body)}
    ;(db.templates??=[]).unshift(template)
    save();toast('已存入模板库')
  },'模板名称','保存')
}
export function instantiate(t:Template){
  const copy=structuredClone(t)
  const body=identify(copy.body,true)
  visit(body,b=>{
    if(b.attrs)delete b.attrs.remindAt
    if(b.type==='taskItem'){
      b.attrs!.checked=false
      delete b.attrs!.plan
      if(b.attrs!.todo){delete b.attrs!.todo.apple;delete b.attrs!.todo.pin}
    }
  })
  return {...fresh(copy.name,'',body),icon:copy.icon,style:copy.style,cover:copy.cover}
}
export function newJournal(db:Workspace,key:string):Note{
  const t=[...builtins,...db.templates||[]].find(t=>t.id===db.dailyTemplate)
  const n=t?instantiate(t):fresh()
  n.title=new Date(key+'T12:00:00').toLocaleDateString('zh-CN',{dateStyle:'full'})
  n.date=key;n.icon||='🗓️'
  return n
}
export function insertTemplate(db:Pick<Workspace,'templates'>,insert:(body:JSONContent[])=>void){
  const all=[...db.templates||[],...builtins]
  const el=modal(`<h2>插入模板</h2><div class="results">${all.map(t=>`<button class="result">${emoji(t.icon)}<b class="cut">${esc(t.name)}</b>${i('Plus',15)}</button>`).join('')}</div>`,'template-insert')
  $$('.result',el).forEach((button,j)=>button.onclick=()=>{dismiss();insert(instantiate(all[j]).body.content||[])})
}
export function templates(db:Workspace,save:Save,create:(n:Note)=>void){
  function tile(t:Template,custom=false){
    const theme=themes.find(a=>a[0]===t.style?.theme)||themes[0]
    return `<div class="template"><button data-tpl="${esc(t.id)}"><div style="background:${theme[2]};color:${theme[3]}">${emoji(t.icon,24)}<b>${esc(t.name)}</b><small>${esc(t.body.content?.map(textOf).filter(Boolean).slice(0,3).join('  ·  '))}</small></div><span>${i('Plus',15)}使用模板</span></button>${custom?`<button class="tpltrash" data-delete-tpl="${esc(t.id)}" title="删除模板">${i('Trash2',15)}</button>`:''}</div>`
  }
  const el=modal(`<div class="vtop">${i('BookOpen')}<h2>模板库</h2>${btn('X','cancel','关闭')}</div>
    <label class="daily-template">${i('CalendarDays',17)}每日笔记默认模板<select id="dailyTemplate"><option value="">无</option>${[...db.templates||[],...builtins].map(t=>`<option value="${esc(t.id)}" ${t.id===db.dailyTemplate?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label>
    ${db.templates?.length?`<h3>我的模板</h3><div class="tplgrid">${db.templates.map(t=>tile(t,true)).join('')}</div>`:''}
    <h3>精选模板</h3><div class="tplgrid">${builtins.map(t=>tile(t)).join('')}</div>
    <p>通过文档右上角的「···」保存自己的模板。</p>`,'templates')
  const daily=$<HTMLSelectElement>('#dailyTemplate',el)
  daily.onchange=()=>{db.dailyTemplate=daily.value||undefined;save()}
  $$('[data-tpl]',el).forEach(b=>b.onclick=()=>{
    const t=[...builtins,...db.templates||[]].find(t=>t.id===b.dataset.tpl)!
    dismiss()
    create(instantiate(t))
  })
  $$('[data-delete-tpl]',el).forEach(b=>b.onclick=()=>confirmAction('删除这个模板？','用该模板创建的文档会保留。','删除模板',()=>{
    if(db.dailyTemplate===b.dataset.deleteTpl)delete db.dailyTemplate
    db.templates=db.templates?.filter(t=>t.id!==b.dataset.deleteTpl)
    save();templates(db,save,create)
  }))
}
