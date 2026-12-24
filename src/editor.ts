import {Editor,Node,type JSONContent} from '@tiptap/core'
import {DateMention} from './dates'
import StarterKit from '@tiptap/starter-kit'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import {numberFormat,sortColumn} from './tableTools'
import {TableKit} from '@tiptap/extension-table'
import Highlight from '@tiptap/extension-highlight'
import {Attachment,SiteCard,picture,inspectImage,webForm,attach,loadFiles,cardData,safeURL} from './media'
import {blockPicker,locate,previewLinks,quoteOf} from './knowledge'
import {Placeholder} from '@tiptap/extensions'
import {Markdown} from '@tiptap/markdown'
import {NodeSelection,Plugin,PluginKey} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import { $, $$, btn, esc, i, native, ask, menu, pop, closePop, toast, fail, type Icon } from './ui'
import {nameOf,type Note} from './model'
import {groupTypes} from './nodes'
import {CodePanel} from './codePanel'
import {Calculations} from './calculations'
import {editMath,inlineMath,formula} from './formula'
import {Diagram,editDiagram} from './diagram'
import {Whiteboard,editBoard} from './whiteboard'
import {mountBlocks} from './blocks'
import {styleCard,cardView,colors} from './cards'
import {schedule,planEditor} from './planner'

