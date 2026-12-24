import { $, $$, i, esc, btn, emoji, menu, pop, ask, dismiss, closeDialogs, closePop, confirmAction, native, toast, fail, modal, type Anchor,type Item, type Icon } from './ui'
import {parseSpace,sample,fresh,nameOf,textOf,visit,dayKey,count,doc,p,packet,identify,type Workspace,type Note,type Folder} from './model'
import {createEditor,pickImage} from './editor'
import {recordChild,resolveBlock,revision} from './transfers'
import {taskIndex,restoreParents} from './taskTree'
import {versions} from './versions'
import {design,applyDesign,templates,saveTemplate,newJournal,insertTemplate} from './design'
import {branches,folderChain,folderPath,tagEditor,tags,matchesTag,getBlock} from './knowledge'
import {assets} from './media'
import {compose} from './remote'
import {dayTasks} from './planner'
import {loadDueTime,dueTime,requestDueAlerts} from './dueReminder'
import {scheduleAlerts,reminderCenter,refreshPermission,alertAction} from './reminders'
import {leaveTaskView,taskView} from './tasksPanel'
import {initializeCalendar,calendarChanged,leaveCalendar} from './calendarRefresh'
import {showCalendar,selectDate} from './calendar'
import {compareFolder,watchFolder} from './conflicts'
import {bulkImport,chooseFolder,backups,backupLabel,type FolderStatus} from './library'
import {graph} from './insights'
import {clip,markPdf,openPdf} from './clips'
import {pdfOptions,printDoc,exportHTML} from './print'
import {quickOpen} from './quickOpen'
import {replacePanel,controls} from './replace'
import {archive} from './archive'
import {receiveActions,systemLink,shortcutHelp} from './links'
import {collections} from './collections'

