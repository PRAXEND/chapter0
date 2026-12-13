import {isDeepStrictEqual as same} from 'node:util';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {activeClips} from '../www/tracks.js';
import {endFrame} from '../www/export-model.js';
import {sourceAt} from '../www/clip-automation.js';
import {route} from '../www/mix-routing.js';
import {ffBase,run,requiredTool,scratch,inputArgs} from './media-runtime.mjs';
import {privateVoiceReference} from './style-audio.mjs';
import {auditMix} from './audio-audit.mjs';
import {sequenceStrip} from './filmstrip.mjs';
import {shotFingerprint} from './director-visual.mjs';

const active=p=>activeClips(p).filter(c=>c.enabled!==false&&!c.hidden);
const digest=data=>createHash('sha256').update(data).digest('hex');
const check=(test,message)=>{if(!test)throw Error(message);};
const stop=c=>c.start+c.duration;
export function compareWindow(left,right){
  const a=new Map(active(left).map(c=>[c.id,c])),b=new Map(active(right).map(c=>[c.id,c]));
  const list=[];
  for(const id of new Set([...a.keys(),...b.keys()])){
    const prev=a.get(id),next=b.get(id);
    if(same(prev,next))continue;
    const spans=[prev,next].filter(Boolean);
    list.push({id,fromFrame:Math.min(...spans.map(c=>c.start)),toFrame:Math.max(...spans.map(stop)),track:spans[0].track});
  }
  const masterChanged=!same(left.timeline.master,right.timeline.master);
  return {changed:list.slice(0,48),count:list.length,masterChanged};
}
export function priorTake(p,store,revision,{audio=false}={}){
  check(Number.isSafeInteger(revision)&&revision>=0&&revision<p.revision,'请使用本工程更早的版本号。');
  const old=store.revision(p.id,revision);
  check(old.id===p.id&&same(p.profile,old.profile),'版本不属于同一工程时钟。');
  if(!audio)check(p.settings.shareFrames===true&&old.settings?.shareFrames===true,'修改前后都要允许查看画面。');
  const files=new Map(p.assets.map(a=>[a.id,a]));
  for(const c of active(old)){
    if(!c.assetId)continue;
    const a=files.get(c.assetId),then=old.assets.find(k=>k.id===c.assetId);
    check(a?.sha256&&a.sha256===then?.sha256&&!privateVoiceReference(p,a),'旧版素材不再可用，无法对比。');
  }
  return {...old,assets:p.assets,settings:{...old.settings,shareFrames:p.settings.shareFrames,shareTranscript:p.settings.shareTranscript}};
}

