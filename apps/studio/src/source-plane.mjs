import {readFile,stat,unlink} from 'node:fs/promises';
import path from 'node:path';
import {mediaSlot,scratch,run,ffBase,requiredTool} from './media-runtime.mjs';
import {buildVisualInput,verifyOriginal} from './media.mjs';
import {transformSource} from './adjustments.mjs';
import {trackedPath} from './point-tracking.mjs';
import {fault} from './project.mjs';
import {curveRuns} from '../www/clip-automation.js';

// Resolve the actual displayed source time and orientation. Omit grade,
// keying, framing and overlays when selecting a pixel or tracking a patch.
function sourceView(c,asset,profile,maxSize,rectify){
  const p=c.pictureAdjust??{};
  const {mirrorX,mirrorY,rotate,left,top,right,bottom}=p;
  const pictureAdjust={mirrorX,mirrorY,rotate,left,top,right,bottom,...rectify&&{perspective:p.perspective}};
  const source=transformSource(asset,pictureAdjust).asset;
  const w=source.width*(source.pixelAspect||1),h=source.height,ratio=Math.min(1,maxSize/Math.max(w,h));
  const even=v=>Math.max(2,Math.round(v*ratio*.5)*2);
  const clip={...c,pictureAdjust,framing:null,fit:'cover',viewport:{x:0,y:0,width:1,height:1},pictureEffects:[]};
  return {clip,profile:{width:even(w),height:even(h),fps:profile.fps}};
}
function input(p,c,options){
  const asset=p.assets.find(a=>a.id===c.assetId);
  if(!asset||c.track!=='video'||!Number.isInteger(options.frame)||options.frame<c.start||options.frame>=c.start+c.duration)
    throw fault('请将播放头放在选中的画面内。',422);
  return asset;
}
export function planeImage(p,c,options,directory,signal){
  const asset=input(p,c,options);
  return mediaSlot(()=>scratch(directory,async work=>{
    await verifyOriginal(asset,signal);
    const {clip,profile}=sourceView(c,asset,p.profile,1280,options.rectify===true);
    const file=path.join(work,'plane.png');
    const {args,chain}=buildVisualInput(clip,{start:options.frame,duration:1},asset,profile,0);
    await run(await requiredTool('ffmpeg'),[...ffBase,...args,'-filter_complex',chain,'-map','[v0]','-threads','1','-frames:v','1',file],{signal});
    return readFile(file,{signal});
  }),signal);
}
export function followPoint(p,c,options,directory,signal){
  const asset=input(p,c,options),fps=p.profile.fps;
  if(asset.kind!=='video'||c.duration<3||c.duration>fps*20)
    throw fault('跟随适用于 3 帧到 20 秒的连贯录像。长镜头可以先分割。',422);
  return mediaSlot(()=>scratch(directory,async work=>{
    await verifyOriginal(asset,signal);
    const {clip,profile}=sourceView(c,asset,p.profile,384,true);
    const {width,height}=profile,size=width*height,frames=[];
    const stride=Math.max(1,Math.round(fps/12)),file=path.join(work,'sequence.gray');
    const ffmpeg=await requiredTool('ffmpeg');
    for(const strip of curveRuns(clip)){
      const from=strip.start-c.start,indices=[];
      for(let i=0;i<strip.duration;i++){
        const n=i+from;
        if(n%stride===0||n===options.frame-c.start||n===c.duration-1)indices.push(i);
      }
      if(!indices.length)continue;
      const {args,chain}=buildVisualInput(clip,{start:strip.start,duration:strip.duration},asset,profile,0);
      const select=indices.map(x=>'eq(n,'+x+')').join('+');
      await run(ffmpeg,[...ffBase,...args,'-filter_complex',chain+";[v0]select='"+select+"',format=gray[plane]",
        '-map','[plane]','-frames:v',String(indices.length),'-fps_mode','passthrough','-threads','1','-f','rawvideo',file],{signal});
      if((await stat(file)).size!==indices.length*size)throw fault('解码帧数与工程时钟不匹配。',422);
      const pixels=await readFile(file,{signal});
      await unlink(file);
      for(const [i,at] of indices.entries())frames.push({frame:from+at,data:pixels.subarray(i*size,(i+1)*size)});
    }
    return trackedPath(frames,{width,height,frame:options.frame-c.start,x:options.x,y:options.y,size:options.size,recover:options.recover!==false},signal);
  }),signal);
}