import {parseQuery,evaluate,findNotes} from './searchRules'
import {tagActions,combineTags} from './tagManager'
import {moveBlocks} from './transfers'
let db:Workspace
let page='', editor:ReturnType<typeof createEditor>|undefined
const history:string[]=[],future:string[]=[]
const side=$('#side'),bar=$('#bar'),scroll=$('#scroll'),outline=$('#outline'),findBox=$('#find')
const get=(id:string)=>db?.notes.find(n=>n.id===id&&!n.deleted)
const live=()=>db.notes.filter(n=>!n.deleted)
const current=()=>get(page)
const folder=(id:string)=>db.folders.find(f=>f.id===id)
const recent=(a:Note,b:Note)=>b.modified-a.modified
const dateString=(stamp:number)=>new Date(stamp).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'})
function elapsed(time:number){
  const d=Date.now()-time
  if(d<60_000)return '刚刚'
  if(d<3600_000)return Math.floor(d/60000)+' 分钟前'
  if(d<86400_000)return Math.floor(d/3600000)+' 小时前'
  return dateString(time)
}
const tasks=(notes=live())=>taskIndex(notes)
let dirty=0,saved=0,wait=0,writing:Promise<boolean>|undefined,problem=''
let portable:FolderStatus|undefined
function folderStatus(state:FolderStatus){
  portable=state;status()
  const b=$('[data-cmd=settings]',side)
  if(b){b.classList.toggle('red',!!state.problem);b.title=state.problem||'设置  ⌘,';b.setAttribute('aria-label',b.title)}
  if($('.settings #notesLocation'))renderLocation(state)
}
let pending=new Set<string>(), metaDirty=false
function status(){
  const s=$('#status')
  if(!s)return
  s.className=problem?'error':''
  s.innerHTML=problem?i('AlertCircle',15)+'保存失败':dirty!==saved?i('Clock3',14)+'保存中':i('CircleCheck',15)+'已保存'
  if(portable?.problem&&!problem){s.className='error';s.innerHTML=i('AlertCircle',15)+'仅本机'}
  s.title=problem||portable?.problem||portable?.folder||'自动保存在这台 Mac 上'
  s.onclick=s.classList.contains('error')?settings:null
}
async function flushNotes():Promise<boolean>{
  clearTimeout(wait)
  if(writing)await writing
  if(dirty===saved)return true
  if(writing)return writing
  const rev=dirty
  const batch=pending,withMeta=metaDirty
  const change=packet(db,batch,withMeta)
  pending=new Set();metaDirty=false
  writing=native('save',change).then(state=>{
    folderStatus(state)
    scheduleAlerts(db)
    announce(batch)
    saved=rev;problem='';return true
  }).catch(e=>{
    batch.forEach(id=>pending.add(id));metaDirty ||= withMeta
    problem=String(e);fail(e);return false
  }).finally(()=>{writing=undefined;status()})
  const ok=await writing
  return (ok&&saved!==dirty)?flushNotes():ok
}
function persist(n?:Note,touch=true){
  if(n){
    restoreParents(n.body)
    pending.add(n.id)
    if(touch)n.modified=Date.now()
  }else metaDirty=true
  dirty++;status()
  clearTimeout(wait)
  wait=window.setTimeout(flushNotes,240)
}
function prefs(){
  const root=document.documentElement
  root.dataset.theme=db.theme==='auto'?(night.matches?'dark':'light'):db.theme;root.dataset.font=db.font
  root.style.setProperty('--base',db.size+'px')
  root.classList.toggle('wide',db.wide)
  root.classList.toggle('collapsed',!db.sidebar)
  root.classList.toggle('paired',!!db.split)
  applyDesign(current())
  requestAnimationFrame(()=>{$('#title')&&resizeTitle();dragZones()})
}
function dragZones(){
  const rects=$$('.drag').map(el=>{const r=el.getBoundingClientRect();return [r.left,r.width]})
  native('bars','',{rects})
}
function sideNote(n:Note){
  return `<button draggable="true" data-id="${n.id}" data-cmd="go" class="row docrow ${n.id===page?'selected':''}">${emoji(n.icon)}<span class="cut">${esc(nameOf(n))}</span><span data-cmd="noteMenu" class="extra">${i('Ellipsis',16)}</span></button>`
}
function sidebar(){
  const top=side.querySelector('.navscroll')?.scrollTop||0
  const notes=live()
  const nav=(id:string,icon:Icon,label:string,count=0)=>{
    const selected=page===id||(id==='days'&&!!current()?.date)
    return `<button class="row ${selected?'selected':''}" data-cmd="nav" data-id="${id}" ${selected?'aria-current="page"':''}>${i(icon,18)}${label}<small>${count||''}</small></button>`
  }
  side.innerHTML=`<div class="windowbar"><div class="drag"></div>${btn('PanelLeft','sidebar','收起侧边栏  ⌘\\',18)}</div>
    <div class="work"><div class="spacename"><img width="26" height="26" src="brand.svg" alt=""><b class="cut">${esc(db.name)}</b></div>${btn('SquarePen','new','新建文档  ⌘N',19)}</div>
    <div class="capturebar"><button class="search" data-cmd="search">${i('Search',16)}搜索<kbd>⌘ K</kbd></button>${btn('Zap','quick','快速记录',16)}</div>
    <div class="navscroll">
      <nav class="mainnav" aria-label="空间导航">
        ${nav('all','Files','所有文档')}
        ${nav('days','CalendarDays','日历')}
        ${nav('tasks','CircleCheckBig','任务',tasks(notes).filter(t=>!t.block.attrs?.checked).length)}
        ${nav('inbox','Inbox','收件箱',notes.filter(n=>n.inbox).length)}
        ${nav('favorites','Star','收藏',notes.filter(n=>n.star).length)}
        ${nav('sets','Table2','合集')}
        <button class="row" data-cmd="tools" aria-haspopup="menu">${i('Ellipsis',18)}更多工具${i('ChevronRight',14)}</button>
      </nav>
      ${db.pinnedTags?.length?'<div class="caption">常用标签</div>'+db.pinnedTags.map(t=>`<button class="row" data-cmd="tagfilter" data-tag="${esc(t)}">${i('Hash',15)}<span class="cut">${esc(t)}</span></button>`).join(''):''}
      <div class="caption">文件夹${btn('Plus','folder','新建文件夹  ⇧⌘N',16)}</div>
      ${branches(db,sideNote)}
      ${notes.filter(n=>!n.folder&&!n.inbox&&!n.taskInbox&&!n.date&&!get(n.parent||'')).map(sideNote).join('')}
    </div><div class="bottom">${nav('trash','Trash2','最近删除')}${btn('Settings','settings',portable?.problem||'设置  ⌘,',18,portable?.problem?'red':'')}</div>`
  $('.navscroll',side).scrollTop=top
  dragZones()
}
const views:Record<string,string>={all:'所有文档',days:'日历',tasks:'任务',trash:'最近删除',inbox:'收件箱',favorites:'收藏',filtered:'筛选结果',sets:'合集'}
function toolbar(){
  const n=current()
  const parent=n?.parent&&get(n.parent)
  const f=folder(n?.folder||'')
  const ancestor=n?.date?'日历':parent?nameOf(parent):f?.name||'所有文档'
  const path=n?`<button class="crumb" data-cmd="ancestor">${i(n.date?'CalendarDays':parent?'FileText':f?'Folder':'Files',15)}<span class="cut">${esc(ancestor)}</span></button>${i('ChevronRight',13)}<b id="docname" class="cut">${esc(nameOf(n))}</b>`:''
  bar.innerHTML=`${db.sidebar?'':btn('PanelLeft','sidebar','展开侧边栏  ⌘\\')}<button class="ib" data-cmd="back" title="返回  ⌘[" aria-label="返回" ${history.length?'':'disabled'}>${i('ChevronLeft',18)}</button><button class="ib" data-cmd="forward" title="前进  ⌘]" aria-label="前进" ${future.length?'':'disabled'}>${i('ChevronRight',18)}</button>
    <div class="path">${path}</div><div class="drag"></div><span id="status" role="status"></span>
    ${db.split?btn('PanelLeftClose','split','关闭分屏',18,'active'):''}
    ${n?`${btn('Settings2','viewMenu','文档视图',19,!outline.hidden?'active':'')}${btn('Share','share','导出文档',18)}${btn('Ellipsis','more','更多操作',20)}`:''}`
  if(mode)bar.insertAdjacentHTML('beforeend',`<button id="leaveMode" data-cmd="normal">退出${mode==='reading'?'阅读':mode==='focus'?'聚焦':'打字机'}　Esc</button>`)
  paintTabs();status();dragZones()
}
function viewMenu(anchor:HTMLElement){
  menu(anchor,[
    ['Palette','页面设计',()=>command('design')],
    ['ListTree',outline.hidden?'显示文档大纲':'隐藏文档大纲',()=>command('outline'),'⇧ ⌘ L'],
    null,['Maximize2','聚焦写作',()=>setMode('focus'),'⇧ ⌘ F'],
    ['PenLine','打字机模式',()=>setMode('typewriter')],
    ['BookOpen','阅读模式',()=>setMode('reading'),'⇧ ⌘ R'],
    ...(!db.split?[null,['Columns2','选择文档分屏',()=>command('split')]] as Item[]:[])
  ],true)
}
function resizeTitle(){
  const t=$<HTMLTextAreaElement>('#title')
  if(!t)return
  t.style.height='0';t.style.height=t.scrollHeight+'px'
}
function outlineUpdate(){
  if(outline.hidden)return
  const hs=$$('.tiptap h1,.tiptap h2,.tiptap h3')
  outline.innerHTML=`<div class="caption">文档大纲${btn('X','outline','关闭',15)}</div>${hs.map((el,j)=>`<button style="padding-left:${(Number(el.tagName[1])-1)*12+8}px" class="row cut" data-j="${j}">${esc(el.textContent||'未命名标题')}</button>`).join('')||'<p>添加标题后，会在此显示目录。</p>'}`
  $$('[data-j]',outline).forEach((b,j)=>b.onclick=()=>hs[j].scrollIntoView({behavior:'smooth',block:'start'}))
}
function paintCover(n:Note){
  const cover=$('#cover')
  cover.className=n.cover?'cover '+n.cover:''
  cover.style.backgroundImage=n.cover?.startsWith('folio-image://local/')?`url("${n.cover}")`:''
  cover.innerHTML=n.cover?`<button data-cmd="cover">${i('Image',14)}更换封面</button>`:''
  $('#docicon').innerHTML=n.icon?emoji(n.icon,38):''
  $('#custom').innerHTML=(n.icon?'':'<button data-cmd="icon">'+i('Smile',14)+'添加图标</button>')+(n.cover?'':'<button data-cmd="cover">'+i('Image',14)+'添加封面</button>')
}
function documentPage(n:Note){
  scroll.innerHTML=`<article><div id="cover"></div><div class="paper">
    <div id="custom"></div><div class="titleline"><button id="docicon" data-cmd="icon" aria-label="更换图标"></button><textarea spellcheck="false" id="title" rows="1" aria-label="标题" placeholder="无标题文档" maxlength="300"></textarea></div>
    <div class="meta">${i('Clock3',14)}<span id="modified">${elapsed(n.modified)}编辑</span><em></em><span id="count">${count(n.body)} 字</span><div id="tagstrip"></div></div>
    ${n.eventInfo?`<div class="event-meta">${i('CalendarDays',15)}${esc(n.eventInfo.details)}</div>`:''}
    <div id="body"></div></div></article>`
  paintCover(n)
  paintTags(n)
  const t=$<HTMLTextAreaElement>('#title')
  t.value=n.title;resizeTitle()
  function updated(){
    $('#count').innerText=count(n.body)+' 字'
    $('#modified').innerText='刚刚编辑'
    paintTags(n)
    const ct=$('[data-id="tasks"] small',side)
    if(ct){
      const next=tasks([n]).filter(t=>!t.block.attrs?.checked).length
      ct.innerText=String(Number(ct.innerText)+next-openTasks||'')
      openTasks=next
    }
    if(!conversion&&$('#undoChange'))$('#toast').hidden=true
    persist(n)
    outlineUpdate()
  }
  let openTasks=tasks([n]).filter(t=>!t.block.attrs?.checked).length
  t.oninput=()=>{
    n.title=t.value.replace(/[\r\n]+/g,' ')
    $('#docname').textContent=nameOf(n)
    paintTabs()
    $$('.docrow[data-id="'+n.id+'"] .cut',side).forEach(el=>el.innerText=nameOf(n))
    resizeTitle();updated();dragZones()
  }
  t.onkeydown=e=>{
    if(!e.isComposing&&(e.key==='Enter'||e.key==='ArrowDown')){
      e.preventDefault();editor?.ed.commands.focus('start')
    }
  }
  let conversion:ReturnType<typeof revision>|undefined
  editor=createEditor(n,{
    desk,
    moveBlocks:ids=>moveBlocks(desk,n,ids,fn=>search(fn,'将所选内容移到…')),
    converted:()=>{conversion?.commit('已将所选内容移入子页面');conversion=undefined},
    get,resolve:(id,bid)=>resolveBlock(db,id,bid),open:jump,notes:live,template:fn=>insertTemplate(db,fn),choose:fn=>search(fn),child:(title,body)=>{
      const child={...fresh(title,n.folder,identify(body||doc(p()))),parent:n.id}
      if(body){
        conversion=revision(desk)
        conversion.track(n);conversion.track(child,true)
        recordChild(desk,n,child)
      }
      db.notes.unshift(child);persist(child);sidebar();return child
    },
    change:value=>{n.body=value;updated();if(n.date)dayTasks(desk,n.date,true)}
  })
  backlinks(n)
  if(n.date)dayTasks(desk,n.date)
  modeApply()
  outlineUpdate()
}
let filterFolder=''
let mode=''
function modeApply(){
  document.documentElement.dataset.mode=mode
  if(!editor)return
  const locked=mode==='reading'
  if(editor.ed.isEditable===locked)editor.ed.setEditable(!locked,false)
  $<HTMLTextAreaElement>('#title').readOnly=locked
  const ed=editor.ed
  const center=()=>{
    if(mode!=='typewriter'||ed.isDestroyed||!ed.isFocused)return
    const rect=ed.view.coordsAtPos(ed.state.selection.head),area=scroll.getBoundingClientRect()
    scroll.scrollTop+=rect.top-area.top-area.height*.43
  }
  if(mode==='typewriter'){ed.on('selectionUpdate',center);ed.commands.focus();requestAnimationFrame(center)}
}
function setMode(value:string){
  mode=mode===value?'':value
  outline.hidden=true;modeApply();toolbar();resizeTitle()
}
function render(){
  leaveCalendar()
  leaveTaskView()
  editor?.dispose();editor=undefined
  closePop();closeDialogs()
  scroll.scrollTop=0;findBox.hidden=true
  const n=current()
  if(!n)outline.hidden=true
  applyDesign(n)
  sidebar();toolbar()
  if(n)documentPage(n)
  else if(page==='sets')collections(desk)
  else if(page==='tasks')taskPage()
  else if(page==='days')showCalendar(desk)
  else library()
}
function go(id:string,record=true,openNew=false){
  if(id!==page&&$('#undoChange'))$('#toast').hidden=true
  if(!get(id)&&mode){mode='';document.documentElement.dataset.mode=''}
  const valid=(db.tabs||[]).filter(k=>!!get(k))
  if(get(id)&&!valid.includes(id)){
    const at=valid.indexOf(page)
    if(at>=0&&!openNew)valid[at]=id
    else valid.push(id)
  }
  if(JSON.stringify(db.tabs)!==JSON.stringify(valid)){db.tabs=valid;persist()}
  if(record&&page&&page!==id){history.push(page);future.length=0}
  page=get(id)||views[id]||id==='folder'?id:'all'
  if(page!==db.last){db.last=['folder','filtered'].includes(page)?'all':page;persist()}
  render()
}
function create(folderId=filterFolder&&page==='folder'?filterFolder:current()?.folder||'',note=fresh('',folderId)){
  identify(note.body,true)
  db.notes.unshift(note)
  folderChain(db,folderId).forEach(f=>f.closed=false)
  persist()
  persist(note);go(note.id)
  $<HTMLTextAreaElement>('#title').focus()
  return note
}
function toggleStar(n:Note){
  n.star=!n.star;persist(n,false);sidebar();toolbar()
  if(!current())render()
}
function remove(n:Note){
  n.deleted=Date.now();persist(n,false)
  if(page===n.id)go(live().sort(recent)[0]?.id||'all')
  else render()
  toast('已移到最近删除，可在侧边栏恢复')
}
function move(n:Note,id:string){
  n.folder=id;n.parent=undefined;n.inbox=false;delete n.taskInbox
  folderChain(db,id).forEach(f=>f.closed=false)
  const f=folder(id)
  if(f)f.closed=false
  persist(n,false);persist();render()
}
function noteMenu(n:Note,anchor:Anchor,right=false){
  const active=n===current()
  const items:Item[]=[
    ['Link','复制文档链接',async()=>{await native('copyRef',systemLink(n.id));toast('已复制文档链接')}],
    ['Star',n.star?'取消收藏':'收藏',()=>toggleStar(n)],
    ...(!active?[
      ['SquarePen','重命名',()=>ask('重命名文档',n.title,s=>{n.title=s;persist(n);render()})],
      ['Tags','编辑标签',()=>editTags(n)]
    ] as Item[]:[]),
    ['FolderInput','移到文件夹',()=>menu(anchor,[...db.folders.map(f=>['Folder',folderPath(db,f.id),()=>move(n,f.id),n.folder===f.id?'✓':''] as Item),null,['Files','移到我的空间',()=>move(n,'')]],right)],
    ['Inbox',n.inbox?'移出收件箱':'移至收件箱',()=>{delete n.taskInbox;n.inbox=!n.inbox;if(n.inbox){n.parent=undefined;n.folder=''}persist(n,false);render()}],
    ['Copy','创建副本',()=>create(n.folder,{...structuredClone(n),id:crypto.randomUUID(),title:nameOf(n)+' 副本',star:false,date:undefined,meeting:undefined,eventInfo:undefined,parent:undefined})],
    null
  ]
  if(active)items.push(['BookOpen','存为文档模板',()=>saveTemplate(n,db,persist)],
    ['Clock3','历史版本',()=>command('versions')],['Search','在文档中查找',find,'⌘ F'])
  else items.push(['Files','在新标签页中打开',()=>go(n.id,true,true)],
    ['Columns2','在右侧分屏打开',()=>pane(n.id,'split')])
  items.push(['ExternalLink','在独立窗口打开',()=>pane(n.id,'window')],null,
    ['Trash2','移到最近删除',()=>remove(n),'','red'])
  menu(anchor,items,right)
}

