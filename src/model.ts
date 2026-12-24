import type { JSONContent as Block } from '@tiptap/core'
export type Design = {
  theme?:string, background?:string, accent?:string, ink?:string, texture?:string,
  font?:'sans'|'serif'|'round'|'mono', size?:number, wide?:boolean, spacing?:number
}
export type Template = {id:string,name:string,icon?:string,cover?:string,style?:Design,body:Block}

export interface Note {
  id:string
  title:string
  body:Block
  folder:string
  modified:number
  icon?:string
  cover?:string
  date?:string
  parent?:string
  meeting?:string
  eventInfo?:{external?:string,date:string,details:string,title:string}
  annotations?:Record<string,import('./clips').MarkPDF[]>
  style?:Design
  tags?:string[]
  inbox?:boolean
  taskInbox?:boolean
  star?:boolean
  deleted?:number
}
export type Folder = {id:string, name:string, color:string, closed?:boolean,parent?:string}
export type Workspace = {
  version:1, notes:Note[], folders:Folder[], last:string, name:string,
  theme:'light'|'dark'|'auto', font:'sans'|'serif', wide:boolean,
  sidebar:boolean, size:number
  reminderShelf?:import('./reminders').SavedReminder[]
  reminders?:import('./reminders').Reminder[]
  blockMoves?:Record<string,{target:string,block:string}>
  taskViews?:Record<string,Pick<import('./taskTree').Options,'group'|'sort'>>
  taskPins?:string[]
  dailyTemplate?:string
  todayOrder?:string[]
  pinnedTags?:string[]
  taskInboxOrder?:string[]
  collections?:import('./collections').Collection[]
  tabs?:string[],split?:string,filters?:{id:string,name:string,query:string}[]
  templates?:Template[], styles?:{id:string,name:string,style:Design}[]
}
export const uid = () => crypto.randomUUID()
export const dayKey = (date=new Date()) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
export const nameOf = (n?:Note) => n?.title.trim() || '无标题文档'
export function textOf(n:Block):string{
  if(n.text!==undefined)return n.text
  const a=n.attrs
  switch(n.type){
    case 'dateMention':return '@'+a?.date
    case 'inlineMath':case 'formula':return a?.latex||''
    case 'diagram':return a?.source||''
    case 'whiteboard':return Array.isArray(a?.scene?.nodes)?a.scene.nodes.map((v:{text:string})=>v?.text).join(' '):''
    case 'attachment':return a?.name||''
    case 'siteCard':return [a?.title,a?.url,a?.description].join(' ')
    case 'image':return a?.alt||''
    default:return n.content?.map(textOf).join(n.type==='paragraph'||n.type==='heading'?'':' ')||''
  }
}
export const count = (n:Block) => textOf(n).replace(/\s/g,'').length
export function visit(n:Block,each:(node:Block)=>void) { each(n); n.content?.forEach(it=>visit(it,each)) }
export function identify(body:Block,renew=false){
  const seen=new Set<string>()
  visit(body,b=>{
    if(!b.type||['doc','text','hardBreak','dateMention','noteLink','pdfRef','inlineMath'].includes(b.type))return
    b.attrs??={}
    if(renew||typeof b.attrs.bid!=='string'||!b.attrs.bid||seen.has(b.attrs.bid))b.attrs.bid=uid()
    seen.add(b.attrs.bid)
  })
  return body
}
export function packet(db:Workspace,ids?:Set<string>,includeMeta=true){
  const {notes:all,...meta}=db
  const notes=(ids?all.filter(n=>ids.has(n.id)):all).map(({body,...header})=>{
    identify(body)
    return {header,blocks:body.content||[],text:header.title+' '+textOf(body)+' '+(header.tags||[]).map(t=>'#'+t).join(' ')}
  })
  const present=new Set(notes.map(n=>n.header.id))
  const erased=ids?[...ids].filter(id=>!present.has(id)):[]
  return JSON.stringify({notes,erased,meta:includeMeta?meta:undefined})
}
export const p = (text=''):Block => ({type:'paragraph',content:text?[{type:'text',text}]:[]})
export const doc = (...content:Block[]):Block => ({type:'doc',content})
const h = (s:string) => ({...p(s),type:'heading',attrs:{level:2}})
const tasks = (...items:string[]):Block => ({type:'taskList',content:items.map(t=>({type:'taskItem',attrs:{checked:t.startsWith('+')},content:[p(t.replace(/^\+/,''))]}))})
const quote = (s:string) => ({type:'blockquote',content:[p(s)]})
const card = (target:string,tint:string) => ({type:'pageCard',attrs:{target,tint}})
export function fresh(title='', folder='', body=doc(p())):Note {
  return {id:uid(), title, folder, body, modified:Date.now()}
}
export function sample():Workspace {
  const notes:Note[]=[]
  function add(id:string, title:string,icon:string,folder:string,body:Block,props:Partial<Note>={}) {
    notes.push({...fresh(title,folder,body),id,icon,modified:Date.now() - (notes.length+1)*3_600_000,...props})
  }
  add('kyoto','京都秋日漫游','🍁','travel',doc(
    p('这次想走慢一点。沿着鸭川散步，在小巷里找一家喫茶店，等傍晚的光落在东山的屋檐上。'),
    h('三日行程'),
    card('east','peach'),card('bamboo','mint'),card('river','sky'),
    h('出发前的准备'),
    tasks('+订好京都站附近的住宿','+确认往返车票，保存电子票','预约岚山的小火车','给相机充电，带上备用存储卡'),
    h('想去的小店'),
    p('留一个下午给一乘寺的书店。如果下雨，就在窗边看书，顺便给朋友写张明信片。'),
    quote('不赶路，留点时间给偶遇。')
  ),{cover:'kyoto',modified:Date.now()-300000})
  add('coast','濑户内海的小岛','🌊','travel',doc(h('从高松出发'),p('早班船到直岛。租一辆单车，沿海岸慢慢骑到美术馆。'),h('要留意的事'),p('出发前再看一遍轮渡时刻表，留够时间还车。')),{cover:'ocean'})
  add('pack','旅行打包清单','🎒','travel',doc(h('随身携带'),p('护照、交通卡、钱包、钥匙、耳机、充电宝。'),h('衣物'),p('舒适的鞋、一件挡风外套、两件替换的衬衫。')))
  add('weekly','本周计划','🗓️','work',doc(quote('腾出两个不被打扰的上午。'),h('工作'),tasks('整理访谈笔记','完成首页的第二版草稿'),h('生活'),tasks('+给窗台的植物换盆','周末去看摄影展')),{star:true,cover:'haze'})
  add('books','阅读清单','📚','life',doc(h('正在读'),p('《阴翳礼赞》　谷崎润一郎'),quote('留意光线如何改变一件器物的质感。'),h('接下来'),p('《看不见的城市》　伊塔洛·卡尔维诺'),p('《雪国》　川端康成')),{star:true})
  add('idea','灵感收集箱','💡','ideas',doc(h('街角观察'),p('给每天路过的同一家店拍一张照片，记录它一整年的变化。')))
  add('east','东山与祇园','⛩️','travel',doc(p('清水寺 → 二年坂 → 八坂塔 → 祇园'),h('早上'),p('在街道醒来之前去清水寺，沿坡道一路往下走。'),h('傍晚'),p('从花见小路走到白川，等桥边的灯亮起来。')),{parent:'kyoto',cover:'kyoto'})
  add('bamboo','岚山的清晨','🎋','travel',doc(p('渡月桥 → 竹林小径 → 常寂光寺'),h('上午'),p('搭第一班车去看晨雾，带一杯热咖啡，走到河边再吃早餐。')),{parent:'kyoto',cover:'moss'})
  add('river','鸭川散步','🚲','travel',doc(p('出町柳 → 鸭川三角洲 → 三条大桥'),h('午后'),p('在河边坐一会儿，晒太阳，翻几页昨天买的书。')),{parent:'kyoto',cover:'ocean'})
  add('guide','折页使用指南','📖','',doc(
    h('写下第一段文字'),p('按 ⌘ N 新建文档。输入 / 选择内容块，或在空行输入 # 加空格创建标题。选中文字就能加粗、高亮或插入链接。'),
    h('整理你的空间'),p('拖动段落左边的六个点调整顺序。用 / 插入子页面，或在正文中输入 [[ 选择要链接的文档。被引用的文档底部会列出来源。点击顶部的星标，把常用文档放到侧边栏。'),
    h('查找和保存'),p('⌘ K 搜索全部笔记，⌘ F 在当前文档查找。笔记自动保存在这台 Mac 上，在设置里可以导出含图片的完整备份。')))
  return {version:1,notes,folders:[
    {id:'travel',name:'旅行手记',color:'blue'},
    {id:'work',name:'工作',color:'violet',closed:true},
    {id:'life',name:'生活',color:'green',closed:true},
    {id:'ideas',name:'灵感',color:'orange',closed:true}
  ],last:'kyoto',name:'我的空间',theme:'auto',font:'sans',size:16,wide:false,sidebar:true}
}
export function parseSpace(raw:string):Workspace {
  const w:Workspace=JSON.parse(raw)
  const idOK=(id:string)=>typeof id==='string' && /^[a-zA-Z0-9_-]+$/.test(id)
  function validCollection(c:import('./collections').Collection){
    const validView=(v:Pick<typeof c,'view'|'hidden'|'query'|'order'|'filters'|'sorts'|'widths'>)=>['table','board','gallery'].includes(v.view)
      &&(!v.order||Array.isArray(v.order)&&v.order.every(idOK))
      &&[v.filters,v.sorts].every(rules=>!rules||Array.isArray(rules)&&rules.every(r=>r&&idOK(r.key)&&typeof r.op==='string'&&typeof r.value==='string'))
      &&(!v.widths||typeof v.widths==='object'&&Object.values(v.widths).every(Number.isFinite))
      &&(!v.hidden||Array.isArray(v.hidden)&&v.hidden.every(idOK))&&(!v.query||typeof v.query==='string')
    return idOK(c.id)&&typeof c.name==='string'&&validView(c)
      &&Array.isArray(c.entries)&&c.entries.every(e=>idOK(e.doc)&&e.fields&&typeof e.fields==='object')
      &&Array.isArray(c.columns)&&c.columns.every(f=>idOK(f.id)&&typeof f.name==='string'
        &&['text','date','number','url','check','select','multi','relation','block'].includes(f.type)
        &&(f.format===undefined||['number','CNY','USD','EUR','percent'].includes(f.format))
        &&(f.calculation===undefined||['none','count','sum','average'].includes(f.calculation))
        &&Array.isArray(f.choices)&&f.choices.every(s=>typeof s==='string')&&(f.type!=='relation'||idOK(f.target!)))
      &&(!c.views||Array.isArray(c.views)&&c.views.every(v=>idOK(v.id)&&typeof v.name==='string'&&validView(v)))
  }
  if (w.version!==1 || !Array.isArray(w.notes) || !Array.isArray(w.folders) || typeof w.name!=='string'
    || !w.notes.every(n=>idOK(n.id)&&typeof n.title==='string'&&n.body?.type==='doc'&&Array.isArray(n.body.content)&&Number.isFinite(n.modified))
    || !w.folders.every(f=>idOK(f.id)&&typeof f.name==='string'&&(!f.parent||idOK(f.parent)))
    || !w.notes.every(n=>!n.tags||(Array.isArray(n.tags)&&n.tags.every(t=>typeof t==='string')))
    || (w.dailyTemplate!==undefined&&!idOK(w.dailyTemplate))
    || (w.reminderShelf!==undefined&&(!Array.isArray(w.reminderShelf)||!w.reminderShelf.every(r=>idOK(r.id)&&typeof r.title==='string'&&typeof r.doc==='string'&&typeof r.block==='string'&&typeof r.done==='boolean')))
    || (w.reminders!==undefined&&(!Array.isArray(w.reminders)||!w.reminders.every(r=>idOK(r.id)&&typeof r.title==='string'&&typeof r.at==='string')))
    || (w.blockMoves!==undefined&&(!w.blockMoves||typeof w.blockMoves!=='object'||Array.isArray(w.blockMoves)||!Object.values(w.blockMoves).every(v=>v&&idOK(v.target)&&typeof v.block==='string'&&v.block)))
    || (w.taskViews!==undefined&&(!w.taskViews||typeof w.taskViews!=='object'||!Object.values(w.taskViews).every(v=>v&&['doc','date','deadline','tag','none'].includes(v.group)&&['manual','day','due','title','updated','finished'].includes(v.sort))))
    || (w.taskPins!==undefined&&(!Array.isArray(w.taskPins)||!w.taskPins.every(idOK)))
    || [w.todayOrder,w.pinnedTags].some(v=>v!==undefined&&(!Array.isArray(v)||!v.every(k=>typeof k==='string')))
    || (w.taskInboxOrder!==undefined&&(!Array.isArray(w.taskInboxOrder)||!w.taskInboxOrder.every(k=>typeof k==='string')))
    || (w.tabs!==undefined&&(!Array.isArray(w.tabs)||!w.tabs.every(idOK)))
    || (w.split!==undefined&&!idOK(w.split))
    || (w.collections!==undefined&&(!Array.isArray(w.collections)||!w.collections.every(validCollection)))
    || new Set(w.folders.map(f=>f.id)).size!==w.folders.length
    || (w.filters!==undefined&&(!Array.isArray(w.filters)||!w.filters.every(v=>idOK(v.id)&&typeof v.query==='string'&&typeof v.name==='string')))
    || (w.styles!==undefined&&(!Array.isArray(w.styles)||!w.styles.every(s=>idOK(s.id)&&typeof s.name==='string'&&s.style&&typeof s.style==='object')))
    || (w.templates!==undefined&&(!Array.isArray(w.templates)||!w.templates.every(t=>idOK(t.id)&&typeof t.name==='string'&&t.body?.type==='doc'&&Array.isArray(t.body.content))))
    || new Set(w.notes.map(n=>n.id)).size!==w.notes.length) throw Error('无法读取这个资料库，未覆盖现有内容。')
  return w
}
