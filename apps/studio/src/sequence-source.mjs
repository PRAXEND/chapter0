import {randomUUID} from 'node:crypto';
import {link,unlink,stat,statfs} from 'node:fs/promises';
import path from 'node:path';
import {activeClips,isLocked,groupOf,syncPairs,lanesOf,laneOf} from '../www/tracks.js';
import {sourceAt} from '../www/clip-automation.js';
import {activeStyleMusicCredit,dedicatedVoiceReference} from './style-audio.mjs';
import {renderProject,probeMedia,verifyOriginal} from './media.mjs';
import {scratch} from './media-runtime.mjs';

function requireThat(ok,message,status=422){
  if(!ok)throw Object.assign(Error(message),{status});
}
const end=clips=>clips.reduce((last,c)=>Math.max(last,c.start+c.duration),0);
const enabled=p=>activeClips(p).filter(c=>!c.hidden&&c.enabled!==false);
const keyOf=source=>JSON.stringify([source.projectId,source.revision,source.fromFrame,source.toFrame,source.burnCaptions!==false]);
export function sequenceView(p,burnCaptions=true){
  requireThat(typeof burnCaptions==='boolean','请选择是否合成字幕。');
  return {...p,settings:{...p.settings,captionDisplay:burnCaptions?'burned-in':'sidecar'}};
}
function replacementClip(p,{from,revision,fromFrame=0,toFrame,clipId,burnCaptions=true}){
  requireThat(from!==p.id,'请选择另一个源工程。');
  requireThat(Number.isSafeInteger(revision)&&revision>0,'请选择源工程版本。');
  requireThat(Number.isSafeInteger(fromFrame)&&Number.isSafeInteger(toFrame)&&fromFrame>=0&&fromFrame<toFrame,
    '请选择有效的子序列帧范围。');
  if(clipId!=null){
    const clip=p.timeline.clips.find(c=>c.id===clipId);
    const old=p.assets.find(a=>a.id===clip?.assetId)?.source;
    requireThat(clip?.track==='video'&&old?.kind==='sequence'&&old.projectId===from,'请选择同一源工程的子序列。');
    requireThat(!isLocked(p,clip),'片段或轨道已锁定。',409);
    requireThat(!clip.cameraAngles&&!syncPairs(p,groupOf(p,clip.id)).some(([v])=>v===clip.id),
      '请先解除与分离原声的关联或退出多机位，再更新子序列。');
    requireThat(keyOf(old)!==keyOf({projectId:from,revision,fromFrame,toFrame,burnCaptions}),'已经在使用这个版本和区间。');
    return clip;
  }
}