import {collectionNode,pickCollection} from './embedded'
import type {Desk} from './main'
type Host={
  desk?:Desk
  moveBlocks?:(ids:string[])=>void
  converted?:()=>void,
  resolve?:(target:string,block:string)=>{target:string,block:string}
  template:(fn:(body:JSONContent[])=>void)=>void
  get:(id:string)=>Note|undefined,
  change:(value:JSONContent)=>void,
  child:(title:string,body?:JSONContent)=>Note,
  choose:(f:(n:Note)=>void)=>void,
  open:(id:string,block?:string)=>void,
  notes:()=>Note[]
}
const tools=$('#tools'),handle=$('#handle'),line=$('#line'),popup=$('#popup')
export async function imageFile(file:File){
  if(file.size>25_000_000)throw Error('图片需小于 25 MB')
  const url=await new Promise<string>((ok,no)=>{
    const reader=new FileReader()
    reader.onload=()=>ok(String(reader.result))
    reader.onerror=()=>no(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
  return native('addImage',url)
}
export function pickImage(cb:(src:string)=>void){
  const input=$<HTMLInputElement>('#image')
  input.value=''
  input.onchange=async()=>{
    const f=input.files?.[0]
    if(f)try{cb(await imageFile(f))}catch(e){fail(e)}
  }
  input.click()
}

const cmds:[string,Icon,string,string][]=[
  ['paragraph','Type','正文','text'],['h1','Heading1','一级标题','h1'],['h2','Heading2','二级标题','h2'],['h3','Heading3','三级标题','h3'],
  ['task','ListChecks','任务清单','todo task'],['bullet','List','无序列表','bullet'],['number','ListOrdered','有序列表','number'],
  ['page','FilePlus2','新建子页面','page'],['reference','Files','插入文档卡片','card'],['inline','Link2','链接已有文档','link'],['pic','Image','图片','image'],['table','Table2','表格','table'],
  ['quote','Quote','引用','quote'],['codeblock','CodeXml','代码块','code'],['hr','Minus','分割线','divider'],
  ['fold','ChevronsUpDown','折叠块','toggle fold'],['callout','TextQuote','提示框','callout'],
  ['motif','Rows3','装饰分割线','dots'],
  ['attach','Paperclip','文件附件','file pdf'],['web','Globe','网页收藏','site bookmark url'],
  ['insertTemplate','BookOpen','模板','template'],
  ['inlineMath','Type','行内公式','inline math latex'],['formula','Hash','独立公式','math latex'],
  ['diagram','Network','Mermaid 图表','diagram mermaid graph 流程图 时序图 ER'],
  ['whiteboard','Network','白板','whiteboard mind map flowchart 思维导图 流程图'],
  ['collectionView','Table2','合集视图','collection database'],
  ['blocklink','Link','引用内容块','block link'],
]
export function createEditor(note:Note,host:Host){
  const openPDF=(src:string,name:string,page=1)=>{
    const w=window as any
    if(w.pane)native('owner',JSON.stringify({op:'pdf',src,id:note.id,name,page})).catch(fail)
    else w.openPdf(note.id,src,name,page)
  }
  const PDFRef=Node.create({
    name:'pdfRef',group:'inline',inline:true,atom:true,selectable:false,
    addAttributes(){return {src:{default:''},page:{default:1},name:{default:'PDF'}}},
    renderHTML({node}){return ['span',{class:'internal',contenteditable:'false','data-pdf':node.attrs.src,'data-name':node.attrs.name,'data-page-no':node.attrs.page},node.attrs.name+' · 第 '+node.attrs.page+' 页']},
    renderMarkdown(n){return '['+n.attrs?.name+' · 第 '+n.attrs?.page+' 页]'}
  })
  let activeSlash=false, sel=0, slashFrom=0, list=cmds
  let lastQuery=''
  const internal=Node.create({
    name:'noteLink',group:'inline',inline:true,atom:true,selectable:false,
    addAttributes(){return {target:{default:''},block:{default:'',parseHTML:el=>el.dataset.block||''}}},
    parseHTML(){return [{tag:'span[data-reference]'}]},
    renderHTML({node}){
      const {target,block}=host.resolve?.(node.attrs.target,node.attrs.block)||node.attrs
      const n=host.get(target)
      return ['span',{'data-reference':'','data-block':block,target,class:'internal',contenteditable:'false'},n?(block?quoteOf(n,block).slice(0,42):nameOf(n)):'已移除的文档']
    },
    renderMarkdown(node){
      const {target,block}=host.resolve?.(node.attrs?.target,node.attrs?.block)||node.attrs||{}
      return '[['+nameOf(host.get(target))+(block?'#^'+block:'')+']]'
    },
    renderText({node}){return nameOf(host.get(node.attrs.target))}
  })
  const highlights=new PluginKey<DecorationSet>('findInPage')
  const card=Node.create({
    name:'pageCard',group:'block',atom:true,selectable:true,
    addAttributes(){return {target:{default:''},tint:{default:'sky'},size:{default:'third'},image:{default:''},layout:{default:'stack'}}},
    parseHTML(){return [{tag:'section[data-page]'}]},
    renderHTML({node}){return ['section',{'data-page':'',target:node.attrs.target,tint:node.attrs.tint},nameOf(host.get(node.attrs.target))]},
    renderMarkdown(node){return '[['+nameOf(host.get(node.attrs?.target))+']]'},
    addNodeView(){return ({node,getPos,editor})=>cardView(node.attrs,host.get,host.open,()=>{
      const pos=getPos()
      if(pos!==undefined)styleCard(editor,pos,pickImage)
    })}
  })
  function insertImage(src:string){
    if(!ed.isDestroyed)ed.chain().focus().setImage({src}).run()
  }
  function insertMedia(content:JSONContent|JSONContent[]){
    if(ed.isDestroyed||!ed.isEditable)return
    const selection=ed.state.selection
    if(selection instanceof NodeSelection&&selection.node.isAtom)
      ed.chain().focus().insertContentAt(selection.to,content).run()
    else ed.chain().focus().insertContent(content).run()
  }
  const ed:Editor=new Editor({
    element:$('#body'),content:note.body,
    extensions:[
    DateMention,StarterKit.configure({link:{openOnClick:false,defaultProtocol:'https'},heading:{levels:[1,2,3]}}),
      collectionNode(host.desk),CodePanel,Calculations,inlineMath,formula,Whiteboard,Diagram,
      TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:true,cellMinWidth:56}}),
      ...groupTypes,schedule,PDFRef,Highlight.configure({multicolor:true}),picture.configure({allowBase64:true}),Attachment.configure({openPDF}),SiteCard,card,internal,Markdown,
      Placeholder.configure({placeholder:({node})=>node.type.name==='paragraph'?'输入文字，或按 / 插入内容块':'',showOnlyCurrent:true,includeChildren:false})
    ],
    editorProps:{
      attributes:{spellcheck:'false','aria-label':'正文'},
      handleDOMEvents:{
        compositionend(){window.setTimeout(updateSlash,35);return false},
        click(_view,e){
          const pdf=(e.target as Element).closest<HTMLElement>('[data-pdf]')
          if(pdf){openPDF(pdf.dataset.pdf!,pdf.dataset.name!,Number(pdf.dataset.pageNo));return true}
          if(e.target instanceof HTMLImageElement){
            const img=e.target
            ed.state.doc.descendants((node,pos)=>{
              if(node.type.name==='image'&&ed.view.nodeDOM(pos)===img)inspectImage(ed,node.attrs.src,pos)
            })
            return true
          }
          const ref=(e.target as Element).closest('[data-reference]')
          if(ref){
            e.preventDefault()
            const n=host.get(ref.getAttribute('target')||'')
            if(n)host.open(n.id,ref.getAttribute('data-block')||'')
            else toast('这篇文档已被移除',true)
            return true
          }
          const a=(e.target as Element).closest('a')
          if(a){e.preventDefault();native('url',a.href);return true}
          return false
        }
      },
      handleKeyDown(_view,e){
        if(e.isComposing || e.keyCode===229)return false
        const {empty,$from}=ed.state.selection
        if(e.metaKey&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='j'&&ed.isEditable){
          format('planText');return true
        }
        if(empty&&e.key===' '&&$from.parent.type.name==='paragraph'&&$from.parentOffset===1&&$from.parent.textContent==='x'&&!ed.isActive('taskItem')&&ed.isEditable){
          ed.chain().deleteRange({from:$from.pos-1,to:$from.pos}).toggleTaskList().run();return true
        }
        if(empty&&e.key==='['&&!ed.isActive('codeBlock')&&$from.parent.textBetween(0,$from.parentOffset,undefined,' ').endsWith('[')){
          const pos=$from.pos
          host.choose(n=>ed.chain().focus().insertContentAt({from:pos-1,to:pos},{type:'noteLink',attrs:{target:n.id}}).run())
          return true
        }
        if(activeSlash && !popup.hidden&&popup.classList.contains('slash')){
          if(e.key==='Escape'){hideSlash();return true}
          if(e.key==='Enter' || e.key==='Tab'){useSlash(sel);return true}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            sel=(sel+(e.key==='ArrowUp'?-1:1)+list.length)%list.length
            highlight();return true
          }
        }
        if(e.key==='Tab'){
          const li=ed.isActive('taskItem')?'taskItem':'listItem'
          if(ed.isActive(li)){ e.shiftKey?ed.commands.liftListItem(li):ed.commands.sinkListItem(li);return true }
        }
        if(e.key==='ArrowUp'&&ed.state.selection.from===1){
          const t=$<HTMLTextAreaElement>('#title'); t.focus(); t.setSelectionRange(t.value.length,t.value.length);return true
        }
        return false
      },
      handlePaste(_v,e){
        const files=e.clipboardData?.files
        if(files?.length){loadFiles([...files]).then(insertMedia).catch(fail);return true}
        const s=e.clipboardData?.getData('text/plain').trim()||''
        const match=s.match(/^folio:\/\/block\/([\w-]+)\/([\w-]+)$/)||s.match(/^folio-notes:\/\/open\?id=([\w-]+)(?:&block=([\w-]+))?$/)
        if(match&&host.get(host.resolve?.(match[1],match[2])?.target||match[1])){
          insertMedia({type:'noteLink',attrs:{target:match[1],block:match[2]}});return true
        }
        if(safeURL(s)&&!/\s/.test(s)&&ed.state.selection.empty&&!ed.state.selection.$from.parent.textContent&&!ed.isActive('codeBlock')){
          insertMedia(cardData(s));return true
        }
        return false
      },
      handleDrop(view,e){
        const files=e.dataTransfer?.files
        if(files?.length){
          const loc=view.posAtCoords({left:e.clientX,top:e.clientY})
          if(loc)ed.commands.setTextSelection(loc.pos)
          loadFiles([...files]).then(insertMedia).catch(fail);return true
        }
        return false
      }
    },
    onUpdate:({editor})=>{host.change(editor.getJSON());handle.hidden=true;requestAnimationFrame(updateSlash)},
    onSelectionUpdate:()=>{requestAnimationFrame(floating);if(activeSlash)requestAnimationFrame(updateSlash)},
    onBlur:()=>{tools.hidden=true},
  })
  // A checkbox toggles its DOM state before Tiptap dispatches the transaction.
  // If the guard restores an identical document, ProseMirror need not redraw it.
  ed.view.dom.addEventListener('click',event=>{
    const box=event.target
    if(!(box instanceof HTMLInputElement)||box.type!=='checkbox'||!box.checked)return
    if(box.closest('li[data-checked]')?.querySelector('li[data-checked="false"]')){
      event.preventDefault()
      toast('请先完成或取消所有子任务')
    }
  },true)
  ed.registerPlugin(new Plugin<DecorationSet>({
    key:highlights,
    state:{
      init:()=>DecorationSet.empty,
      apply:(tr,old)=>tr.getMeta(highlights)??old.map(tr.mapping,tr.doc)
    },
    props:{decorations:state=>highlights.getState(state)}
  }))
  function link(){
    const current=ed.getAttributes('link').href || ''
    ask('添加链接',current,value=>{
      if(ed.isDestroyed)return
      const c=ed.chain().focus().extendMarkRange('link')
      if(!value){c.unsetLink().run();return}
      const href=/^(https?:\/\/|mailto:)/i.test(value)?value:'https://'+value
      try{ new URL(href) }catch{toast('链接格式有误',true);return}
      if(ed.state.selection.empty&&!current)c.insertContent({type:'text',text:value,marks:[{type:'link',attrs:{href}}]}).run()
      else c.setLink({href}).run()
    },'粘贴网址，留空可取消链接','应用')
  }
  function insertCard(n:Note){
    const tint=['sky','mint','peach'][ed.getJSON().content!.filter(c=>c.type==='pageCard').length%3]
    ed.chain().focus().insertContent({type:'pageCard',attrs:{target:n.id,tint}}).run()
  }
  // Resolve each selected paragraph to the nearest task, never its ancestors.
  function selectedTasks(){
    const {from,to}=ed.state.selection,positions=new Set<number>()
    ed.state.doc.nodesBetween(from,to,(node,pos)=>{
      if(!node.isTextblock)return
      const p=ed.state.doc.resolve(pos+1)
      for(let i=p.depth;i>0;i--)if(p.node(i).type.name==='taskItem'){
        positions.add(p.before(i));break
      }
    })
    return [...positions]
  }
  function format(key:string) {
    if(ed.isDestroyed)return
    const c=ed.chain().focus()
    switch(key){
      case 'undo':return ed.commands.undo()
      case 'redo':return ed.commands.redo()
      case 'paragraph':return c.clearNodes().run()
      case 'h1':case 'h2':case 'h3':return c.toggleHeading({level:Number(key[1]) as 1|2|3}).run()
      case 'bold':return c.toggleBold().run()
      case 'italic':return c.toggleItalic().run()
      case 'underline':return c.toggleUnderline().run()
      case 'strike':return c.toggleStrike().run()
      case 'highlight':return c.toggleHighlight().run()
      case 'code':return c.toggleCode().run()
      case 'link':return link()
      case 'pic':return pickImage(insertImage)
      case 'attach':return attach(insertMedia)
      case 'web':return webForm(insertMedia)
      case 'insertTemplate':return host.template(insertMedia)
      case 'blocklink':return blockPicker(host.notes(),(n,id)=>insertMedia({type:'noteLink',attrs:{target:n.id,block:id}}))
      case 'bullet':return c.toggleBulletList().run()
      case 'number':return c.toggleOrderedList().run()
      case 'checkBatch':case 'uncheckBatch':{
        const tr=ed.state.tr,done=key==='checkBatch'
        for(const pos of selectedTasks()){
          if(!!tr.doc.nodeAt(pos)?.attrs.checked!==done)tr.setNodeAttribute(pos,'checked',done)
        }
        if(tr.steps.length)ed.view.dispatch(tr)
        return
      }
      case 'planText':{
        if(!selectedTasks().length&&!ed.commands.toggleTaskList())return
        const pos=selectedTasks()[0]
        if(pos===undefined)return
        const task=ed.state.doc.nodeAt(pos)!
        planEditor(note.id,task.toJSON(),plan=>{
          if(ed.isDestroyed||ed.state.doc.nodeAt(pos)!==task)return toast('内容已变化，请重新选择')
          ed.view.dispatch(ed.state.tr.setNodeAttribute(pos,'plan',plan))
        })
        return
      }
      case 'task':return c.toggleTaskList().run()
      case 'quote':return c.toggleBlockquote().run()
      case 'codeblock':return c.toggleCodeBlock().run()
      case 'inlineMath':case 'formula':return editMath(key==='formula','',latex=>insertMedia({type:key,attrs:{latex}}))
      case 'diagram':return editDiagram('',source=>{if(!ed.isDestroyed)insertMedia({type:'diagram',attrs:{source}})})
      case 'whiteboard':return editBoard(null,scene=>insertMedia({type:key,attrs:{scene}}))
      case 'collectionView':return host.desk?pickCollection(host.desk,insertMedia):toast('请在主窗口插入合集视图')
      case 'table':return c.insertTable({rows:3,cols:3,withHeaderRow:true}).run()
      case 'hr':return c.setHorizontalRule().run()
      case 'motif':return c.insertContent({type:'horizontalRule',attrs:{motif:'stars'}}).run()
      case 'fold':return ask('插入折叠块','',label=>{
        if(!ed.isDestroyed)ed.chain().focus().insertContent({type:'fold',attrs:{label:label||'折叠内容'},content:[{type:'paragraph'}]}).run()
      },'折叠标题','插入')
      case 'callout':return c.insertContent({type:'callout',content:[{type:'paragraph'}]}).run()
      case 'page':return ask('新建子页面','',s=>{if(!ed.isDestroyed)insertCard(host.child(s))},'子页面标题','创建')
      case 'reference':return host.choose(insertCard)
      case 'inline':return host.choose(n=>ed.chain().focus().insertContent({type:'noteLink',attrs:{target:n.id}}).run())
    }
  }
  function floating(){
    if(ed.isDestroyed)return
    const {from,to,empty}=ed.state.selection
    tools.hidden=true
    if(!ed.isFocused||empty||!ed.state.doc.textBetween(from,to).trim()||!$('#layer').hidden)return
    const a=ed.view.coordsAtPos(from),b=ed.view.coordsAtPos(to)
    if(a.top<52||a.top>innerHeight)return
    const options:[string,Icon,string][]=[['bold','Bold','加粗'],['italic','Italic','斜体'],['underline','Underline','下划线'],['strike','Strikethrough','删除线'],['code','Code','行内代码'],['highlight','Highlighter','高亮'],['link','Link2','链接']]
    if(selectedTasks().length)options.push(['checkBatch','CheckCheck','完成所选待办'],['uncheckBatch','Circle','取消勾选'])
    else if(!ed.isActive('codeBlock'))options.push(['planText','CalendarCheck','转为待办并安排  ⇧⌘J'])
    tools.innerHTML=options.map(([key,icon,name])=>btn(icon,'fmt-'+key,name,16,ed.isActive(key)?'active':'')).join('')+btn('Palette','colors','文字颜色与高亮',17)
    tools.hidden=false
    tools.style.top=(a.top>104?a.top-49:b.bottom+9)+'px'
    tools.style.left=Math.min(innerWidth-tools.offsetWidth-12,Math.max(12,(a.left+b.right-tools.offsetWidth)/2))+'px'
  }
  tools.onmousedown=e=>e.preventDefault()
  tools.onclick=e=>{
    const t=(e.target as Element).closest<HTMLElement>('[data-cmd]')
    if(t){e.stopPropagation();if(t.dataset.cmd==='colors')return colors(ed,t);format(t.dataset.cmd!.slice(4));floating()}
  }
  function hideSlash(){
    if(popup.classList.contains('slash'))closePop()
    activeSlash=false;sel=0
  }
  function useSlash(j:number){
    const key=list[j]?.[0]
    hideSlash()
    if(!key)return
    ed.commands.deleteRange({from:slashFrom,to:ed.state.selection.from})
    format(key)
  }
  function highlight(){
    $$('.option',popup).forEach((el,j)=>el.classList.toggle('hot',sel===j))
    $('.hot',popup)?.scrollIntoView({block:'nearest'})
  }
  function updateSlash(){
    if(ed.isDestroyed||!ed.isFocused||ed.view.composing)return
    const {empty,$from}=ed.state.selection
    const match=$from.parent.textContent.slice(0,$from.parentOffset).match(/^[/／]([^/／\s]*)$/)
    if(!empty||!match||ed.isActive('codeBlock'))return hideSlash()
    const word=match[1].toLowerCase()
    list=cmds.filter(([_k,_i,n,en])=>(n+en).includes(word))
    if(!list.length)return hideSlash()
    if(word!==lastQuery)sel=0
    lastQuery=word;activeSlash=true;slashFrom=$from.pos-match[0].length
    const rect=ed.view.coordsAtPos(slashFrom)
    const el=pop(rect,'<label>插入内容</label>'+list.map(([_k,icon,name],j)=>`<button class="option" data-opt="${j}">${i(icon,17)}${name}</button>`).join(''),'slash menu')
    el.onmousedown=e=>{
      e.preventDefault()
      const opt=(e.target as Element).closest<HTMLElement>('[data-opt]')
      if(opt)useSlash(Number(opt.dataset.opt))
    }
    highlight()
  }
  const unmount=mountBlocks(ed,{moveBlocks:host.moveBlocks,id:note.id,child:host.child,converted:host.converted,card:pos=>styleCard(ed,pos,pickImage)},updateSlash)
  const stopPreview=previewLinks(ed.view.dom,host.get)
  ed.view.dom.oncontextmenu=e=>{
    const task=(e.target as Element).closest<HTMLElement>('li[data-checked]')
    if(task&&ed.isEditable){
      e.preventDefault()
      const pos=ed.view.posAtDOM(task,0)-1,node=ed.state.doc.nodeAt(pos)
      if(node?.type.name==='taskItem')planEditor(note.id,node.toJSON(),a=>{
        if(!ed.isDestroyed&&ed.state.doc.nodeAt(pos)?.attrs.bid===node.attrs.bid)ed.view.dispatch(ed.state.tr.setNodeAttribute(pos,'plan',a))
      })
      return
    }
    const cell=(e.target as Element).closest('th,td')
    if(!cell||!ed.isEditable)return
    e.preventDefault()
    ed.commands.setTextSelection(ed.view.posAtDOM(cell,0)+1)
    menu({left:e.clientX,top:e.clientY,bottom:e.clientY},[
      ['Hash','编辑计算公式',()=>{
        const p=ed.view.posAtDOM(cell,0),node=ed.state.doc.nodeAt(p-1)
        if(!node||node.childCount!==1||!node.firstChild?.isTextblock)return toast('请在只有一行内容的单元格里输入公式')
        const value=node.textContent
        ask('计算公式 · 首行为第 1 行',value.startsWith('=')?value:'',s=>{
          if(!s||ed.isDestroyed||node!==ed.state.doc.nodeAt(p-1))return
          ed.view.dispatch(ed.state.tr.insertText(s.startsWith('=')?s:'='+s,p+1,p+node.nodeSize-3))
        },'=SUM(A2:A5) 或 =AVERAGE(B2:B6)','应用')
      }],
      ['Hash','数字与货币格式…',()=>numberFormat(ed)],
      ['ChevronUp','按此列升序',()=>sortColumn(ed,1)],
      ['ChevronDown','按此列降序',()=>sortColumn(ed,-1)],null,
      ['Plus','下方添加行',()=>ed.chain().focus().addRowAfter().run()],
      ['Columns2','右侧添加列',()=>ed.chain().focus().addColumnAfter().run()],
      ['Minus','删除当前行',()=>ed.chain().focus().deleteRow().run()],
      ['Minus','删除当前列',()=>ed.chain().focus().deleteColumn().run()],
      ['Trash2','删除表格',()=>ed.chain().focus().deleteTable().run(),'','red']
    ])
  }
  function paintHits(ranges:{from:number,to:number}[],idx:number){
    const deco=ranges.map(({from,to},j)=>Decoration.inline(from,to,{class:j===idx?'match current':'match'}))
    ed.view.dispatch(ed.state.tr.setMeta(highlights,DecorationSet.create(ed.state.doc,deco)))
    $('.match.current',ed.view.dom)?.scrollIntoView({block:'center'})
  }
  function find(s:string,idx:number){
    const hits:number[]=[]
    if(s)ed.state.doc.descendants((n,pos)=>{
      if(!n.text)return
      let start=0
      while((start=n.text.toLowerCase().indexOf(s.toLowerCase(),start))!==-1){hits.push(pos+start);start+=s.length}
    })
    const cur=hits.length?(idx+hits.length)%hits.length:-1
    const deco=hits.map((start,j)=>Decoration.inline(start,start+s.length,{class:j===cur?'match current':'match'}))
    ed.view.dispatch(ed.state.tr.setMeta(highlights,DecorationSet.create(ed.state.doc,deco)))
    $('.match.current',ed.view.dom)?.scrollIntoView({block:'center'})
    return {index:cur+1,total:hits.length}
  }
  function flash(bid:string,words:string[]){
    const deco:Decoration[]=[]
    ed.state.doc.descendants((node,pos)=>{
      if(node.attrs.bid!==bid||!node.isTextblock)return
      const text=node.textBetween(0,node.content.size,'',' ').toLowerCase()
      for(const word of words){
        let at=0
        while(word&&(at=text.indexOf(word,at))>=0){
          deco.push(Decoration.inline(pos+1+at,pos+1+at+word.length,{class:'match current'}))
          at+=word.length
        }
      }
    })
    const set=DecorationSet.create(ed.state.doc,deco)
    ed.view.dispatch(ed.state.tr.setMeta(highlights,set))
    window.setTimeout(()=>{if(!ed.isDestroyed&&highlights.getState(ed.state)===set)ed.view.dispatch(ed.state.tr.setMeta(highlights,DecorationSet.empty))},2300)
  }
  return {ed,format,find,paintHits,flash,locate:(id:string)=>locate(ed,id),dispose(){
    hideSlash();stopPreview();unmount();handle.hidden=tools.hidden=true;ed.destroy()
  }}
}
