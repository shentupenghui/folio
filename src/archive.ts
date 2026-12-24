import type {Desk} from './main'
import {dayKey,nameOf,visit,uid,type Folder,type Note} from './model'
import {$,modal,dismiss,esc,native,toast,fail} from './ui'
import {folderChain} from './knowledge'
import {resolveBlock} from './transfers'
import {frontmatter} from './frontmatter'
import {printDoc,paperControls,paperSettings} from './print'

function paths(d:Desk,root:Folder|undefined,notes:Note[],ext:string){
  const dirs=new Map<string,string>(),files=new Map<string,string>(),used=new Set(['assets'])
  function take(prefix:string,title:string,suffix=''){
    const base=Array.from(title.normalize().replace(/[/\\:*?"<>|\u0000-\u001f]/g,'-').replace(/^[. ]+|[. ]+$/g,'')).slice(0,45).join('')||'未命名'
    let key=prefix+base+suffix
    for(let i=2;used.has(key.toLowerCase());i++)key=prefix+base+' '+i+suffix
    used.add(key.toLowerCase());return key
  }
  if(root)for(const folder of d.db.folders){
    const chain=folderChain(d.db,folder.id),at=chain.indexOf(root)
    if(at<0)continue
    let prefix=''
    for(const f of chain.slice(at+1)){
      if(!dirs.has(f.id))dirs.set(f.id,take(prefix,f.name))
      prefix=dirs.get(f.id)+'/'
    }
  }
  for(const n of notes){
    const prefix=dirs.has(n.folder)?dirs.get(n.folder)+'/':''
    files.set(n.id,take(prefix,root?nameOf(n):n.date||((n.parent&&d.get(n.parent)?.date)||'')+' '+nameOf(n),ext))
  }
  return {dirs,files}
}
function relative(from:string,to:string){
  const base=from.split('/').slice(0,-1),path=to.split('/')
  while(base.length&&base[0]===path[0]){base.shift();path.shift()}
  return '../'.repeat(base.length)+path.map(s=>encodeURIComponent(s).replaceAll('(','%28').replaceAll(')','%29')).join('/')
}
const md=(s:string)=>s.replace(/([\[\]\\])/g,'\\$1').replace(/\s+/g,' ')
let busy=false
export function archive(d:Desk,root?:Folder,collection?:{name:string,id:string,notes:Note[]}){
  if(busy)return
  const dates=d.live().flatMap(n=>n.date?[n.date]:[]).sort()
  const panel=modal(`<h2>${collection?'导出「'+esc(collection.name)+'」的 '+collection.notes.length+' 条记录':root?'导出「'+esc(root.name)+'」':'按日期导出日记'}</h2>
    ${root||collection?'':`<label>开始日期<input type="date" id="fromDay" value="${esc(dates[0]||dayKey())}"></label><label>结束日期<input type="date" id="toDay" value="${esc(dates.at(-1)||dayKey())}"></label><label><input id="includeMeetings" type="checkbox">包含会议子页和附件</label>`}
    <select id="archiveType" aria-label="文件格式"><option value="md">Markdown ＋ 附件</option><option value="textbundle">TextBundle</option><option value="pdf">每篇一份 PDF ＋ 附件</option></select>
    ${paperControls}<label id="includeFields">包含合集属性（YAML）<input type="checkbox" checked></label>
    <p>${collection?'仅当前筛选结果。':root?'包含子文件夹。':'按本地日期，包含起止两天。'}导出到新目录，范围外的文档链接会打开折页。</p>
    <footer><button data-cmd="cancel">取消</button><button class="primary">选择位置…</button></footer>`,'arrange')
  const format=$<HTMLSelectElement>('#archiveType',panel)
  const configure=()=>{$('.paper-options',panel).hidden=format.value!=='pdf';$('#includeFields',panel).hidden=format.value==='pdf'}
  format.onchange=configure;configure()
  $('.primary',panel).onclick=async()=>{
    const pdf=paperSettings(panel),properties=$<HTMLInputElement>('#includeFields input',panel).checked
    const value=(id:string)=>$<HTMLInputElement>('#'+id,panel).value
    const type=value('archiveType'),start=root||collection?'':value('fromDay'),end=root||collection?'':value('toDay')
    if(!root&&!collection&&(!start||!end||start>end))return toast('请检查日期范围',true)
    const notes=collection?.notes||d.live().filter(n=>root?folderChain(d.db,n.folder).includes(root):n.date&&n.date>=start&&n.date<=end)
    if(!root&&!collection&&$<HTMLInputElement>('#includeMeetings',panel).checked){
      const journals=new Set(notes.map(n=>n.id))
      notes.push(...d.live().filter(n=>n.meeting&&n.parent&&journals.has(n.parent)&&!journals.has(n.id)))
    }
    if(!notes.length&&!root)return toast(collection?'当前筛选没有匹配的条目':'所选日期没有日记')
    const {dirs,files}=paths(d,root,notes,'.'+type)
    dismiss()
    if(busy)return
    let started=false,cancel=false
    const banner=document.createElement('div'),app=$('#app'),original=d.page
    const db=d.db
    busy=true
    try{
      if(!await d.flushNotes())throw Error('请先保存文档')
      if(!await native('beginBatch',collection?.name||root?.name||'日记 '+start+' – '+end))return
      started=true
      banner.id='exportProgress';banner.innerHTML='<div><strong></strong><button>取消导出</button></div>'
      document.body.append(banner);app.inert=true
      $('button',banner).onclick=()=>cancel=true
      for(const dir of dirs.values())await native('batchFolder',dir)
      const copied=new Set<string>(),index:string[]=[],refs=new Map<string,Set<string>>()
      for(const note of notes)visit(note.body,b=>{
        if(b.type!=='noteLink'||!b.attrs?.block)return
        const loc=resolveBlock(db,b.attrs.target,b.attrs.block)
        if(!refs.has(loc.target))refs.set(loc.target,new Set())
        refs.get(loc.target)!.add(loc.block)
      })
      for(const [j,n] of notes.entries()){
        if(cancel||db!==d.db)break
        $('strong',banner).textContent='正在导出 '+(j+1)+' / '+notes.length
        if(type==='pdf'||!d.ed)d.previewPage(n.id)
        const file=files.get(n.id)!,bundle=type==='textbundle',path=bundle?file+'/text.md':file
        const media=new Map<string,string>(),tokens=new Map<string,string>(),links:string[]=[]
        const asset=(url:string)=>{
          if(!/^folio-(file|image):\/\/local\/[\w.-]+$/.test(url))return ''
          const to=(bundle?file+'/':'')+'assets/'+url.split('/').at(-1)
          media.set(url,to);return relative(path,to)
        }
        const token=(value:string)=>{const key='FOLIO'+uid().replaceAll('-','');tokens.set(key,value);return key}
        const body=structuredClone(n.body)
        const cover=asset(n.cover||'')
        visit(body,b=>{
          const a=b.attrs
          if(!a)return
          if(a.image)asset(a.image)
          if(b.type==='image'){a.src=asset(a.src)||a.src;return}
          if(b.type==='attachment'||b.type==='pdfRef'){
            const link=asset(a.src)
            if(link)Object.assign(b,{type:'text',text:token('['+md(a.name||'附件')+']('+link+(a.page?'#page='+a.page:'')+')')})
          }else if(b.type==='pageCard'||b.type==='noteLink'){
            const {target,block}=resolveBlock(db,a.target,a.block)
            const to=files.get(target)
            const link=to?relative(path,to+(bundle?'/text.md':''))+(block&&type!=='pdf'?'#block-'+encodeURIComponent(block):''):
              'folio-notes://open?id='+encodeURIComponent(target)+(block?'&block='+encodeURIComponent(block):'')
            const label=md(nameOf(d.get(target)))
            links.push('- ['+label+']('+(to?relative('目录.md',to):link)+')')
            Object.assign(b,{type:'text',text:token('['+label+']('+link+')')})
          }
        })
        for(const [url,to] of media)if(!copied.has(to)){
          await native('batchMedia',url,{path:to});copied.add(to)
        }
        if(type==='pdf'){
          await printDoc(n,'pdf',file,pdf)
          index.push('## ['+md(nameOf(n))+']('+relative('目录.md',file)+')',
            ...[...media.values()].map(p=>'- [附件]('+relative('目录.md',p)+')'),...links)
        }else{
          // Use the editor's serializer for rich content. Add anchors only for referenced blocks.
          const referenced=refs.get(n.id)
          if(referenced)body.content=(body.content||[]).flatMap(top=>{
            const anchors:string[]=[]
            visit(top,b=>{if(referenced.has(b.attrs?.bid))anchors.push('<a id="block-'+encodeURIComponent(b.attrs?.bid)+'"></a>')})
            return anchors.length?[{type:'paragraph',content:[{type:'text',text:token(anchors.join(''))}]},top]:[top]
          })
          let text=d.ed!.markdown!.serialize(body)
          if(n.eventInfo)text=md(n.eventInfo.details)+'\n\n'+text
          text=text.replace(/FOLIO[a-f0-9]{32}/g,key=>tokens.get(key)||key)
          await native('batchPage',(properties?frontmatter(db,n,collection?.id):'')+'# '+md(nameOf(n))+'\n\n'+(cover?'![封面]('+cover+')\n\n':'')+text,{path})
        }
      }
      if(cancel||db!==d.db)return toast('已取消导出')
      if(type==='pdf')await native('batchPage',index.join('\n\n'),{path:'目录.md'})
      const output=await native('endBatch','save')
      started=false
      toast('已导出 '+notes.length+' 篇 · '+output,false,5000)
    }catch(e){fail(e)}
    finally{
      if(started)await native('endBatch','cancel').catch(()=>{})
      banner.remove();app.inert=false;busy=false
      if(db===d.db&&d.page!==original)d.previewPage(original)
    }
  }
}
