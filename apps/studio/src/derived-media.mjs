import {changingTempo,retimeAudio} from './retime-audio.mjs';
import {bakeMotion,processNames} from './bake-motion.mjs';
import {placeMedia} from '../www/splice.js';
import {sample,localKeys} from '../www/envelopes.js';
import {laneFor,isLocked} from '../www/tracks.js';
import path from 'node:path';
import {writeFile,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {buildVisualInput,audioDecode,probeMedia,verifyOriginal} from './media.mjs';
import {inputArgs,ffBase,requiredTool,scratch,mediaSlot,run} from './media-runtime.mjs';
import {curveRuns,sourceAt,blendKeys,focusKeys} from '../www/clip-automation.js';
import {fault} from './project.mjs';

// Bake only source timing. Geometry, grading, masks, fades and gain stay editable.
async function bake(clip,asset,profile,kind,frame,dir,signal,smoothing){
  if(kind==='freeze'||!asset.hasAudio||!changingTempo(clip))
    return bakePicture(clip,asset,profile,kind,frame,dir,signal,smoothing);
  // Process the whole source clock once. Motion analysis and reverse chunk
  // boundaries must never reset audio phase or bake editable mix effects.
  const picture=await bakePicture(clip,{...asset,hasAudio:false},profile,kind,frame,dir,signal,smoothing);
  const ffmpeg=await requiredTool('ffmpeg'),fps=profile.fps;
  const audio=await retimeAudio({clip,asset,fps,first:clip.start,end:clip.start+clip.duration,
    ffmpeg,file:path.join(dir,'warped.f32'),signal,reverse:kind==='reverse'});
  const out=path.join(dir,'retimed.mov');
  await run(ffmpeg,[...ffBase,...inputArgs(picture),...audio,'-map','0:v:0','-map','1:a:0','-c:v','copy',
    '-c:a','pcm_s24le','-movflags','+faststart',out],{signal});
  const result=await probeMedia(out,{signal});
  if(Math.round(result.duration*fps)!==clip.duration||!result.hasAudio||!result.audioDuration||
    Math.abs(result.audioDuration*48000-clip.duration*48000/fps)>2)throw fault('变速后原声长度与画面不一致，保留原片。');
  return out;
}

async function bakePicture(clip,asset,profile,kind,frame,dir,signal,smoothing){
  const ffmpeg=await requiredTool('ffmpeg');
  const fps=profile.fps;
  const width=Math.max(2,2*Math.round(asset.width*(asset.pixelAspect||1)/2)),height=Math.max(2,2*Math.round(asset.height/2));
  const size={width,height,fps};
  const clean={id:clip.id,assetId:asset.id,track:'video',start:clip.start,duration:clip.duration,
    sourceIn:clip.sourceIn,speed:clip.speed,timeMap:clip.timeMap,sampleWindow:clip.sampleWindow,viewport:{x:0,y:0,width:1,height:1}};
  if(kind==='freeze'){
    const {args,chain}=buildVisualInput(clean,{start:frame,duration:1},asset,size,0);
    const out=path.join(dir,'freeze.png');
    await run(ffmpeg,[...ffBase,...args,'-filter_complex',chain,'-map','[v0]','-frames:v','1','-threads','1',out],{signal});
    return out;
  }
  if(kind!=='reverse')return bakeMotion(clean,asset,size,kind,smoothing,ffmpeg,dir,signal);
  // FFmpeg's reverse filter buffers every frame. Work backwards in short pieces
  // capped at ~96 MiB of decoded 4:2:0, with PCM boundaries on the project clock.
  const chunk=Math.max(1,Math.min(fps*4,Math.floor(96*1024**2/(1.5*width*height))));
  const parts=[];
  for(const original of curveRuns(clean).reverse()){
    let segment=original,input=asset;
    // Decode a fractional-rate source once. Otherwise every reverse chunk would
    // seek to the beginning to reconstruct the original fps/atempo phase.
    if(original.duration>chunk&&(asset.frameRate!==fps||(original.speed??1)!==1)){
      const stage=path.join(dir,'clock.mov');
      const {args,chain}=buildVisualInput(original,original,asset,size,0);
      let graph=chain;
      if(asset.hasAudio){
        const audio=audioDecode(original,fps,original.start,original.start+original.duration,asset);
        args.push('-ss',String(audio.source),...inputArgs(asset.path));
        graph+=';[1:a:0]'+audio.filter+'[sound]';
      }
      await run(ffmpeg,[...ffBase,...args,'-filter_complex',graph,'-map','[v0]','-c:v','libx264','-pix_fmt','yuv420p',
        '-preset','ultrafast','-crf','0','-threads','2','-g',String(Math.min(12,chunk)),'-video_track_timescale',String(fps*1000),
        ...(asset.hasAudio?['-map','[sound]','-ac','2','-c:a','pcm_s16le']:['-an']),stage],{signal});
      input={...asset,width,height,pixelAspect:1,frameRate:fps,path:stage,videoStart:0,audioStart:0};
      segment={...original,sourceIn:0,speed:1,sampleWindow:null};
    }
    for(let end=segment.start+segment.duration;end>segment.start;){
      const start=Math.max(segment.start,end-chunk),duration=end-start;
      const {args,chain}=buildVisualInput(segment,{start,duration},input,size,0);
      let graph=chain+`;[v0]reverse,setpts=N/(${fps}*TB)[back]`;
      const name='part-'+parts.length+'.mov';
      if(asset.hasAudio){
        const audio=audioDecode(segment,fps,start,end,input);
        args.push('-ss',String(audio.source),...inputArgs(input.path));
        graph+=';[1:a:0]'+audio.filter+',areverse,asetpts=PTS-STARTPTS[sound]';
      }
      await run(ffmpeg,[...ffBase,...args,'-filter_complex',graph,'-map','[back]','-c:v','libx264','-pix_fmt','yuv420p',
        '-preset','veryfast','-crf','14','-threads','2','-bf','0','-video_track_timescale',String(fps*1000),
        ...(asset.hasAudio?['-map','[sound]','-ac','2','-c:a','pcm_s16le']:['-an']),name],{cwd:dir,signal});
      parts.push('file '+name+'\nduration '+(duration/fps).toFixed(9));end=start;
    }
    if(input!==asset)await unlink(input.path);
  }
  const out=path.join(dir,'reverse.mp4');
  await writeFile(path.join(dir,'parts.txt'),parts.join('\n')+'\n');
  await run(ffmpeg,[...ffBase,'-f','concat','-safe','1',...inputArgs('parts.txt'),'-c:v','copy',
    ...(asset.hasAudio?['-c:a','aac','-b:a','192k']:['-an']),'-movflags','+faststart',out],{cwd:dir,signal});
  const check=await probeMedia(out,{signal});
  if(Math.round(check.duration*fps)!==clip.duration||Boolean(asset.hasAudio)!==Boolean(check.hasAudio))
    throw fault('倒放的帧数或原声不完整，保留原片。');
  return out;
}

export async function deriveClip(store,p,{baseRevision,clipId,kind,frame,placement='overlay',length,smoothing=15},signal){
  const c=p.timeline.clips.find(c=>c.id===clipId);
  const asset=p.assets.find(a=>a.id===c?.assetId);
  if(p.revision!==baseRevision||!c||isLocked(p,c))throw fault('片段已改变或锁定，请重新选择。',409);
  if(c.track!=='video'||asset?.kind!=='video'||!['freeze','reverse',...Object.keys(processNames)].includes(kind))throw fault('请选择录像片段。');
  const frozen=kind==='freeze';
  if(frozen&&(!Number.isSafeInteger(frame)||frame<c.start||frame>=c.start+c.duration))throw fault('请将播放头定位到片段内。');
  const id=frozen?randomUUID():c.id;
  let plan;
  if(frozen){
    if(!['overlay','insert','insertAll'].includes(placement))throw fault('请选择叠加、仅本轨插入或联动插入。');
    if(placement==='insertAll'&&laneFor(p,c)?.sync===false)throw fault('请先开启当前轨道的联动，或选择仅本轨插入。');
    const duration=length??Math.min(p.profile.fps*2,c.start+c.duration-frame);
    if(!Number.isSafeInteger(duration)||duration<1||frame+duration>p.profile.fps*86400)throw fault('定格长度须为正整数帧且不超过工程范围。');
    const values={};
    for(const key of ['opacity','rotation','offsetX','offsetY','maskX','maskY']){
      if(c.envelope?.[key])values[key]=[{frame:0,value:sample(localKeys(c,key),frame-c.start)}];
    }
    // Build the splice and check linked or locked tracks before decoding or importing.
    try{
      plan=placeMedia(p,{id,track:'video',laneId:c.laneId,start:frame,duration,sourceIn:0,fit:c.fit,
        viewport:c.viewport,mask:c.mask,layer:c.layer??0,pictureAdjust:c.pictureAdjust,
        ...(Object.keys(values).length&&{envelope:values}),
        ...(c.framing&&{framing:{from:blendKeys(focusKeys(c),frame-c.start)}})},placement);
    }catch(error){throw fault(error.message);}
    if(plan.at(-1).clip.layer>10000)throw fault('请先降低已有画面的层级。');
  }
  return mediaSlot(()=>scratch(store.paths(p.id).cache,async dir=>{
    await verifyOriginal(asset,signal);
    const file=await bake(c,asset,p.profile,kind,frame,dir,signal,smoothing);
    const source={name:((processNames[kind]||(frozen?'定格':'倒放'))+' · ')+path.parse(asset.name).name+path.extname(file),derivedFrom:asset.id,kind,
      originalHash:asset.sha256,sourceIn:sourceAt(c,frozen?frame-c.start:0),sourceEnd:sourceAt(c,frozen?frame-c.start+1:c.duration),
      fps:p.profile.fps,...(kind==='stabilize'&&{smoothing}),originalClip:c.id,originalRevision:p.revision};
    const {asset:added,revision}=await store.addAsset(p.id,file,source,{baseRevision,signal});
    signal?.throwIfAborted();
    if(frozen)plan.at(-1).clip.assetId=added.id;
    else plan=[{op:'update',id,changes:{assetId:added.id,sourceIn:0,timeMap:null,sampleWindow:null,speed:1}}];
    return {project:store.apply(p.id,revision,plan,'user'),id};
  }),signal);
}
