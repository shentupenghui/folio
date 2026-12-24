import {Node,InputRule} from '@tiptap/core'
import {dateQuery} from './quickOpen'

export const DateMention=Node.create({
  name:'dateMention',group:'inline',inline:true,atom:true,selectable:false,
  addAttributes:()=>({date:{default:'',parseHTML:el=>el.dataset.date}}),
  parseHTML:()=>[{tag:'span[data-date].mention'}],
  renderHTML:({node})=>['span',{class:'mention','data-date':node.attrs.date,contenteditable:'false'},'@'+node.attrs.date],
  renderText:({node})=>'@'+node.attrs.date,
  renderMarkdown:node=>'@'+node.attrs?.date,
  addInputRules(){
    return [new InputRule({
      find:/@(今天|明天|昨天|\d{4}-\d\d-\d\d)$/,
      handler:({state,range,match})=>{
        const date=dateQuery(match[1])
        if(!date||state.doc.resolve(range.from).parent.type.spec.code||state.doc.resolve(range.from).marks().some(m=>m.type.name==='code'))return null
        state.tr.replaceWith(range.from,range.to,this.type.create({date}))
      }
    })]
  }
})