function folderMenu(f:Folder,anchor:Anchor){
  menu(anchor,[

    ['FolderPlus','新建子文件夹',()=>makeFolder(f.id)],
    ['FolderInput','移动文件夹',()=>menu(anchor,[
      ['Files','移到顶层',()=>relocate(f,'')],null,
      ...db.folders.filter(d=>!folderChain(db,d.id).includes(f)).map(d=>['Folder',folderPath(db,d.id),()=>relocate(f,d.id)] as Item)
    ])],
    ['FileDown','导出整个文件夹…',()=>archive(desk,f)],
    ['FolderOpen','查看文件夹',()=>{filterFolder=f.id;go('folder')}],
    ['PenLine','重命名',()=>ask('重命名文件夹',f.name,s=>{if(s){f.name=s;persist();render()}})],
    ['Trash2','删除文件夹',()=>confirmAction('删除“'+f.name+'”？','其中的文档会移到我的空间，内容将保留。','删除文件夹',()=>{
      db.notes.filter(n=>n.folder===f.id).forEach(n=>{n.folder='';pending.add(n.id)})
      db.folders.filter(it=>it.parent===f.id).forEach(it=>it.parent=f.parent)
      db.folders=db.folders.filter(it=>it!==f);persist();go('all')
    }),'','red']
  ])
}
function icons(n:Note){
  const el=modal(`<h2>文档图标</h2><div class="emojis">${'🍁 📚 🍃 ✍️ 🗓️ 📷 💡 🎨 🏔️ 🗺️ ⛩️ 🚲 🎋 🌊 ✈️ 📌 ⭐️ 🎒 🏠 🧩 💻 🌿 ✨ 🧳 🪴 🐈 🌙 ☕️ 🍵 🍊 🏝️ 🎧 🪐 💬 📝 📖 🎬 🌸 🥐 ❤️'.split(' ').map(s=>`<button>${s}</button>`).join('')}</div><footer><button data-cmd="cancel">取消</button><button id="clear">移除图标</button></footer>`,'small')
  $$('.emojis button,#clear',el).forEach(b=>b.onclick=()=>{
    n.icon=b.id?'':b.innerText;dismiss();persist(n);paintCover(n);resizeTitle();sidebar()
  })
}

