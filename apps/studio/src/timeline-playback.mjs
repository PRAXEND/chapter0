import path from 'node:path';
import {realpath,stat} from 'node:fs/promises';
import {fault} from './project.mjs';
import {hasResizedText} from './motion-components.mjs';
import {previewQuality,previewProject} from './proxies.mjs';
import {playbackIdentity,pictureIdentity,timelineFrames,windowIdentity} from './playback-identity.mjs';

const jobFile=/^cut-([a-zA-Z0-9_-]{1,128})\.mp4$/;
const draftFile=/^([a-f0-9]{16})-(\d+)-(\d+)-(\d+)\.(jpg|mp4)$/;
function current(store,p,expected){
  if(!Number.isSafeInteger(expected)||expected!==p.revision||store.get(p.id).revision!==expected)
    throw fault('工程版本已更新，请读取最新时间线。',409);
}
async function inside(file,root){
  const [target,parent]=await Promise.all([realpath(file),realpath(root)]);
  return target.startsWith(parent+path.sep)?target:null;
}
export function timelinePlayback(store,media,drafts,proxyStore){
  async function context(p,quality,signal,prepare){
    quality=previewQuality(quality);
    const proxies=await proxyStore?.sources(p,quality,signal,prepare);
    const key=quality;
    return {proxies,key,quality};
  }
  const verified=new Map(),issued=new Map();
  const receipt=(p,identity,name,quality)=>[p.id,p.revision,identity,name,quality].join('/');

  async function matchingCut(p,job,identity,signal){
    if(!job||job.kind==='manual-export'||job.projectId!==p.id||job.status!=='done'||!job.files?.video||job.qa?.candidatePlayable===false)return null;
    const expectedHash=job.qa?.artifactSha256||job.renderedSha256;
    if(!/^[a-f0-9]{64}$/.test(expectedHash||''))return null;
    const snapshot=job.snapshot||store.revision(p.id,job.revision);
    if(!job.textAspectVersion&&hasResizedText(snapshot))return null;
    if(snapshot.id!==p.id||snapshot.revision!==job.revision||playbackIdentity(snapshot)!==identity)return null;
    const target=await inside(job.files.video,store.paths(p.id).outputs).catch(()=>null);
    if(!target||path.extname(target)!=='.mp4')return null;
    const info=await stat(target,{bigint:true}).catch(()=>null);
    if(!info?.isFile()||!info.size)return null;
    const key=[target,info.dev,info.ino,info.size,info.ctimeNs,info.mtimeNs,expectedHash,identity].join('/');
    if(verified.has(key))return verified.get(key)?target:null;
    const probed=await media.probeMedia(target,{signal});
    const {width,height,fps}=p.profile,count=timelineFrames(p);
    let valid=probed.kind==='video'&&probed.width===width&&probed.height===height&&probed.frames===count&&
      (!probed.frameRate||Math.abs(probed.frameRate-fps)<.001)&&Math.abs(probed.duration-count/fps)<=1.01/fps;
    if(valid)valid=await media.fileHash(target,{signal})===expectedHash;
    signal?.throwIfAborted();verified.set(key,valid);
    if(verified.size>64)verified.delete(verified.keys().next().value);
    return valid?target:null;
  }
  async function describe(p,{revision,frame,mode,signal,quality}){
    current(store,p,revision);signal?.throwIfAborted();
    const fps=p.profile.fps,length=timelineFrames(p);
    if(!length)throw fault('时间线为空。',409);
    if(!Number.isSafeInteger(frame)||frame<0||frame>=length||!['play','still','reverse','append','cached'].includes(mode))throw fault('播放帧或预览方式无效。',422);
    const identity=playbackIdentity(p),options=await context(p,quality,signal,mode!=='cached');
    options.reverse=mode==='reverse';options.align=mode==='append';
    const jobs=store.listJobs(p.id).filter(j=>j.status==='done'&&j.files?.video)
      .sort((a,b)=>Number(a.kind==='preview')-Number(b.kind==='preview'));
    let descriptor,frozenPicture,pictureKey;
    // Prefer a finished cut for automatic playback. An explicit reduced
    // resolution always composes the timeline so the requested size is honored.
    for(const job of ['auto','source'].includes(options.quality)?jobs:[]){
      try{
        if(await matchingCut(p,job,identity,signal)){
          descriptor={source:'cut',name:'cut-'+job.id+'.mp4',fromFrame:0,toFrame:length};break;
        }
        if(!frozenPicture){
          const snapshot=job.snapshot||store.revision(p.id,job.revision);
          pictureKey??=pictureIdentity(p);
          if(pictureKey&&snapshot&&pictureIdentity(snapshot)===pictureKey)
            frozenPicture=await matchingCut(snapshot,job,playbackIdentity(snapshot),signal);
        }
      }catch{signal?.throwIfAborted();}
    }
    if(!descriptor){
      const build=async ()=>{
        const still=mode==='still',existing=(still||mode==='cached')&&await drafts.cachedSegment(p,frame,1,frozenPicture,{...options,signal});
        if(!existing&&mode==='cached')return null;
        const file=existing||await (still?drafts.still:drafts.segment)(p,frame,signal,frozenPicture,options);
        return {source:still&&!existing?'frame':'window',...file};
      };
      try{descriptor=await build();}
      catch(error){
        signal?.throwIfAborted();
        if(!options.proxies?.size)throw error;
        options.proxies=new Map();
        descriptor=await build();
      }
      if(!descriptor){current(store,p,revision);return null;}
      // Prepared segments are independent files. A proxy being deleted or
      // created between metadata and a WebKit range request must not revoke one.
      const {keys}=windowIdentity(p,descriptor.fromFrame,descriptor.toFrame,{still:descriptor.source==='frame'});
      if(media.verifyOriginal)for(const a of p.assets)if(keys.includes(a.id))await media.verifyOriginal(a,signal);
      issued.set(receipt(p,identity,descriptor.name,options.quality),keys);
      if(issued.size>1024)issued.delete(issued.keys().next().value);
    }
    current(store,p,revision);signal?.throwIfAborted();
    const url='/api/projects/'+encodeURIComponent(p.id)+'/playback/'+descriptor.name+'?revision='+revision+'&identity='+identity+'&quality='+options.quality;
    const profile=descriptor.source==='cut'||frozenPicture?p.profile:previewProject(p,options.quality).profile;
    return {...descriptor,revision,frame,fps,length,url,width:profile.width,height:profile.height,proxyCount:options.proxies?.size||0};
  }
  async function file(p,name,{revision,identity,signal,quality,fragment}){
    current(store,p,revision);
    if(!identity||identity!==playbackIdentity(p))throw fault('该预览已经过期。',409);
    const cut=jobFile.exec(name),draft=draftFile.exec(name);
    const sources=issued.get(receipt(p,identity,name,previewQuality(quality)));
    if(sources&&media.verifyOriginal){
      for(const a of p.assets)if(sources.includes(a.id))await media.verifyOriginal(a,signal);
    }
    let file;
    if(cut){
      file=await matchingCut(p,store.getJob(cut[1]),identity,signal);
    }else if(draft&&sources){
      const folder=path.join(store.paths(p.id).cache,'drafts');
      file=await inside(path.join(folder,name),folder).catch(()=>null);
      if(file&&drafts.valid&&!await drafts.valid(file,signal))throw fault('本地预览已损坏，请重新定位以恢复。',409);
    }
    current(store,p,revision);signal?.throwIfAborted();
    if(!file)throw fault('当前时间线没有这份预览。',404);
    if(fragment){
      if(!sources||!draft||!file.endsWith('.mp4'))throw fault('只能连续读取当前播放段。',422);
      const result=await drafts.fragment(file,signal);
      current(store,p,revision);signal?.throwIfAborted();
      return result;
    }
    return file;
  }
  return {describe,file};
}
