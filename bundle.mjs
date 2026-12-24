import {build} from "esbuild"
import {mkdirSync, copyFileSync, readFileSync, existsSync, writeFileSync} from "node:fs"
import {dirname} from "node:path"
const outdir = "build/web"
mkdirSync(outdir, {recursive:true})
const result = await build({
  entryPoints:{main:"src/entry.ts"}, bundle:true, minify:true, outdir, target:"safari16",
  legalComments:"eof", logLevel:"info", charset:"utf8", metafile:true
})
const mathCSS=readFileSync('node_modules/katex/dist/katex.min.css','utf8').replace(/src:url\((fonts\/[^)]+\.woff2)\)[^}]+/g,(_,file)=>
  'src:url(data:font/woff2;base64,'+readFileSync('node_modules/katex/dist/'+file).toString('base64')+') format("woff2")')
const mathLicense=readFileSync('node_modules/katex/LICENSE','utf8')
writeFileSync(outdir+'/math.css','/* '+mathLicense+' */\n'+mathCSS)
copyFileSync('node_modules/mermaid/dist/mermaid.min.js',outdir+'/mermaid.min.js')
const notices=new Map([['mermaid','mermaid '+JSON.parse(readFileSync('node_modules/mermaid/package.json','utf8')).version+'\n'+readFileSync('node_modules/mermaid/LICENSE','utf8')]])
for (const path of Object.keys(result.metafile.inputs)) {
  if(!path.startsWith("node_modules/"))continue
  let dir=dirname(path)
  while(dir!=="."&&!existsSync(dir+"/package.json")) dir=dirname(dir)
  const {name,version}=JSON.parse(readFileSync(dir+"/package.json","utf8"))
  if(!name||notices.has(name)) continue
  const license=["LICENSE","LICENSE.md","LICENSE.txt","LICENSE-MIT"].find(f=>existsSync(dir+"/"+f))
  if(license)notices.set(name, name+" "+version+"\n"+readFileSync(dir+"/"+license,"utf8"))
}
writeFileSync("build/ThirdPartyNotices.txt",[...notices.values()].join("\n\n"))
for (const file of ["src/index.html", "src/style.css", "src/studio.css","src/workspace.css","src/plus.css","src/taskPicker.css","src/planning.css", "src/tasks.css", "src/studio12.css", "src/release13.css", "src/release14.css","src/release15.css", "assets/kyoto.png", "assets/brand.svg"])
  copyFileSync(file, outdir + "/" + file.split("/").pop())