function command(key:string,el?:HTMLElement):unknown{
  if(!db)return
  const n=current(),id=el?.closest<HTMLElement>('[data-id]')?.dataset.id||''
  const target=db.notes.find(it=>it.id===id)
  const f=folder(el?.closest<HTMLElement>('[data-folder]')?.dataset.folder||'')
  if($('#exportProgress'))return
  if(key==='cancel')return dismiss()
  if(key==='undo'&&$('#toast:not([hidden]) #undoChange'))return $('#undoChange').click()
  if(!$('#layer').hidden&&el&&!$('#layer').contains(el))return
  switch(key){
    case 'tools':return menu(el!,[
      ['BookOpen','模板库',()=>command('templates')],['Tags','标签与筛选',()=>command('organize')],
      ['Paperclip','附件与收藏',()=>command('assets')],['Network','关系图谱',()=>command('graph')],
      ['Bell','提醒中心',()=>command('reminders')],null,['Globe','网页剪藏',()=>command('clip')],['Zap','快捷指令',shortcutHelp]
    ])
    case 'reminders':return reminderCenter(desk)
    case 'bulk':return bulkImport(desk)
    case 'graph':return graph(desk)

    case 'clip':return clip(desk)
    case 'sets':return go('sets')
    case 'quickTask':return native('quickTask')
    case 'quick':return native('quick')
    case 'inbox':return go('inbox')
    case 'split':return db.split?native('closePane'):search(other=>pane(other.id,'split'),'选择在右侧打开的文档')
    case 'detach':return n?pane(n.id,'window'):search(other=>pane(other.id,'window'),'选择在独立窗口打开的文档')
    case 'newTab':{
      const next=fresh('',n?.folder||'',identify(doc(p())))
      db.notes.unshift(next);persist(next);go(next.id,true,true);$('#title').focus();return
    }
    case 'closeTab':return closeTab(id||page)
    case 'organize':return organize()
    case 'assets':return assets(live(),jump)
    case 'tagfilter':return filterTag(el!.dataset.tag!)
    case 'editTags':return n&&editTags(n)
    case 'fileInbox':if(target)move(target,'');return
    case 'locate':return jump(id,el?.dataset.bid)
    case 'settings':return settings()
    case 'calendar':return go('days')
    case 'backups':return backups(desk)
    case 'renameSpace':return ask('空间名称',db.name,s=>{if(s){db.name=s;persist();sidebar()}settings()})
    case 'search':return search()
    case 'find':return find()
    case 'closeFind':findBox.hidden=true;editor?.find('',0);return
    case 'save':return flushNotes().then(ok=>{if(ok)toast('已保存到这台 Mac')})

    case 'import':return importFile()
    case 'export':return exportNote()
    case 'exportDays':return archive(desk)
    case 'exportFolder':return f&&archive(desk,f)

    case 'sidebar':db.sidebar=!db.sidebar;prefs();persist();toolbar();return
    case 'new':return create()
    case 'templates':return templates(db,persist,note=>{
      const id=page==='folder'?filterFolder:n?.folder||''
      create(id,{...note,folder:id})
    })
    case 'newIn':return f&&create(f.id)
    case 'folder':return makeFolder()
    case 'folderMenu':return f&&folderMenu(f,el!)
    case 'toggle':if(f){f.closed=!f.closed;persist();sidebar()}return
    case 'noteMenu':return target&&noteMenu(target,el!,!side.contains(el!))
    case 'nav':if(id==='days'&&n?.date)selectDate(n.date);return go(id)
    case 'go':return go(id)
    case 'taskInbox':case 'pending':case 'completed':case 'todayTasks':case 'laterTasks':case 'lateTasks':
      if(page!=='tasks')go('tasks')
      return taskView(desk,key)
    case 'today':return daily()
    case 'restoreNote':
      if(target){delete target.deleted;persist(target,false);go(target.id);toast('文档已恢复')}return
    case 'erase':return confirmAction('永久删除文档？','无法从最近删除中恢复“'+nameOf(target)+'”。','永久删除',()=>{
      if(target)pending.add(target.id)
      db.notes=db.notes.filter(n=>n!==target);persist();render()
    })
    case 'back':if(history.length){future.push(page);go(history.pop()!,false)}return
    case 'forward':if(future.length){history.push(page);go(future.pop()!,false)}return
  }
  if(!n){
    if(['html','pdf','png','focus','reading','typewriter'].includes(key))toast('请先打开一篇文档')
    return
  }
  switch(key){
    case 'normal':return setMode('')
    case 'focus':case 'reading':case 'typewriter':return setMode(key)
    case 'viewMenu':return viewMenu(el!)
    case 'html':return exportHTML(n).catch(fail)
    case 'pdf':return pdfOptions(n)
    case 'png':return printDoc(n,key)
    case 'ancestor':
      if(n.date){selectDate(n.date);return go('days')}
      if(n.parent&&get(n.parent))return go(n.parent)
      filterFolder=n.folder
      return go(filterFolder?'folder':'all')
    case 'star':return toggleStar(n)
    case 'versions':return editor&&versions(n,editor.ed,flushNotes,(v,copy)=>{
      const {title,body,style,icon,cover}=v
      if(copy)return void create(n.folder,{...fresh(title+' 副本',n.folder,body),style,icon,cover})
      Object.assign(n,{title,body,style,icon,cover});persist(n);render()
    })
    case 'outline':outline.hidden=!outline.hidden;outlineUpdate();toolbar();resizeTitle();return
    case 'icon':return icons(n)
    case 'design':return design(n,db,persist,resizeTitle)
    case 'cover':return covers(n)
    case 'more':return noteMenu(n,el!,true)
    case 'share':return menu(el!,[['Image','导出 PNG 长图',()=>printDoc(n,'png')],['FileText','导出分页 PDF',()=>pdfOptions(n),'⌘ P'],['Globe','导出离线网页',()=>exportHTML(n).catch(fail)],['FileDown','导出 Markdown',exportNote,'⇧ ⌘ S']],true)
    case 'collectionView':case 'attach':case 'web':case 'blocklink':
    case 'inlineMath':case 'formula':case 'whiteboard':case 'codeblock':case 'table':case 'insertTemplate':
    case 'diagram':case 'undo':case 'bold':case 'italic':case 'underline':case 'link':case 'redo':return editor?.format(key)
  }
}
document.addEventListener('click',e=>{
  const date=(e.target as Element).closest<HTMLElement>('.mention[data-date]')?.dataset.date
  if(date&&/^\d{4}-\d\d-\d\d$/.test(date)&&dayKey(new Date(date+'T12:00:00'))===date){
    e.stopPropagation();e.preventDefault();selectDate(date);go(live().find(n=>n.date===date)?.id||'days')
  }
},true)
document.addEventListener('click',e=>{
  const b=(e.target as Element).closest<HTMLElement>('[data-cmd]')
  const id=b?.closest<HTMLElement>('[data-id]')?.dataset.id
  if(b?.dataset.cmd==='go'&&id&&get(id)){
    if(e.altKey)return void pane(id,'split')
    if(e.metaKey)return go(id,true,true)
  }
  if(b)command(b.dataset.cmd!,b)
})
document.addEventListener('contextmenu',e=>{
  const t=e.target as Element
  const target=get(t.closest<HTMLElement>('.docrow,.file,.tab')?.dataset.id||'')
  const f=folder(t.closest<HTMLElement>('[data-folder]')?.dataset.folder||'')
  if(!target&&!f)return
  e.preventDefault()
  const anchor={left:e.clientX,top:e.clientY,bottom:e.clientY}
  if(target)noteMenu(target,anchor)
  else if(f)folderMenu(f,anchor)
})
side.ondragstart=e=>{
  const id=(e.target as Element).closest<HTMLElement>('.docrow')?.dataset.id
  if(id)e.dataTransfer?.setData('application/x-folio-note',id)
}
side.ondragover=e=>{
  const node=(e.target as Element).closest<HTMLElement>('[data-folder]')
  if(!node||!e.dataTransfer?.types.includes('application/x-folio-note'))return
  e.preventDefault()
  node.classList.add('over')
}
side.ondragleave=e=>(e.target as Element).closest('[data-folder]')?.classList.remove('over')
side.ondrop=e=>{
  const node=(e.target as Element).closest<HTMLElement>('[data-folder]')
  const n=get(e.dataTransfer?.getData('application/x-folio-note')||'')
  if(n&&node){e.preventDefault();move(n,node.dataset.folder!)}
}
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.defaultPrevented||!e.metaKey||e.shiftKey||e.key!=='z')return
  if(!$('#layer').hidden||(e.target as Element).closest?.('input,textarea,select'))return
  const undo=$('#toast:not([hidden]) #undoChange')
  if(undo){e.preventDefault();e.stopPropagation();undo.click()}
},true)
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.defaultPrevented)return
  if(e.key==='Escape'){
    if(!$('#popup').hidden)closePop()
    else if(!$('#layer').hidden)dismiss()
    else if(!findBox.hidden)command('closeFind')
    else if(!outline.hidden)command('outline')
    else if(mode)setMode('')
    else $('#tools').hidden=true
    return
  }
  if(!$('#layer').hidden)return
  if(e.ctrlKey&&e.key==='Tab'&&db.tabs?.length){
    e.preventDefault()
    const all=db.tabs
    return go(all[(all.indexOf(page)+(e.shiftKey?-1:1)+all.length)%all.length])
  }
  if(!e.metaKey||e.altKey)return
  if(/^[1-9]$/.test(e.key)&&db.tabs?.[Number(e.key)-1]){e.preventDefault();return go(db.tabs[Number(e.key)-1])}
  const lookup:Record<string,string>={n:'new',N:'folder',k:'search',K:'link',f:'find',s:'save',S:'export','\\':'sidebar',',':'settings',o:'import',D:'today','[':'back',']':'forward'}
  const key=lookup[e.shiftKey?e.key.toUpperCase():e.key.toLowerCase()]
  if(key){e.preventDefault();command(key)}
})
scroll.onscroll=()=>{
  $('#handle').hidden=$('#tools').hidden=true
  if(!$('#popup').classList.contains('slash'))closePop()
}
window.addEventListener('resize',()=>{dragZones();resizeTitle()})
window.addEventListener('blur',()=>{if(db)flushNotes()})
let renderedDay=dayKey()
function rollover(){
  if(!db||renderedDay===dayKey()||document.hidden||!$('#layer').hidden||$('#exportProgress')||
     $('.task-inline,.new-child,.task-entry:not([hidden]),.bulk:not([hidden])'))return
  renderedDay=dayKey()
  const note=current()
  if(note?.date)dayTasks(desk,note.date)
  if(page==='tasks'||page==='days')render()
  scheduleAlerts(db)
}
window.addEventListener('unhandledrejection',e=>fail(e.reason))
window.addEventListener('error',e=>{if(e.message){fail(e);native('error',e.message+' '+e.error?.stack)}})
function syncSystemAlerts(){
  if(!db)return
  void scheduleAlerts(db,true)
  refreshPermission()
}
window.addEventListener('folio-alert-permission',syncSystemAlerts)
window.addEventListener('folio-due-change',()=>announce(new Set()))
Object.assign(window,{doCommand:command,flushNotes,
  folioResume:()=>{rollover();window.dispatchEvent(new Event('folio-rescan'));calendarChanged();syncSystemAlerts()},
  prepareQuit:async()=>{
    if(!await flushNotes())return false
    await scheduleAlerts(db,true)
    return true
  }
})
async function boot(){
  try{
    const {raw,bootstrap,preferences}=await native('boot')
    initializeCalendar(preferences);loadDueTime(preferences)
    db=raw?parseSpace(raw):sample()
    let repaired=0
    for(const n of live()){
      const count=restoreParents(n.body)
      if(count){repaired+=count;persist(n,false)}
    }
    if(bootstrap){
      db.notes.forEach(n=>{identify(n.body);pending.add(n.id)})
      persist()
      if(!await flushNotes())throw Error(problem)
    }
    if(db.split&&!get(db.split))db.split=undefined
    prefs();go(db.last)
    const folderState=await native('ready')
    folderStatus(folderState);watchFolder(desk);window.setInterval(rollover,30000)
    if(repaired)toast('已重新打开 '+repaired+' 项仍有未完成子任务的上层任务')
    if(folderState.problem)toast(folderState.problem,true)
    scheduleAlerts(db)
    if(db.split)await pane(db.split,'split')
  }catch(e){
    modal(`<h2>未能打开笔记</h2><p>${esc(e)}</p><footer><button id="folder">在访达中查看资料库</button></footer>`)
    $('#folder').onclick=()=>native('reveal')
    native('error',String(e)+(e as Error).stack)
  }
}
function covers(n:Note){
  const el=modal(`<h2>文档封面</h2><div class="gallery">${['kyoto','ocean','moss','haze','dawn','dusk'].map(s=>`<button class="${s}" data-s="${s}"></button>`).join('')}</div><footer><button data-cmd="cancel">取消</button><button id="clear">移除封面</button><button class="primary" id="upload">选择图片…</button></footer>`)
  function set(cover:string){n.cover=cover;dismiss();persist(n);paintCover(n)}
  $$('.gallery button',el).forEach(b=>b.onclick=()=>set(b.dataset.s!))
  $('#clear',el).onclick=()=>set('')
  $('#upload',el).onclick=()=>pickImage(set)
}
function empty(icon:Icon,title:string,desc:string){
  return `<div class="empty">${i(icon,32,1.5)}<b>${title}</b><small>${desc}</small></div>`
}
function section(title:string,extra:string,value:string){
  scroll.innerHTML=`<div class="section"><div class="heading"><h1>${esc(title)}</h1>${extra}</div>${value}</div>`
}
function library(){
  const trash=page==='trash'
  const notes=trash?db.notes.filter(n=>n.deleted).sort((a,b)=>b.deleted!-a.deleted!):live().filter(n=>page==='folder'?folderChain(db,n.folder).some(f=>f.id===filterFolder):page==='inbox'?n.inbox:page==='favorites'?n.star:page==='filtered'?filterNote(n):true).sort(recent)
  const title=page==='folder'?folderPath(db,filterFolder)||'文件夹':views[page]||'所有文档'
  const contents=notes.map(n=>`<div class="file" data-id="${n.id}"><button class="filemain" data-cmd="${trash?'restoreNote':'go'}">${emoji(n.icon,23)}<div><b class="cut">${esc(nameOf(n))}</b><span class="cut">${esc(textOf(n.body).trim().slice(0,90)||'空白文档')}</span></div></button><small>${esc(trash?elapsed(n.deleted!)+'删除':elapsed(n.modified))}</small>${trash?btn('RotateCcw','restoreNote','恢复文档')+btn('Trash2','erase','永久删除'):btn('Ellipsis','noteMenu','更多操作')}</div>`).join('')
  const inbox=page==='inbox'
  const favorites=page==='favorites'
  const action=(!db.sidebar||db.split)&&!trash&&!favorites?(inbox?btn('Zap','quick','快速记录'):btn('SquarePen','new','新建文档')):''
  section(title,action,contents||empty(trash?'Trash2':inbox?'Inbox':favorites?'Star':'Files',
    trash?'没有已删除的文档':inbox?'收件箱已清空':favorites?'还没有收藏':'这里还没有文档',
    trash?'移到这里的文档可以恢复。':inbox?'用快速记录收集想法、网址和附件。':favorites?'在文档的「更多操作」中选择「收藏」。':'按 ⌘ N 开始写作。'))
  if(inbox)$$('.file [data-cmd="noteMenu"]',scroll).forEach(b=>b.insertAdjacentHTML('beforebegin',btn('Check','fileInbox','移出收件箱，保留在我的空间',16)))
}
function taskPage(){taskView(desk)}

