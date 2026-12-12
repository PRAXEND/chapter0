import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {planeImage} from './source-plane.mjs';
import {renderProjectFrame} from './media.mjs';
import {mediaSlot,scratch,requiredTool} from './media-runtime.mjs';
import {decodePixels} from './visual-review.mjs';

// Match the editor's 300 × 200 SDR scopes. Return bounded numbers, never a
// dump of the raw image or an unrestricted file read.
const width=300,height=200;
const rgb=y=>Math.max(0,Math.min(255,Math.round(y)));
const bin=v=>Math.max(0,Math.min(9,Math.floor(v*10)));
const round=v=>Math.round(v*10)/10;
const bounds=()=>({min:255,max:0,sum:0});
export function scopeReadings(bytes,points=[]){
  if(bytes.length!==width*height*3)throw Error('测量帧尺寸不匹配。');
  const histogram=Array.from({length:3},()=>Array(16).fill(0));
  const vectors=Array.from({length:10},()=>Array(10).fill(0));
  const waves=Array.from({length:12},()=>Array.from({length:4},bounds));
  const totals=[0,0,0,0],count=width*height;
  for(let i=0;i<count;i++){
    const r=bytes[i*3],g=bytes[i*3+1],b=bytes[i*3+2];
    const y=.2126*r+.7152*g+.0722*b;
    vectors[bin(.5-(r-y)/402)][bin(.5+(b-y)/474)]++;
    const sample=[r,g,b,y],col=waves[Math.floor(i%width*12/width)];
    for(let c=0;c<4;c++){
      const v=sample[c],stripe=col[c];
      if(c<3)histogram[c][v>>4]++;
      totals[c]+=v;
      stripe.min=Math.min(stripe.min,v);stripe.max=Math.max(stripe.max,v);stripe.sum+=v;
    }
  }
  const samples=points.map(({x,y})=>{
    const ix=Math.round(x*(width-1)),iy=Math.round(y*(height-1)),at=(iy*width+ix)*3;
    const hex='#'+Buffer.from(bytes.subarray(at,at+3)).toString('hex');
    return {x,y,hex};
  });
  return {space:'SDR · 300×200 RGB 8-bit',samples,meanRGBY:totals.map(v=>round(v/count)),
    histogramRGB:histogram,vectorDensity:vectors,
    paradeRGBY:waves.map(col=>col.map(v=>[rgb(v.min),round(v.sum*12/count),rgb(v.max)]))};
}
export async function measurePicture(ctx,clip){
  const {p,a,signal,store}=ctx,frame=a.frame,points=a.points??[];
  if(!Number.isSafeInteger(frame)||frame<0)throw Error('请提供工程帧号。');
  if(!Array.isArray(points)||points.length>16||!points.every(k=>k&&[k.x,k.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1)))
    throw Error('取样最多十六点，x 和 y 使用 0–1 坐标。');
  if(!clip&&a.rectify!=null)throw Error('透视拉正仅适用于原片。');
  const directory=store.paths(p.id).cache;
  return scratch(directory,async work=>{
    const file=path.join(work,clip?'original.png':'preview.jpg');
    if(clip)await writeFile(file,await planeImage(p,clip,a,directory,signal),{signal});
    else await mediaSlot(()=>renderProjectFrame(p,{directory:work,output:file,frame,signal,maxWidth:960}),signal);
    const pixels=await mediaSlot(async()=>decodePixels(await requiredTool('ffmpeg'),file,null,width,height,signal),signal);
    return {frame,view:clip?'source':'timeline',clipId:clip?.id,...scopeReadings(pixels,points)};
  });
}