// Source, compositing, speech and effect clocks for each sample, without
// exporting transcript text or private filenames.
export function cutMap(p,frames){
  const clips=active(p),assets=new Map(p.assets.map(a=>[a.id,a]));
  return frames.map(frame=>({
    frame,layers:clips.filter(c=>c.start<=frame&&frame<stop(c)).map(c=>{
      const a=assets.get(c.assetId);
      const result={id:c.id,track:c.track,local:frame-c.start};
      if(a&&!privateVoiceReference(p,a)){
        result.assetId=a.id;
        if(a.kind!=='image')result.sourceSeconds=Number((sourceAt(c,frame-c.start)/p.profile.fps).toFixed(6));
        if(a.hasAudio&&!c.muted)result.bus=route(c,a);
      }
      if(c.motion)result.componentId=c.motion.componentId;
      if(c.actionFrame!=null)result.actionOffset=frame-c.actionFrame;
      if(c.soundBinding)result.boundTo=c.soundBinding.ownerId;
      return result;
    })
  }));
}
export function focalFrames(p,limit=3,priority=[]){
  const clips=active(p),n=endFrame(p),fps=p.profile.fps;
  const frames=[];
  function push(f){
    if(Number.isSafeInteger(f)&&f>=0&&f<n&&!frames.some(x=>Math.abs(f-x)<6)&&frames.length<limit)frames.push(f);
  }
  for(const f of priority)push(f);
  for(const c of clips.filter(k=>k.actionFrame!=null&&k.track==='video'))push(c.actionFrame);
  for(const c of clips.filter(k=>k.soundBinding||k.role==='sfx'||k.motion))push(c.start);
  const cuts=clips.filter(c=>c.track==='video'&&c.start>0&&c.start<n).map(c=>c.start);
  for(const pos of [.5,.15,.8])if(cuts.length)push(cuts[Math.floor(cuts.length*pos)]);
  if(n>1)push(Math.min(n-1,Math.round(fps)));
  return frames;
}
export async function stripFor(p,cache,frame,count,signal,{source='timeline',candidate,role,total}={}){
  const frozen=source==='candidate';
  if(frozen){check(candidate,'本次未绑定已冻结的首版。');await candidate.assertFrozen();}
  const {bytes,meta}=await sequenceStrip(p,cache,frame,count,signal,frozen?candidate.file:null,total);
  if(frozen)await candidate.assertFrozen();
  const inspected=meta.frames.map((k,i)=>({source,seconds:k/p.profile.fps,frame:k,sha256:meta.sha256,tile:i,
    ...(frozen?{artifactSha256:candidate.sha256,revision:candidate.revision,jobId:candidate.jobId}:
      {revision:p.revision,timelineHash:shotFingerprint(p)})}));
  return {image:{role:(role|| (frozen?'冻结首版':'当前合成'))+' · 按帧连续 · '+meta.fromFrame+'–'+(meta.toFrame-1),frame,bytes,inspected},
    data:{...meta,revision:p.revision,source,clock:cutMap(p,meta.frames)}};
}
export async function reviewStrips(ctx){
  const {p,store,signal,a}=ctx,{count=9,source='timeline'}=a;
  check(p.settings?.shareFrames===true&&['timeline','candidate'].includes(source),'连续复看需要工程帧分享和正确的画面来源。');
  let take=p;
  if(source==='candidate'){
    check(ctx.reviewCandidate,'本次没有可复看的冻结文件。');
    take=priorTakeOrCurrent(p,store,ctx.reviewCandidate.revision);
  }
  const focus=a.centers??focalFrames(take);
  check(Array.isArray(focus)&&focus.length&&focus.length<=4,'请选择 1–4 个动作或剪点中心帧。');
  const images=[],strips=[];
  for(const frame of focus){
    const row=await stripFor(take,store.paths(p.id).cache,frame,count,signal,{source,candidate:ctx.reviewCandidate});
    images.push(row.image);strips.push(row.data);
  }
  return {data:{strips,order:'左上起逐行，每格一帧。时钟列出原片秒、图层和同期声。'},images};
}
const priorTakeOrCurrent=(p,store,v)=>v===p.revision?p:priorTake(p,store,v);

export async function imageDelta(dir,left,right,signal){
  const ff=await requiredTool('ffmpeg');
  const pixels=async data=>{
    const file=path.join(dir,'measure.jpg'),raw=path.join(dir,'measure.rgb');
    await writeFile(file,data,{signal});
    await run(ff,[...ffBase,...inputArgs(file),'-vf','scale=128:96:flags=area','-frames:v','1','-pix_fmt','rgb24',
      '-f','rawvideo',raw],{signal});
    return readFile(raw,{signal});
  };
  const a=await pixels(left),b=await pixels(right);
  let total=0,changed=0;
  for(let i=0;i<a.length;i+=3){
    const d=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
    total+=d;if(d>=12)changed++;
  }
  return {beforeSha256:digest(left),afterSha256:digest(right),meanRgbDelta:+(3*total/a.length).toFixed(2),
    changedFraction:+(3*changed/a.length).toFixed(4)};
}
export async function reviewChange({p,store,signal,a}){
  const {revision=p.revision-1,mode='picture',count=8}=a;
  check(['picture','sound','both'].includes(mode),'请指定 picture、sound 或 both。');
  if(mode!=='sound')check(Number.isInteger(count)&&count>=2&&count<=16,'对照片帧数应为 2–16。');
  const before=priorTake(p,store,revision,{audio:mode==='sound'});
  const result=compareWindow(before,p),n=Math.min(endFrame(before),endFrame(p));
  check(n>0,'修改前后需要有可重叠的时间。');
  const frame=a.frame??Math.min(n-1,result.changed[0]?.fromFrame??0);
  const cache=store.paths(p.id).cache;
  const data={beforeRevision:before.revision,revision:p.revision,...result},images=[];
  if(mode!=='sound'){
    const strips=[];
    const left=Math.max(0,Math.min(n-count,frame-Math.floor(count/2)));
    const focus=left+Math.floor(Math.min(count,n)/2);
    check(Number.isSafeInteger(frame)&&frame>=0&&frame<n,'对比位置须同时存在于两个版本。');
    for(const take of [before,p]){
      const old=take===before;
      const row=await stripFor(take,cache,focus,Math.min(count,Math.max(2,n)),signal,{role:old?'修改前':'修改后',total:n});
      if(old)delete row.image.inspected;
      strips.push(row.data);images.push(row.image);
    }
    data.picture={strips,metrics:await scratch(cache,d=>imageDelta(d,images[0].bytes,images[1].bytes,signal)),
      note:'差异比例只作定位。结合前后帧判断时序、主体和衔接。'};
  }
  if(mode!=='picture'){
    const w={fromFrame:a.fromFrame??Math.max(0,frame-Math.round(p.profile.fps)),toFrame:a.toFrame??Math.min(n,frame+Math.round(p.profile.fps*2))};
    data.sound={before:await auditMix(before,cache,w,signal,store),after:await auditMix(p,cache,w,signal,store)};
  }
  return {data,images};
}