function daily(date=dayKey()){
  selectDate(date)
  const n=live().find(n=>n.date===date)
  if(n)return go(n.id)
  create('',newJournal(db,date))
  editor?.ed.commands.focus('start')
}
function search(pick?:(n:Note)=>void,prompt='选择要链接的文档'){
  if(!pick)return quickOpen(desk,()=>dirty===saved,id=>{filterFolder=id;go('folder')},(n,bid,terms)=>{
    jump(n.id,bid)
    if(bid)editor?.flash(bid,terms)
  })
  const el=modal(`<div class="query">${i('Search',20)}<input placeholder="${esc(prompt)}" spellcheck="false"><kbd>esc</kbd></div><div class="results"></div>`,'searchbox')
  const f=$<HTMLInputElement>('input',el),out=$('.results',el)
  let active=0,items:Note[]=[]
  function choose(index:number){const n=items[index];if(n){dismiss();pick!(n)}}
  function highlight(){
    $$('.result',out).forEach((it,j)=>it.classList.toggle('hot',active===j))
    $('.hot',out)?.scrollIntoView({block:'nearest'})
  }
  f.onkeydown=e=>{
    if(e.isComposing||!items.length)return
    if(e.key==='Enter')choose(active)
    else if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();active=(active+items.length+(e.key==='ArrowDown'?1:-1))%items.length;highlight()
    }
  }
  let searchVersion=0
  async function update(){
    const q=f.value.trim().toLowerCase()
    const request=++searchVersion
    let matches:Set<string>|undefined
    if(q && saved===dirty){
      try{matches=new Set<string>(await native('lookup',q))}catch{ /* fall back to unsaved in-memory text */ }
      if(request!==searchVersion||!el.isConnected)return
    }
    items=live().filter(n=>(!pick||n!==current())&&(!q||(matches?matches.has(n.id):searchText(n,q)))).sort(recent)
    active=0
    out.innerHTML=`<label>${q?items.length+' 篇文档':'最近编辑'}</label>`+items.map(n=>{
      const text=textOf(n.body).trim()
      const start=Math.max(0,text.toLowerCase().indexOf(q)-10)
      return `<button class="result">${emoji(n.icon,20)}<div><b class="cut">${esc(nameOf(n))}</b><small class="cut">${esc(text.slice(start,start+80)||'空白文档')}</small></div>${i('CornerDownLeft',15)}</button>`
    }).join('')+(items.length?'':empty('Search','没有找到文档','试试其他关键词'))
    $$('.result',out).forEach((b,j)=>b.onclick=()=>choose(j));highlight()
  }
  f.oninput=update;update();f.focus()
}
function find(){
  if(!editor)return search()
  findBox.hidden=false;findBox.classList.remove("expanded")
  findBox.innerHTML=`${i('Search',16)}<input aria-label="在文档中查找" placeholder="在文档中查找"><small></small>${btn('ChevronLeft','prevHit','上一个',16)}${btn('ChevronRight','nextHit','下一个',16)}<button id="openReplace">替换</button>${btn('X','closeFind','关闭',15)}${controls}`
  const f=$<HTMLInputElement>('input',findBox)
  let idx=0
  const panel=replacePanel(desk,findBox,f,editor.paintHits)
  const options=$('.replace-pane',findBox)
  $('#openReplace').onclick=()=>{
    options.hidden=!options.hidden
    findBox.classList.toggle('expanded',!options.hidden)
    panel.clear();advance(0)
  }
  function advance(d:number){
    if(!options.hidden)return d?panel.show(d):panel.run()
    const result=editor!.find(f.value,d?idx+d:0)
    idx=Math.max(0,result.index-1)
    $('small',findBox).textContent=result.index+' / '+result.total
    f.focus()
  }
  f.oninput=()=>advance(0)
  f.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)advance(e.shiftKey?-1:1)}
  $('[data-cmd="prevHit"]').onclick=()=>advance(-1)
  $('[data-cmd="nextHit"]').onclick=()=>advance(1)
  f.focus()
}
function renderLocation(state:FolderStatus){
  const row=$('.settings #notesLocation')
  if(!row)return
  const path=state.displayPath||state.folder
  const split=path.lastIndexOf('/')+1
  const hint='在访达中打开 '+state.folder
  row.innerHTML=`<div class="pref-row"><span>笔记文件夹</span>
    <button class="notes-path" title="${esc(hint)}" aria-label="${esc(hint)}">${i('Folder',15)}<span class="cut">${esc(path.slice(0,split))}</span><b class="cut">${esc(path.slice(split))}</b></button>
    <button class="pref-action" id="chooseNotes" aria-label="选择笔记文件夹">选择…</button></div>
    <div class="pref-row"><button class="pref-action" id="compareFolder">比较文件夹更改…</button>${state.recovery?'<button class="pref-action" id="recoveryDir">查看合并前备份</button>':''}</div>
    ${state.problem?`<div class="pref-row"><small class="pref-error">${esc(state.problem)}</small><button class="pref-action" id="retryNotes">重试写入</button></div>`:''}`
  $('.notes-path',row).onclick=()=>native('revealFolder')
  $('#chooseNotes',row).onclick=()=>chooseFolder(desk)
  $('#compareFolder',row).onclick=()=>compareFolder(desk)
  const backups=$('#recoveryDir',row)
  if(backups)backups.onclick=()=>native('recoveryDir')
  const retry=$('#retryNotes',row)
  if(retry)retry.onclick=async()=>{if(await flushNotes())folderStatus(await native('retryFolder'))}
}
function settings(){
  function choices(label:string,key:'theme'|'font'|'size'|'wide',values:string[],titles:string[]){
    return `<div class="pref-row"><span>${label}</span><div class="switch" role="group" aria-label="${label}">${titles.map((t,j)=>{
      const on=String(db[key])===values[j]
      return `<button data-pref="${key}" data-v="${values[j]}" aria-pressed="${on}" class="${on?'on':''}">${t}</button>`
    }).join('')}</div></div>`
  }
  const el=modal(`<header class="settings-header"><img src="brand.svg" width="27" alt=""><h2>设置</h2>${btn('X','cancel','关闭')}</header>
    <section class="pref-group">
      <div class="pref-row">空间名称<button class="pref-name" data-cmd="renameSpace"><span class="cut">${esc(db.name)}</span>${i('PenLine',14)}</button></div>
      <div id="notesLocation"></div>
      <button class="pref-row pref-link" data-cmd="backups">备份与恢复<small></small>${i('ChevronRight',16)}</button>
    </section>
    <section class="pref-group">
      ${choices('外观','theme',['auto','light','dark'],['跟随系统','浅色','深色'])}
      ${choices('正文字体','font',['sans','serif'],['无衬线','宋体'])}
      ${choices('文字大小','size',['15','16','18','20'],['小','默认','大','特大'])}
      ${choices('页面宽度','wide',['false','true'],['标准','宽版'])}
    </section>
    <section class="pref-group">
      <label class="pref-row">新建任务快捷键<select id="taskKey" disabled>${['⌥⌘J','⌃⌥J','⇧⌥⌘J','关闭'].map(k=>`<option>${k}</option>`).join('')}</select></label>
      <label class="pref-row">快速记录快捷键<select id="quickKey" disabled>${['⌥⌘N','⇧⌘空格','⌃⌥N','⌥⌘J','关闭'].map(k=>`<option>${k}</option>`).join('')}</select></label>
    </section>`,'settings')
  if(portable)renderLocation(portable)
  else native('portable').then(folderStatus)
  native('folderStatus').then(state=>{
    const label=$('.pref-link small',el)
    label.textContent=backupLabel(state)
    if(state.error){label.classList.add('pref-error');label.title=state.error}
  })
  for(const [id,key] of [['quickKey','hotkey'],['taskKey','taskHotkey']]){
    const hk=$<HTMLSelectElement>('#'+id,el)
    native(key).then(v=>{hk.value=v;hk.disabled=false})
    hk.onchange=async()=>{try{hk.value=await native(key,hk.value)}catch(e){fail(e);hk.value=await native(key)}}
  }
  $$('[data-pref]',el).forEach(b=>b.onclick=()=>{
    const v=b.dataset.v!,key=b.dataset.pref!
    if(key==='wide')db.wide=v==='true'
    else if(key==='size')db.size=Number(v)
    else if(key==='font')db.font=v as Workspace['font']
    else if(key==='theme')db.theme=v as Workspace['theme']
    $$('button',b.parentElement!).forEach(option=>{
      option.classList.toggle('on',option===b)
      option.setAttribute('aria-pressed',String(option===b))
    })
    persist();prefs()
  })
}
async function importFile(){
  const file=await native('import')
  if(!file)return
  const match=file.plain?null:file.value.match(/^#\s+([^\n]+)\n+/)
  const title=match?match[1].trim():file.name
  const value=file.value.slice(match?.[0]?.length||0)
  const n=create('',fresh(title,'',doc(...value.split(/\r?\n/).map((s:string)=>p(s)))))
  if(file.plain)return
  try{
    const parsed=editor?.ed.markdown?.parse(value)
    if(parsed?.content?.length){editor?.ed.commands.setContent(parsed);persist(n)}
  }catch{toast('已按纯文本导入')}
}
import {frontmatter} from './frontmatter'
async function exportNote(withProperties?:boolean){
  const n=current()
  if(!n||!editor){toast('请先打开一篇文档');return}
  const metadata=frontmatter(db,n)
  if(metadata&&withProperties===undefined){
    const el=modal(`<h2>导出 Markdown</h2><label>包含合集属性（YAML）<input type="checkbox" checked></label><footer><button data-cmd="cancel">取消</button><button class="primary">导出…</button></footer>`,'arrange')
    $('.primary',el).onclick=()=>{dismiss();return exportNote($<HTMLInputElement>('input',el).checked)}
    return
  }
  const raw=(withProperties?metadata:'')+'# '+nameOf(n)+'\n\n'+(n.eventInfo?n.eventInfo.details+'\n\n':'')+editor.ed.getMarkdown()
  if(await native('export',raw,{name:nameOf(n)}))toast('已导出 Markdown')
}
async function replace(next:Workspace,adopt=false,merge?:{ids:Set<string>,token:string}){
  if(next.split&&!next.notes.some(n=>n.id===next.split&&!n.deleted))next.split=undefined
  for(const n of next.notes)if(!n.deleted&&restoreParents(n.body))merge?.ids.add(n.id)
  const active=current(),selection=editor?.ed.state.selection,top=scroll.scrollTop
  const keep=merge&&active&&!merge.ids.has(active.id)
  const state=merge?await native('mergeFolder',packet(next,merge.ids),{token:merge.token}):await native('save',packet(next),{replacing:true,adopt})
  db=next;history.length=future.length=0;page='';prefs();go(keep?active.id:db.last)
  if(keep&&editor&&selection){
    editor.ed.commands.setTextSelection({from:selection.from,to:selection.to})
    scroll.scrollTop=top
  }
  window.dispatchEvent(new Event('folio-rescan'))
  folderStatus(state);scheduleAlerts(db)
  if(db.split)await pane(db.split,'split')
  if(merge)toast(state.problem||'已合并，原版本可在设置中查看',!!state.problem)
  else toast(adopt?'已切换笔记文件夹':'已恢复备份')
}
function makeFolder(parent=''){
  ask(parent?'新建子文件夹':'新建文件夹','',s=>{
    if(!s)return
    const f={id:crypto.randomUUID(),name:s,parent,color:['blue','violet','orange','green'][db.folders.length%4]}
    db.folders.push(f)
    relocate(f,parent)
  },'文件夹名称','创建')
}
function relocate(f:Folder,parent:string){
  const path=folderChain(db,parent)
  if(path.includes(f))return toast('不能移动到自己的子文件夹',true)
  path.forEach(v=>v.closed=false)
  f.parent=parent||undefined
  persist();sidebar();toolbar()
  if(page==='folder')library()
  $('[data-folder="'+f.id+'"]')?.scrollIntoView({block:'nearest'})
}
function paintTags(n:Note){
  const strip=$('#tagstrip')
  if(!strip)return
  const values=tags(n)
  strip.innerHTML=btn('Tags','editTags','编辑标签',15)+values.map(t=>`<button data-cmd="tagfilter" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')
}
function editTags(n:Note){
  tagEditor(n,live(),values=>{
    n.tags=values;persist(n)
    if(n===current())paintTags(n)
    else if(page==='filtered')library()
  })
}
let filterNote=(n:Note)=>true
function filterBy(label:string,predicate:typeof filterNote){
  views.filtered=label;filterNote=predicate;go('filtered')
}
function filterTag(t:string){filterBy('#'+t,n=>matchesTag(n,t))}
const searchText=(n:Note,q:string)=>(n.title+' '+textOf(n.body)+' '+tags(n).map(t=>'#'+t).join(' ')).toLowerCase().includes(q.toLowerCase())
function broken(n:Note){
  let bad=false
  visit(n.body,b=>{
    if(!['noteLink','pageCard'].includes(b.type||''))return
    const {target,block}=resolveBlock(db,b.attrs?.target,b.attrs?.block)
    const other=get(target)
    if(!other||(block&&!getBlock(other,block)))bad=true
  })
  return bad
}
function runFilter(q:string,name=q){
  const rule=parseQuery(q)
  if(!rule.patterns.length)return filterBy(name,n=>!!findNotes([n],rule).length)
  const space=db
  evaluate(live(),rule).then(found=>{
    if(db!==space)return
    const ids=new Set(found.map(row=>row.n.id))
    filterBy(name,n=>ids.has(n.id))
  }).catch(fail)
}
function organize(){
  const counts=new Map<string,number>()
  for(const n of live()){
    const prefixes=new Set<string>()
    for(const t of tags(n)){
      const parts=t.split('/')
      parts.forEach((_,j)=>prefixes.add(parts.slice(0,j+1).join('/')))
    }
    for(const k of prefixes)counts.set(k,1+(counts.get(k)||0))
  }
  const values=[...counts.keys()].sort((a,b)=>a.localeCompare(b,'zh-CN'))
  const presets:[string,Icon,typeof filterNote][]=[
    ['近 7 天编辑','Clock3',n=>n.modified>Date.now()-604800000],
    ['没有标签','Tags',n=>!tags(n).length],['含失效引用','Link2',broken]
  ]
  const saved=db.filters||[]
  const el=modal(`<div class="vtop">${i('Tags')}<h2>标签与筛选</h2>${btn('X','cancel','关闭')}</div>
    <div class="preset">${presets.map(([s,icon])=>`<button>${i(icon,15)}${s}</button>`).join('')}</div>
    <h4>已保存的搜索<button id="add-filter">${i('Plus',15)}新建</button></h4>
    ${saved.map(v=>`<div class="savedq"><button class="cut">${i('Search',15)} ${esc(v.name)}</button><button title="移除筛选">${i('X',14)}</button></div>`).join('')}
    <h4>全部标签<button id="combineTags">组合筛选</button></h4>${values.map((v,j)=>`<div class="tag-tools"><button class="row" data-tagindex="${j}" title="${esc(v)}" style="padding-left:${10+Math.min(6,v.split('/').length-1)*18}px">${i('Hash',15)}<span class="cut">${esc(v.split('/').pop())}</span><small>${counts.get(v)}</small></button><button data-manage-tag="${j}" aria-label="管理标签">${i(db.pinnedTags?.includes(v)?'Pin':'Ellipsis',15)}</button></div>`).join('')||'<p>在文档中输入 #旅行/京都，或点标题下方的标签图标。</p>'}`,'organizer')
  $$('.preset button',el).forEach((b,j)=>b.onclick=()=>filterBy(presets[j][0],presets[j][2]))
  $$('[data-tagindex]',el).forEach((b,j)=>b.onclick=()=>filterTag(values[j]))
  $('#combineTags',el).onclick=()=>combineTags(desk,values,runFilter)
  $$('[data-manage-tag]',el).forEach((b,j)=>b.onclick=()=>tagActions(desk,b,values[j],organize))
  $('#add-filter',el).onclick=()=>ask('保存关键词搜索','',q=>{
    if(q){db.filters=[...saved,{name:q,query:q,id:crypto.randomUUID()}];persist()}
    organize()
  },'例如 #发布 is:open due:week 或 regex:PR-\\d+','保存')
  $$('.savedq',el).forEach((row,j)=>{
    $('button',row).onclick=()=>runFilter(saved[j].query,saved[j].name)
    $('button:last-child',row).onclick=()=>{db.filters=saved.filter(item=>item!==saved[j]);persist();organize()}
  })
}
function backlinks(n:Note){
  $('.backlinks')?.remove()
  const rows:string[]=[]
  for(const other of live()){
    if(other===n)continue
    for(const block of other.body.content||[]){
      let found=false
      visit(block,b=>{if((b.type==='pageCard'||b.type==='noteLink')&&resolveBlock(db,b.attrs?.target,b.attrs?.block).target===n.id)found=true})
      if(found)rows.push(`<button data-id="${other.id}" data-bid="${esc(block.attrs?.bid)}" data-cmd="locate">${emoji(other.icon)}<b class="cut">${esc(nameOf(other))}</b><small class="cut">${esc(textOf(block).trim().slice(0,75))}</small>${i('ArrowUpRight',14)}</button>`)
    }
  }
  if(rows.length)$('.paper')?.insertAdjacentHTML('beforeend',`<div class="backlinks"><h3>${i('Link2',16)}链接到这里的文档</h3>${rows.join('')}</div>`)
}
function jump(id:string,bid?:string){
  if(id==='@reminders')return reminderCenter(desk)
  if(bid){
    const loc=resolveBlock(db,id,bid)
    id=loc.target;bid=loc.block
    const n=get(id)
    if(!n||!getBlock(n,bid))return toast('引用的内容已移除，请检查废纸篓或文档历史',true)
  }
  if(!get(id))return toast('找不到文档',true)
  if(id!==page)go(id)
  else dismiss()
  if(bid)editor?.locate(bid)
}
function paintTabs(){
  const tabs=$('#tabs'),ids=(db.tabs||[]).filter(id=>get(id))
  tabs.hidden=ids.length<2
  tabs.innerHTML=ids.map(id=>{
    const n=get(id)!
    return `<div class="tab ${id===page?'current':''}" data-id="${id}"><button data-cmd="go" title="${esc(nameOf(n))}">${emoji(n.icon,14)}<span class="cut">${esc(nameOf(n))}</span></button>${btn('X','closeTab','关闭标签页',13)}</div>`
  }).join('')+btn('Plus','newTab','新建标签页  ⌘T',15)
  $('.current',tabs)?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function closeTab(id:string){
  const ids=db.tabs||[],index=ids.indexOf(id)
  if(index<0||ids.length<=1&&id===page)return native('hideMain')
  db.tabs=ids.filter(k=>k!==id);persist()
  if(id===page)go(db.tabs[Math.min(index,db.tabs.length-1)]||'all')
  else paintTabs()
}
async function pane(id:string,kind:'split'|'window'){
  if(!get(id)||!await flushNotes())return
  await native('pane',id,{kind})
}
function splitEnded(){
  db.split=undefined;persist();prefs();toolbar()
}
function announce(ids:Set<string>){
  const items=db.notes.filter(n=>ids.has(n.id))
  const erased=[...ids].filter(id=>!items.some(n=>n.id===id))
  native('announce',JSON.stringify({items,erased,blockMoves:db.blockMoves,dueTime:dueTime(),theme:document.documentElement.dataset.theme,font:db.font,wide:db.wide,size:db.size})).catch(fail)
}
async function owner(req:any){
  const json=JSON.stringify,theme=document.documentElement.dataset.theme
  if(req.op==='openDate'&&typeof req.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(req.date)&&dayKey(new Date(req.date+'T12:00:00'))===req.date){
    selectDate(req.date);go(live().find(n=>n.date===req.date)?.id||'days');return json({ok:true})
  }
  if(req.op==='templates')return json({templates:db.templates})
  if(req.op==='list'){
    return json({theme,notes:live().sort(recent).map(({id,title,icon,folder,modified})=>({id,title,icon,folder,modified})),
      folders:db.folders.map(f=>({id:f.id,path:folderPath(db,f.id)}))})
  }
  if(req.op==='snapshot'){
    if(req.kind==='split'&&get(req.id)){
      db.split=req.id;outline.hidden=true;prefs();persist();toolbar()
    }
    return json({notes:live(),blockMoves:db.blockMoves,dueTime:dueTime(),theme,font:db.font,wide:db.wide,size:db.size})
  }
  if(req.op==='pdf'){await openPdf(desk,req.id,req.src,req.name,req.page);return json({ok:true})}
  let n:Note
  if(req.op==='capture'){
    const c=req.capture
    const target=c.mode==='task'?c.taskTarget:''
    const daily=c.mode==='daily'||target==='@journal'
    const valid=(v:string)=>/^\d{4}-\d\d-\d\d$/.test(v)&&dayKey(new Date(v+'T12:00:00'))===v
    if((daily&&!valid(c.date))||(c.due&&!valid(c.due)))return json({ok:false,error:'请检查日期'})
    const old=daily?live().find(it=>it.date===c.date):target?get(target):c.mode==='append'?get(c.destination):undefined
    if((c.mode==='append'||target&&!daily)&&!old)return json({ok:false,error:'原文档已删除，请重新选择'})
    if(c.mode==='note'&&c.destination&&!folder(c.destination))return json({ok:false,error:'该文件夹不存在'})
    n=compose(c,old||(daily?newJournal(db,c.date):undefined))
    if(c.mode==='task'&&c.due&&c.due>=dayKey()&&dueTime())requestDueAlerts()
    if(!old)db.notes.unshift(n)
  }else if(req.op==='commit'){
    const existing=get(req.id)
    const incoming=json([req.title,req.body])
    const stamp=existing&&json([existing.title,existing.body])
    if(!existing||(stamp!==req.base&&stamp!==incoming)){
      n={...fresh((req.title||'无标题文档')+' · 冲突副本',existing?.folder,req.body),tags:existing?.tags,style:existing?.style,icon:existing?.icon,cover:existing?.cover}
      db.notes.unshift(n)
      toast('同一文档有并发修改，已保留冲突副本')
    }else{
      for(const child of req.children||[])recordChild(desk,existing,child)
      n=existing;n.title=req.title;n.body=req.body
    }
    for(const child of req.children||[]){
      if(!db.notes.some(other=>other.id===child.id)){
        child.parent=n.id;db.notes.unshift(child);persist(child)
      }
    }
  }else throw Error('未知请求')
  persist(n)
  const active=current()
  if(active){
    sidebar();toolbar()
    if(active===n){
      const y=scroll.scrollTop
      editor?.dispose();documentPage(n);scroll.scrollTop=y
    }else backlinks(active)
  }else{
    sidebar();toolbar()
    if(page==='tasks')taskPage()
    else if(page==='sets')collections(desk)
    else if(page==='days')showCalendar(desk)
    else library()
  }
  const ok=await flushNotes()
  return json({ok,id:n.id,title:n.title,error:problem})
}
const desk={get page(){return page},previewPage(id:string){page=id;render()},get db(){return db},get ed(){return editor?.ed},get,live,current,tasks,section,go,daily,jump,flushNotes,persist,create,render,sidebar,folderStatus,replace}
export type Desk=typeof desk
Object.assign(window,{folioAlertAction:(info:Parameters<typeof alertAction>[1])=>alertAction(desk,info),folioActions:receiveActions(desk),owner,splitEnded,jumpTo:jump,receiveClip:(text:string)=>clip(desk,text),openPdf:(...args:[string,string,string,number?])=>openPdf(desk,...args),
  markPDF:(args:any)=>markPdf(desk,args)})
const night=matchMedia('(prefers-color-scheme: dark)')
night.addEventListener('change',()=>{if(db){prefs();announce(new Set())}})
boot()
