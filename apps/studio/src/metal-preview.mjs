import {access,rm,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {run} from './media-runtime.mjs';
import {sample,localKeys} from '../www/envelopes.js';
import {viewportRect} from '../www/canvas-tools.js';
import {clockRate} from '../www/frame-clock.js';

const controls=new Set(['opacity','brightness','contrast','saturation']);
export function metalScene(span,media,profile){
  if(profile.master10||span.grades?.length||Math.max(profile.width,profile.height)>4096||
    span.duration>Math.round(6*profile.fps))return;
  const clips=span.layers||[span.top].filter(Boolean);
  if(!clips.length||clips.length>6)return;
  const layers=[];
  for(const c of clips){
    const a=media.get(c.assetId),adj=c.pictureAdjust||{};
    const first=(c.sourceIn??0)+span.start-c.start;
    if(a?.kind!=='video'||a.frameRate!==profile.fps||!Number.isInteger(first)||a.videoStart||
       !['h264','hevc'].includes(a.videoCodec)||!['yuv420p','nv12'].includes(a.pixelFormat)||
       a.colorRange==='pc'||a.pixelAspect&&a.pixelAspect!==1||!/\.(mov|mp4|m4v)$/i.test(a.path)||
       !Number.isInteger(a.frames)||first+span.duration>a.frames||
       c.speed!=null&&c.speed!==1||c.mask||c.framing||c.timeMap||c.transition||c.pictureEffects?.some(e=>e.type!=='scan')||c.pictureEffects?.length>1||
       c.envelope?.rotation||c.envelope?.scale||c.visualFx||c.parentMotion||
       Object.keys(adj).some(k=>!controls.has(k)))return;
    const rect=viewportRect(c.viewport,profile);
    const x=localKeys(c,'offsetX'),y=localKeys(c,'offsetY'),alpha=localKeys(c,'opacity');
    const poses=Array.from({length:span.duration},(_,i)=>{
      const t=span.start+i-c.start;
      const fx=c.pictureEffects?.[0],at=t-(fx?.offsetFrames??0);
      const scan=fx&&at>=0&&at<fx.duration;
      return {scanGain:scan ? .35*(fx.strength??.52):0,scanPhase:scan?8*(at+(fx.phaseFrames??0))*(fx.speed??1)/profile.fps:0,x:2*Math.floor((rect.x+profile.width*sample(x,t)/100)/2),
        y:2*Math.floor((rect.y+profile.height*sample(y,t)/100)/2),
        opacity:(adj.opacity??100)*sample(alpha,t,100)/10000};
    });
    layers.push({file:a.path,first,width:rect.width,height:rect.height,inputWidth:a.width,inputHeight:a.height,
      cover:c.fit==='cover',poses,brightness:(adj.brightness||0)/200,contrast:1+(adj.contrast||0)/100,saturation:1+(adj.saturation||0)/100});
  }
  const {numerator,denominator}=clockRate(profile.fps);
  return {width:profile.width,height:profile.height,layers,numerator,denominator,count:span.duration};
}

export async function metalPreview(span,media,profile,output,signal,{still=false}={}){
  if(process.platform!=='darwin'||process.env.VIDEO_STUDIO_DISABLE_METAL==='1')return false;
  const helper=process.env.VIDEO_STUDIO_METAL_HELPER||path.join(process.env.VIDEO_STUDIO_RESOURCE_DIR||'','bin','metal-preview');
  if(!path.isAbsolute(helper))return false;
  const scene=metalScene(span,media,profile);
  if(!scene)return false;
  const file=output+'.render.json';
  try{
    await access(helper,constants.X_OK);
    await writeFile(file,JSON.stringify({...scene,output,still}),{mode:0o600});
    await run(helper,[file],{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000)});
    return true;
  }catch{
    await rm(output,{force:true}).catch(()=>{});
    signal?.throwIfAborted();
    return false;
  }finally{await rm(file,{force:true}).catch(()=>{});}
}
