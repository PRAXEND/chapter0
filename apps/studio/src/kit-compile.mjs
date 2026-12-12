
import {contentStage} from '../www/motion-clock.js';
import {isLocked} from '../www/tracks.js';
import {validateMask} from '../www/clip-automation.js';
import {validateAdjustments} from '../www/adjustments.js';
import {checkParents} from '../www/layer-links.js';
import {plainTypeKeys,typeKeys,typePlan} from '../www/type-design.js';
import {validateFollow} from '../www/motion-anchor.js';
import {validatePictureEffects} from './news-effects.mjs';
import {motionCatalog,sizeMotionClip,validateMotionClip} from './motion-components.mjs';
import {validateSoundDesign} from './style-sounds.mjs';
import {polygonPath} from './polygon.mjs';
import {privateVoiceReference} from './style-audio.mjs';
import {digest,fields,requireKit as ok,isString,isRecord} from './kit-style.mjs';

const visual=['track','text','geometry','shape','keyframes','motion','soundDesign','followPath','style'];
const effectParts={video:['pictureEffects','pictureAdjust','mask','envelope','fit'],sound:['audioAdjust','gain','envelope'],text:['style']};
const component=id=>motionCatalog.find(k=>k.id===id);
const time=(n,min=0,max=24*3600*120)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const unit=(v,m=1)=>Number.isFinite(v)&&v>=0&&v<=m;
const take=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!=null).map(k=>[k,structuredClone(o[k])]));
const maxLayers=24;
const styleFields=[...typeKeys,...plainTypeKeys,'strokeWidth','borderColor'];
const titleStyle=s=>take(s||{},styleFields);
function artwork(p,id){
  const c=p.timeline.clips.find(c=>c.id===id);
  ok(c&&!privateVoiceReference(p,p.assets.find(a=>a.id===c.assetId)),'片段不存在或包含专用音色参考。');
  return c;
}
function retimeKeys(keys,ratio){
  const out=new Map();
  for(const k of keys||[]){
    const frame=Math.round(k.frame*ratio);out.set(frame,{...k,frame});
  }
  return [...out.values()];
}
const scaleCues=(times,ratio)=>times.map(f=>Math.round(f*ratio));
function styleAt(style,scale,ratio){
  const s=structuredClone(style);
  if(!s)return s;
  for(const name of ['fontSize','letterSpacing','outlineWidth','strokeWidth','shadow'])if(Number.isFinite(s[name]))
    s[name]=Math.min(({letterSpacing:30,outlineWidth:20,shadow:30})[name]||8192,Math.max(name==='letterSpacing'?-5:name==='fontSize'?1:0,s[name]*scale));
  for(const name of ['typeFrames','typeSpan','typeOffset'])if(Number.isFinite(s[name]))
    s[name]=Math.max(name==='typeOffset'?0:1,Math.round(s[name]*ratio));
  if(s.typeCues)s.typeCues=scaleCues(s.typeCues,ratio);
  return s;
}
export function captureArt(p,{ids,kind,cue,channel}){
  ok(Array.isArray(ids)&&ids.length>0&&ids.length<=maxLayers&&new Set(ids).size===ids.length,'请先选择 1–24 个不同的片段。');
  const stage=contentStage(p.profile,p.style);
  const source=ids.map(id=>artwork(p,id)),first=source[0];
  if(kind==='effect'){
    ok(source.length===1&&!first.adjustment&&!first.motion&&!first.shape,'请只选择一个可复用画面、声音或文字样式。');
    const part=channel??(first.track==='video'?'video':['narration','music'].includes(first.track)?'sound':'text');
    ok(Object.hasOwn(effectParts,part),'没有这个效果类别。');
    const values=take(first,effectParts[part]);
    if(values.style)values.style=titleStyle(values.style);
    if(values.envelope){
      if(part==='video')delete values.envelope.volume;
      else values.envelope=take(values.envelope,['volume','offset']);
      if(Object.keys(values.envelope).every(k=>k==='offset'))delete values.envelope;
    }
    return {channel:part,duration:first.duration,stage,values};
  }
  ok(kind==='template'&&source.every(c=>['graphic','caption'].includes(c.track)&&!c.adjustment),'制作模板时请选择图文、字幕或内置 JSX 动效层。');
  const start=Math.min(...source.map(c=>c.start)),duration=Math.max(...source.map(c=>c.start+c.duration))-start;
  const layers=source.map(c=>{
    const row={...take(c,visual),at:c.start-start,duration:c.duration};
    if(row.style)row.style=titleStyle(row.style);
    if(c.parentId&&ids.includes(c.parentId))row.parent=ids.indexOf(c.parentId);
    if(row.soundDesign?.assetId)delete row.soundDesign;
    if(row.soundDesign)delete row.soundDesign.suppressed;
    return row;
  });
  return {stage,duration,cue:cue??0,layers};
}
export function templateSlots(spec){
  const slots=[];
  for(const [i,k] of spec.layers.entries()){
    const slot=(key,label,type,value)=>slots.push({name:i+'.'+key,label,type,value,layer:i});
    if(k.motion){
      for(const field of component(k.motion.componentId)?.fields||[])slot('props.'+field.key,field.label,field.type,
        k.motion.props?.[field.key]??field.defaultValue);
    }else{
      if(k.text)slot('text','文案','text',k.text);
      slot('color','颜色','color',k.style?.color||'#ffffff');
    }
  }
  return slots;
}
export function validateArtwork(kind,s){
  const {stage}=s;
  ok(fields(stage,['fps','width','height','timecodeStart','dropFrame','startTimecode','colorSpace'])&&
    time(stage.width,16,8192)&&time(stage.height,8,8192)&&stage.fps>0&&unit(stage.fps,120)&&time(s.duration,1),
    '请检查模板参考画幅、帧率或持续时间。');
  if(kind==='effect'){
    const v=s.values;
    ok(fields(s,['stage','duration','channel','values'])&&typeof s.channel==='string'&&Object.hasOwn(effectParts,s.channel)&&
      fields(v,effectParts[s.channel])&&Object.keys(v).length,'请选择可保存的效果属性。');
    if(v.pictureAdjust?.look?.lut)throw Error('本机 LUT 需单独导入，请先移除工程专用 LUT 再保存效果。');
    if(s.channel==='text')typePlan({id:'a',track:'caption',text:'字幕'},v.style);
    const clip={track:s.channel==='sound'?'music':s.channel==='text'?'caption':'video',duration:s.duration,...v};
    ok((v.gain==null||unit(v.gain,16))&&(v.fit==null||['contain','cover'].includes(v.fit)),'效果中的音量或画面适配方式无效。');
    if(v.pictureEffects)validatePictureEffects(v.pictureEffects,clip);
    validateMask(v.mask);validateAdjustments(clip,{hasAudio:true});
    return;
  }
  ok(fields(s,['stage','duration','cue','layers'])&&Array.isArray(s.layers)&&s.layers.length&&s.layers.length<=maxLayers&&
    time(s.cue,0,s.duration-1),'模板需要 1–24 个图文层和有效动作落点。');
  const refs=[];
  for(const [i,c] of s.layers.entries()){
    ok(fields(c,[...visual,'at','duration','parent'])&&['graphic','caption'].includes(c.track)&&
      time(c.at)&&time(c.duration,1)&&c.at+c.duration<=s.duration&&isString(c.text??'',4000)&&
      (c.parent==null||time(c.parent,0,s.layers.length-1)),'模板图层属性或时钟不正确。');
    refs.push({...c,id:String(i),...(c.parent!=null&&{parentId:String(c.parent)})});
    const g=c.geometry;
    ok(g==null||fields(g,['x','y','width','height','points'])&&
      ['x','y','width','height'].every(k=>g[k]==null||Number.isFinite(g[k])&&Math.abs(g[k])<=8),'图层几何数据无效。');
    if(c.keyframes)ok(Array.isArray(c.keyframes)&&c.keyframes.length<=500&&c.keyframes.every(k=>
      fields(k,['frame','x','y','scale','opacity','rotation'])&&time(k.frame,0,c.duration)&&Object.values(k).every(Number.isFinite)),
      '图文关键帧无效。');
    if(c.followPath)validateFollow(c);
    if(c.style){
      ok(fields(c.style,styleFields)&&(!c.style.strokeWidth||unit(c.style.strokeWidth,4096)),'图文样式无效。');
      if(c.text&&Object.keys(c.style).length)typePlan({...c,style:{}},c.style);
      if(!c.text&&c.style.color!=null)ok(/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(c.style.color),'图形颜色无效。');
    }
    if(c.motion){
      ok(component(c.motion.componentId)&&!c.style,'只接受已安装的动效组件。');
      validateMotionClip({...c,start:c.at},stage);
    }else if(!c.text){
      ok(c.track==='graphic'&&g?.width>0&&g.height>0&&unit(g.width,2)&&unit(g.height,2)&&
        ['polygon','outline',null,undefined].includes(c.shape),'请提供图层文字或完整的图形尺寸。');
      if(c.shape==='polygon')polygonPath(g.points,Math.round(stage.width*g.width),Math.round(stage.height*g.height));
    }
    if(c.soundDesign){
      ok(c.motion&&fields(c.soundDesign,['enabled','resourceId','gainDb']),'模板不能引用项目文件或自定义音频地址。');
      const m=component(c.motion.componentId);
      validateSoundDesign(c.soundDesign,{style:{id:m.styleId,version:m.styleVersion},assets:[]});
    }
  }
  checkParents(refs);
}

