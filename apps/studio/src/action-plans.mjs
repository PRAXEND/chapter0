import {busPlan,scorePlan} from '../www/mix-routing.js';
import {typeKeys,typePlan} from '../www/type-design.js';
import {lensPlan} from '../www/lens-effects.js';
import {componentClip} from './motion-components.mjs';
import {contentStage} from '../www/motion-clock.js';
import {randomUUID} from 'node:crypto';
import {structureOps} from './track-edit.mjs';
import {privateVoiceReference} from './style-audio.mjs';
import {isLocked,laneOf,groupSelection} from '../www/tracks.js';
import {placeMedia,editRange} from '../www/splice.js';
import {detachPlan} from '../www/desk.js';
import {instancePlan,parentPlan} from '../www/layer-links.js';
import {precisionPlan,editHandles,transitions} from '../www/precision.js';
import {applyCanvas,canvasLayers,tiling} from '../www/canvas-tools.js';
import {cameraPlan,switchAngle} from '../www/angles.js';
import {captionTable,parseCaptions,paintPresets} from '../www/captions.js';
import {compileGraphic,graphicDefaults,layerValues,titleLooks,shapeLooks} from '../www/graphic-layer.js';
import {combineMasks,defaultMask,graphicAnimation,speedRamp,sourceAt,canRemap,framingFor} from '../www/clip-automation.js';
import {editEnvelope,channels} from '../www/envelopes.js';
import {presetEase,eases} from '../www/retime.js';
import {looks} from '../www/color-grade.js';
import {layerPlan} from '../www/effect-plans.js';
import {presetType,copyAttributes} from '../www/library-tools.js';
import {effectIndex} from '../www/effect-gallery.js';

export const clipFields = [
  'id','laneId','parentId','followPath',
  'track',
  'assetId',
  'start',
  'duration',
  'sourceIn',
  'speed',
  'gain','mixBus',
  'text',
  'locked',
  'geometry',
  'keyframes',
  'transition',
  'actionFrame',
  'anchorSourceFrame',
  'anchorAssetId',
  'viewport','mask','timeMap','portraitPlacement',
  'pictureAdjust','audioAdjust','envelope','layer','pictureEffects','soundDesign','adjustment','cameraAngles',
  'motion',
  'framing',
  'shape',
  'fit',
  'enabled', 'hidden', 'muted', 'ducking',
];
export const projectClip = (c, shareText = true) =>
  ({...Object.fromEntries(
    [...clipFields, 'cutPair','syncTake','sampleWindow','soundBinding','speechGroup', 'speechCaptions', 'speechCue', 'alignmentMethod', 'cueTiming','templateRole','template','visualStage','role']
      .filter((k) => Object.hasOwn(c, k) && (shareText || k !== 'text'))
      .map((k) => [k, k==='soundBinding'?{ownerId:c.soundBinding?.ownerId}:k==='motion' && !shareText ? {...c.motion,props:Object.fromEntries(Object.entries(c.motion.props||{}).filter(([,value])=>typeof value!=='string'))} : c[k]])
  ),...(shareText&&c.kitStamp?{kitStamp:c.kitStamp}:{}),...(c.style?{style:Object.fromEntries(Object.entries(c.style).filter(([key])=>['fontSize','color','fontFamily','backgroundColor','borderColor','strokeWidth','outlineColor','outlineWidth','bold','italic','letterSpacing',...typeKeys].includes(key)))}:{})});
