import type {Note,Workspace} from './model'

// A JSON flow sequence is valid YAML. Keep duplicate column names distinct,
// retain original types and quote dates and multiline strings unambiguously.
export function frontmatter(db:Workspace,n:Note,only?:string){
  const collections=(db.collections||[]).flatMap(c=>{
    const row=c.entries.find(e=>e.doc===n.id)
    if(!row||only&&c.id!==only)return []
    const fields=c.columns.map(f=>{
      const v=row.fields[f.id]??''
      let value:unknown=v
      if(f.type==='number'&&v!==''&&Number.isFinite(Number(v)))value=Number(v)
      if(f.type==='check')value=v==='✓'
      if(['multi','relation','block'].includes(f.type))try{value=JSON.parse(v||'[]')}catch{}
      return {name:f.name,type:f.type,value,format:f.format}
    })
    return [{name:c.name,id:c.id,fields}]
  })
  return collections.length?'---\nfolio_collections: '+JSON.stringify(collections)+'\n---\n\n':''
}
