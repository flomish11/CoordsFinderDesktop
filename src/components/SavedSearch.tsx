import {useState} from 'react'
import {useEditorStore} from '../store/editorStore'
import type {ScannerSettings} from '../domain/types'

const key='desktop-presets-1'
const deviceKey='wcf-native-device'
function settings(s:ScannerSettings){
 const {bounds,textureAlgorithm,scanOrder,directions,errorTolerance,cpuTileSize,gpuTileSize,verbose,textureEnabled,offsetsEnabled}=s
 return {bounds,textureAlgorithm,scanOrder,directions,errorTolerance,cpuTileSize,gpuTileSize,verbose,textureEnabled,offsetsEnabled}
}
type Preset={name:string; options:ReturnType<typeof settings>; device:string}
function read():Preset[]{
 try {const entries=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(entries)?entries:[]}catch{return []}
}
export function SavedSearch(){
 const [list,setList]=useState(read)
 const [name,setName]=useState('')
 const [note,setNote]=useState('')
 const scan=useEditorStore(s=>s.document.scanner)
 const update=useEditorStore(s=>s.updateScanner)
 const active=list.find(x=>x.name===name)
 function persist(next:Preset[]){
  try{localStorage.setItem(key,JSON.stringify(next));setList(next);return true}
  catch{setNote('Could not save. Check local storage space.');return false}
 }
 function save(){
  const text=window.prompt('Name these search settings',name)?.trim()
  if(!text)return
  if(!scan.directions.length||!scan.textureEnabled&&!scan.offsetsEnabled||(['x','y','z'] as const).some(a=>scan.bounds[`${a}Start`]>scan.bounds[`${a}End`])){setNote('Check the bounds, evidence type and scan directions first.');return}
  const old=list.find(x=>x.name===text)
  if(old&&!window.confirm('Replace '+text+' with the current settings?'))return
  const item={name:text,options:settings(scan),device:localStorage.getItem(deviceKey)||'auto'}
  if(persist([...list.filter(x=>x!==old),item])){setName(text);setNote('Saved on this PC.')}
 }
 function apply(text:string){
  setName(text);setNote('')
  const item=list.find(x=>x.name===text)
  if(!item)return
  const opts=structuredClone(item.options)
  if(scan.compassResolved)opts.directions=[0]
  localStorage.setItem(deviceKey,item.device)
  update(opts)
  setNote('Applied · '+item.device.toUpperCase()+(scan.compassResolved?' · project compass kept':''))
 }
 return <div className="saved-search">
  <div><select aria-label="Saved search presets" value={name} onChange={e=>apply(e.target.value)}>
   <option value="">Search presets…</option>
   {list.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}
  </select>
  {active&&<button type="button" title="Reapply saved settings" onClick={()=>apply(name)}>Apply</button>}
  <button type="button" onClick={save}>Save as</button>
  {active&&<button type="button" title="Delete preset" aria-label="Delete preset" onClick={()=>{if(window.confirm('Remove '+name+'?')&&persist(list.filter(p=>p!==active))){setName('');setNote('Preset removed.')}}}>×</button>}</div>
  {note&&<small>{note}</small>}
 </div>
}
