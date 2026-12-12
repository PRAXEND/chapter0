import {randomUUID} from 'node:crypto';
import {copyFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {editPlan,selectedClip,mediaAsset,planners} from './action-plans.mjs';
import {actionHelp,parameters} from './action-help.mjs';
import {deriveClip} from './derived-media.mjs';
import {planeImage,followPoint} from './source-plane.mjs';
import {followMask} from './mask-follow.mjs';
import {editorScene,editorSceneFactory,compileSceneWithSound} from './scene-sound.mjs';
import {alignAngles} from './angle-sync.mjs';
import {analyzeRhythm} from './clip-rhythm.mjs';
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
  return {c,silence:pauses(samples,fps,a),beats:attacks(samples,fps,a)};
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
  const {p,a,signal,mode}=ctx,c=selectedClip(p,a.clipId),mask=a.target==='mask';
  check(['focus','mask'].includes(a.target)&&(!mask||c.mask),'请指定主体跟随或已添加的蒙版。');
  check(!isLocked(p,c),'请先选择可编辑的片段。');
  const info=await (mask?followMask:followPoint)(p,c,{...a,size:a.size??.12},cache(ctx),signal);
  if(info.stops.length&&a.acceptPartial!==true&&mode==='apply')throw Error('匹配中断，请先用 plan 查看跟踪范围或改选起点。');
  const changes={};
  if(mask){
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

const clipPlans={'picture.track':track,'motion.scene':scenePlan,'audio.rhythmEdit':rhythmPlan};
const queries={
  'timeline.sync':async ctx=>{
    const {p,a,signal}=ctx;checkIds(p,a.ids);
    const {angles}=await alignAngles(p,cache(ctx),{baseRevision:p.revision,ids:a.ids},signal);
    const all=[{id:a.ids[0],offset:0,matched:true,reference:true},...angles];
    return {data:{angles:all,...(all.every(v=>v.matched)&&{usableAngles:all.map(({id,offset})=>({id,offset}))})}};
  },
  'picture.source':async ctx=>{
    const {p,a,signal}=ctx;
    fresh(ctx,true);
    const bytes=await planeImage(p,selectedClip(p,a.clipId),a,cache(ctx),signal);
    return {data:{clipId:a.clipId,frame:a.frame},images:[{frame:a.frame,bytes,role:'原素材'}]};
  },
  'audio.meter':async ctx=>{
    const {p,a,signal}=ctx,{readings,...result}=await measureAudio(p,cache(ctx),{...a,baseRevision:p.revision},signal);
    return {data:{...result,readings:page(readings,a.offset,120),note:'本地音量测量，未判断主观听感。'}};
  },
  'audio.rhythm':async ctx=>{
    const {p,a}=ctx,{c,silence,beats}=await rhythm(ctx);
    return {data:{start:c.start,pauses:page(silence.map((x,index)=>({...x,index,risk:conflicts(p,c,x).risk})),a.offset),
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

async function edit(ctx,directory){
  const {p,a,mode,action,store,signal,frames}=ctx;
  const plan=Object.hasOwn(clipPlans,action)?await clipPlans[action](ctx,directory):editPlan(p,action,a);
  if(plan.saved)return {saved:plan.saved};
  fresh(ctx,mode==='preview');
  const {ops,info,imported}=plan;
  if(mode==='apply'){
    if(!ops.length)return {data:{...info,unchanged:true}};
    return {saved:await store.apply(p.id,p.revision,ops,'codex'),data:info};
  }
  const draft=ops.length?store.preview(p.id,p.revision,ops,directory,'codex',imported):p;
  const images=[];
  if(mode==='preview'){
    for(const frame of frames){
      fresh(ctx,true);
      const output=path.join(directory,'frame-'+frame+'.jpg');
      await mediaSlot(()=>renderProjectFrame(draft,{directory,output,frame,signal,maxWidth:960}),signal);
      images.push({frame,role:'未提交试剪',bytes:await readFile(output,{signal})});
    }
  }
  return {data:{...info,proposal:describe(p,draft)},images};
}
export async function studioAction(deps,p,args,{signal,restoreUtterance,manual=false}={}){
  const {action,frames}=args,a=parameters(action,args.paramsJson??'{}');
  const {type}=actionHelp[action],mode=args.mode;
  check(p.revision===args.baseRevision,'工程版本已变化，请先读取 studio_context。');
  check(type==='read'?mode==='read':type==='edit'?['plan','preview','apply'].includes(mode):mode==='apply','请按此能力的类型选择 read、plan、preview 或 apply。');
  check(!manual||type==='read','当前为手动审稿，请先提交分镜。');
  if(mode==='preview')check(Array.isArray(frames)&&frames.length>=1&&frames.length<=4&&frames.every(k=>Number.isSafeInteger(k)&&k>=0),'试剪预览须指定 1–4 个工程帧。');
  else check(!frames?.length,'frames 只用于 preview。');
  const ctx={...deps,p,a,action,mode,frames,signal,restoreUtterance};
  fresh(ctx,mode==='preview'||action==='picture.source');
  const result=type==='read'?await queries[action](ctx):type==='run'?await executions[action](ctx):
    mode==='apply'?await edit(ctx):await scratch(cache(ctx),dir=>edit(ctx,dir));
  const saved=result.saved;
  const changed=!!saved&&saved.revision!==p.revision;
  if(!changed)fresh(ctx,!!result.images?.length);
  const response={action,mode,revision:saved?.revision??p.revision,changed,result:result.data,
    ...(changed&&{changes:describe(p,saved)})};
  return {saved:changed?saved:null,response,images:result.images||[]};
}