export function allowedCommands(commands, p) {
  if (!Array.isArray(commands) || !commands.length || commands.length > 600)
    throw new Error('局部编辑命令数量无效。');
  for (const cmd of commands) {
    if(structureOps.has(cmd?.op)){
      if(cmd?.lane?.locked!==undefined||cmd?.changes?.locked!==undefined)
        throw Error('轨道锁定只由用户控制。');
      if(cmd.op==='catalog')for(const item of cmd.items||[])mediaAsset(p,item.id);
      continue;
    }
    if (!['add', 'update', 'remove', 'split', 'trim', 'move', 'speed', 'time-map', 'ripple-remove'].includes(cmd?.op))
      throw new Error('Codex 不能修改工程权限或解锁用户的编辑。');
    if(cmd.op==='add'&&cmd.clip?.id==null&&cmd.clip)cmd.clip.id=randomUUID();
    if(cmd.op==='split'&&cmd.newId==null)cmd.newId=randomUUID();
    const data = cmd.op === 'add' ? cmd.clip : cmd.changes;
    if (
      data &&
      (Object.hasOwn(data, 'locked') ||
        Object.keys(data).some(
          (k) =>
            !(
              clipFields.includes(k) ||
              [
                'effect',
                'color',
                'fontSize',
                'style',
                'template',
                'label',
                'opacity',
                'transitionFrames',
                'x',
                'y',
              ].includes(k)
            )
        ))
    )
      throw new Error('命令中的属性不属于时间线编辑。');
    const existing = p.timeline.clips.find((c) => c.id === cmd.id);
    if (existing&&isLocked(p,existing)) throw new Error('片段被用户锁定。');
    if(!data)continue;
    if(data.assetId)mediaAsset(p,data.assetId);
    if(data.cameraAngles)for(const angle of data.cameraAngles)mediaAsset(p,angle.id);
    if(Object.hasOwn(data,'timeMap'))throw Error('使用 time-map 指令设置时间曲线，工作台会保留其源窗口。');
    if(['graphic','caption'].includes(data.track||existing?.track)){
      const before=existing?.geometry||{},isCaption=(data.track||existing?.track)==='caption';
      const positioned=data.geometry||Object.hasOwn(data,'x')||Object.hasOwn(data,'y');
      if(positioned){
        const geometry={...before,...data.geometry};
        for(const axis of ['x','y']){
          if(!Object.hasOwn(data,axis))continue;
          if(!Number.isFinite(data[axis])||data[axis]<0||data[axis]>1)throw Error('文字与标注的 x/y 使用 0 到 1 的归一化画布中心；像素坐标请先换算。');
          if(data.geometry?.[axis]!==undefined&&geometry[axis]!==data[axis])throw Error('同一坐标混用了两个位置，请只提交 geometry。');
          geometry[axis]=data[axis];delete data[axis];
        }
        if(existing?.keyframes?.length&&!data.keyframes){
          const dx=(geometry.x??before.x??.5)-(before.x??.5),dy=(geometry.y??before.y??(isCaption?.86:.28))-(before.y??(isCaption?.86:.28));
          if(dx||dy)data.keyframes=existing.keyframes.map(k=>({...k,...(Number.isFinite(k.x)?{x:k.x+dx}:{}),...(Number.isFinite(k.y)?{y:k.y+dy}:{})}));
        }
        data.geometry=geometry;
      }
      if(data.style||Object.hasOwn(data,'fontSize')||Object.hasOwn(data,'color')){
        data.style={...existing?.style,...data.style};
        for(const k of ['fontSize','color'])if(Object.hasOwn(data,k)){data.style[k]=data[k];delete data[k];}
      }
    }else if(Object.hasOwn(data,'x')||Object.hasOwn(data,'y'))throw Error('视频取景用 framing，文字与图形的位置用 geometry。');
  }
}


