import type {Editor,JSONContent} from '@tiptap/core'
import {Plugin,PluginKey} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {closeHistory} from '@tiptap/pm/history'
import type {Node as PNode} from '@tiptap/pm/model'
import { $, btn, ask, menu, toast, native, type Item, type Anchor } from './ui'
import {remindBlock} from './reminders'
import {textOf,identify,doc,uid,type Note} from './model'

type Host={moveBlocks?:(ids:string[])=>void,converted?:()=>void,id:string,child:(title:string,body?:JSONContent)=>Note,card:(pos:number)=>void}
type Row={pos:number,el:HTMLElement,node:PNode,id:string}
export function mountBlocks(ed:Editor,host:Host,slash:()=>void){
  const handle=$('#handle'),scroll=$('#scroll'),line=$('#line'),bar=$('#selection')
  const key=new PluginKey<Set<string>>('picked')
  const get=()=>key.getState(ed.state)||new Set<string>()
  let anchor='',hover='',dragging=false
  const all=()=>{
    const blocks:Row[]=[]
    ed.state.doc.forEach((node,pos)=>{
      const el=ed.view.nodeDOM(pos)
      if(el instanceof HTMLElement)blocks.push({pos,node,el,id:node.attrs.bid})
    })
    return blocks
  }
  const selected=()=>all().filter(b=>get().has(b.id))
  function paint(){
    const count=get().size
    bar.hidden=!count
    if(count)bar.innerHTML=`<b>已选 ${count} 块</b>${btn('ArrowUp','up','整体上移',16)}${btn('ArrowDown','down','整体下移',16)}${btn('Copy','dup','复制选中块',16)}${host.moveBlocks?btn('FolderInput','moveBlocks','移动到已有文档',16):''}<button data-cmd="fold">组合折叠</button><button data-cmd="convert">转为子页面</button>${btn('Trash2','delete','删除选中块',16)}${btn('X','clear','取消选择',16)}`
  }
  ed.registerPlugin(new Plugin<Set<string>>({
    key,
    state:{init:()=>new Set(),apply:(tr,old)=>tr.getMeta(key)??(tr.docChanged?new Set():old)},
    props:{decorations(state){
      const chosen=key.getState(state)
      if(!chosen?.size)return DecorationSet.empty
      const list:Decoration[]=[]
      state.doc.forEach((n,p)=>{if(chosen.has(n.attrs.bid))list.push(Decoration.node(p,p+n.nodeSize,{class:'picked'}))})
      return DecorationSet.create(state.doc,list)
    }},
    view(){return {update:paint,destroy(){bar.hidden=true}}}
  }))
  function select(ids:string[]){
    if(!ed.isDestroyed)ed.view.dispatch(ed.state.tr.setMeta(key,new Set(ids)).setMeta('addToHistory',false))
  }
  function pick(row:Row,range:boolean){
    const ids=all().map(r=>r.id),j=ids.indexOf(row.id),a=ids.indexOf(anchor)
    if(range&&a>=0)return select(ids.slice(Math.min(a,j),Math.max(a,j)+1))
    anchor=row.id
    const set=new Set(get())
    set.has(row.id)?set.delete(row.id):set.add(row.id)
    select([...set])
  }
  function apply(next:PNode[],keep:string[]=[]){
    const tr=closeHistory(ed.state.tr)
    tr.replaceWith(0,tr.doc.content.size,next.length?next:[ed.schema.nodes.paragraph.create({bid:uid()})])
    ed.view.dispatch(tr.setMeta(key,new Set(keep)))
    handle.hidden=true
  }
  function reorder(before:number,rows:Row[]){
    const source=all(),moving=new Set(rows.map(b=>b.id))
    const remaining=source.filter(b=>!moving.has(b.id))
    const index=remaining.filter(b=>b.pos<before).length
    remaining.splice(index,0,...rows)
    if(remaining.every((b,j)=>b.id===source[j].id))return
    apply(remaining.map(r=>r.node),get().size?rows.map(b=>b.id):[])
  }
  function action(op:string,rows:Row[]){
    if(op==='clear')return select([])
    if(!rows.length||ed.isDestroyed)return
    const source=all(),targets=new Set(rows.map(b=>b.id)),first=rows[0],last=rows[rows.length-1]
    const nodes=rows.map(b=>b.node)
    const combine=(replacement:PNode[])=>apply(source.flatMap(b=>b.id===first.id?replacement:targets.has(b.id)?[]:[b.node]))
    if(op==='select'){anchor=first.id;select([first.id]);return}
    if(op==='moveBlocks')return host.moveBlocks?.(rows.map(r=>r.id))
    if(op==='delete')return combine([])
    if(op==='dup'){
      const body=identify(doc(...nodes.map(n=>n.toJSON())),true)
      const clones=body.content!.map(c=>ed.schema.nodeFromJSON(c))
      return apply(source.flatMap(b=>b.id===last.id?[b.node,...clones]:[b.node]))
    }
    if(op==='up'||op==='down'){
      const sibling=op==='up'?source.filter(b=>b.pos<first.pos).pop():source.find(b=>b.pos>last.pos)
      if(sibling)reorder(sibling.pos+(op==='down'?sibling.node.nodeSize:0),rows)
      return
    }
    if(op==='ungroup'){
      const content:PNode[]=[]
      first.node.forEach(n=>content.push(n))
      return combine(content)
    }
    if(op==='convert'){
      const body=doc(...nodes.map(n=>n.toJSON()))
      const title=first.node.attrs.label||textOf(body.content![0]).trim().slice(0,48)
      return ask('转为子页面',title||'新页面',value=>{
        if(!value||ed.isDestroyed)return
        const child=host.child(value,identify(body))
        combine([ed.schema.nodes.pageCard.create({target:child.id,bid:uid(),tint:'sky'})])
        if(host.converted)host.converted();else toast('已将所选内容移入子页面')
      },'页面标题','创建子页面')
    }
    if(op==='fold'){
      return ask('组合为折叠块','',value=>{
        if(!ed.isDestroyed)combine([ed.schema.nodes.fold.create({label:value||'折叠内容',bid:uid()},nodes)])
      },'折叠标题','组合')
    }
    if(op==='callout')return combine([ed.schema.nodes.callout.create({bid:uid()},nodes)])
    if(op==='insert'){
      const after=last.pos+last.node.nodeSize
      ed.chain().focus().insertContentAt(after,{type:'paragraph',content:[{type:'text',text:'/'}]}).setTextSelection(after+2).run()
      requestAnimationFrame(slash)
    }
  }
  function openMenu(at:Anchor,row:Row){
    const rows=get().has(row.id)?selected():[row]
    const item=(cmd:string)=>()=>action(cmd,rows)
    const type=row.node.type.name,extra:Item[]=[]
    if(rows.length===1){
      extra.push(['Link','复制块链接',async()=>{await native('copyRef','folio-notes://open?id='+encodeURIComponent(host.id)+'&block='+encodeURIComponent(row.id));toast('已复制，可粘贴到其他文档')}])
      if('remindAt' in row.node.attrs)extra.push(['Bell',row.node.attrs.remindAt?'编辑段落提醒':'添加段落提醒',()=>remindBlock(ed,row.id)])
      if(['paragraph','heading','codeBlock'].includes(type)){
        extra.push(['Type','转换块类型',()=>menu(at,[
          ['Type','正文',()=>ed.chain().focus().setTextSelection(row.pos+1).setParagraph().run()],
          ...([1,2,3] as const).map(level=>['Heading'+level,level+' 级标题',()=>ed.chain().focus().setTextSelection(row.pos+1).setHeading({level}).run()] as Item),
          ['Code','代码块',()=>ed.chain().focus().setTextSelection(row.pos+1).setCodeBlock().run()]
        ])])
      }
      if(type==='pageCard')extra.push(['Palette','卡片设计',()=>host.card(row.pos)])
      if(type==='fold'||type==='callout')extra.push(['Rows3','取消组合',item('ungroup')])
      if(type==='callout'||type==='horizontalRule'){
        const isBox=type==='callout'
        const options=isBox?[['honey','灵感'],['sky','信息'],['mint','完成'],['rose','重要']]:[['plain','细线'],['dots','圆点'],['stars','星光'],['wave','波纹']]
        extra.push(['Palette','更改样式',()=>menu(at,options.map(([id,title])=>['Palette',title,()=>{
          ed.view.dispatch(ed.state.tr.setNodeAttribute(row.pos,isBox?'tone':'motif',id))
        }] as Item))])
      }
    }
    menu(at,[
      ['SquareCheck',rows.length>1?'取消多选':'选择内容块',item(get().has(row.id)?'clear':'select'),'⌘ 点按'],
      ['Plus','下方插入',item('insert')],...extra,
      ['ChevronsUpDown','组合为折叠块',item('fold')],
      ['TextQuote','组合为提示框',item('callout')],
      ['FilePlus2','转为子页面',item('convert')],null,
      host.moveBlocks?['FolderInput','移动到已有文档…',item('moveBlocks')]:null,
      ['Copy','复制内容块',item('dup')],
      ['Trash2','删除内容块',item('delete'),'','red']
    ])
  }
  function keys(e:KeyboardEvent){
    if(ed.isDestroyed||!get().size||!$('#layer').hidden||!$('#popup').hidden||e.isComposing)return
    if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)return
    const op=e.key==='Escape'?'clear':['Delete','Backspace'].includes(e.key)?'delete':e.altKey&&e.key==='ArrowUp'?'up':e.altKey&&e.key==='ArrowDown'?'down':''
    if(op){e.preventDefault();e.stopPropagation();action(op,selected())}
  }
  function clickOutside(e:MouseEvent){
    const el=e.target as Element
    if(el.closest('#handle,#selection,#popup,#layer')||!get().size)return
    if(el.closest('.tiptap')&&(e.shiftKey||e.metaKey)) {
      const row=all().find(r=>r.el.contains(el))
      if(row){e.preventDefault();e.stopPropagation();pick(row,e.shiftKey);return}
    }
    select([])
  }
  document.addEventListener('keydown',keys,true)
  document.addEventListener('mousedown',clickOutside,true)
  bar.onmousedown=e=>e.preventDefault()
  bar.onclick=e=>{
    const b=(e.target as Element).closest<HTMLElement>('[data-cmd]')
    if(b){e.stopPropagation();action(b.dataset.cmd!,selected())}
  }
  handle.innerHTML=btn('Plus','addblock','插入内容块',16)+btn('GripVertical','drag','拖动排序 · ⌘ 点按多选 · ⇧ 点按连续选择',17)
  scroll.onmousemove=e=>{
    if(dragging||ed.isDestroyed||!$('#popup').hidden)return
    const rect=ed.view.dom.getBoundingClientRect()
    if(e.clientX<rect.left-62||e.clientX>rect.right+22){handle.hidden=true;return}
    const row=all().find(({el})=>{
      const r=el.getBoundingClientRect()
      return e.clientY>=r.top-4&&e.clientY<=r.bottom+4&&(!el.matches('section')||e.clientX<=r.right+6)
    })
    if(!row){handle.hidden=true;return}
    const r=row.el.getBoundingClientRect()
    // Keep the handle in reach when crossing an adjacent tile to its left.
    if(e.clientX>=rect.left||!hover||handle.hidden)hover=row.id
    handle.style.top=(r.top+Math.min(6,Math.max(0,(r.height-24)/2)))+'px'
    handle.style.left=(rect.left-49)+'px'
    handle.hidden=r.top<49
  }
  handle.onmousedown=e=>{
    e.preventDefault()
    const b=(e.target as Element).closest<HTMLElement>('button')
    const row=all().find(r=>r.id===hover)
    if(!b||!row)return
    if(b.dataset.cmd==='addblock')return action('insert',[row])
    if(e.metaKey||e.shiftKey||e.ctrlKey)return pick(row,e.shiftKey)
    if(!get().has(row.id)){anchor=row.id;select([])}
    const rows=get().has(row.id)?selected():[row]
    let before=row.pos
    function move(ev:MouseEvent){
      if(ed.isDestroyed||(!dragging&&Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<4))return
      dragging=true;rows.forEach(r=>r.el.classList.add('dragging'))
      const rect=ed.view.dom.getBoundingClientRect()
      const target=all().find(({el})=>{
        const a=el.getBoundingClientRect()
        if(el.matches('.page-card')&&ev.clientY>=a.top&&ev.clientY<=a.bottom)return ev.clientX<a.left+a.width/2
        return ev.clientY<a.top+a.height/2
      })
      before=target?.pos??ed.state.doc.content.size
      const to=target?.el.getBoundingClientRect()
      const sideways=target?.el.matches('.page-card')&&to&&ev.clientY>=to.top
      Object.assign(line.style,{left:((sideways?to.left-4:rect.left))+'px',width:(sideways?3:rect.width)+'px',height:(sideways?to.height:3)+'px',top:((to?.top??rect.bottom)-3)+'px'})
      line.hidden=false
      if(ev.clientY<90)scroll.scrollTop-=14
      if(ev.clientY>innerHeight-40)scroll.scrollTop+=14
    }
    function release(){
      document.removeEventListener('mousemove',move)
      line.hidden=true;rows.forEach(r=>r.el.classList.remove('dragging'))
      if(ed.isDestroyed)return
      if(!dragging)return openMenu(handle,row!)
      dragging=false;reorder(before,rows)
    }
    document.addEventListener('mousemove',move)
    document.addEventListener('mouseup',release,{once:true})
  }
  function context(e:MouseEvent){
    const el=e.target as Element
    if(el.closest('td,th')||!ed.state.selection.empty&&!get().size)return
    const row=all().find(b=>b.el.contains(el))
    if(!row)return
    e.preventDefault()
    openMenu({left:e.clientX,top:e.clientY,bottom:e.clientY},row)
  }
  ed.view.dom.addEventListener('contextmenu',context)
  return ()=>{
    document.removeEventListener('mousedown',clickOutside,true)
    document.removeEventListener('keydown',keys,true)
    ed.view.dom.removeEventListener('contextmenu',context)
    bar.hidden=true;handle.onmousedown=null;scroll.onmousemove=null
  }
}
