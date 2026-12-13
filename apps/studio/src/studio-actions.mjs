import {libraryPlan,librarySearch,libraryDraft,libraryReuse} from './creative-bank.mjs';
import {alignAction,followLayer} from '../www/motion-anchor.js';
import {reviewPatch,reviewStrips,reviewChange,imageDelta,compareWindow} from './take-review.mjs';
import {auditMix} from './audio-audit.mjs';
import {sourceCompare,sourceNote,browseObservations,listObservations} from './shot-evidence.mjs';
import {musicFit,tempo} from '../www/music-fit.js';
import {randomUUID,createHash} from 'node:crypto';
import {copyFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {editPlan,selectedClip,mediaAsset,planners} from './action-plans.mjs';
import {actionHelp,parameters} from './action-help.mjs';
import {recordedNarration,transcriptFor} from './storyboard.mjs';
import {captionCues,narrationAlignment,alignmentNote} from './speech-alignment.mjs';
import {deriveClip} from './derived-media.mjs';
import {planeImage,followPoint} from './source-plane.mjs';
import {trackedMask} from '../www/plane-track.js';
import {followMask} from './mask-follow.mjs';
import {editorScene,editorSceneFactory,compileSceneWithSound} from './scene-sound.mjs';
import {alignAngles} from './angle-sync.mjs';
import {analyzeRhythm} from './clip-rhythm.mjs';
import {measurePicture} from './picture-meter.mjs';
import {measureAudio} from './audio-meter.mjs';
import {mediaSlot,scratch} from './media-runtime.mjs';
import {verifyOriginal,probeMedia,renderProjectFrame} from './media.mjs';
import {conflicts,pauses,attacks,rhythmMarkers,ripplePauses} from '../www/clip-rhythm.js';
import {framingFor} from '../www/clip-automation.js';
import {sample,localKeys,editEnvelope} from '../www/envelopes.js';
import {exportWindows,audibleLanes,endFrame} from '../www/export-model.js';
import {isLocked} from '../www/tracks.js';

const check=(ok,message)=>{if(!ok)throw Error(message);};
const page=(items,offset=0,count=100)=>{
  check(Number.isSafeInteger(offset)&&offset>=0,'offset 应为非负整数。');
  return {items:items.slice(offset,offset+count),total:items.length,...(offset+count<items.length&&{nextOffset:offset+count})};
};
function fresh({p,store,signal},image=false){
  signal?.throwIfAborted();
  const now=store.get(p.id);
  check(now.revision===p.revision,'运行工具期间工程已改变，请读取最新 studio_context。');
  if(image)check(now.settings.shareFrames===true&&p.settings.shareFrames===true,'本工程已关闭帧分享。');
}
function describe(before,after){
  const prev=new Map(before.timeline.clips.map(c=>[c.id,c])),next=new Set(),added=[],updated=[];
  for(const c of after.timeline.clips){
    next.add(c.id);
    if(!prev.has(c.id))added.push(c.id);
    else if(!isDeepStrictEqual(prev.get(c.id),c))updated.push(c.id);
  }
  const removed=[...prev.keys()].filter(id=>!next.has(id));
  const additions=new Set(added.slice(0,80));
  const layers=after.timeline.clips.filter(c=>additions.has(c.id)).map(c=>({
    id:c.id,track:c.track,start:c.start,duration:c.duration,componentId:c.motion?.componentId,owner:c.soundBinding?.ownerId,assetId:c.assetId
  }));
  const fields=['groups','lanes','markers','master','presets','catalog'].filter(k=>!isDeepStrictEqual(before.timeline[k],after.timeline[k]));
  return {layers,added:added.slice(0,80),updated:updated.slice(0,80),removed:removed.slice(0,80),
    count:added.length+updated.length+removed.length,fields,endFrame:endFrame(after)};
}
function checkIds(p,ids){
  check(Array.isArray(ids)&&ids.length>0&&ids.length<=20,'请指定 1–20 个本工程素材编号。');
  return ids.map(id=>mediaAsset(p,id));
}
const cache=({store,p})=>store.paths(p.id).cache;
async function rhythm(ctx){
  const {p,a,signal}=ctx,c=selectedClip(p,a.clipId),fps=p.profile.fps;
  for(const [k,min,max] of [['threshold',-96,-1],['margin',0,3000],['minMs',50,60000],['spacing',40,5000],['contrast',1,60]]){
    if(a[k]!=null)check(Number.isFinite(a[k])&&a[k]>=min&&a[k]<=max,'请检查停顿或节拍阈值。');
  }
  const samples=await analyzeRhythm(p,cache(ctx),{baseRevision:p.revision,clipId:c.id},signal);
  return {c,samples,silence:pauses(samples,fps,a),beats:attacks(samples,fps,a)};
}
async function rhythmPlan(ctx){
  const {p,a}=ctx,{c,silence,beats}=await rhythm(ctx);
  check(['beats','pauses','remove'].includes(a.method),'请选择节拍标记、停顿标记或删除停顿。');
  const entries=a.method==='beats'?beats:silence;
  if(a.method==='remove')check(Array.isArray(a.indices)&&a.indices.length&&a.indices.length<=150,'请选择 1–150 个已分析的停顿序号。');
  const indices=a.indices??entries.map((_,i)=>i);
  check(Array.isArray(indices)&&new Set(indices).size===indices.length&&indices.every(i=>Number.isInteger(i)&&i>=0&&i<entries.length),'停顿或节拍序号已改变。');
  const items=indices.map(i=>entries[i]);
  if(a.method==='remove')check(items.every(item=>!conflicts(p,c,item).risk),'停顿与其他内容重叠，请改为标记并复看。');
  const ops=a.method!=='remove'?rhythmMarkers(p,c,items,a.method==='pauses'?'停顿':'节拍'):
    ripplePauses(p,c,items,a.moveMarkers!==false,a.merge);
  return {ops,info:{selected:items.length}};
}
async function track(ctx){
  const {p,a,signal,mode}=ctx,c=selectedClip(p,a.clipId),plane=a.target==='plane',mask=plane||a.target==='mask';
  check(!plane||Array.isArray(a.anchors)&&!c.envelope?.maskX&&!c.envelope?.maskY,'请提供平面纹理坐标，先移除已有的蒙版组位移。');
  check(plane||!a.anchors,'只有平面跟踪使用 anchors。');
  check(['focus','mask','plane'].includes(a.target)&&(!mask||c.mask),'请指定主体跟随或已添加的蒙版。');
  check(!isLocked(p,c),'请先选择可编辑的片段。');
  const info=await (mask?followMask:followPoint)(p,c,{...a,size:a.size??.12},cache(ctx),signal);
  if(info.stops.length&&a.acceptPartial!==true&&mode==='apply')throw Error('匹配中断，请先用 plan 查看跟踪范围或改选起点。');
  const changes={};
  if(plane){
    check(Number.isSafeInteger(a.layer??0),'请选择正确的蒙版层号。');
    changes.mask=trackedMask(c.mask,a.layer??0,info,a.frame-c.start);
  }else if(mask){
    const local=a.frame-c.start,anchor=info.points.find(k=>k.frame===local);
    check(anchor,'未能定位蒙版起点。');
    let envelope=c.envelope;
    for(const [axis,prop] of [['maskX','x'],['maskY','y']]){
      const start=sample(localKeys(c,axis),local);
      const points=info.points.map(k=>({frame:k.frame,value:start+100*(k[prop]-anchor[prop]),ease:'linear'}));
      envelope=editEnvelope({envelope},axis,points);
    }
    changes.envelope=envelope;
  }else{
    const zoom=a.zoom??1.35;
    changes.framing=framingFor(info.points.map(k=>({...k,zoom})),c.duration);
  }
  return {ops:[{op:'update',id:c.id,changes}],info};
}
async function scenePlan(ctx,directory){
  const {p,store,a,styleLibrary,mode}=ctx;
  selectedClip(p,a.clipId);
  if(a.soundAssetId)mediaAsset(p,a.soundAssetId);
  const style=await styleLibrary.get(p.style.id,p.style.version);
  const scene=editorScene(p,a,style);
  const compile=async stage=>{
    const result=await compileSceneWithSound(editorSceneFactory(styleLibrary,p),store,p,scene,stage);
    fresh(ctx);
    return result;
  };
  if(mode==='apply')return {saved:await store.placeScene(p.id,p.revision,compile,'codex')};
  let asset;
  const {clips}=await compile(async(file,source,sha256)=>{
    const local=path.join(directory,'template.wav');
    await copyFile(file,local);
    asset={...await probeMedia(local,{signal:ctx.signal}),id:randomUUID(),path:local,name:source.name,source,sha256};
    return asset;
  });
  return {ops:clips.map(clip=>({op:'add',clip})),imported:{asset}};
}

async function anchorPlan(ctx){
  const {p,store,a,signal,mode}=ctx,c=selectedClip(p,a.clipId);
  if(ctx.action==='motion.align'){
    const found=a.token&&listObservations(store,p,'',c.assetId).find(row=>row.token===a.token);
    if(a.token&&!found)throw Error('请先核对原片动作和当前镜头。');
    if(found)await verifyOriginal(mediaAsset(p,c.assetId),signal);
    return alignAction(p,c,found?found.seconds:a.seconds,a.targets);
  }
  const layer=selectedClip(p,a.layerId);
  if(a.clear===true)return {ops:[{op:'update',id:layer.id,changes:{followPath:null}}]};
  check(c.track==='video'&&a.frame>=layer.start&&a.frame<layer.start+layer.duration,'请在图文与录像重叠处定位。');
  const info=await followMask(p,c,{frame:a.frame,size:a.size??.1,x:a.x,y:a.y,recover:a.recover!==false},cache(ctx),signal);
  if(info.stops.length&&a.acceptPartial!==true&&mode==='apply')throw Error('跟随中断，请先查看 plan 返回的范围。');
  return {ops:[followLayer(p,c,layer,info,a.frame)],info};
}
async function fitPlan(ctx){
  const {c,samples}=await rhythm(ctx);
  return musicFit(ctx.p,c,samples,ctx.a);
}
const clipPlans={'library.apply':({store,p,a})=>libraryPlan(store,p,a),'motion.align':anchorPlan,'motion.follow':anchorPlan,'audio.fit':fitPlan,'picture.track':track,'motion.scene':scenePlan,'audio.rhythmEdit':rhythmPlan};
const queries={
  'library.search':({store,p,a})=>({data:librarySearch(store,p,a)}),
  'review.strip':reviewStrips,
  'review.compare':reviewChange,
  'audio.audit':async ctx=>({data:await auditMix(ctx.p,cache(ctx),ctx.a,ctx.signal,ctx.store)}),
  'footage.compare':sourceCompare,
  'footage.index':browseObservations,
  'timeline.sync':async ctx=>{
    const {p,a,signal}=ctx;checkIds(p,a.ids);
    const {angles}=await alignAngles(p,cache(ctx),{baseRevision:p.revision,ids:a.ids},signal);
    const all=[{id:a.ids[0],offset:0,matched:true,reference:true},...angles];
    return {data:{angles:all,...(all.every(v=>v.matched)&&{usableAngles:all.map(({id,offset})=>({id,offset}))})}};
  },
  'picture.scope':async ctx=>{
    fresh(ctx,true);
    const data=await measurePicture(ctx,ctx.a.clipId?selectedClip(ctx.p,ctx.a.clipId):null);
    fresh(ctx,true);
    return {data};
  },
  'picture.source':async ctx=>{
    const {p,a,signal}=ctx;
    fresh(ctx,true);
    const bytes=await planeImage(p,selectedClip(p,a.clipId),a,cache(ctx),signal);
    return {data:{clipId:a.clipId,frame:a.frame},images:[{frame:a.frame,bytes,mime:'image/png',role:'原素材'}]};
  },
  'audio.meter':async ctx=>{
    const {p,a,signal}=ctx,{readings,...result}=await measureAudio(p,cache(ctx),{...a,baseRevision:p.revision},signal);
    return {data:{...result,readings:page(readings,a.offset,120),note:'本地音量测量，未判断主观听感。'}};
  },
  'audio.rhythm':async ctx=>{
    const {p,a}=ctx,{c,silence,beats}=await rhythm(ctx);
    return {data:{...tempo(beats),start:c.start,pauses:page(silence.map((x,index)=>({...x,index,risk:conflicts(p,c,x).risk})),a.offset),
      beats:page(beats.map((x,index)=>({...x,index})),a.offset)}};
  },
  'library.status':async ctx=>{
    const {p,a,proxies,signal}=ctx;
    const assets=checkIds(p,a.ids),states=await proxies?.list({...p,assets},signal)||[];
    const rows=[];
    for(const asset of assets){
      const proxy=states.find(v=>v.id===asset.id);
      let verified=false;
      try{await verifyOriginal(asset,signal);verified=/^[a-f0-9]{64}$/.test(asset.sha256);}
      catch{signal?.throwIfAborted();}
      rows.push({assetId:asset.id,verified,proxyReady:proxy?.ready,proxyEligible:proxy?.eligible});
    }
    return {data:{rows,luts:(p.luts||[]).map(({name,sha256})=>({name,sha256}))}};
  },
  'timeline.history':async({p,history})=>({data:history?.state(p.revision)||{canUndo:false,canRedo:false}}),
  'project.versions':async({p,store,a})=>{
    const {rows,before}=store.versions(p.id,a.before);
    return {data:{before,rows:rows.map(({revision,frames,clips,updatedAt,style})=>({revision,frames,clips,updatedAt,style}))}};
  },
  'export.status':async({p,a,exportsQueue})=>{
    check(exportsQueue,`当前服务没有本地导出队列。`);
    const list=exportsQueue.list(p.id).filter(j=>!a.id||j.id===a.id);
    return {data:list.map(exportSummary)};
  }
};
function exportSummary(job){
  const {id,status,progress,current,completed,count,revision,reviewed}=job;
  return {id,status,progress,current:typeof current==='number'?current:undefined,completed,count,revision,reviewed};
}
const executions={
  'library.propose':({store,p,a})=>({data:{ref:libraryDraft(store,p,a),draft:true}}),
  'library.reuse':async({store,p,a,signal})=>{
    const saved=await libraryReuse(store,p,a,signal);
    const known=new Set(p.assets.map(x=>x.sha256));
    return {saved,data:{added:saved.assets.filter(k=>!known.has(k.sha256)).map(({id,sha256,kind})=>({id,sha256,kind}))}};
  },
  'footage.note':sourceNote,
  'timeline.step':async({p,a,history})=>{
    check(history,'没有本次创作的撤销记录。');
    const saved=history.step(p.revision,a.direction);
    return {saved,data:history.state(saved.revision)};
  },
  'timeline.derive':async({p,store,a,signal})=>{
    selectedClip(p,a.clipId);
    const {project,id}=await deriveClip(store,p,{...a,baseRevision:p.revision},signal,'codex');
    return {saved:project,data:{clipId:id}};
  },
  'timeline.sequence':async({p,store,a,signal})=>{
    const {source:s}=mediaAsset(p,a.assetId);
    check(s?.kind==='sequence'&&s.projectId&&Number.isInteger(s.revision)&&a.fromFrame>=s.fromFrame&&a.toFrame<=s.toFrame,'请选择已导入工程的授权子序列范围。');
    check(a.burnCaptions==null||a.burnCaptions===s.burnCaptions,'要更改原工程字幕可见性，请从工作台重新导入该区间。');
    const {project,clipId,reused}=await store.placeSequence(p.id,{baseRevision:p.revision,from:s.projectId,revision:s.revision,
      fromFrame:a.fromFrame,toFrame:a.toFrame,burnCaptions:a.burnCaptions??s.burnCaptions,clipId:a.clipId,position:a.placement??'append',start:a.start},signal,'codex');
    return {saved:project,data:{clipId,reused}};
  },
  'audio.transcribe':async ctx=>{
    const {p,a,signal}=ctx,asset=mediaAsset(p,a.assetId);
    check(asset.kind!=='image'&&asset.hasAudio!==false,'原素材没有音频。');
    const rows=await transcriptFor(ctx,p,asset,signal);
    return {data:{assetId:a.assetId,rows:rows.length,shareTranscript:p.settings.shareTranscript!==false}};
  },
  'audio.speak':async ctx=>{
    const {p,a,signal}=ctx,{fps}=p.profile,group=randomUUID(),start=a.start;
    const text=typeof a.text==='string'?a.text.trim():'';
    check(text&&text.length<=650,'请输入 1–650 字旁白。');
    check(Number.isSafeInteger(start)&&start>=0,'请指定有效起始帧。');
    check(a.captions===undefined||typeof a.captions==='boolean','captions 应为布尔值。');
    check(['clone','preset','system'].includes(p.settings?.voiceMode),'当前工程使用原声或录音。请先在工作台选择可合成的配音方式。');
    let data;
    const saved=await recordedNarration(ctx,p,text,signal,{baseRevision:p.revision,signal,actor:'codex',async place(asset){
      check(asset.kind==='audio'&&!asset.source?.audition&&asset.source?.role==='narration','配音文件不可用或与其他类型的原件相同。');
      const duration=Math.max(1,Math.round(asset.duration*fps));
      const gain=Number.isFinite(asset.source.measuredLUFS)?Math.min(4,Math.max(.25,10**((-16-asset.source.measuredLUFS)/20))):1;
      const voice={id:group,speechGroup:group,speechCaptions:a.captions!==false,track:'narration',laneId:a.laneId||'narration',assetId:asset.id,start,duration,sourceIn:0,gain};
      const alignment=a.captions===false?null:await narrationAlignment(ctx,p.id,asset,text,signal,{persist:false});
      const cues=alignment?captionCues(alignment,{id:randomUUID(),group,assetId:asset.id,start,duration,fps}):[];
      if(a.captionLaneId)for(const c of cues)c.laneId=a.captionLaneId;
      data={assetId:asset.id,clipId:group,duration,captions:cues.map(c=>c.id),method:alignment?.method};
      if(alignment)data.note=alignmentNote(alignment,group,start)?.message;
      return {alignment,commands:[voice,...cues].map(clip=>({op:'add',clip}))};
    }});
    return {saved,data};
  },
  'audio.restore':async({p,restoreUtterance,a,signal})=>{
    mediaAsset(p,a.assetId);
    return {saved:await restoreUtterance(p.id,{...a,baseRevision:p.revision,signal},'codex')};
  },
  'library.proxy':async({p,a,signal,proxies})=>{
    mediaAsset(p,a.assetId);
    check(proxies,'当前服务尚未连接代理管理。');
    return {data:await proxies.apply(p,{id:a.assetId,op:a.op},signal)};
  },
  'export.start':async({p,a,exportsQueue})=>{
    check(exportsQueue,'当前服务没有本地导出队列。');
    check(!(a.ranges&&a.range),'批量区间与范围模式只能选择一种。');
    const ranges=a.ranges||exportWindows(p,a.range??'full',{inFrame:a.fromFrame,outFrame:a.toFrame==null?undefined:a.toFrame-1},a.ids);
    const stemIds=a.stemIds||audibleLanes(p).map(k=>k.id);
    return {data:exportSummary(exportsQueue.start(p,{baseRevision:p.revision,ranges,outputs:a.outputs,stemIds}))};
  },
  'export.command':async({p,a,exportsQueue})=>{
    check(exportsQueue,'当前服务没有本地导出队列。');
    return {data:exportSummary(exportsQueue.command(p.id,a.id,a.command))};
  }
};
export const implementations=Object.fromEntries(Object.entries({edit:{...planners,...clipPlans},read:queries,run:executions})
  .flatMap(([type,methods])=>Object.keys(methods).map(action=>[action,type])));

// User-facing planners allocate UUIDs for new split handles, layers, lanes and
// groups. The compositor breaks exact ties by clip ID. Make their order and
// references repeatable for plan/preview/apply at a given project revision.
function stableCommands(p,params){
  const allocated=new Map(),keep=new Set();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const collect=value=>{
    if(value&&typeof value==='object')Object.values(value).forEach(collect);
    else if(typeof value==='string'&&uuid.test(value))keep.add(value);
  };
  collect(params);
  for(const key of ['clips','lanes','groups','markers','presets'])for(const entry of p.timeline[key]||[]){
    keep.add(entry.id);keep.add(entry.syncTake);
  }
  const prefix='edit-'+createHash('sha256').update(p.id+':'+p.revision).digest('hex').slice(0,24)+'-';
  function register(id){
    if(typeof id==='string'&&uuid.test(id)&&!keep.has(id)&&!allocated.has(id))
      allocated.set(id,prefix+String(allocated.size).padStart(5,'0'));
  }
  const resolve=value=>{
    if(Array.isArray(value))return value.map(resolve);
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,resolve(v)]));
    return allocated.get(value)??value;
  };
  return plan=>{
    for(const op of plan.ops){
      if(op.op==='add'){register(op.clip.id);register(op.clip.syncTake);}
      if(op.op==='split')register(op.newId);
      if(op.op==='lane-add')register(op.lane?.id);
      if(op.op==='marker')register(op.marker?.id);
      if(op.op==='group')register(op.group?.id);
      if(op.op==='preset')register(op.id);
    }
    return allocated.size?resolve(plan):plan;
  };
}
async function edit(ctx,directory){
  const {p,a,mode,action,store,signal,frames}=ctx;
  const stabilize=stableCommands(p,a);
  const proposed=Object.hasOwn(clipPlans,action)?await clipPlans[action](ctx,directory):editPlan(p,action,a);
  if(proposed.saved)return {saved:proposed.saved};
  const plan=stabilize(proposed);
  fresh(ctx,mode==='preview');
  const {ops,info,imported}=plan;
  if(mode==='apply'){
    if(!ops.length)return {data:{...info,unchanged:true}};
    return {saved:await store.apply(p.id,p.revision,ops,'codex'),data:info};
  }
  const draft=ops.length?store.preview(p.id,p.revision,ops,directory,'codex',imported):p;
  const images=[],compared=[];
  if(mode==='preview'){
    for(const frame of frames){
      fresh(ctx,true);
      const output=path.join(directory,'frame-'+frame+'.jpg');
      await mediaSlot(()=>renderProjectFrame(draft,{directory,output,frame,signal,maxWidth:960}),signal);
      const bytes=await readFile(output,{signal});
      images.push({frame,role:'未提交试剪',bytes});
      if(frame<endFrame(p)){
        const before=path.join(directory,'original-'+frame+'.jpg');
        await mediaSlot(()=>renderProjectFrame(p,{directory,output:before,frame,signal,maxWidth:960}),signal);
        const previous=await readFile(before,{signal});
        const metrics=await imageDelta(directory,previous,bytes,signal);
        compared.push({frame,...metrics});
        if(action==='timeline.patch')images.splice(images.length-1,0,{frame,role:'修改前',bytes:previous});
      }
    }
  }
  return {data:{...info,proposal:describe(p,draft),...compared.length&&{comparison:{frames:compared,...compareWindow(p,draft)}}},images};
}
export async function studioAction(deps,p,args,{signal,restoreUtterance,history,manual=false}={}){
  const {action,frames}=args,a=parameters(action,args.paramsJson??'{}');
  const {type}=actionHelp[action],mode=args.mode;
  check(p.revision===args.baseRevision,'工程版本已变化，请先读取 studio_context。');
  check(type==='read'?mode==='read':type==='edit'?['plan','preview','apply'].includes(mode):mode==='apply','请按此能力的类型选择 read、plan、preview 或 apply。');
  check(!manual||type==='read','当前为手动审稿，请先提交分镜。');
  if(mode==='preview')check(Array.isArray(frames)&&frames.length>=1&&frames.length<=4&&frames.every(k=>Number.isSafeInteger(k)&&k>=0),'试剪预览须指定 1–4 个工程帧。');
  else check(!frames?.length,'frames 只用于 preview。');
  const ctx={...deps,p,a,action,mode,frames,signal,restoreUtterance,history};
  fresh(ctx,mode==='preview'||action==='picture.source');
  const result=type==='read'?await queries[action](ctx):type==='run'?await executions[action](ctx):
    mode==='apply'?await edit(ctx):await scratch(cache(ctx),dir=>edit(ctx,dir));
  const saved=result.saved;
  const changed=!!saved&&saved.revision!==p.revision;
  if(!changed)fresh(ctx,!!result.images?.length);
  if(changed&&action!=='timeline.step')history?.capture(p,saved);
  if(changed&&action==='timeline.patch'){
    const reviewed=await reviewPatch({store:ctx.store,p:saved,previous:p,signal,edits:a.edits,targets:result.data.targets});
    result.data.localReview=reviewed.data;
    result.images=reviewed.images;
  }
  const response={action,mode,...(changed&&history&&{history:history.state(saved.revision)}),revision:saved?.revision??p.revision,changed,result:result.data,
    ...(changed&&{changes:describe(p,saved)})};
  return {saved:changed?saved:null,response,images:result.images||[]};
}
