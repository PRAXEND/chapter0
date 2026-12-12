import path from 'node:path';
import {mkdir,statfs,lstat,readFile,writeFile,rename,unlink,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ffBase,run,requiredTool,inputArgs,scratch,backgroundMedia} from './media-runtime.mjs';
import {activeClips} from '../www/tracks.js';
import {fault} from './project.mjs';

// These are disposable video-only decodes. Audio is always read from the
// original, and a proxy path never enters the project or an export request.
const codec='h264-cfr-960-v1';
const even=n=>Math.max(2,2*Math.round(n/2));
const fingerprint=a=>createHash('sha256').update(codec+'.'+a.sha256).digest('hex');
const eligible=a=>a.kind==='video'&&/^[a-f0-9]{64}$/.test(a.sha256)&&Math.max(a.width,a.height)>960&&
  Math.min(a.width,a.height)>=16&&Number.isSafeInteger(a.frames)&&a.frames>0&&a.frames<=86400*120&&a.frameRate>0&&a.frameRate<=120&&(!a.pixelAspect||a.pixelAspect===1)&&
  Math.abs(a.duration*a.frameRate-a.frames)<.01;
const counts=a=>({id:a.id,name:a.name,eligible:eligible(a)});
export function previewQuality(value){
  if(value==null)return 'source';
  if(!['auto','source','half','quarter','proxy'].includes(value))throw fault('请选择有效的预览精度。',422);
  return value;
}
export function previewProject(p,quality='source'){
  previewQuality(quality);
  const {width,height}=p.profile;
  const size=Math.max(width,height);
  const factor=quality==='auto'?Math.min(1,1280/size):quality==='proxy'?Math.min(1,960/size):
    quality==='quarter'?.25:quality==='half'?.5:1;
  if(factor>=1||Math.min(width,height)*factor<32)return p;
  const profile={...p.profile,width:even(width*factor),height:even(height*factor)};
  // Positions are normalized. Keep user-entered pixel sizes proportional on the
  // reduced canvas, without rescaling the source clock or built-in V8 typography.
  const clips=p.timeline.clips.map(c=>{
    const style=c.style&&{...c.style};
    // ASS typography is expressed in canvas pixels. Keeping a full-size
    // shadow or letter spacing on a quarter canvas changes line width and
    // emphasis. Zero outline and negative tracking are meaningful values.
    if(style)for(const k of ['fontSize','outlineWidth','strokeWidth','letterSpacing','shadow']){
      if(Number.isFinite(style[k]))style[k]=k==='fontSize'?Math.max(1,style[k]*factor):style[k]*factor;
    }
    const graded=c.pictureAdjust&&(c.pictureAdjust.mosaic||c.pictureAdjust.blur);
    if(!style&&!graded)return c;
    const clip={...c};
    if(style)clip.style=style;
    // Per-shot and adjustment-layer grades both follow resizing to the output grid.
    if(graded){
      const a=clip.pictureAdjust={...c.pictureAdjust};
      for(const key of ['blur','mosaic'])if(a[key])a[key]*=factor;
    }
    return clip;
  });
  return {...p,profile,timeline:{...p.timeline,clips}};
}
async function verifyClock(a,signal){
  // Cheap header checks exclude most incompatible footage. Walk timestamps once
  // at creation so VFR with a plausible average rate cannot shift edit frames.
  const probe=await requiredTool('ffprobe');
  const info=JSON.parse(await run(probe,['-v','error','-protocol_whitelist','file','-select_streams','v:0',
    '-show_entries','stream=start_time:stream_tags=rotate:stream_side_data=rotation','-of','json',a.path],{signal}));
  const video=info.streams[0];
  if(!video||Math.abs(Number(video.start_time)||0)>.0001||video.side_data_list?.some(s=>s.rotation)||Number(video.tags?.rotate))
    throw fault('带旋转或时间偏移的素材请使用原片。',422);
  const times=await run(probe,['-v','error','-protocol_whitelist','file','-select_streams','v:0','-show_packets',
    '-show_entries','packet=pts_time','-of','csv=p=0',a.path],{signal,maxOutput:48*1024*1024});
  let count=0;
  const seen=new Uint8Array(a.frames);
  for(const row of times.split('\n')){
    if(!row)continue;
    const time=Number(row.split(',')[0])*a.frameRate,index=Math.round(time);
    if(!Number.isFinite(time)||index<0||index>=seen.length||seen[index]||Math.abs(time-index)>.02)
      throw fault('素材的帧间隔不固定，保留原片播放。',422);
    seen[index]=1;count++;
  }
  if(count!==a.frames)throw fault('原片帧数无法核实，请保留原片播放。',422);
}
export function createProxyStore(store,media){
  const active=new Map(),verified=new Map(),suppressed=new Set(),pending=new Map();
  let idleTimer,closed=false;
  function queueAuto(p,a){
    if(closed||!eligible(a)||Math.max(a.width,a.height)<2560||a.duration>3600)return;
    const {file}=paths(p,a);
    if(suppressed.has(file)||active.has(file)||pending.has(file)||pending.size>=12)return;
    pending.set(file,{p,a});
    schedule();
  }
  function schedule(){
    if(closed||!pending.size||idleTimer||active.size)return;
    idleTimer=setTimeout(async()=>{
      idleTimer=null;
      if(closed||active.size||!pending.size)return;
      const [file,{p,a}]=pending.entries().next().value;
      pending.delete(file);
      const controller=new AbortController();
      const task=(async()=>{
        const {bavail,bsize}=await statfs(path.dirname(a.path));
        if(bavail*bsize<2*1024**3+Math.ceil(a.duration*1800000))return;
        const project=store.get(p.id);
        if(!project?.assets.some(x=>x.id===a.id&&x.sha256===a.sha256)||
          !activeClips(project).some(c=>c.track==='video'&&!c.hidden&&c.enabled!==false&&c.assetId===a.id))return;
        await backgroundMedia(()=>prepare(p,a,controller.signal));
      })();
      active.set(file,{controller,task,auto:true});
      try{await task;}catch{if(!controller.signal.aborted)suppressed.add(file);}
      finally{active.delete(file);schedule();}
    },650);
    idleTimer.unref?.();
  }
  const paths=(p,a)=>{
    const dir=path.join(store.paths(p.id).cache,'proxies'),base=path.join(dir,fingerprint(a));
    return {dir,file:base+'.mp4',label:base+'.json'};
  };
  async function lookup(p,a,signal){
    if(!eligible(a))return null;
    try{
      const {dir,file,label}=paths(p,a),stat=await lstat(file);
      if(!stat.isFile()||!stat.size||path.dirname(await realpath(file))!==await realpath(dir))return null;
      const tag=[stat.ino,stat.size,stat.ctimeMs].join('/');
      const old=verified.get(file);
      if(old?.tag===tag)return old.result;
      if(!(await lstat(label)).isFile())return null;
      const proof=JSON.parse(await readFile(label,'utf8'));
      if(proof.source!==a.sha256||proof.codec!==codec||proof.hash!==await media.fileHash(file,{signal}))return null;
      const info=await media.probeMedia(file,{signal});
      if(info.frames!==a.frames||info.frameRate!==a.frameRate||info.hasAudio||Math.abs(info.duration-a.duration)>.5/a.frameRate)return null;
      const result={path:file,hash:proof.hash,width:info.width,height:info.height,size:stat.size};
      verified.set(file,{tag,result});return result;
    }catch{signal?.throwIfAborted();return null;}
  }
  async function prepare(p,a,signal){
    const {dir,file,label}=paths(p,a);
    await mkdir(dir,{recursive:true});
    const generation=await media.verifyOriginal(a,signal);
    if(await lookup(p,a,signal))return;
    await verifyClock(a,signal);
    const factor=960/Math.max(a.width,a.height);
    await scratch(dir,async tmp=>{
      const output=path.join(tmp,'video.mp4'),tag=path.join(tmp,'tag');
      await run(await requiredTool('ffmpeg'),[...ffBase,...inputArgs(a.path),'-map','0:v:0','-an','-sn','-dn',
        '-vf','scale='+even(a.width*factor)+':'+even(a.height*factor)+':flags=fast_bilinear,setsar=1',
        '-fps_mode','passthrough','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf','20',
        '-g','12','-bf','0','-threads','2','-movflags','+faststart','-map_metadata','-1',output],{signal});
      const info=await media.probeMedia(output,{signal});
      if(info.frames!==a.frames||info.frameRate!==a.frameRate||Math.abs(info.duration-a.duration)>.5/a.frameRate)
        throw fault('代理的时间码校验未通过，已保留原片。',422);
      const hash=await media.fileHash(output,{signal});
      await writeFile(tag,JSON.stringify({source:a.sha256,codec,hash}),{mode:0o600});
      signal?.throwIfAborted();
      if(await media.verifyOriginal(a,signal)!==generation)throw fault('生成代理期间原片被替换，请重试。',409);
      verified.delete(file);
      await rename(output,file);await rename(tag,label);
    });
  }
  async function list(p,signal){
    const result=[];
    for(const a of p.assets.filter(a=>a.kind==='video')){
      const proxy=await lookup(p,a,signal);
      result.push({...counts(a),ready:!!proxy,size:proxy?.size||0});
    }
    return result;
  }
  async function apply(p,{op,id},signal){
    const a=p.assets.find(a=>a.id===id);
    if(!a||!eligible(a))throw fault('请选用长边超过 960 像素的恒定帧率、方形像素原片。',422);
    const {file,label}=paths(p,a);
    pending.delete(file);
    if(op==='clear')suppressed.add(file);
    else if(op==='prepare')suppressed.delete(file);
    const background=[...active.values()].find(e=>e.auto);
    if(background){
      background.controller.abort();
      await background.task.catch(()=>{});
    }
    if(active.size)throw fault('另一个代理正在处理，请稍后重试。',409);
    if(op==='clear'){
      verified.delete(file);
      for(const entry of [label,file])await unlink(entry).catch(e=>{if(e.code!=='ENOENT')throw e;});
    }else if(op==='prepare'){
      const controller=new AbortController();
      const task=prepare(p,a,AbortSignal.any([controller.signal,signal]));
      active.set(file,{controller,task});
      try{await task;}finally{active.delete(file);schedule();}
    }else throw fault('请选择生成或清理代理。',422);
    schedule();return {id,ready:!!await lookup(p,a,signal)};
  }
  async function sources(p,quality,signal,allowPrepare=true){
    const proxies=new Map();
    if(!['auto','proxy'].includes(quality))return proxies;
    const usable=new Set(),skip=new Set();
    for(const c of activeClips(p)){
      if(c.track!=='video'||c.enabled===false||c.hidden)continue;
      if(c.timeMap||c.speed!=null&&c.speed!==1)skip.add(c.assetId);
      else usable.add(c.assetId);
    }
    for(const a of p.assets){
      if(!usable.has(a.id)||skip.has(a.id)||a.frameRate!==p.profile.fps)continue;
      if(quality==='auto'&&Math.max(a.width,a.height)<2560)continue;
      const cached=await lookup(p,a,signal);
      if(allowPrepare&&!cached&&quality==='auto')queueAuto(p,a);
      if(cached)try{
        await media.verifyOriginal(a,signal);
        proxies.set(a.id,cached);
      }catch{signal?.throwIfAborted();}
    }
    return proxies;
  }
  async function close(){
    closed=true;clearTimeout(idleTimer);pending.clear();
    const tasks=[...active.values()];for(const e of tasks)e.controller.abort();
    await Promise.allSettled(tasks.map(e=>e.task));
  }
  return {list,apply,sources,close};
}