// Actions use the same pure planners as the visible editors. They never receive a
// store, filesystem path, account or URL. All commands go through store.preview
// or store.apply with the Codex actor (also for implied moves of linked clips).
export function mediaAsset(p,id){
  const a=p.assets.find(a=>a.id===id);
  if(!a||privateVoiceReference(p,a))throw Error('没有可编辑的本工程原片。');
  return a;
}
export function selectedClip(p,id){
  const c=p.timeline.clips.find(c=>c.id===id);
  if(!c)throw Error('找不到目标片段，请读取 studio_context。');
  if(c.assetId)mediaAsset(p,c.assetId);
  return c;
}
function requireValue(ok,message){if(!ok)throw Error(message);}
function integer(value,min=0){return Number.isSafeInteger(value)&&value>=min;}
function ids(values){
  requireValue(Array.isArray(values)&&values.length>0&&values.length<=600&&values.every(x=>typeof x==='string')&&new Set(values).size===values.length,'请提供 1–600 个不同的编号。');
  return values;
}
const update=(id,changes)=>({op:'update',id,changes});
const clip=(p,a)=>selectedClip(p,a.clipId);
const patch=(value,changes)=>changes==null?null:{...value,...changes};
const validEdge=edge=>{requireValue(['start','end'].includes(edge),'剪点应为 start 或 end。');return edge;};
function place(p,a){
  const asset=mediaAsset(p,a.assetId);
  const {track=asset.kind==='audio'?'music':'video',mode='overlay',sourceIn=0,start,duration,laneId}=a;
  requireValue(['insert','insertAll','overwrite','overlay'].includes(mode),'请选择插入、全轨插入、覆盖或叠加。');
  requireValue(['video','narration','music'].includes(track)&&integer(start)&&integer(duration,1)&&Number.isFinite(sourceIn)&&sourceIn>=0,'请提供媒体轨道、起点、时长和原片入点。');
  const c={id:a.id??randomUUID(),assetId:asset.id,track,start,duration,sourceIn,...(laneId&&{laneId})};
  for(const k of ['gain','muted','speed','fit','ducking'])if(Object.hasOwn(a,k))c[k]=a[k];
  return placeMedia(p,c,mode);
}
function precision(p,a){
  const c=clip(p,a),edge=validEdge(a.edge??'end'),plan=precisionPlan(p,c.id,a.kind,edge);
  if(a.kind==='transition'&&a.type!==undefined&&!Object.hasOwn(transitions,a.type))throw Error('未知转场。');
  const delta=a.delta??plan.initial;
  const edit=plan.build(delta,a.type??plan.initialType,a.withAudio??plan.useAudio);
  return {ops:edit.ops,info:{min:plan.min,max:plan.max,delta,cut:edit.cut,overlap:edit.overlap,original:!!plan.existing,
    handles:editHandles(p,c),samples:edit.samples?.map(([k,sourceFrame,label])=>({clipId:k.id,assetId:k.assetId,sourceFrame,label}))}};
}
function canvas(p,a){
  let windows=a.windows;
  if(a.layout){
    requireValue(!windows,'请指定自动布局或逐镜窗口。');
    const current=canvasLayers(p,a.frame),order=a.ids?ids(a.ids):current.map(c=>c.id);
    windows=tiling(a.layout,order.length).map((viewport,i)=>({id:order[i],viewport,fit:a.fit??'cover'}));
  }
  requireValue(windows?.length,'请给出包含片段编号的窗口。');
  return applyCanvas(p,a.frame,windows,a.overlapOnly!==false);
}
function graphic(p,a){
  const prior=a.clipId?clip(p,a):null;
  const look=a.look??(prior?layerValues(p,prior).look:'bold');
  const inherited=prior&&layerValues(p,prior);
  requireValue(Object.hasOwn(titleLooks,look)||Object.hasOwn(shapeLooks,look)||look==='custom','请选择有效的标题或形状预设。');
  const base=inherited?.look===look?inherited:graphicDefaults(p,look==='custom'?'rect':look);
  const values={...base,look,style:{...base.style,...a.style}};
  for(const k of ['text','x','y','width','height','points'])if(Object.hasOwn(a,k))values[k]=a[k];
  if(!prior&&Object.hasOwn(titleLooks,look))requireValue(a.text?.trim(),'请填写实际标题。');
  const spec={id:prior?.id??a.id??randomUUID(),edit:!!prior,start:a.start??prior?.start,duration:a.duration??prior?.duration,
    laneId:a.laneId??(prior?laneOf(prior):'graphic'),values,animation:a.animation??(prior?'keep':'none'),angle:a.angle,scale:a.scale,opacity:a.opacity,waypoints:a.waypoints};
  return [compileGraphic(p,spec).command];
}
function masked(items){
  requireValue(Array.isArray(items)&&items.length<=8,'请提供最多八个蒙版。');
  return combineMasks(items.map((v,i)=>({...defaultMask,...(i&&{op:'add'}),...v})));
}
function localLayer(p,a){
  const id=a.id??randomUUID(),laneId=a.laneId??randomUUID();
  if(a.mode==='grade'){
    const item={id,adjustment:true,track:'graphic',start:a.start,duration:a.duration,laneId,
      pictureAdjust:a.pictureAdjust||{},...(a.masks&&{mask:masked(a.masks)})};
    return [{op:'lane-add',index:0,lane:{id:laneId,role:'graphic',name:'调节层'}},{op:'add',clip:item}];
  }
  const ops=layerPlan(p,{start:a.start,duration:a.duration,id,laneId,mode:a.mode});
  const layer=ops[1].clip;
  if(a.pictureAdjust)layer.pictureAdjust={...layer.pictureAdjust,...a.pictureAdjust};
  if(a.masks)layer.mask=masked(a.masks);
  return ops;
}
function color(p,a){
  const c=clip(p,a),prior=c.pictureAdjust||{};
  if(a.preset!=null)requireValue(Object.hasOwn(looks,a.preset),'没有这个调色预设。');
  const next=a.reset?{}:{...prior};
  if(a.preset)next.look=structuredClone(looks[a.preset][1]);
  if(Object.hasOwn(a,'look'))next.look=patch(next.look,a.look);
  if(a.pictureAdjust)Object.assign(next,a.pictureAdjust);
  return [update(c.id,{pictureAdjust:Object.keys(next).length?next:null})];
}
function speed(p,a){
  const c=clip(p,a);
  requireValue(canRemap(c,mediaAsset(p,c.assetId)),'该素材不能做曲线变速。');
  const kinds=['speed','preset','ramp','points'].filter(k=>Object.hasOwn(a,k));
  requireValue(kinds.length===1,'请只提供恒定速率、预设、手柄或时间点中的一种。');
  const cmd={op:'time-map',id:c.id};
  if(kinds[0]==='speed')return [{op:'speed',id:c.id,speed:a.speed}];
  if(kinds[0]==='preset'){
    if(Object.hasOwn(eases,a.preset)){
      const span=sourceAt(c,c.duration)-(c.sourceIn??0);
      cmd.ramp=[{frame:0,sourceFrame:0,curve:presetEase(a.preset,span/c.duration)},{frame:c.duration,sourceFrame:span}];
    }else cmd.points=speedRamp(c,a.preset,p.profile.fps,a.strength);
  }else cmd[kinds[0]]=a[kinds[0]];
  return [cmd];
}
function effect(p,a){
  requireValue(effectIndex.some(x=>x.family===a.family&&x.key===a.key),'请从本机效果库选择 family 和 key。');
  if(a.family==='lens')return lensPlan(clip(p,a),a);
  if(a.family==='graphic'){
    const target=a.clipId?clip(p,a):null;
    if(target?.track==='graphic'&&!target.motion)return graphic(p,{...a,look:a.key});
    return graphic(p,{...a,look:a.key,clipId:null,start:a.start??target?.start,duration:a.duration??target?.duration});
  }
  if(a.family==='transition')return precision(p,{...a,kind:'transition',type:a.key,delta:a.duration});
  if(a.family==='speed')return speed(p,{clipId:a.clipId,preset:a.key});
  if(a.family==='color')return color(p,{clipId:a.clipId,preset:a.key});
  const c=a.clipId?clip(p,a):null;
  return localLayer(p,{...a,mode:a.key,start:a.start??c?.start,duration:a.duration??c?.duration});
}
function captions(p,a){
  if(a.method==='import'){
    const {format='srt',text,at=0}=a;
    requireValue(['srt','vtt','ssa','ass'].includes(format)&&typeof text==='string'&&integer(at),'请提供 SRT、VTT、ASS 或 SSA 原文与导入起点帧。');
    const ops=parseCaptions(text,p.profile.fps,'captions.'+format);
    for(const op of ops){op.clip.start+=at;if(a.laneId)op.clip.laneId=a.laneId;}
    return ops;
  }
  const table=captionTable(p),row=id=>{const c=table.rows.find(x=>x.id===id);requireValue(c,'目标不是一条字幕。');return c;};
  if(a.method==='split')table.split(row(a.clipId),a.offset,a.at);
  else if(a.method==='merge')table.merge(row(a.clipId));
  else{
    const items=a.ids?ids(a.ids).map(row):table.rows;
    requireValue(items.length,'没有可处理的字幕。');
    if(a.method==='style'){
      if(a.preset)requireValue(Object.hasOwn(paintPresets,a.preset),'没有这个字幕外观。');
      table.style(items,a.preset||row(a.source));
    }else if(a.method==='replace'){
      requireValue(p.settings.shareTranscript!==false&&typeof a.before==='string'&&typeof a.after==='string','批量替换需要开放字幕文本和有效的查找、替换内容。');
      table.replace(items,a.before,a.after);
    }else if(a.method==='shift'){
      requireValue(Number.isSafeInteger(a.delta),'字幕移动量应为整数帧。');
      for(const c of items)if(table.adjustable(c))c.start+=a.delta;
    }else throw Error('未知字幕操作。');
  }
  return table.commands();
}
function presets(p,a){
  if(a.method==='save')return [{op:'preset',source:clip(p,a).id,name:a.name,id:a.id??randomUUID()}];
  if(a.method==='remove')return [{op:'preset-remove',id:a.id}];
  requireValue(a.method==='apply','请选择预设操作。');
  const item=a.source?copyAttributes(selectedClip(p,a.source)):p.timeline.presets?.find(k=>k.id===a.id);
  requireValue(item,'预设不存在。');
  return ids(a.ids).map(id=>{
    requireValue(presetType(selectedClip(p,id))===item.kind,'预设与目标类型不匹配。');
    return update(id,structuredClone(item.changes));
  });
}
function catalog(p,a){
  const items=ids(a.ids).map(id=>{
    mediaAsset(p,id);
    const prev=p.timeline.catalog?.find(x=>x.id===id);
    return {id,favorite:a.favorite??prev?.favorite??false,folder:a.folder??prev?.folder??'',tags:a.tags??prev?.tags??[]};
  });
  return [{op:'catalog',items}];
}
function sound(p,a){
  const c=clip(p,a),changes={};
  if(Object.hasOwn(a,'audioAdjust'))changes.audioAdjust=patch(c.audioAdjust,a.audioAdjust);
  for(const field of ['gain','muted','ducking','mixBus'])if(Object.hasOwn(a,field))changes[field]=a[field];
  requireValue(Object.keys(changes).length,'请给出混音参数。');
  return [update(c.id,changes)];
}
function envelope(p,a){
  const c=clip(p,a);
  requireValue(Object.hasOwn(channels,a.channel)&&Array.isArray(a.points),'请选择关键帧属性并提供控制点。');
  return [update(c.id,{envelope:editEnvelope(c,a.channel,a.points)})];
}
function cameras(p,a){
  if(a.clipId){mediaAsset(p,a.assetId);return [switchAngle(clip(p,a),a.assetId)];}
  requireValue(Array.isArray(a.angles)&&Array.isArray(a.cuts),'请提供同步机位与剪点。');
  for(const v of a.angles)mediaAsset(p,v.id);
  return cameraPlan(p,a);
}
function frameKeys(p,a){
  const c=clip(p,a);
  if(a.points===null)return [update(c.id,{framing:null})];
  requireValue(Array.isArray(a.points)&&a.points.length>=2&&a.points.length<=128,'请给出取景中心和缩放的有序关键帧。');
  requireValue(a.points.every((k,i)=>integer(k?.frame)&&k.frame<c.duration&&(!i||k.frame>a.points[i-1].frame))&&
    a.points[0].frame===0&&a.points.at(-1).frame===c.duration-1,'取景关键帧从 0 到 duration−1，按片内时间递增。');
  return [update(c.id,{framing:framingFor(a.points,c.duration)})];
}

