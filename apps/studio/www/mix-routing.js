import {audioRole,soundEffect,isLocked} from './tracks.js';
import {validateEnvelopes,sample} from './envelopes.js';
import {audioRanges} from './adjustments.js';

export const busNames={voice:'人声',music:'背景音乐',ambience:'环境声',effects:'音效'};
export const busRanges={
  gainDb:['增益 dB',-60,12,0,.1],pan:['声像',-100,100,0],compression:['压缩 %',0,100,0],
  ...Object.fromEntries(['bass','lowMid','mid','presence','treble','deess','denoise','gate'].map(k=>[k,audioRanges[k]])),
  duck:['人声避让 %',0,100,100],attack:['启动 ms',1,250,12],release:['恢复 ms',20,1800,320]
};
export const busKeys=Object.keys(busNames);
export function route(c,asset){
  if(c.mixBus!=null){
    if(!Object.hasOwn(busNames,c.mixBus)||typeof c.mixBus!=='string'||!audioRole(c.track)||asset?.kind==='image')
      throw Error('请选择有声片段和可用的混音总线。');
    return c.mixBus;
  }
  if(c.role==='sfx'||c.soundBinding||soundEffect(asset))return 'effects';
  if(c.role==='ambience'||asset?.source?.role==='ambience')return 'ambience';
  return c.track==='music'?'music':'voice';
}
export const rawBus=(c,a)=>route(c,a)==='music'&&c.ducking===false?'fixed':route(c,a);
export function audible(buses={},bus){
  return !buses[bus]?.muted&&(!Object.values(buses).some(b=>b.solo)||!!buses[bus]?.solo);
}
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function validateBuses(buses){
  if(buses===undefined)return;
  if(!obj(buses))throw Error('总线设置无效。');
  for(const [key,b] of Object.entries(buses)){
    if(!Object.hasOwn(busNames,key)||!obj(b))throw Error('总线编号无效。');
    for(const [k,v] of Object.entries(b)){
      if(k==='automation'){
        validateEnvelopes({track:'music',envelope:{volume:v}},{hasAudio:true});
        if(v.some(p=>p.frame<0))throw Error('总线自动化使用非负工程帧。');
      }else if(['muted','solo','lowCut'].includes(k)){
        if(typeof v!=='boolean')throw Error('总线开关无效。');
      }else if(!Object.hasOwn(busRanges,k)||!Number.isFinite(v)||v<busRanges[k][1]||v>busRanges[k][2]||
        key!=='music'&&['duck','attack','release'].includes(k))throw Error('总线参数或调节范围无效。');
    }
  }
}
export function busPlan(p,{bus,ids=[],changes,reset=false}){
  if(!Object.hasOwn(busNames,bus)||typeof bus!=='string'||!Array.isArray(ids)||ids.length>600||new Set(ids).size!==ids.length)
    throw Error('请指定混音总线和有效的片段编号。');
  const ops=ids.map(id=>{
    const c=p.timeline.clips.find(x=>x.id===id),asset=p.assets.find(a=>a.id===c?.assetId);
    if(!c||!audioRole(c.track)||!asset?.hasAudio||isLocked(p,c))throw Error('只能为未锁定的有声片段分配总线。');
    return {op:'update',id,changes:{mixBus:bus}};
  });
  if(reset||changes!==undefined){
    if(changes!==undefined&&!obj(changes))throw Error('总线参数无效。');
    const buses=structuredClone(p.timeline.master?.buses||{});
    const selected=reset?{}:buses[bus]||{};
    for(const [k,v] of Object.entries(changes||{})){
      if(!Object.hasOwn(busRanges,k)&&!['muted','solo','lowCut','automation'].includes(k))throw Error('未知的总线设置。');
      if(v===null)delete selected[k];else selected[k]=v;
    }
    buses[bus]=selected;validateBuses(buses);
    ops.push({op:'master',changes:{buses}});
  }
  if(!ops.length)throw Error('请提供调节参数或要分配的片段。');
  return ops;
}

// An authored emphasis is a set of editable automation keys, independent of
// the follower responding to the actual voice waveform.
export function scorePlan(p,{ids,depth=-6,lead,tail,bus='music'}){
  const fps=p.profile.fps;
  lead??=Math.max(1,Math.round(.16*fps));tail??=Math.max(1,Math.round(.4*fps));
  if(!Array.isArray(ids)||!ids.length||ids.length>120||![lead,tail].every(n=>Number.isInteger(n)&&n>0&&n<=10*fps)||
    !Number.isFinite(depth)||depth< -48||depth>0||!['music','ambience'].includes(bus))throw Error('请选择台词、降低量和淡化时长。');
  const spans=ids.map(id=>{
    const c=p.timeline.clips.find(c=>c.id===id);
    if(!c||c.enabled===false||c.hidden||!['caption','narration','video'].includes(c.track))
      throw Error('请从在用旁白、同期声或字幕中选择台词。');
    return [c.start,c.start+c.duration];
  }).sort((a,b)=>a[0]-b[0]);
  const old=p.timeline.master?.buses?.[bus]?.automation||[];
  const points=new Map(old.map(k=>[k.frame,k]));
  const write=(frame,value)=>points.set(frame,{frame,value:Math.max(-60,Math.min(12,value)),ease:'smooth'});
  for(let i=0;i<spans.length;i++){
    const [start]=spans[i];let end=spans[i][1];
    while(spans[i+1]?.[0]<=end+lead+tail)end=Math.max(end,spans[++i][1]);
    const a=Math.max(0,start-lead),b=end+tail;
    for(const t of points.keys())if(t>=a&&t<=b)points.delete(t);
    const prior=t=>old.length?sample(old,t,0):0;
    write(a,prior(a));write(start,prior(start)+depth);write(end,prior(end)+depth);write(b,prior(b));
  }
  return busPlan(p,{bus,changes:{automation:[...points.values()].sort((a,b)=>a.frame-b.frame)}});
}
