const pane=(window as any).pane
if(pane)import('./remote').then(m=>m.remote(pane)).catch(err=>{document.body.textContent=String(err)})
else import('./main')
