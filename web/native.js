(() => {
 const style=document.createElement('style')
 style.textContent=`
 #search-ongoing{position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:90;pointer-events:none;background:#142c29;color:#d9fff3;border:1px solid #387467;border-radius:0 0 10px 10px;padding:7px 16px;font:600 13px system-ui;box-shadow:0 3px 9px #0003}
 #search-ongoing::before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:#62e3b2}
 #search-ongoing[hidden]{display:none!important}
 [data-paused] *{animation-play-state:paused!important;transition:none!important}
 [data-scanning] .export-run-backdrop{backdrop-filter:none!important}
 #desktop-run{display:grid;gap:9px;margin:10px 0 14px;min-width:0}
 #desktop-run .devices{display:flex;gap:7px;flex-wrap:wrap}
 #desktop-run select{font:inherit;font-size:13px;padding:8px;min-width:114px;flex:1}
 #desktop-run button{justify-content:center}
 #desktop-run output{font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
 #desktop-run pre{font:12px/1.5 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:140px;overflow:auto}
 #desktop-run summary{font-size:12px;cursor:pointer}
 #desktop-run progress{width:100%;height:6px;accent-color:#61a7ff}
 #desktop-run [hidden]{display:none!important}
 #desktop-run .matches{display:grid;gap:4px;max-height:166px;overflow:auto}
 #desktop-run .matches button{font:12px/1.3 Consolas,monospace;white-space:normal;text-align:left}
 `
 document.head.append(style)
 let selected=localStorage.getItem('wcf-native-device')||'auto',busy=false,last={Status:'Ready'},current=null
 const project=()=>document.querySelector('.project-menu-trigger strong')?.textContent||'Project'
 function mount(pre){
  const target=pre.closest('article'),panel=document.createElement('div')
  if(!target)return
  panel.id='desktop-run'
  panel.innerHTML=`<div class="devices"><select aria-label="Native device"><option value="auto">Auto · GPU first</option><option value="gpu">GPU only</option><option value="cpu">CPU only</option></select><button class="primary-button" type="button">Run native search</button></div><progress hidden></progress><output></output><div class="matches" hidden></div><button class="secondary-button save-hits" hidden>Save matches</button><details hidden><summary>Engine log</summary><pre></pre></details>`
  target.querySelector('.coordsfinder-links').before(panel)
  const get=s=>panel.querySelector(s),device=get('select'),button=get('button'),output=get('output'),progress=get('progress'),list=get('.matches'),save=get('.save-hits')
  const title=target.querySelector('h3')
  if(title)title.textContent='Native CoordsFinder'
  const desc=target.querySelector('p')
  if(desc)desc.textContent='Run the current configuration on this PC. Save results before closing the app or starting another native scan.'
  // The editor includes the upper endpoint, while CoordsFinder 1.3 excludes it.
  const cfg=()=>pre.textContent.replace(/^([xyz]Range = \(-?\d+, )(-?\d+)\)/gm,(_,start,end)=>start+(Number(end)+1)+')'), offsets=()=>cfg().includes('[offsets]')
  let prev=''
  function render(){
   let s=last, active=s.Running, runningCfg=s.Config||'',hits=s.Results||[]
   const offsetOnly=runningCfg.includes('[offsets]')&&!runningCfg.includes('[filter]')
   let lines=[]
   if(offsets())lines.push('Block offsets use the native CPU solver.')
   if(s.Status!=='Ready'){
    if(s.Config!==cfg()||s.Project!==project())lines.push('Different search · '+s.Project+' (previous settings)')
    lines.push(s.Status+' · '+s.Count+(s.Count===1?' match':' matches')+(s.Count>1000?' · first 1,000 retained':''))
    if(s.Device)lines.push(s.Device)
    if(active&&s.Progress)lines.push(s.Progress)
    if(s.Status==='Failed'){lines.push(s.Log.trim().split('\n').filter(t=>!t.startsWith('Results are')&&!t.startsWith('exit status')).slice(-2).join('\n'));if(/adapter|gpu|shader/i.test(s.Log))lines.push('Try Auto or CPU only.')} 
    if(offsetOnly)lines.push('Offsets alone cannot resolve Y.')
   }
   selected=localStorage.getItem('wcf-native-device')||'auto';device.disabled=active||busy||offsets()
   device.value=offsets()?'cpu':selected
   button.disabled=busy||s.Status==='Stopping'||(!active&&target.querySelector('.coordsfinder-actions button')?.disabled)
   button.textContent=active?'Stop native search':'Run native search'
   output.textContent=lines.join('\n');output.hidden=!lines.length
   let match=s.Progress?.match(/([0-9]+)\/([0-9]+)/)
   progress.hidden=!active||!match
   if(match&&Number(match[2]))progress.value=Number(match[1])/Number(match[2]);else progress.removeAttribute('value')
   get('details').hidden=!s.Log
   get('pre').textContent=s.Log||''
   list.hidden=save.hidden=!hits.length
   const sig=JSON.stringify(hits.slice(0,25))
   if(sig===prev)return
   prev=sig;list.replaceChildren()
   hits.slice(0,25).forEach(t=>{
    let b=document.createElement('button'),xyz=t.match(/\((-?\d+), ([^,]+), (-?\d+)\)/)
    b.className='secondary-button'
    if(xyz&&offsetOnly)xyz[2]='?'
    let coords=xyz?xyz.slice(1).join(' '):t
    b.textContent=coords+'  ·  '+(t.split('direction ')[1]||'0')+'°  ·  '+(t.match(/with (\d+)/)?.[1]||'0')+' errors'
    b.title='Copy coordinates'
    b.onclick=async()=>{try{await navigator.clipboard.writeText(coords);b.textContent='Copied · '+coords}catch{window.prompt('Coordinates',coords)}}
    list.append(b)
   })
  }
  device.onchange=()=>{selected=device.value;localStorage.setItem('wcf-native-device',selected)}
  save.onclick=()=>{
   let a=document.createElement('a')
   let data=last.Results.join('\r\n')
   if(last.Config.includes('[offsets]')&&!last.Config.includes('[filter]'))data=data.replace(/, -?\d+, /g,', ?, ')
   a.href=URL.createObjectURL(new Blob([data],{type:'text/plain'}))
   a.download='CoordsFinder-matches.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
  button.onclick=()=>{
   if(!last.Running&&last.Count&&!confirm('Replace the previous native results? Save any matches you need first.'))return
   request(last.Running?'stop':'run',{Config:cfg(),Backend:device.value,Project:project()})
  }
  current={panel,render}
  render();if(!busy)request('status')
 }
 const banner=document.createElement('div')
 banner.id='search-ongoing'
 banner.setAttribute('role','status')
 banner.textContent='Search ongoing'
 banner.hidden=true
 document.body.append(banner)
 let web=false, minimized=false
 function refresh(){
  const active=!!last.Running
  const root=document.documentElement
  if(root.hasAttribute('data-scanning')!==active){
   root.toggleAttribute('data-scanning',active)
   window.dispatchEvent(new Event('desktop-scan'))
  }
  const hide=!(active||web)||!!document.querySelector('.export-run-dialog')
  if(banner.hidden!==hide)banner.hidden=hide
 }
 window.addEventListener('web-search-start',()=>{web=true;refresh()})
 window.addEventListener('web-search-end',()=>{web=false;refresh()})
 let generation=0, timer
 function visibility(){
  clearTimeout(timer)
  if(!minimized&&!document.hidden&&!busy&&(last.Running||current))request('status')
 }
 window.addEventListener('desktop-minimize',()=>{minimized=true;visibility()})
 window.addEventListener('desktop-restore',()=>{minimized=false;visibility()})
 document.addEventListener('visibilitychange',visibility)
 async function request(action,params={}){
  const id=++generation;clearTimeout(timer)
  if(action!=='status'){busy=true;current?.render()}
  let err
  try{
   const res=await fetch('/native/'+action,{method:'POST',headers:{'X-WCF-Desktop':'1','Content-Type':'application/json'},body:JSON.stringify(params)})
   if(!res.ok)throw Error(await res.text())
   const data=await res.json()
   if(id===generation)last=data
  }catch(e){err=e.message}
  if(id!==generation)return
  busy=false
  refresh()
  if(current?.panel.isConnected && !minimized && !document.hidden){
   current.render()
   if(err){let out=current.panel.querySelector('output');out.hidden=false;out.textContent=err}
  }
  if(last.Running&&!minimized&&!document.hidden)timer=setTimeout(()=>request('status'),700)
 }
 request('status')
 new MutationObserver(()=>{
  if(current&&!current.panel.isConnected)current=null
  if(web||last.Running||!banner.hidden)refresh()
  const pre=document.querySelector('.export-run-config-preview pre')
  if(pre&&!document.getElementById('desktop-run'))mount(pre)
 }).observe(document.body,{childList:true,subtree:true})
})()
