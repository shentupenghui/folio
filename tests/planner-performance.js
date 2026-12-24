// Run only in a disposable --self-test workspace, with tests/benchmark.mjs.
// Time real click handling through synchronous style resolution and layout.
// This is not a monitor refresh rate or GPU frame-time measurement.
async function benchmarkPlanner(){
  const find=s=>document.querySelector(s)
  const press=s=>{
    const b=find(s)
    if(!b)throw new Error('Missing performance target '+s)
    b.click()
  }
  const settle=()=>find('#scroll').lastElementChild.getBoundingClientRect().height
  const time=async (name,act,prepare=()=>{})=>{
    const samples=[]
    for(let j=-2;j<20;j++){
      prepare(j);settle()
      const t=performance.now()
      act(j)
      settle()
      if(j>=0)samples.push(performance.now()-t)
      if(j===9)await new Promise(r=>setTimeout(r,1))
    }
    samples.sort((a,b)=>a-b)
    return [name,...[9,18,19].map(j=>+samples[j].toFixed(2))]
  }
  const openTasks=()=>press('.row[data-id=tasks]')
  const openCal=()=>press('.row[data-id=days]')
  const measure=async()=>{
    const report=[]
    openTasks();window.doCommand('pending')
    report.push(await time('tasks',openTasks,openCal))
    report.push(await time('filter',j=>press(j%2===0?'[data-cmd=pending]':'[data-cmd=todayTasks]')))
    window.doCommand('pending')
    report.push(await time('picker',()=>press('[data-plan]'),()=>window.doCommand('cancel')))
    window.doCommand('cancel')
    report.push(await time('check',()=>press('[data-task]')))
    report.push(await time('calendar',openCal,openTasks))
    press('#goToday')
    report.push(await time('day',j=>press('.dates button:not(.outside)[data-day$="'+(j%2===0?'02':'03')+'"]')))
    report.push(await time('month',j=>press(j%2===0?'#prevMonth':'#nextMonth')))
    return report
  }
  const dates=j=>{
    const d=new Date()
    d.setDate(d.getDate()+j)
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  }
  const seed=async (count,start=0)=>{
    const children=Array.from({length:count},(_,j)=>({
      id:crypto.randomUUID(),date:dates(-j-50-start),title:'周计划 '+j,modified:Date.now(),folder:'',
      body:{type:'doc',content:[{type:'taskList',content:Array.from({length:10},(_,k)=>({
        type:'taskItem',attrs:{checked:false,plan:{day:dates((j*10+k)%61-30)}},
        content:[{type:'paragraph',content:[{type:'text',text:'核对项目时间与资料 '+j+'-'+k}]}]
      }))}]}
    }))
    const snap=JSON.parse(await window.owner({op:'snapshot'}))
    const note=snap.notes.find(n=>!n.date&&!n.deleted)
    const result=JSON.parse(await window.owner({op:'commit',id:note.id,title:note.title,body:note.body,base:JSON.stringify([note.title,note.body]),children}))
    if(!result.ok)throw new Error(result.error)
  }
  // Keep the same fixture for each scenario, including time-sensitive filters.
  window.doCommand('calendar')
  if(find('#hideEvents'))press('#hideEvents')
  await seed(10)
  const standard=await measure()
  await seed(90,10)
  const large=await measure()
  const extra=[]
  window.doCommand('today')
  extra.push(await time('journal',()=>window.doCommand('today'),openTasks))
  const target=window.doCommand('new')
  const chooseMove=()=>{
    openTasks();window.doCommand('pending')
    press('.planrow [data-op=select]');press('[data-bulk=move]')
    find('#moveTo').value=target.id
  }
  extra.push(await time('move',()=>press('.arrange .primary'),j=>{
    if(j!==-2)press('#undoChange')
    chooseMove()
  }))
  press('#undoChange')
  extra.push(await time('undoMove',()=>press('#undoChange'),()=>{chooseMove();press('.arrange .primary')}))
  const frames={}
  // Count display callbacks in a visible WKWebView. Never substitute timers for frames.
  const runFrames=async (name,action)=>{
    if(document.hidden){frames[name]='occluded';return}
    const stamps=[]
    await new Promise(resolve=>{
      let stopped=false
      const timer=setTimeout(()=>{stopped=true;resolve()},4500)
      const frame=()=>{
        if(stopped)return
        if(document.hidden||stamps.length===97){clearTimeout(timer);resolve();return}
        stamps.push(performance.now())
        action(stamps.length)
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    if(stamps.length<97){frames[name]='interrupted';return}
    const deltas=stamps.slice(1).map((t,j)=>t-stamps[j]).sort((x,y)=>x-y)
    frames[name]={median:deltas[47],p95:deltas[91],max:deltas[95],over33:deltas.filter(n=>n>33).length}
  }
  openTasks();window.doCommand('pending')
  await runFrames('scroll',j=>{find('#scroll').scrollTop+=j<=76?52:-52})
  if(frames.scroll!=='occluded'&&frames.scroll!=='interrupted'&&document.querySelectorAll('[data-task]').length<=40)throw Error('Scrolling did not load the next page')
  find('#scroll').scrollTop=0
  await runFrames('filters',j=>{if(j%5===0)press(j%10===0?'[data-cmd=pending]':'[data-cmd=todayTasks]')})
  if(!document.hidden){
    await new Promise(r=>setTimeout(r,320))
    const lens=find('.task-lens'),active=find('.tasktabs [aria-pressed=true]')
    if(lens&&Math.abs(lens.getBoundingClientRect().left-active.getBoundingClientRect().left)>1)throw Error('Task filter did not settle')
  }
  openCal()
  await runFrames('dates',j=>{if(j%3===0)press('.dates button:not(.outside)[data-day$="'+(j%6===0?'02':'03')+'"]')})
  // Measure a clean, indexed library through the actual asynchronous search bridge.
  await window.flushNotes()
  const searches=[]
  for(let j=-2;j<20;j++){
    const t=performance.now()
    window.doCommand('search')
    const input=find('.global-find input')
    input.value='核对项目时间与资料'
    await input.oninput()
    const hit=find('.global-find [data-hit]')
    if(!hit?.textContent.includes('1 / 10'))throw Error('Search returned wrong hit count')
    hit.getBoundingClientRect()
    if(j>=0)searches.push(performance.now()-t)
    window.doCommand('cancel')
  }
  searches.sort((a,b)=>a-b)
  const search={median:searches[9],p95:searches[18],max:searches[19]}
  window.doCommand('today')
  if(!await window.flushNotes())throw new Error('Planner test failed to save')
  // Simulate an external sync while the current editor is accepting input.
  const post=(action,value='')=>window.webkit.messageHandlers.folio.postMessage({action,value})
  const before=JSON.parse(await post('load'))
  const targets=before.notes.filter(n=>n.title.startsWith('周计划 ')).slice(0,12)
  if(targets.length!==12)throw Error('Missing folder benchmark fixtures')
  await post('scanFolder')
  await Promise.all(targets.map(n=>post('testConflict',n.id)))
  const expand=find('.day-list .more-agenda')
  if(!expand||document.querySelectorAll('.day-list > .day-entry').length!==24)throw Error('Unbounded daily rendering')
  expand.click()
  if(document.querySelectorAll('.day-list > .day-entry').length<400)throw Error('Missing rolled tasks')
  press('.day-list .more-agenda')
  const scan=post('scanFolder')
  const editor=find('#body .tiptap')
  editor.focus()
  const typed='目录变化时继续输入'
  if(!document.execCommand('insertText',false,typed)||!editor.innerText.includes(typed))throw Error('Concurrent typing failed')
  // Finish the input event before dispatching the next independent button click.
  // WebKit delivers the editor mutation observer at the microtask checkpoint.
  await Promise.resolve()
  openTasks()
  press('[data-cmd=todayTasks]')
  openCal()
  press('.dates button:not(.outside)[data-day$="02"]')
  const detected=await scan
  if(detected.updated!==12)throw Error('External changes missed')
  window.doCommand('today')
  const persisted=await window.flushNotes()&&JSON.parse(await post('load')).notes.find(n=>n.id===before.last)
  if(!persisted||!JSON.stringify(persisted.body).includes(typed)||!find('#body .tiptap').innerText.includes(typed))throw Error('Lost typing during scan')
  return {standard,large,extra,frames,search,folder:detected.updated}
}
