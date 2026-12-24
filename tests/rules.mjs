// Portable business rules, with no WebKit, filesystem library or OS calendar.
import {build} from 'esbuild'
import assert from 'node:assert/strict'
const result=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from './src/model'
  export * from './src/taskTree'
  export * from './src/today'
  export * from './src/tags'
  export * from './src/searchRules'
  export * from './src/frontmatter'
`},bundle:true,platform:'node',write:false,format:'esm'})
const rules=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const {taskBlock,identify,doc,fresh,taskIndex,dailyList,visibleRows,defaults,addChild,restoreParents,hasPendingChild,parseSpace,inlineTags,replaceTag,p}=rules
const today='2026-12-15',prior='2026-12-14',later='2026-12-16'
const dates=[{day:prior},{due:prior},{day:prior,due:later},{due:today},{day:today,due:today},{day:later},{},{day:later,due:today}]
const list={type:'taskList',content:dates.map((v,j)=>taskBlock(String(j),v))}
const note=fresh('date test','',identify(doc(list)))
const tasks=taskIndex([note])
const db={...rules.sample(),notes:[note],last:note.id}
const opt={...defaults,group:'none'}
const keys=items=>items.map(t=>rules.label(t.block))
const actual=visibleRows(tasks,'todayTasks',opt,new Set(),today).map(row=>row.t)
assert.deepEqual(keys(actual),['0','1','2','3','4','7'])
assert.deepEqual(dailyList(db,tasks,today,today),actual)
assert.deepEqual(keys(dailyList(db,tasks,prior,today)),['0','1','2'])
assert.deepEqual(keys(tasks.filter(t=>rules.matches(t,'lateTasks',today))),['1'])
assert.deepEqual(keys(tasks.filter(t=>rules.matches(t,'laterTasks',today,'deadline'))),['2'])
db.todayOrder=actual.map(t=>t.key).reverse()
db.taskViews={laterTasks:{group:'deadline',sort:'manual'}}
const reload=parseSpace(JSON.stringify(db))
assert.deepEqual(keys(dailyList(reload,taskIndex(reload.notes),today,today)),keys(actual).reverse())
assert.deepEqual(list.content.map(b=>b.attrs.plan),dates)
const parent=taskBlock('root',{repeat:'week',spawned:true})
const middle=addChild(parent,'child')
const leaf=addChild(middle,'leaf')
for(const t of [parent,middle])Object.assign(t.attrs,{checked:true,todo:{finishedAt:10,cancelled:true,tags:['保留']}})
assert.equal(hasPendingChild(parent),true)
assert.equal(restoreParents(doc(parent)),2)
assert.equal(restoreParents(doc(parent)),0)
assert.equal(parent.attrs.checked,false)
assert.equal(parent.attrs.plan.spawned,true)
assert.deepEqual(middle.attrs.todo,{tags:['保留']})
leaf.attrs.checked=true
middle.attrs.checked=true
assert.equal(hasPendingChild(parent),false)
const tags=fresh('#发布 例会','',doc({type:'paragraph',content:[
  {type:'text',text:'文案 #发'},{type:'text',text:'布/验收',marks:[{type:'bold'}]},
  {type:'text',text:' #发布',marks:[{type:'link',attrs:{href:'https://example.org/#发布'}}]}]},
  {...p('#发布'),type:'codeBlock'},p('https://example.org/#发布')))
replaceTag(tags,'发布','项目')
assert.deepEqual(inlineTags(tags),['项目','项目/验收'])
assert.equal(tags.body.content[0].content.at(-1).text,' #发布')
assert.equal(tags.body.content[1].content[0].text,'#发布')
assert.equal(tags.body.content[2].content[0].text,'https://example.org/#发布')
replaceTag(tags,'项目','')
assert.deepEqual(inlineTags(tags),[])
console.log('PASS date boundaries, durable ordering, legacy parent repair, rich tag boundaries')
