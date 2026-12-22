// Local registration of a rectangular block patch using reference texture correlation.
import type { Point2 } from '../domain/types'

import {names,type Tool} from '../domain/gridTools'
type Tile={i:number;j:number}
type Hit=Tile & {dx:number;dy:number;score:number}
type Ref={name:string;templates:Float32Array[]}
function pixels(im:ImageBitmap,w=im.width,h=im.height){
 const c=new OffscreenCanvas(w,h).getContext('2d')!
 c.drawImage(im,0,0,im.width,im.width===w?im.height:im.width,0,0,w,h)
 const rgba=c.getImageData(0,0,w,h).data,a=new Float32Array(w*h)
 for(let i=0;i<a.length;i++)a[i]=.299*rgba[4*i]+.587*rgba[4*i+1]+.114*rgba[4*i+2]
 im.close()
 return a
}
async function reference(name:string):Promise<Ref>{
 const data=await fetch('/minecraft/textures/block/'+name+'.png')
 const im=await createImageBitmap(await data.blob(),0,0,16,16)
 let a=pixels(im),templates:Float32Array[]=[]
 const mean=a.reduce((s,x)=>s+x,0)/256
 a=a.map(x=>x-mean)
 const den=Math.hypot(...a)
 a=a.map(x=>x/den)
 for(let k=0;k<4;k++){
  templates.push(a,a.map((_,i)=>a[i^15]))
  a=a.map((_,i)=>a[(i%16)*16+15-(i>>4)])
 }
 return {name,templates}
}
function projection(p:Point2[],cols:number,rows:number){
 const [a,b,c,d]=p
 const A=b.x-c.x,B=d.x-c.x,C=a.x-b.x+c.x-d.x,D=b.y-c.y,E=d.y-c.y,F=a.y-b.y+c.y-d.y
 const det=A*E-B*D,g=(C*E-B*F)/det,h=(A*F-C*D)/det
 return (x:number,y:number)=>{
  const u=x/cols,v=y/rows,k=1+u*g+v*h
  return {x:(a.x+u*(b.x-a.x+g*b.x)+v*(d.x-a.x+h*d.x))/k,y:(a.y+u*(b.y-a.y+g*b.y)+v*(d.y-a.y+h*d.y))/k}
 }
}
function basis(u:number,v:number,ratio:number){
 return [[1,u,v,0,0,0,u*u,u*v/ratio],[0,0,0,1,u,v,u*v*ratio,v*v]]
}
function fit(hits:Hit[],cols:number,rows:number){
 // Linearized homography in tile coordinates. Reweight outliers, and prefer
 // a translation when too few distinct rows/columns constrain perspective.
 let coef=Array(8).fill(0)
 function field(x:number,y:number){
  return basis(x/cols-.5,y/rows-.5,rows/cols).map(a=>a.reduce((s,t,i)=>s+t*coef[i],0))
 }
 for(let iter=0;iter<4;iter++){
  const m=Array.from({length:8},(_,i)=>Array.from({length:9},(_,j):number=>i===j?[.001,.018,.018,.001,.018,.018,.03,.03][i]:0))
  for(const {i,j,dx,dy,score} of hits){
   const [x,y]=field(i+.5,j+.5),err=Math.hypot(x-dx,y-dy)
   const weight=score**3/(1+(err/(iter===0?5:.78))**2)
   basis((i+.5)/cols-.5,(j+.5)/rows-.5,rows/cols).forEach((a,k)=>{
    const b=[...a,k===0?dx:dy]
    for(let l=0;l<8;l++)for(let n=0;n<9;n++)m[l][n]+=weight*a[l]*b[n]
   })
  }
  for(let i=0;i<8;i++){
   const diag=m[i][i]
   for(let j=i;j<=8;j++)m[i][j]/=diag
   for(let r=0;r<8;r++)if(r!==i){
    const s=m[r][i]
    for(let j=i;j<=8;j++)m[r][j]-=s*m[i][j]
   }
  }
  coef=m.map(a=>a[8])
 }
 return field
}
async function align({image,corners,cols,rows,tool,material}:{image:ImageBitmap;corners:Point2[];cols:number;rows:number;tool?:Tool;material?:string}){
 const {width:w,height:h}=image,im=pixels(image)
 const refs=await Promise.all((material&&names.includes(material)?[material]:names).map(reference))
 if(tool==='Seed Grid')cols=rows=1
 const auto=tool==='Auto Grid',grow=tool==='Seed Grid'||tool==='Smart Extend'
 const dist=(a:Point2,b:Point2)=>Math.hypot(a.x-b.x,a.y-b.y)
 const convex=(p:Point2[])=>p.every((a,i)=>{
  const b=p[(i+1)%4],c=p[(i+2)%4]
  const cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x)
  const [d,e,f]=p
  return cross*((e.x-d.x)*(f.y-e.y)-(e.y-d.y)*(f.x-e.x))>0
 })
 if(!convex(corners))throw Error('Outline a single surface with four corners in order.')


 const cells:Tile[]=[]
 // Stratified sampling covers large grids without scoring every cell.
 for(let j=0;j<Math.min(8,rows);j++)for(let i=0;i<Math.min(10,cols);i++)
 cells.push({i:Math.floor((i+.5)*cols/Math.min(10,cols)),j:Math.floor((j+.5)*rows/Math.min(8,rows))})
 let project=projection(corners,cols,rows)
 const sample=new Float32Array(256)
 function compare(t:Tile,dx:number,dy:number,ref:Ref){
  let sum=0,sq=0
  for(let k=0;k<256;k++){
   const p=project(t.i+((k%16)+.5+dx)/16,t.j+((k>>4)+.5+dy)/16)
   const u=p.x-.5,v=p.y-.5,x=Math.floor(u),y=Math.floor(v)
   if(!(x>=0&&x<w-1&&y>=0&&y<h-1))return 0
   const a=u-x,b=v-y,n=y*w+x
   const l=(im[n]*(1-a)+im[n+1]*a)*(1-b)+(im[n+w]*(1-a)+im[n+w+1]*a)*b
   sample[k]=l;sum+=l;sq+=l*l
  }
  const den=Math.sqrt(sq-sum*sum/256)
  if(!(den>5))return 0
  let best=0
  for(const f of ref.templates){
   let dot=0
   for(let k=0;k<256;k++)dot+=sample[k]*f[k]
   best=Math.max(best,dot/den)
  }
  return best
 }
 function search(t:Tile,ref:Ref,radius:number,step:number):Hit{
  let dx=0,dy=0,score=0
  for(let y=-radius;y<=radius;y+=step)for(let x=-radius;x<=radius;x+=step){
   const s=compare(t,x,y,ref)
   if(s>score){score=s;dx=x;dy=y}
  }
  return {...t,dx,dy,score}
 }
 function generate(){
  // Search for repeated periods along the two rectified axes. Averaging
  // correlations over scan lines also works when adjacent tiles differ.
  function periods(vertical:boolean){
   const length=Math.max(...(vertical?[dist(corners[0],corners[3]),dist(corners[1],corners[2])]:[dist(corners[0],corners[1]),dist(corners[2],corners[3])]))
   const max=Math.min(24,Math.max(2,Math.floor(length/10)))
   const n=480, lines:Float32Array[]=[]
   for(let k=0;k<48;k++){
    const line=new Float32Array(n),v=(k+.5)/48
    for(let i=0;i<n;i++){
     const u=(i+.5)/n,p=vertical?project(v,u):project(u,v)
     line[i]=im[Math.round(p.y)*w+Math.round(p.x)]||0
    }
    lines.push(line.map((a,i)=>a-(line[Math.max(i-6,0)]+line[Math.min(n-1,i+6)])/2))
   }
   const out=[]
   for(let c=1;c<=max;c++){
    let score=-1
    if(c>1)for(let off=-3;off<=3;off++){
     const lag=Math.round(n/c)+off
     let a=0,b=0,s=0
     for(const line of lines)for(let i=6;i<n-lag-6;i+=3){
      const x=line[i],y=line[i+lag];a+=x*x;b+=y*y;s+=x*y
     }
     score=Math.max(score,s/Math.sqrt(a*b+1))
    }
    out.push({c,score})
   }
   return out.sort((a,b)=>b.score-a.score)
  }
  let ref=refs[0]
  if(auto){
   project=projection(corners,1,1)
   const xs=periods(false),ys=periods(true)
   const shortlist:{c:number;r:number;ref:Ref;score:number}[]=[]
   // Coarse hypotheses use distinct tiles and can shift by up to 1/8 block.
   for(const x of xs)for(const y of ys){
    const c=x.c,r=y.c
    if(c*r<3)continue
    project=projection(corners,c,r)
    const tests=[{i:0,j:0},{i:c-1,j:r-1},{i:Math.floor(c*.45),j:Math.floor(r*.55)}]
    for(const f of refs){
     let s=0
     for(const t of tests){
      const hit=search(t,f,2,2)
      s+=Math.max(0,hit.score-.30)**2
     }
     shortlist.push({c,r,ref:f,score:s+.10*(Math.max(0,x.score)+Math.max(0,y.score))})
    }
   }
   shortlist.sort((a,b)=>b.score-a.score)
   let best=0
   for(const item of shortlist.slice(0,16)){
    const {c,r,ref:f}=item
    project=projection(corners,c,r)
    let sum=0
    const count=Math.min(10,c*r)
    for(let n=0;n<count;n++){
     const k=Math.floor((n+.5)*c*r/count)
     const hit=search({i:k%c,j:Math.floor(k/c)},f,4,1)
     sum+=Math.max(0,hit.score-.35)**2
    }
    if(sum/count>best){best=sum/count;cols=c;rows=r;ref=f}
   }
   if(best<.028)throw Error('No clear repeat found. Trace closer to block corners, choose the texture or try Seed Grid.')
  }
  project=projection(corners,cols,rows)
  const all=(c:number,r:number)=>Array.from({length:c*r},(_,k)=>({i:k%c,j:Math.floor(k/c)}))
  if(cols*rows>1600)throw Error('Choose a smaller starting grid (up to 1,600 blocks).')
  if(!auto){
   const tests=all(cols,rows).filter((_,i)=>i%Math.ceil(cols*rows/12)===0)
   const rank=refs.map(r=>({r,s:tests.reduce((sum,t)=>sum+Math.max(0,search(t,r,4,1).score-.32)**2,0)}))
   ref=rank.sort((a,b)=>b.s-a.s)[0].r
  }
  const rect=(x:number,y:number,c:number,r:number)=>[[x,y],[x+c,y],[x+c,y+r],[x,y+r]]
  const inside=(p:Point2)=>p.x>=0&&p.y>=0&&p.x<=w&&p.y<=h
  const validCell=(t:Tile)=>{
   const pts=rect(t.i,t.j,1,1).map(([x,y])=>project(x,y))
   return pts.every(inside)&&convex(pts)&&pts.every((p,k)=>dist(p,pts[(k+1)%4])>=9)
  }
  let points=corners
  function refine(radius:number,step:number){
   const tiles=all(cols,rows).filter((_,k)=>k%Math.ceil(cols*rows/100)===0)
   const hits=tiles.map(t=>search(t,ref,radius,step)).filter(t=>t.score>.43)
   if(!hits.length)return
   const field=fit(hits,cols,rows)
   const next=rect(0,0,cols,rows).map(([x,y])=>{
    const [dx,dy]=field(x,y)
    return project(x+dx/16,y+dy/16)
   })
   if(!convex(next)||!next.every(inside))return
   const strength=()=>tiles.reduce((s,t)=>s+Math.max(0,compare(t,0,0,ref)-.3)**2,0)
   const old=strength(),prev=project
   project=projection(next,cols,rows)
   if(strength()>old)points=next
   else project=prev
  }
  refine(4,1);refine(1.5,.5);refine(.5,.25)
  if(grow&&cols*rows<=4){
   // A one-block fit is poorly constrained. Evaluate nearby corners against
   // independent neighbours before trusting its vanishing points.
   const inner=all(cols,rows)
   const outer=[{i:-1,j:0},{i:cols,j:0},{i:0,j:-1},{i:0,j:rows},
    {i:cols,j:rows},{i:-1,j:-1},{i:cols,j:-1},{i:-1,j:rows}]
   function support(){
    const centre=inner.reduce((s,t)=>s+compare(t,0,0,ref),0)/inner.length
    const strengths=outer.map(t=>Math.max(0,compare(t,0,0,ref)-.32))
    return centre+strengths.reduce((s,x)=>s+x,0)*.18+
     Math.min(Math.max(...strengths.slice(0,2)),Math.max(...strengths.slice(2,4)))*.35
   }
   let quality=support()
   for(const scale of [.05,.03,.02,.012,.008]){
    for(let k=0;k<4;k++){
     const previous=projection(points,cols,rows)
     const [x,y]=rect(0,0,cols,rows)[k]
     for(const dx of [-scale,0,scale])for(const dy of [-scale,0,scale]){
      if(!dx&&!dy)continue
      const test=points.slice();test[k]=previous(x+dx,y+dy)
      if(!inside(test[k])||!convex(test))continue
      project=projection(test,cols,rows)
      const score=support()
      if(score>quality){quality=score;points=test}
     }
     project=projection(points,cols,rows)
    }
   }
  }
  const start=all(cols,rows),required=Math.max(1,Math.ceil(start.length*.54))
  if(start.filter(t=>validCell(t)&&compare(t,0,0,ref)>.45).length<required)
   throw Error('The starting patch is unclear. Check the material, dimensions and four corners.')
  let left=0,top=0
  const original=cols*rows
  if(grow)for(let pass=0;pass<24;pass++){
   const options=[]
   for(const [x,y,dc,dr] of [[-1,0,1,0],[0,0,1,0],[0,-1,0,1],[0,0,0,1]]){
    if((cols+dc)*(rows+dr)>1600||cols+dc>128||rows+dr>128)continue
    const edge=Array.from({length:dc?rows:cols},(_,n)=>dc?{i:x||cols,j:n}:{i:n,j:y||rows})
    if(!edge.every(validCell))continue
    const hits=edge.map(t=>search(t,ref,2,1))
    if(hits.filter(h=>h.score>.54).length<Math.ceil(edge.length*.8))continue
    const quality=hits.reduce((s,t)=>s+t.score,0)/hits.length
    if(quality<(edge.length===1 ? .65 : .56))continue
    options.push({x,y,dc,dr,quality:quality+((cols>rows&&dr)||(rows>cols&&dc) ? .19 : 0)})
   }
   if(!options.length)break
   const {x,y,dc,dr}=options.sort((a,b)=>b.quality-a.quality)[0]
   const prev=points
   points=rect(x,y,cols+dc,rows+dr).map(([u,v])=>project(u,v))
   if(!convex(points)){points=prev;break}
   cols+=dc;rows+=dr;project=projection(points,cols,rows)
   refine(2,1);refine(1,.5)
   const edge=all(cols,rows).filter(t=>dc?t.i===(x?0:cols-1):t.j===(y?0:rows-1))
   if(edge.filter(t=>compare(t,0,0,ref)>.44).length<Math.ceil(edge.length*.75)){
    cols-=dc;rows-=dr;points=prev;project=projection(points,cols,rows);break
   }
   left-=x;top-=y
  }
  if(grow&&original===cols*rows)throw Error('No reliable neighbouring strip. Try a larger starting patch or adjust its corners.')
  const weak=all(cols,rows).filter(t=>compare(t,0,0,ref)<.45)
  if(weak.length>cols*rows*.42)throw Error('Not enough of this patch matches. Try a smaller surface.')
  return {points,cols,rows,left,top,weak,matched:cols*rows-weak.length,total:cols*rows,name:ref.name.replaceAll('_',' ')}
 }
 if(auto||grow)return generate()
 const probe=Array.from({length:Math.min(12,cells.length)},(_,i)=>cells[Math.floor((i+.5)*cells.length/Math.min(12,cells.length))])
 const ranked=refs.map(r=>({r,s:probe.reduce((s,t)=>s+Math.max(0,search(t,r,4,1).score-.29)**2,0)})).sort((a,b)=>b.s-a.s)
 const ref=ranked[0].r
 const before=cells.map(t=>compare(t,0,0,ref))
 const strength=(a:number[])=>a.reduce((s,v)=>s+Math.max(0,v-.2)**2,0)
 let peak=strength(before),best=corners,matched=0
 const minimum=Math.min(cells.length,Math.max(3,Math.ceil(cells.length*.22)))
 const bounds=[[0,0],[cols,0],[cols,rows],[0,rows]]
 const valid=(p:Point2[])=>p.every((a,i)=>{
  const b=p[(i+1)%4],c=p[(i+2)%4],s=corners[i],t=corners[(i+1)%4],u=corners[(i+2)%4]
  const span=Math.min(Math.hypot(t.x-s.x,t.y-s.y)/(i%2?rows:cols),Math.hypot(corners[(i+3)%4].x-s.x,corners[(i+3)%4].y-s.y)/(i%2?cols:rows))
  return Math.hypot(a.x-s.x,a.y-s.y)<Math.max(6,span*.6)&&a.x>=0&&a.x<w&&a.y>=0&&a.y<h&&((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y))*((t.x-s.x)*(u.y-s.y)-(u.x-s.x)*(t.y-s.y))>0
 })
 for(const [r,step] of [[4,1],[1.5,.5],[.75,.25],[.375,.125]]){
  const hits=cells.map(t=>search(t,ref,r,step)).filter(t=>t.score>.39)
  if(hits.length<minimum)break
  const field=fit(hits,cols,rows)
  const next=bounds.map(([x,y])=>{const [dx,dy]=field(x,y);return project(x+dx/16,y+dy/16)})
  if(!valid(next))break
  project=projection(next,cols,rows)
  const scores=cells.map(t=>compare(t,0,0,ref))
  const strengthNow=strength(scores)
  if(strengthNow>peak){
   peak=strengthNow;best=next;matched=scores.filter(s=>s>.45).length
  }
 }
 if(matched<minimum||peak<strength(before)*1.012+.003)throw Error('No reliable improvement. Check dimensions or move corners closer. Your grid is unchanged.')
 return {points:best,matched,total:cells.length,name:ref.name.replaceAll('_',' ')}
}
self.onmessage=event=>{align(event.data).then(result=>self.postMessage(result)).catch(e=>self.postMessage({error:String(e.message||e)}))}
