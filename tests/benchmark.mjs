// Copy a signed development build and run the extra measurements in its temporary library.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
const original=process.argv[2]||'build/折页.app'
const path='build/PlannerBench.app'
execFileSync('ditto',[original,path])
const script=path+'/Contents/Resources/smoke.js'
const bench=readFileSync('tests/planner-performance.js','utf8')
const setup=`
window.doCommand('newTab')
document.querySelector('[data-folder] [data-cmd=folderMenu]').click()
Array.from(document.querySelectorAll('#popup .option')).find(b=>b.textContent.includes('新建子文件夹')).click()
document.querySelector('.dialog .field').value='二级文件夹'
document.querySelector('.dialog .primary').click()
window.doCommand('settings')
document.querySelector('[data-v=dark]').click()
window.doCommand('cancel')
await window.flushNotes()
`
writeFileSync(script,setup+bench+"\nreturn 'PASS PERF '+JSON.stringify(await benchmarkPlanner())")
execFileSync('codesign',['--force','--sign','-','--identifier','app.folio.localnotes',path])