// A successful local change remains committed even when inspection is
// unavailable. Do not invite a retry of the write, or attach a stale image.
export async function reviewPatch({p,previous,edits,targets,store,signal}){
  const revision=previous.revision;
  const bare=status=>({data:{status,beforeRevision:revision,revision:p.revision},images:[]});
  let picture=false,sound=false;
  const audioKeys=['mixBus','gain','muted','ducking','audioAdjust'];
  for(const {clipId,changes} of edits){
    const clip=previous.timeline.clips.find(c=>c.id===clipId);
    const audioTrack=['music','narration'].includes(clip?.track);
    for(const key of Object.keys(changes)){
      if(audioTrack||audioKeys.includes(key)||key==='envelope'&&changes.envelope?.volume)sound=true;
      if(!audioTrack&&!audioKeys.includes(key)&&(key!=='envelope'||!changes.envelope||
           Object.keys(changes.envelope).some(k=>!['volume','offset'].includes(k))))picture=true;
      if(key==='sourceIn'&&clip?.track==='video'&&!clip.muted)sound=true;
    }
  }
  if(p.settings.shareFrames!==true)picture=false;
  if(!picture&&!sound)return bare('private');
  const {fromFrame,toFrame}=targets[0];
  const frame=Math.floor((fromFrame+toFrame-1)/2);
  const mode=!picture?'sound':sound?'both':'picture';
  const pad=Math.round(.8*p.profile.fps);
  const current=()=>{
    const latest=store.get(p.id);
    return latest.revision===p.revision&&(!picture||latest.settings.shareFrames===true);
  };
  if(!current())return bare('superseded');
  try{
    const a={frame,count:6,mode,revision,fromFrame:Math.max(0,frame-pad),toFrame:Math.min(endFrame(p),frame+pad+1)};
    const {images,data}=await reviewChange({p,store,signal,a});
    if(!current())return bare('superseded');
    // Only the current strip counts as evidence. Keep tool output small;
    // review.compare can supply the full per-layer map for another window.
    const summary={status:'checked',beforeRevision:revision,revision:p.revision,mode,frame,
      ...(data.picture&&{picture:{frames:data.picture.strips[1].frames,metrics:data.picture.metrics}})};
    if(data.sound){
      const compact=({master,buses,sha256,total,subjective})=>({master,buses,sha256,flags:total,subjective});
      summary.sound={fromFrame:a.fromFrame,toFrame:a.toFrame,before:compact(data.sound.before),after:compact(data.sound.after)};
    }
    return {images,data:summary};
  }catch(error){
    signal?.throwIfAborted();
    return bare(current()?'inspection-unavailable':'superseded');
  }
}
