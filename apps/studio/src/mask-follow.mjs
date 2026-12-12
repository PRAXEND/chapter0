import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {activeClips} from '../www/tracks.js';
import {gradeDiagnostic} from './grade-diagnostic.mjs';
import {renderProject} from './media.mjs';
import {trackedPath,trackPlane} from './point-tracking.mjs';
import {requiredTool,scratch,ffBase,run,inputArgs} from './media-runtime.mjs';
import {fault} from './project.mjs';

// Track what enters the effect. For a clip this is the already reframed
// picture in pane coordinates. For a grade it is the composite below it.
// No text, upper overlays or mosaic feedback can become the template.
export async function followMask(p,c,{frame,x=.5,y=.5,size,anchors,recover=true},directory,signal){
  const {fps}=p.profile;
  if(!Number.isSafeInteger(frame)||frame<c.start||frame>=c.start+c.duration||c.duration<3||c.duration>20*fps)
    throw fault('一次跟随 3 帧到 20 秒。请将蒙版或调节层裁至连续镜头内。',422);
  if(![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!Number.isFinite(size)||size<.06||size>.4)
    throw fault('请选择画面内的跟踪区域。',422);
  if(c.adjustment){
    const end=c.start+c.duration;
    const shots=activeClips(p).filter(k=>k.track==='video'&&k.enabled!==false&&!k.hidden&&k.start<end&&k.start+k.duration>c.start);
    if(!shots.length||shots.some(k=>k.start>c.start||k.start+k.duration<end))
      throw fault('调节层跨越镜头边界。请先缩短到同一个连续画面，或分段添加位移关键帧。',422);
  }
  const plane=gradeDiagnostic(p,c.id,frame,'sample');
  const factor=Math.min(1,384/Math.max(plane.profile.width,plane.profile.height));
  const width=2*Math.round(plane.profile.width*factor/2),height=2*Math.round(plane.profile.height*factor/2);
  if(Math.min(width,height)<32)throw fault('跟踪画面太小，请放大后再试。',422);
  const clips=plane.timeline.clips.filter(k=>!c.adjustment||k.id!==c.id).map(k=>({...k,muted:true}));
  // Camera shake is applied after grading but before the alpha mask.
  // The sampler for color intentionally omits it. Tracking must keep it.
  if(!c.adjustment&&c.pictureEffects?.length)clips[0].pictureEffects=c.pictureEffects;
  if(!clips.some(k=>k.track==='video'&&p.assets.some(a=>a.id===k.assetId&&a.kind==='video')))
    throw fault('请选择带有运动的录像，静态图片可直接记录关键帧。',422);
  const target={...plane,profile:{width,height,fps},timeline:{...plane.timeline,clips}};
  return scratch(directory,async dir=>{
    const output=path.join(dir,'under.mp4');
    await renderProject(target,{directory:dir,output,preview:true,window:{fromFrame:c.start,toFrame:c.start+c.duration},signal});
    const at=frame-c.start,stride=Math.max(1,Math.round(fps/12)),indices=[];
    for(let i=0;i<c.duration;i++)if(!(i%stride)||i===at||i===c.duration-1)indices.push(i);
    const raw=path.join(dir,'samples.gray'),bytes=width*height;
    await run(await requiredTool('ffmpeg'),[...ffBase,...inputArgs(output),'-an',
      '-vf',`select='not(mod(n,${stride}))+eq(n,${at})+eq(n,${c.duration-1})',format=gray`,
      '-fps_mode','passthrough','-threads','1','-f','rawvideo',raw],{signal});
    const data=await readFile(raw,{signal});
    if(data.length!==indices.length*bytes)throw fault('跟踪帧与合成时钟不符，未修改蒙版。',422);
    const frames=indices.map((n,i)=>({frame:n,data:data.subarray(i*bytes,(i+1)*bytes)}));
    if(anchors)return trackPlane(frames,{width,height,frame:at,anchors,size,recover},signal);
    return trackedPath(frames,{width,height,frame:at,x,y,size,recover},signal);
  });
}
