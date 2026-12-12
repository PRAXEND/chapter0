import {ffBase,run,requiredTool,inputArgs,scratch,backgroundMedia} from './media-runtime.mjs';
import {rename,lstat} from 'node:fs/promises';
import path from 'node:path';
import {stat,readFile,readdir,unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';
import {previewProject} from './proxies.mjs';
import {fault} from './project.mjs';
import {fileHash} from './media.mjs';
import {partFile,previewParts,previewProofs} from './preview-parts.mjs';
import {windowIdentity,timelineFrames} from './playback-identity.mjs';

// Projects can be reopened at the same revision after upgrading the compositor.
const inputs=['../www/motion-anchor.js','./audio-channel.mjs','../www/mix-routing.js','./type-motion.mjs','../www/type-design.js','./lens-effects.mjs','../www/lens-effects.js','../www/layer-links.js','./path-matte.mjs','../www/mask-path.js','./metal-preview.mjs','../scripts/metal-preview.swift','../www/frame-clock.js','./playback-identity.mjs','./draft-preview.mjs','./preview-parts.mjs','./mix-bus.mjs','../www/canvas-tools.js','./grade-diagnostic.mjs','./retime-audio.mjs','./color-grade.mjs','../www/color-grade.js','./envelopes.mjs','../www/envelopes.js','./proxies.mjs','../www/tracks.js','./adjustments.mjs','../www/adjustments.js','./media.mjs','./motion-components.mjs','./motion-dom.mjs','./motion-render.mjs','./motion-font.mjs',
  './motion-jsx.generated.mjs','../scripts/motion-webkit.swift','../www/motion-clock.js',
  './presentation.mjs','./portrait-paper.mjs','../www/clip-automation.js','../www/retime.js','./clip-mask.mjs','./clip-edit.mjs','./framing.mjs','./news-effects.mjs','./graphic-keys.mjs','./text-tracks.mjs','./polygon.mjs','./viewport.mjs'];
const rendererVersion=Promise.all(inputs.map(name=>readFile(new URL(name,import.meta.url)))).then(parts=>{
  const hash=createHash('sha256').update(os.release());
  for(const bytes of parts)hash.update(bytes);
  return hash.digest('hex');
});
const safeFile=/^[a-f0-9]{16}-\d+-\d+-\d+\.(mp4|jpg)$/;
// Independent QA must never compare an encoded candidate against its own preview.
async function signature(project,from,to,options,frozen,kind){
  const {video,sound,keys}=windowIdentity(project,from,to,{...options,still:kind==='still'});
  const base=createHash('sha256').update(await rendererVersion).update(JSON.stringify([kind,frozen||false,options.key||options.quality||'original']));
  const picture=base.copy().update(video).digest('hex');
  const mix=sound&&createHash('sha256').update(await rendererVersion).update(sound).digest('hex');
  const prefix=base.update(picture).update(mix||'').digest('hex').slice(0,16)+'-'+(kind==='draft'?1:2)+'-';
  return {prefix,picture,mix,keys};
}
export function draftPreviews(store,media){
  const active=new Map(),lastClean=new Map();
  const {valid,seal}=previewProofs(fileHash);
  let stillQueue=Promise.resolve(),windowQueue=Promise.resolve(),closed=false;
  // On a small Mac one scrub and one playback segment may run while an export is in progress.
  // A new drag cancels its predecessor before taking a decoder or native WebKit process.
  function schedule(task,still){
    const prior=still?stillQueue:windowQueue;
    const next=prior.then(task,task);
    if(still)stillQueue=next.catch(()=>{});else windowQueue=next.catch(()=>{});
    return next;
  }
  async function share(file,producer,signal,background=false){
    signal?.throwIfAborted();
    if(closed)throw fault('预览服务已关闭。',503);
    // Publish the in-flight entry before the first asynchronous filesystem
    // check, otherwise one waiter can cancel the decoder under a second one.
    let entry=active.get(file);
    if(!entry||entry.controller.signal.aborted){
      const controller=new AbortController();
      entry={controller,users:0};
      entry.work=valid(file,controller.signal).then(ready=>{
        if(ready)return;
        controller.signal.throwIfAborted();
        const produce=async()=>{
          controller.signal.throwIfAborted();
          const result=await producer(controller.signal);
          await seal(file,result?.sha256,controller.signal);
        };
        return schedule(background?()=>backgroundMedia(produce):produce,file.endsWith('.jpg'));
      })
        .finally(()=>{if(active.get(file)===entry)active.delete(file);});
      active.set(file,entry);
    }
    entry.users++;let cancel;
    try{
      if(!signal)return await entry.work;
      await Promise.race([entry.work,new Promise((_,reject)=>{
        cancel=()=>reject(signal.reason);signal.addEventListener('abort',cancel,{once:true});
        if(signal.aborted)cancel();
      })]);
    }finally{
      if(cancel)signal.removeEventListener('abort',cancel);
      if(--entry.users===0 && active.get(file)===entry)entry.controller.abort();
    }
  }
  async function trim(directory){
    const now=Date.now();
    if(now-(lastClean.get(directory)||0)<30000)return;
    lastClean.set(directory,now);
    const names=await readdir(directory).catch(()=>[]);
    const files=new Set(names);
    const rows=(await Promise.all(names.filter(n=>safeFile.test(n)||partFile.test(n)&&!n.endsWith('.sha256')).map(async name=>{
      const file=path.join(directory,name),s=await lstat(file).catch(()=>null);
      if(!s?.isFile())return;
      const sidecars=[file+'.sha256'];
      if(safeFile.test(name)&&name.endsWith('.mp4'))
        sidecars.push(file.slice(0,-4)+'.srt',file+'.m4s',file+'.m4s.sha256');
      const extras=sidecars.filter(f=>files.has(path.basename(f)));
      const sizes=await Promise.all(extras.map(f=>lstat(f).then(v=>v.size,()=>0)));
      return {file,extras,time:s.mtimeMs,size:sizes.reduce((sum,n)=>sum+n,s.size)};
    }))).filter(Boolean).sort((a,b)=>a.time-b.time);
    let bytes=rows.reduce((n,f)=>n+f.size,0);
    for(const f of rows){
      if(bytes<=256*1024**2||f.time>now-120000)break;
      if(active.has(f.file))continue;
      try{await unlink(f.file);}catch{continue;}
      bytes-=f.size;
      for(const addon of f.extras)await unlink(addon).catch(()=>{});
    }
  }
  async function cachedSegment(project,frame,minAhead=1,fromFrozenPicture=false,options={}){
    const folder=path.join(store.paths(project.id).cache,'drafts'),length=timelineFrames(project);
    const names=await readdir(folder).catch(()=>[]);
    let best;
    for(const name of names){
      if(!name.endsWith('.mp4')||!safeFile.test(name))continue;
      const [,,fromFrame,toFrame]=name.slice(0,-4).split('-').map(Number);
      if(fromFrame>frame||toFrame>length||toFrame-frame<Math.min(minAhead,length-frame)||best&&toFrame<=best.toFrame)continue;
      const {prefix}=await signature(project,fromFrame,toFrame,options,fromFrozenPicture,'window');
      if(name.startsWith(prefix)&&await valid(path.join(folder,name),options.signal))best={name,revision:project.revision,fromFrame,toFrame};
    }
    return best;
  }
  async function request(project,frame,mode,signal,frozenPicture,options={}){
    signal?.throwIfAborted();
    if(!Number.isSafeInteger(frame)||frame<0)throw fault('请选择有效的预览帧。');
    const length=timelineFrames(project);
    if(!length)throw fault('时间线上出现片段后即可预览。',409);
    if(frame>=length&&mode!=='draft')throw fault('播放头已超出时间线。',422);
    const span=Math.round(6*project.profile.fps),still=mode==='still';
    if(mode==='window'&&!options.reverse&&!options.align){
      const present=await cachedSegment(project,frame,2*project.profile.fps,frozenPicture,{...options,signal});
      if(present)return present;
    }
    const grid=Math.floor(frame/span)*span;
    // Starting at the end of a cold grid bucket must not decode six seconds just to
    // play a few frames and stall. Give the next segment a full prefetch interval.
    const fromFrame=still||options.align?frame:options.reverse?Math.max(0,frame+1-span):mode==='draft'?Math.max(0,Math.min(frame,length-span)):frame-grid>span/2?frame:grid;
    const toFrame=Math.min(length,still?frame+1:fromFrame+span);
    const stamp=await signature(project,fromFrame,toFrame,options,frozenPicture,mode);
    const name=stamp.prefix+fromFrame+'-'+toFrame+(still?'.jpg':'.mp4');
    const directory=store.paths(project.id).cache,folder=path.join(directory,'drafts'),output=path.join(folder,name);
    const {quality,proxies}=options;
    const scaled=frozenPicture?project:previewProject(project,quality);
    const maxWidth=quality?scaled.profile.width:960;
    await share(output,async signal=>{
      if(still){
        if(frozenPicture&&media.frameAt){
          const seconds=Math.max(0,frame/project.profile.fps-0.000001);
          return media.frameAt(frozenPicture,seconds,output,{signal,maxWidth});
        }
        return media.renderProjectFrame(scaled,{directory,output,frame,signal,maxWidth,proxies});
      }
      const render=mode==='window'&&media.renderPreviewWindow||media.renderProject;
      const parts=mode==='window'&&!frozenPicture&&media.fileHash&&media.renderPreviewWindow?
        previewParts(folder,stamp.picture,stamp.mix,media.fileHash,signal,await rendererVersion):null;
      const result=await render(scaled,{directory,output,proxies,preview:true,window:{fromFrame,toFrame},signal,frozenPicture,parts});
      if(mode==='window'&&media.renderPreviewWindow&&toFrame<length){
        // A prepared region includes its priming headers. Plain MP4 remains
        // available for reverse and for WebKit builds without MediaSource.
        await fragment(output,signal).catch(()=>signal?.throwIfAborted());
      }
      return result;
    },signal,options.align);
    signal?.throwIfAborted();await trim(folder);
    return {name,revision:project.revision,fromFrame,toFrame};
  }
  async function fragment(file,signal){
    if(!safeFile.test(path.basename(file))||!file.endsWith('.mp4'))throw fault('只支持播放预览。',422);
    const target=file+'.m4s';
    const [ready,original]=await Promise.all([lstat(target).catch(()=>null),stat(file)]);
    if(ready?.isFile()&&ready.size>0&&ready.mtimeMs>=original.mtimeMs&&await valid(target,signal))return target;
    // No re-encode. delay_moov retains the AAC priming edit list. Use the
    // same time base on each segment, even if its AVC encoder has changed.
    await scratch(path.dirname(file),async tmp=>{
      const dest=path.join(tmp,'fragment.mp4');
      await run(await requiredTool('ffmpeg'),[...ffBase,...inputArgs(file),'-map','0:v:0','-map','0:a:0',
        '-c','copy','-movflags','+frag_keyframe+delay_moov+default_base_moof+omit_tfhd_offset+skip_trailer',
        '-avoid_negative_ts','disabled','-video_track_timescale','120000','-map_metadata','-1',dest],{signal});
      signal?.throwIfAborted();
      await rename(dest,target);
      await seal(target,null,signal);
    });
    return target;
  }
  async function close(){
    closed=true;const pending=[...active.values()];for(const e of pending)e.controller.abort();
    await Promise.allSettled([...pending.map(e=>e.work),stillQueue,windowQueue]);
  }
  return {valid,fragment,cachedSegment,open:(p,f=0,s)=>request(p,f,'draft',s),still:(p,f,s,picture,options)=>request(p,f,'still',s,picture,options),segment:(p,f,s,picture,options)=>request(p,f,'window',s,picture,options),close};
}