export function componentCommand(current,args){
  const old=args.clipId && current.timeline.clips.find(c=>c.id===args.clipId);
  if(args.clipId && !old?.motion)throw Error('选中的组件不存在，请重新读取时间线。');
  const shot=args.shotId && current.timeline.clips.find(c=>c.id===args.shotId && c.track==='video');
  if(args.shotId && !shot)throw Error('绑定的画面片段不存在。');
  if(args.offsetFrames!==undefined && (!shot || !Number.isSafeInteger(args.offsetFrames) || args.offsetFrames<0))throw Error('镜头内偏移需要画面片段和非负帧数。');
  if(args.start!==undefined && shot)throw Error('镜头内偏移与绝对起点只能选一种。');
  const start=shot ? shot.start+(args.offsetFrames??0) : (args.start??old?.start);
  const duration=args.duration??old?.duration??(shot && shot.start+shot.duration-start);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(duration)||duration<=0||start<0 ||
      (shot && start+duration>shot.start+shot.duration))throw Error('组件需要有效的起点和时长，并须位于绑定镜头内。');
  const componentId=args.componentId??old?.motion.componentId;
  const same=old?.motion.componentId===componentId;
  const clip=componentClip({id:old?.id||randomUUID(),componentId,start,duration,
    props:{...(same?old.motion.props:{}),...args.props},cueFrames:args.cueFrames??(same?old.motion.cueFrames:undefined),
    lockAspect:args.lockAspect??(same?old.motion.lockAspect:undefined),geometry:args.geometry??(same?old.geometry:undefined)},contentStage(current.profile,current.style),
    same&&args.geometry&&old.geometry&&args.geometry.width===old.geometry.width&&args.geometry.height!==old.geometry.height?'height':'width');
  if(args.soundDesign!==undefined)clip.soundDesign=args.soundDesign;
  const command=old?{op:'update',id:old.id,changes:{motion:clip.motion,start,duration,geometry:clip.geometry,...(args.soundDesign!==undefined?{soundDesign:args.soundDesign}:{})}}:{op:'add',clip};
  return {command,clip,start,duration,componentId};
}