// The parent owns a flattened, independently playable asset. No recursive
// rendering, mutable paths, permission inheritance or automatic relinking.
export function sequenceEditor({get,revision:read,paths,apply}){
  const writing=new Set();
  return async function place(id,b,signal,actor='user'){
    const p=get(id),{baseRevision,from,revision,fromFrame=0,toFrame,clipId,burnCaptions=true}=b;
    const fresh=()=>{
      signal?.throwIfAborted();
      requireThat(get(id).revision===baseRevision,'工程已有新版本，请刷新后重试。',409);
    };
    fresh();
    const old=replacementClip(p,b);
    const source=sequenceView(read(from,revision),burnCaptions),{width,height,fps}=source.profile;
    const active=enabled(source),frames=toFrame-fromFrame;
    requireThat(toFrame<=end(active),'区间超出所选版本的时间线。');
    const used=active.filter(c=>c.start<toFrame&&c.start+c.duration>fromFrame);
    requireThat(used.some(c=>c.track==='video'||c.track==='graphic'&&!c.adjustment),'区间内缺少可见的画面。');
    const refs=new Set(active.map(c=>c.assetId));
    const assets=source.assets.filter(a=>refs.has(a.id));
    requireThat(!assets.some(a=>dedicatedVoiceReference(a)||a.id===source.settings?.voiceReferenceAssetId||
      a.sha256===source.settings?.referenceHash),'所选版本用到了专用音色参考，请将其移出剪辑。');
    const duration=Math.max(1,Math.round(frames*p.profile.fps/fps));
    if(old){
      requireThat(sourceAt(old,old.duration)<=duration+1e-5,'新区间短于当前使用的原片出点，请先在父工程修短，或选择更长区间。');
    }
    const start=old?.start??(b.position==='append'?end(enabled(p)):b.position==='overlay'?b.start:null);
    requireThat(Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(start+duration),'请选择有效的放入位置。');
    const ref={kind:'sequence',projectId:from,revision,fromFrame,toFrame,fps,burnCaptions};
    const cached=p.assets.find(a=>a.source?.kind==='sequence'&&keyOf(a.source)===keyOf(ref));
    const commit=(asset,added)=>{
      fresh();
      const top=lanesOf(p).find(l=>l.role==='video');
      const reusable=top&&!top.locked&&!top.hidden&&!top.muted&&top.name==='子序列'&&
        p.timeline.clips.every(c=>laneOf(c)!==top.id||c.start>=start+duration||c.start+c.duration<=start);
      const laneId=reusable?top.id:randomUUID(),clip={id:clipId??randomUUID(),assetId:asset.id,track:'video',start,duration,fit:'contain'};
      const ops=old?[{op:'update',id:old.id,changes:{assetId:asset.id}}]:
        [...reusable?[]:[{op:'lane-add',lane:{id:laneId,role:'video',name:'子序列'},index:0}],{op:'add',clip:{...clip,laneId}}];
      const project=apply(id,baseRevision,ops,actor,null,added?{asset}:null);
      return {project,clipId:clip.id,reused:!added};
    };
    requireThat(!writing.has(id),'本工程正在合成子序列，请稍候。',409);
    writing.add(id);
    try{
      if(cached){
        await verifyOriginal(cached,signal);
        return commit(cached,false);
      }
      const dir=paths(id);
      return await scratch(dir.cache,async directory=>{
        const disk=await statfs(directory);
        const need=width*height*frames*.85+frames/fps*1500000+128*1024**2;
        requireThat(need<disk.bavail*disk.bsize,'可用磁盘不足，请缩短选区或腾出空间。');
        const output=path.join(directory,'sequence.mov');
        const result=await renderProject(source,{directory:paths(from).directory,output,format:'prores',
          signal,window:{fromFrame,toFrame}});
        const info=await probeMedia(output,{signal});
        requireThat(info.hasAudio&&info.frames===frames&&info.width===width&&info.height===height,'子序列画面或声音校验失败。');
        const credit=activeStyleMusicCredit({...source,timeline:{...source.timeline,clips:used}})?.line;
        const usedIds=new Set(used.map(c=>c.assetId)),credits=new Set();
        if(credit){credits.add(credit);ref.musicCredit=credit;}
        for(const a of assets){
          if(!usedIds.has(a.id)||!a.source)continue;
          const {credit,license,licenseUrl,author,rights,url}=a.source;
          const fields=[credit||author,license||rights];
          for(const href of [url,licenseUrl]){
            if(typeof href!=='string'||!URL.canParse(href))continue;
            const u=new URL(href);
            if(['https:','http:'].includes(u.protocol))fields.push(u.origin+u.pathname);
          }
          const line=fields.filter(Boolean).join(' · ').replace(/[\r\n]/g,' ').trim();
          if(line)credits.add(line);
        }
        if(credits.size)ref.credit=[...credits].join(' / ');
        const dest=path.join(dir.assets,result.sha256+'-'+randomUUID()+'.mov');
        const asset={...info,id:randomUUID(),name:source.title.slice(0,150)+' · v'+revision+' 子序列.mov',
          source:ref,path:dest,size:(await stat(output)).size,sha256:result.sha256,createdAt:new Date().toISOString()};
        fresh();
        await link(output,dest);
        try{return commit(asset,true);}
        catch(error){await unlink(dest).catch(()=>{});throw error;}
      });
    }finally{writing.delete(id);}
  };
}
