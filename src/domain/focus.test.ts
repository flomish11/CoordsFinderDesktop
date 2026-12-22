import {describe,it,expect} from 'vitest'
import {focusMatch} from './focus'
import {transformPixels} from './imageAnalysis'
import type {AutoAnalyzeJob} from './analysisProtocol'

const job:AutoAnalyzeJob={evidenceId:'test',quad:[{x:4,y:4},{x:68,y:4},{x:68,y:68},{x:4,y:68}],transforms:['identity','rotate90','rotate180','rotate270'],referenceUrl:''}
const tile=new Uint8ClampedArray(1024)
for(let i=0;i<256;i++)tile.fill(65+Math.floor(55*Math.sin(i*13.231+i*i)),4*i,4*i+4)
const refs=job.transforms.map(t=>transformPixels(tile,16,t))
function image(variant:number,cover=0){
  const pixels=new Uint8ClampedArray(72*72*4)
  for(let y=0;y<72;y++)for(let x=0;x<72;x++){
    const idx=((x-4)>>2)+16*((y-4)>>2)
    const val=x<cover?180:refs[variant][idx*4]
    pixels.fill(val,(x+72*y)*4,(x+72*y+1)*4)
  }
  return {data:pixels,width:72,height:72} as ImageData
}
describe('registered rotation proposals',()=>{
  for(const deep of [true,false]){
    it('recovers translated crops reproducibly in '+(deep?'Deep':'Accurate'),()=>{
      const moved={...job,quad:job.quad.map(p=>({x:p.x+3,y:p.y-2})) as AutoAnalyzeJob['quad']}
      for(let v=0;v<4;v++){
        const a=focusMatch(image(v),moved,refs,deep)
        expect(a.scores[0].variant).toBe(v)
        expect(a.confidence).toBeGreaterThan(.1)
        expect(focusMatch(image(v),moved,refs,deep)).toEqual(a)
      }
    })
    it('withholds covered and blank faces in '+(deep?'Deep':'Accurate'),()=>{
      for(const cover of [36,72]){
        const p=focusMatch(image(1,cover),job,refs,deep)
        expect(p.warning).toBeTruthy()
        expect(p.confidence).toBe(0)
      }
    })
  }
  it('rejects indistinguishable candidates',()=>{
    expect(focusMatch(image(0),job,[tile,tile],true).confidence).toBe(0)
  })
})