function applySlots(body,values){
  const slots=templateSlots(body);
  for(const [key,value] of Object.entries(values||{})){
    const slot=slots.find(s=>s.name===key);
    ok(slot,'模板没有这个参数。');
    const row=body.layers[slot.layer],field=key.split('.')[1];
    if(field==='props')(row.motion.props??={})[key.slice(key.indexOf('props.')+6)]=value;
    if(field==='text')row.text=value;
    if(field==='color')(row.style??={}).color=value;
  }
}
function effectPlan(p,s,{clipId},stamp){
  const c=artwork(p,clipId),v=structuredClone(s.values);
  ok(!isLocked(p,c),'片段已锁定。');
  if(s.channel==='text'){
    const ops=typePlan(c,styleAt(v.style,contentStage(p.profile,p.style).height/s.stage.height,c.duration/s.duration));
    ops[0].changes.kitStamp=stamp;return ops;
  }
  const asset=p.assets.find(a=>a.id===c.assetId);
  ok(s.channel==='video'?c.track==='video':asset?.hasAudio,'预设类型与片段不匹配。');
  const ratio=c.duration/s.duration;
  if(v.pictureEffects)v.pictureEffects=v.pictureEffects.map(k=>{
    const offsetFrames=Math.min(c.duration-1,Math.round((k.offsetFrames||0)*ratio));
    const end=Math.round(((k.offsetFrames||0)+k.duration)*ratio);
    return {...k,offsetFrames,duration:Math.max(1,end-offsetFrames)};
  });
  if(v.envelope){
    const next=structuredClone(c.envelope||{}),offset=next.offset||0;
    for(const [k,points] of Object.entries(v.envelope))if(k!=='offset')
      next[k]=retimeKeys(points.map(q=>({...q,frame:q.frame-(v.envelope.offset||0)})),ratio).map(q=>({...q,frame:q.frame+offset}));
    v.envelope=next;
  }
  if(v.audioAdjust){
    for(const key of ['offsetFrames','totalFrames'])delete v.audioAdjust[key];
    for(const key of ['fadeIn','fadeOut'])if(v.audioAdjust[key])v.audioAdjust[key]=Math.min(v.audioAdjust[key],c.duration/p.profile.fps);
  }
  if(v.mask)for(const mask of [v.mask,...v.mask.layers||[]]){
    if(mask.path)mask.path=retimeKeys(mask.path,ratio);
    if(mask.pathOffset)mask.pathOffset=Math.round(mask.pathOffset*ratio);
  }
  return [{op:'update',id:c.id,changes:{...v,kitStamp:stamp}}];
}
export function compileArtwork(p,pin,a={}){
  const {spec,...stamp}=pin,s=structuredClone(spec);
  validateArtwork(pin.kind,s);
  if(pin.kind==='effect')return {ops:effectPlan(p,s,a,stamp),info:{stamp}};
  ok(!a.values||isRecord(a.values),'请按可编辑参数名称传值。');
  applySlots(s,a.values);validateArtwork(pin.kind,s);
  const stage=contentStage(p.profile,p.style);
  const duration=a.duration??Math.max(1,Math.round(s.duration*stage.fps/s.stage.fps));
  const ratio=duration/s.duration,offset=Math.min(duration-1,Math.round(s.cue*ratio));
  const start=a.actionFrame==null?a.start:a.actionFrame-offset;
  ok(time(duration,1)&&time(start)&&!(a.actionFrame!=null&&a.start!=null),'请给出模板起点或动作帧，注意保留前置动画时间。');
  const prefix='kit-'+digest([p.id,p.revision,stamp.id]).slice(0,24)+'-';
  const ids=s.layers.map((_,i)=>prefix+String(i).padStart(2,'0')),scale=Math.min(stage.width,stage.height)/Math.min(s.stage.width,s.stage.height);
  const ops=s.layers.map((row,i)=>{
    const {at,parent,...v}=row;
    const t=Math.min(duration-1,Math.round(at*ratio)),last=Math.min(duration,Math.round((at+v.duration)*ratio));
    const length=Math.max(1,last-t),r=length/v.duration;
    const clip={...v,id:ids[i],kitStamp:stamp,start:start+t,duration:length,text:v.text??''};
    if(parent!=null)clip.parentId=ids[parent];
    if(v.style)clip.style=styleAt(v.style,scale,r);
    if(v.keyframes)clip.keyframes=retimeKeys(v.keyframes,r);
    if(v.followPath)clip.followPath=retimeKeys(v.followPath,r);
    if(v.motion){
      if(v.motion.cueFrames)clip.motion.cueFrames=scaleCues(v.motion.cueFrames,r).map(f=>Math.min(length-1,f));
      sizeMotionClip(clip,stage);
    }
    if(clip.track==='caption')clip.portraitPlacement='free';
    return {op:'add',clip};
  });
  if(ids.length>1)ops.push({op:'group',group:{id:prefix+'group',name:stamp.name.slice(0,40),members:ids,kind:'compound'}});
  return {ops,info:{stamp,start,duration,actionFrame:start+offset,ids}};
}