// Slice a specific interval before adjusting it. No ripple or track-wide
// command is accepted here. Bound events and JSX keep their own clocks.
function patchWindow(p,{fromFrame:a,toFrame:b,edits}){
  requireValue(integer(a)&&integer(b,a+1)&&Array.isArray(edits)&&edits.length&&edits.length<=32,'请给出明确的局部修改区间和目标。');
  const clips=p.timeline.clips,ops=[],seen=new Set(),targets=[];
  for(const {clipId,changes} of edits){
    const c=selectedClip(p,clipId),last=c.start+c.duration;
    requireValue(!seen.has(c.id)&&!isLocked(p,c)&&c.start<b&&last>a,'请选择与修改范围相交的不同未锁定片段。');
    seen.add(c.id);
    const split=a>c.start||b<last;
    requireValue(!c.soundBinding&&!c.syncTake&&!c.parentId&&!c.cutPair&&!clips.some(k=>k.parentId===c.id||k.cutPair?.left===c.id||k.soundBinding?.ownerId===c.id)&&
      !p.timeline.groups?.some(g=>g.members?.includes(c.id))&&!(split&&(c.motion||c.speechGroup||c.track==='narration')),
      '关联或带独立时钟的片段请整体编辑，或先解除关联。');
    requireValue(changes&&Object.keys(changes).length&&!Object.keys(changes).some(k=>['start','duration','track','id','parentId','laneId','motion','speed','transition','cameraAngles','soundDesign'].includes(k)),
      '局部修订仅允许改变片段内容、画面或声音处理。');
    const cmd={op:'update',id:c.id,changes:{...changes}};
    allowedCommands([cmd],p);
    if(changes.assetId&&changes.assetId!==c.assetId){
      requireValue(c.track==='video'&&!c.timeMap&&Number.isFinite(changes.sourceIn)&&changes.sourceIn>=0,
        '换镜请指定新原片和入点，曲线变速镜头需要先还原。');
      requireValue(c.muted||!p.assets.find(a=>a.id===c.assetId)?.hasAudio,
        '换镜会覆盖原片同期声，请先分离或静音。');
      Object.assign(cmd.changes,{sampleWindow:null,muted:true,anchorAssetId:null,anchorSourceFrame:null,actionFrame:null});
    }
    if(last>b)ops.push({op:'split',id:c.id,atFrame:b,newId:randomUUID()});
    if(c.start<a){
      cmd.id=randomUUID();
      ops.push({op:'split',id:c.id,atFrame:a,newId:cmd.id});
    }
    ops.push(cmd);targets.push({id:cmd.id,fromFrame:Math.max(a,c.start),toFrame:Math.min(b,last)});
  }
  return {ops,info:{targets,fromFrame:a,toFrame:b}};
}
export const planners={
  'timeline.patch':patchWindow,
  'motion.component':(p,a)=>[componentCommand(p,a).command],
  'timeline.edit':(p,a)=>{allowedCommands(a.commands,p);return a.commands;},
  'timeline.place':place,
  'timeline.range':(p,a)=>{requireValue(['lift','extract'].includes(a.kind)&&integer(a.fromFrame),'选择 lift 或 extract 和有效的起始帧。');return editRange(p,a.fromFrame,a.toFrame,a.kind==='extract');},
  'timeline.precision':precision,
  'timeline.instance':instancePlan,
  'motion.parent':(p,a)=>parentPlan(p,a.clipId,a.parentId),
  'timeline.group':(p,a)=>groupSelection(p,ids(a.ids),a.kind,a.name),
  'timeline.detach':(p,a)=>detachPlan(p,clip(p,a),a.laneId).plan,
  'timeline.cameras':cameras,
  'timeline.speed':speed,
  'picture.canvas':canvas,
  'picture.grade':color,
  'picture.focus':frameKeys,
  'picture.mask':(p,a)=>[update(clip(p,a).id,{mask:masked(a.layers)})],
  'picture.layer':localLayer,
  'motion.graphic':graphic,
  'motion.effect':effect,
  'picture.fx':(p,a)=>lensPlan(clip(p,a),a),
  'motion.animate':(p,a)=>[update(clip(p,a).id,{keyframes:graphicAnimation(clip(p,a),a.name,p.profile.fps)})],
  'motion.envelope':envelope,
  'audio.mix':sound,
  'audio.bus':busPlan,
  'audio.score':scorePlan,
  'text.captions':captions,
  'text.design':(p,a)=>typePlan(clip(p,a),a.style),
  'library.organize':catalog,
  'library.preset':presets,
};

export function editPlan(p,action,params){
  requireValue(Object.hasOwn(planners,action),'不支持的时间线操作。');
  const result=planners[action](p,params);
  const plan=Array.isArray(result)?{ops:result}:result;
  requireValue(Array.isArray(plan?.ops)&&plan.ops.length<=10000,'操作数量过多，请分次提交。');
  return plan;
}
