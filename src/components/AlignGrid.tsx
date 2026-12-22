import {names,type Tool} from '../domain/gridTools'
import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {fitHomography,projectPoint,same3} from '../domain/geometry'
import {useEditorStore} from '../store/editorStore'
import type {Point2} from '../domain/types'

type Result={cols:number;rows:number;left:number;top:number;weak?:{i:number;j:number}[];points:Point2[];matched:number;total:number;name:string}
type Props={setSize:(s:{columns:number;rows:number})=>void;image?:HTMLImageElement;draft:Point2[];size?:{columns:number;rows:number};setDraft:(a:Point2[])=>void}

function previewGrid(canvas:HTMLCanvasElement,image:HTMLImageElement,initial:Point2[],after:Point2[],cols:number,rows:number,weak:Result["weak"]=[]){
 const x=after.map(p=>p.x),y=after.map(p=>p.y)
 const left=Math.min(...x),top=Math.min(...y),w=Math.max(...x)-left,h=Math.max(...y)-top
 const ratio=Math.min(1120/w,660/h)
 canvas.width=Math.ceil(w*ratio+120);canvas.height=Math.ceil(h*ratio+120)
 const ctx=canvas.getContext('2d')!
 ctx.translate(60-left*ratio,60-top*ratio)
 ctx.scale(ratio,ratio);ctx.drawImage(image,0,0)
 ctx.lineWidth=1.8/ratio
 const H=fitHomography([{x:0,y:0},{x:cols,y:0},{x:cols,y:rows},{x:0,y:rows}],after)
 function line(x:number,y:number,u:number,v:number){
  const a=projectPoint(H,{x,y}),b=projectPoint(H,{x:u,y:v})
  ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
 }
 ctx.fillStyle='#ffb33266'
 for(const {i,j} of weak){
  ctx.beginPath()
  for(const [x,y] of [[i,j],[i+1,j],[i+1,j+1],[i,j+1]]){
   const p=projectPoint(H,{x,y});ctx.lineTo(p.x,p.y)
  }
  ctx.closePath();ctx.fill()
 }
 ctx.beginPath()
 for(let i=0;i<=cols;i++)line(i,0,i,rows)
 for(let j=0;j<=rows;j++)line(0,j,cols,j)
 ctx.strokeStyle=after===initial?'#ffc260':'#42ffcd';ctx.stroke()
}
export function AlignGrid({image,draft,size,setDraft,setSize}:Props){
 const extend=useEditorStore(s=>s.extendPlane)
 const [tool,setTool]=useState<Tool>('Auto Grid')
 const [material,setMaterial]=useState('')
 const [choosing,setChoosing]=useState(false)
 const scene=useEditorStore(s=>s.document.scene)
 const step=useEditorStore(s=>s.step)
 const align=useEditorStore(s=>s.alignPlane)
 const [busy,setBusy]=useState(false)
 const [result,setResult]=useState<Result>()
 const [problem,setProblem]=useState('')
 const [original,setOriginal]=useState(false)
 const worker=useRef<Worker|undefined>(undefined)
 const canvas=useRef<HTMLCanvasElement>(null)
 const modal=useRef<HTMLDialogElement>(null)
 const plane=scene.projection?.kind==='planar'?scene.projection:null
 const corners=plane?.cornerLattice
 const ids=corners?.map(p=>scene.observations.find(o=>same3(p,o.lattice)))
 const eligible=plane&&ids?.every(Boolean)&&scene.observations.length===4
 const width=(a:number,b:number)=>corners?Math.round(Math.hypot(...(['x','y','z'] as const).map(k=>corners[a][k]-corners[b][k]))):0
 const cols=size?.columns??width(0,1),rows=size?.rows??width(0,3)
 const expandable=!!size||!!(eligible&&corners&&corners.every(c=>c.z===0)&&corners[1].x-corners[0].x===cols&&corners[3].y-corners[0].y===rows&&scene.faces.length===cols*rows&&scene.faces.every(f=>f.blockCoordinate.z===0&&Math.abs(f.normal.z)===1&&f.blockCoordinate.x>=corners[0].x&&f.blockCoordinate.x<corners[1].x&&f.blockCoordinate.y>=corners[0].y&&f.blockCoordinate.y<corners[3].y))
 const points=size?draft:eligible?ids!.map(o=>o!.image):[]
 const shown=step==='grid'&&points.length===4&&cols>0&&rows>0
 const fingerprint=JSON.stringify([points,cols,rows,shown])
 useEffect(()=>()=>{worker.current?.terminate();worker.current=undefined;modal.current?.close();setResult(undefined);setBusy(false);setProblem('')},[fingerprint,image])
 useEffect(()=>{
  if(result&&canvas.current&&image)previewGrid(canvas.current,image,points,original?points:result.points,original?cols:result.cols,original?rows:result.rows,original?[]:result.weak)
 })
 if(!shown)return null
 function dismiss(){worker.current?.terminate();worker.current=undefined;modal.current?.close();setResult(undefined);setProblem('');setBusy(false)}
 function choose(){
  setTool(size?'Auto Grid':'Smart Extend');setChoosing(true);setProblem('');setResult(undefined);modal.current?.showModal()
 }
 async function run(mode:Tool){
  setTool(mode);setChoosing(false);setResult(undefined)
  if(!image)return
  if(!modal.current?.open)modal.current?.showModal();setBusy(true);setOriginal(false);setProblem('')
  try{
   const job=new Worker(new URL('../workers/align.worker.ts',import.meta.url),{type:'module'})
   worker.current=job
   job.onmessage=({data})=>{if(worker.current!==job)return;setBusy(false);if(data.error)setProblem(data.error);else setResult({cols,rows,...data});job.terminate()}
   job.onerror=()=>{setBusy(false);setProblem('Could not analyze this image. Try a smaller screenshot.');job.terminate()}
   const bitmap=await createImageBitmap(image)
   if(worker.current!==job){bitmap.close();return}
   job.postMessage({image:bitmap,corners:points,cols,rows,tool:mode,material:mode==='Grid alignment'?'':material},[bitmap])
  }catch{setBusy(false);setProblem('The image could not be read.')}
 }
 return <>
 <div className="grid-tools">
 {expandable&&<button type="button" className="auto-fit-button" disabled={!image} onClick={choose}>{size?'Grid tools':'Smart Extend'}</button>}
 <button className="auto-fit-button" disabled={!image} type="button" onClick={()=>run('Grid alignment')} title="Adjust a rough rectangular grid to repeating Minecraft textures">Auto-align grid</button></div>
 {createPortal(<dialog className="align-dialog" ref={modal} onCancel={dismiss} onKeyDown={e=>e.stopPropagation()}>
  <strong>{choosing?'Grid tools':tool}</strong>
  {choosing&&<section className="grid-options">
   <label>Block texture<select value={material} onChange={e=>setMaterial(e.target.value)}>
    <option value="">Detect automatically</option>
    {names.map(n=><option key={n} value={n}>{n.replaceAll('_',' ')}</option>)}
   </select></label>
   {size&&<>
    <button onClick={()=>run('Auto Grid')}>Auto Grid<small>Estimate rows and columns inside your outline. Trace the outer block corners closely.</small></button>
    <button onClick={()=>run('Seed Grid')}>Seed Grid<small>Treat the outline as one block and grow across matching neighbours.</small></button>
   </>}
   <button onClick={()=>run('Smart Extend')}>Smart Extend<small>Grow the current {cols} × {rows} patch. Check the starting dimensions first.</small></button>
   <p>Use one flat surface with repeating vanilla textures.</p>
  </section>}
  {busy&&<p>Matching block textures…</p>}
  {problem&&<p>{problem}</p>}
  {result&&<>
   <p>{result.name} · {result.matched} of {result.total} sampled blocks matched · {result.cols} × {result.rows}</p>
   <canvas ref={canvas}/>
   {tool!=='Grid alignment'&&!original?<p>Green grid · {result.weak?.length||0} uncertain blocks shaded amber · {size?'Updates the draft only':'Existing anchor and labels kept'}</p>:<p>{original?'Original grid in amber':'Suggested grid in green'} · Check the edges before applying.</p>}
  </>}
  <div>
   {!choosing&&!busy&&tool!=='Grid alignment'&&<button className="secondary-button" onClick={()=>{setChoosing(true);setResult(undefined);setProblem('')}}>Back</button>}
   {result&&tool==='Grid alignment'&&<button className="secondary-button" onClick={()=>setOriginal(v=>!v)}>{original?'Show suggestion':'Show original'}</button>}
   <button className="secondary-button" onClick={dismiss}>Cancel</button>
   {result&&<button className="primary-button" onClick={()=>{
    if(size){setDraft(result.points);setSize({columns:result.cols,rows:result.rows})}
    else if(tool==='Smart Extend')extend(result.points,result.cols,result.rows,result.left,result.top)
    else align(ids!.map((o,i)=>({id:o!.id,image:result.points[i]})))
    dismiss()
   }}>{tool==='Grid alignment'?'Apply alignment':size?'Use grid':'Apply extension'}</button>}
  </div>
 </dialog>,window.document.body)}
 </>
}
