import type {Desk} from './main'
import {dayKey,nameOf} from './model'
import {$,dismiss,esc,modal,toast,native} from './ui'
import {inboxNote} from './taskTree'
import {newJournal} from './design'
import {p,identify} from './model'

export const systemLink=(id:string,bid?:string)=>'folio-notes://open?id='+encodeURIComponent(id)+(bid?'&block='+encodeURIComponent(bid):'')
export function receiveActions(d:Desk){
  const queue:string[]=[]
  let waiting=false
  const drain=()=>{
    if(!queue.length||waiting)return
    if(!$('#layer').hidden||$('#exportProgress')){
      waiting=true;setTimeout(()=>{waiting=false;drain()},250);return
    }
    const raw=queue.shift()!
    try{
      const url=new URL(raw),q=url.searchParams
      if(raw.length>32768||url.protocol!=='folio-notes:')return
      if(url.hostname==='open'){
        const id=q.get('id'),title=q.get('title')
        const hits=d.live().filter(n=>id?n.id===id:nameOf(n)===title)
        if(!id&&hits.length!==1)return toast(hits.length?'同名文档不止一篇，请复制文档链接':'找不到文档',true)
        return d.jump(id||hits[0].id,q.get('block')||'')
      }
      const task=url.hostname==='task',text=q.get('text')?.trim()
      if(!text||(!task&&url.hostname!=='daily'))return toast('缺少要写入的内容',true)
      const panel=modal(`<h2>${task?'添加到任务收件箱':'追加到今天的日记'}？</h2><p class="external-preview">${esc(text)}</p>
        <footer><button data-cmd="cancel">取消</button><button class="primary">${task?'新建任务':'追加'}</button></footer>`,'arrange')
      $('.primary',panel).onclick=()=>{
        dismiss()
        if(task){
          const n=inboxNote(text.replace(/\s*\n\s*/g,' '))
          d.db.notes.unshift(n);d.persist(n);d.go('tasks');$('.tasktabs [data-cmd=taskInbox]')?.click();toast('任务已加入收件箱')
        }else{
          const date=dayKey(),n=d.live().find(n=>n.date===date)||newJournal(d.db,date)
          if(!d.get(n.id))d.db.notes.unshift(n)
          n.body.content!.push(...text.split(/\r?\n/).map(s=>p(s)))
          identify(n.body);d.persist(n);d.go(n.id)
        }
      }
    }catch{toast('无法识别的折页链接',true)}
    finally{if(queue.length)setTimeout(drain,0)}
  }
  return (actions:string[])=>{queue.push(...actions.slice(0,32));drain()}
}

const actions=[
  ['新建任务','任务名称','task?text='],
  ['追加到今天','今日笔记内容','daily?text='],
  ['打开文档','文档的完整标题','open?title=']
]
// Input is read as data. Never interpolate the user's note into shell or JavaScript code.
export function shortcutScript(j:number){
  const [,prompt,path]=actions[j]
  return `url=$(/usr/bin/osascript -l JavaScript -e '
ObjC.import("Foundation")
const app = Application.currentApplication()
app.includeStandardAdditions = true
const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)).trim()
const input = text || app.displayDialog("${prompt}", {defaultAnswer: ""}).textReturned
"folio-notes://${path}" + encodeURIComponent(input)
') && /usr/bin/open "$url"`
}
export function shortcutHelp(){
  const panel=modal(`<h2>快捷指令</h2><p>在 Mac 的「快捷指令」中新建指令，添加「运行 Shell 脚本」，选择 zsh 并将输入传递到标准输入。复制下面的脚本并粘贴到该操作中。没有输入时会弹出输入框。</p>
    ${actions.map(([title,,path],j)=>`<div class="shortcut-row"><span>${title}<small>folio-notes://${path}</small></span><button data-script="${j}">复制脚本</button></div>`).join('')}
    <p>写入前折页会请你确认。打开重名文档时，可在该文档的更多菜单中复制链接，直接用「打开 URL」操作。</p>
    <footer><button data-cmd="cancel">完成</button></footer>`,'arrange')
  panel.querySelectorAll<HTMLButtonElement>('[data-script]').forEach((b,j)=>b.onclick=async()=>{
    await native('copyRef',shortcutScript(j));toast('已复制「'+actions[j][0]+'」脚本')
  })
}
