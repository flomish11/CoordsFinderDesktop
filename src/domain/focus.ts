import {computeHomography} from './geometry'
import type {AutoAnalyzeJob, AutoAnalyzeResult} from './analysisProtocol'

export const modes=['Combined','Fast','Accurate','Deep'] as const
export type Mode = (typeof modes)[number]
// A new key lets everyone start on Combined, whatever an older version saved.
const modeKey='analysis-mode-choice'
export function currentMode(): Mode {
  const saved=localStorage.getItem(modeKey)
  return modes.find(mode=>mode===saved) ?? 'Combined'
}
export function saveMode(mode:Mode){localStorage.setItem(modeKey,mode)}
export type Pose={dx:number;dy:number;sx:number;sy:number}
const origin:Pose={dx:0,dy:0,sx:0,sy:0}
const clamp=(v:number)=>Math.max(0,Math.min(1,v))
const luma=(a:Uint8ClampedArray,i:number)=>a[i]*.2126+a[i+1]*.7152+a[i+2]*.0722
// Pass near to search only around a shift already predicted by the surface.
// Work in texture space. A displacement of one unit is one vanilla texel.
export function focusMatch(image:ImageData, job:AutoAnalyzeJob, refs:Uint8ClampedArray[], deep:boolean, near?:Pose):AutoAnalyzeResult {
  const h=computeHomography([{x:0,y:0},{x:16,y:0},{x:16,y:16},{x:0,y:16}],job.quad)
  const {width:w,height:ht,data}=image
  const sample=new Float32Array(256)
  const templates=refs.map(r=>Float32Array.from({length:256},(_,i)=>luma(r,4*i)))
  function read(x:number,y:number){
    const d=h[6]*x+h[7]*y+h[8]
    const u=Math.max(0,Math.min(w-1.001,(h[0]*x+h[1]*y+h[2])/d-.5))
    const v=Math.max(0,Math.min(ht-1.001,(h[3]*x+h[4]*y+h[5])/d-.5))
    const i=4*((u|0)+w*(v|0)),fx=u%1,fy=v%1,j=i+w*4
    return (luma(data,i)*(1-fx)+luma(data,i+4)*fx)*(1-fy)+(luma(data,j)*(1-fx)+luma(data,j+4)*fx)*fy
  }
  function crop(p:Pose,smooth=false){
    for(let i=0;i<256;i++){
      const x=(i%16+.5-8)*(1+p.sx)+8+p.dx,y=((i>>4)+.5-8)*(1+p.sy)+8+p.dy
      sample[i]=smooth ? (2*read(x,y)+read(x-.2,y)+read(x+.2,y)+read(x,y-.2)+read(x,y+.2))/6 : read(x,y)
    }
  }
  // Equal local votes keep a bright obstruction from dominating darker tiles.
  function compare(t:Float32Array,parts?:number[]){
    let total=0
    for(let k=0;k<16;k++){
      let a=0,b=0,aa=0,bb=0,ab=0,ga=0,gb=0,gab=0
      for(let j=0;j<16;j++){
        const i=(k%4)*4+(k>>2)*64+(j%4)+(j>>2)*16
        const x=sample[i],y=t[i]
        a+=x;b+=y;aa+=x*x;bb+=y*y;ab+=x*y
        const vx=sample[i^1]-x,vy=t[i^1]-y
        const ux=sample[i^16]-x,uy=t[i^16]-y
        ga+=vx*vx+ux*ux;gb+=vy*vy+uy*uy;gab+=vx*vy+ux*uy
      }
      const light=(ab-a*b/16)/Math.sqrt(Math.max(1,(aa-a*a/16)*(bb-b*b/16)))
      const edges=gab/Math.sqrt(Math.max(1,ga*gb))
      const score=.68*light+.32*edges
      parts?.push(score)
      total+=score
    }
    return total/16
  }
  const best=templates.map((_,variant)=>({variant,score:-2,pose:near??origin}))
  const start=near??origin
  function probe(p:Pose){
    // The short guided search can afford five samples per texel to reduce noise.
    crop(p,near!==undefined)
    const penalty=.012*Math.hypot(p.dx-start.dx,p.dy-start.dy)+.22*(Math.abs(p.sx)+Math.abs(p.sy))
    best.forEach(b=>{
      const score=compare(templates[b.variant])-penalty
      if(score>b.score){b.score=score;b.pose=p}
    })
  }
  const range=deep?4:2,step=near?.25:.5
  for(let x=-range;x<=range;x++)for(let y=-range;y<=range;y++)probe({...start,dx:start.dx+x*step,dy:start.dy+y*step})
  // Refine every competing rotation independently, including slight scaling in Deep.
  for(const p of best.map(b=>b.pose)){
    for(const x of [-.25,0,.25])for(const y of [-.25,0,.25])probe({...p,dx:p.dx+x,dy:p.dy+y})
  }
  if(deep)for(const p of best.map(b=>b.pose)){
    for(const sx of [-.08,-.04,0,.04,.08])for(const sy of [-.08,-.04,0,.04,.08])probe({...p,sx,sy})
  }
  best.sort((a,b)=>b.score-a.score)
  const winner=best[0],parts:number[]=[]
  crop(winner.pose,true)
  const fit=compare(templates[winner.variant],parts)
  const weak=parts.filter(x=>x<.14).length
  const blank=parts.filter(x=>Math.abs(x)<.001).length
  let stable=0
  for(const [x,y] of [[-.16,0],[.16,0],[0,-.16],[0,.16]]){
    crop({...winner.pose,dx:winner.pose.dx+x,dy:winner.pose.dy+y})
    const ratings=templates.map(t=>compare(t))
    if(ratings[winner.variant]===Math.max(...ratings))stable++
  }
  // Minor clipping at a single corner is common. Count actual missing texels.
  let missing=0
  for(let i=0;i<256;i++){
    const x=i%16+.5,y=(i>>4)+.5,d=h[6]*x+h[7]*y+h[8]
    const u=(h[0]*x+h[1]*y+h[2])/d,v=(h[3]*x+h[4]*y+h[5])/d
    if(!(u>=0&&u<w&&v>=0&&v<ht))missing++
  }
  const outside=missing>80
  const warning=outside?'Clipped':(blank>=3 && !missing)|| (weak>=6&&parts.some(x=>x>.6)&&fit<.36)?'Possible obstruction':
    fit<.28?'Weak texture':stable<3?'Unstable match':undefined
  const gap=winner.score-(best[1]?.score??winner.score)
  const confidence=warning?0:gap*clamp((fit-.17)/.29)*(stable/4)*clamp((16-weak)/13)
  return {evidenceId:job.evidenceId,scores:best.map(({variant,score})=>({variant,score})),confidence,warning,pose:winner.pose}
}
