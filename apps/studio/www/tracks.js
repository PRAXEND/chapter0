// A lane has a stable identity. The role stays compatible with style and audio
// routing even when two cameras or several music stems occupy separate lanes.
import {linkedLayers} from './layer-links.js';
export const roles={video:'画面',narration:'旁白',music:'音乐',caption:'字幕',graphic:'动效'};
const factory=Object.entries(roles).map(([id,name])=>Object.freeze({id,role:id,name}));
export const stockLanes=Object.freeze(factory);
export const lanesOf=p=>p.timeline?.lanes??stockLanes;
export const laneOf=c=>c.laneId??c.track;
export const laneFor=(p,c)=>lanesOf(p).find(l=>l.id===laneOf(c));
export const groupsOf=p=>p.timeline?.groups||[];
export const groupOf=(p,id)=>groupsOf(p).find(g=>g.members.includes(id));
const soundRoles=new Set(['sfx','effect','action-sound','reveal-sound']);
export const soundEffect=a=>a?.kind==='audio'&&(soundRoles.has(a.source?.role)||soundRoles.has(a.source?.kind));
export const audioRole=key=>key==='narration'||key==='music'||key==='video';
export const accepts=(role,target)=>role===target||(['music','narration'].includes(role)&&['music','narration'].includes(target));
export const isLocked=(p,c)=>!!(c?.locked||c&&laneFor(p,c)?.locked);
export const decibels=value=>Math.pow(10,value/20);
// Only automatically bind a unique, coextensive, already synchronous
// recording. An ordinary link between different media isn't a time pair.
export function syncPairs(p,group,live=new Map(p.timeline.clips.map(c=>[c.id,c]))){
  if(!group||!['link','compound'].includes(group.kind))return [];
  const buckets=new Map();
  for(const id of group.members){
    const c=live.get(id);
    if(!c||!audioRole(c.track)||c.track==='video'&&!c.muted&&!c.syncTake||!c.assetId||c.soundBinding)continue;
    const index=JSON.stringify([c.syncTake||null,c.assetId,c.start,c.duration,c.sourceIn??0,c.speed??1,
      c.timeMap?.points?.map(k=>[k.frame,k.sourceFrame]),c.timeMap?.offsetFrames||0,
      c.sampleWindow?.offsetFrames||0,c.sampleWindow?.durationFrames||c.duration]);
    if(!buckets.has(index))buckets.set(index,[[],[]]);
    buckets.get(index)[c.track==='video'?0:1].push(c.id);
  }
  return [...buckets.values()].filter(([v,a])=>v.length===1&&a.length===1).map(([v,a])=>[v[0],a[0]]);
}
export function linkedIds(p,ids,isolated=null){
  const expanded=new Set(ids);
  for(const g of groupsOf(p)){
    if(g.id===isolated||!g.members.some(k=>expanded.has(k)))continue;
    for(const id of g.members)expanded.add(id);
  }
  return expanded;
}
function resolveLanes(p){
  const lanes=lanesOf(p),groups=groupsOf(p);
  if(!p.timeline?.lanes&&!groups.length)return p.timeline?.clips||[];
  const laneMap=new Map(lanes.map(l=>[l.id,l])),members=new Map(),orders=new Map();
  for(const g of groups)for(const id of g.members)members.set(id,g);
  // The topmost video lane is the foreground. Changing the order of audio
  // lanes or adding an empty track cannot affect the compositing order.
  const used=new Set(p.timeline.clips.map(laneOf));
  const counts=new Map();
  for(const l of [...lanes].reverse()){
    if(!used.has(l.id))continue;
    const z=counts.get(l.role)||0;orders.set(l.id,z);counts.set(l.role,z+1);
  }
  const clips=new Map(p.timeline.clips.map(c=>[c.id,c]));
  const solo=lanes.some(l=>l.solo&&audioRole(l.role));
  return p.timeline.clips.map(c=>{
    const lane=laneMap.get(laneOf(c)),group=members.get(c.id);
    if(!lane)return c;
    const next={...c};
    if(lane.locked)next.locked=true;
    if(lane.hidden||group?.hidden)next.hidden=true;
    const owner=clips.get(c.soundBinding?.ownerId);
    if(owner){
      const parent=laneMap.get(laneOf(owner)),container=members.get(owner.id);
      if(parent?.hidden||container?.hidden||owner.hidden||owner.enabled===false)next.hidden=true;
      if(parent?.muted||container?.muted||owner.muted)next.muted=true;
      if(container?.gainDb)next.gain=Math.min(16,(next.gain??1)*decibels(container.gainDb));
    }
    if(audioRole(c.track)){
      if(lane.muted||group?.muted||solo&&!lane.solo)next.muted=true;
      if(lane.gainDb||group?.gainDb)next.gain=Math.min(16,(next.gain??1)*decibels((lane.gainDb||0)+(group?.gainDb||0)));
      if(lane.pan)next.busPan=lane.pan;
      if(lane.compression)next.busCompression=lane.compression;
    }
    if(!['music','narration'].includes(c.track)&&orders.get(lane.id))next.laneOrder=orders.get(lane.id);
    return next;
  });
}
// Bind the edit to the geometry, not to a stored copy of the sources. Edits on
// other tracks, moves of the entire pair and changes to gain or color survive.
export function activePair(a,b,kind=b?.cutPair?.kind){
  const link=b?.cutPair;
  if(!link||!a||a===b||!['transition','crossfade'].includes(kind)||link.kind!==kind||
    a.id!==link.left||a.track!==b.track||laneOf(a)!==laneOf(b))return false;
  const {pre,post}=link,n=pre+post;
  if(!Number.isSafeInteger(pre)||!Number.isSafeInteger(post)||pre<0||post<0||n<1||
    a.start+a.duration!==b.start+n||a.duration<=n||b.duration<=n)return false;
  if(kind==='transition')return b.track==='video'&&b.transition?.duration===n&&!b.transition.offsetFrames;
  return ['music','narration'].includes(b.track)&&['tri','qsin'].includes(link.shape);
}
function withCutFades(p,clips){
  if(!clips.some(c=>c.cutPair))return clips;
  const index=new Map(clips.map(c=>[c.id,c])),fades=new Map();
  for(const b of clips){
    const link=b.cutPair;
    if(!link||!['tri','qsin'].includes(link.shape))continue;
    const a=index.get(link.left);
    if(!activePair(a,b))continue;
    const fade={frames:link.pre+link.post,shape:link.shape};
    fades.set(a.id,{...fades.get(a.id),out:fade});fades.set(b.id,{...fades.get(b.id),in:fade});
  }
  // A picture can retain the transition while its original lives on a
  // separate audio lane. Apply the same incoming/outgoing edge to that take.
  if(fades.size){
    const raw=new Map(p.timeline.clips.map(c=>[c.id,c]));
    // A sync take still owns its transition after the editor unlinks it.
    // Unlinking relaxes edit constraints without moving either source clock.
    const takes=p.timeline.clips.filter(c=>c.syncTake).map(c=>c.id);
    const pairs=groupsOf(p).flatMap(g=>syncPairs(p,g,raw));
    if(takes.length)pairs.push(...syncPairs(p,{kind:'link',members:takes},raw));
    for(const [v,a] of pairs){
      if(fades.has(v))fades.set(a,{...fades.get(v),...fades.get(a)});
    }
  }
  return clips.map(c=>fades.has(c.id)?{...c,pairFades:fades.get(c.id)}:c);
}
const resolved=Symbol('output timeline');
export function activeClips(p){
  if(p[resolved])return p.timeline.clips;
  const clips=linkedLayers(withCutFades(p,resolveLanes(p)));
  if(!clips.some(c=>c.adjustment))return clips;
  const video=clips.filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false);
  const end=video.reduce((n,c)=>Math.max(n,c.start+c.duration),0);
  const start=video.reduce((n,c)=>Math.min(n,c.start),Infinity);
  // Adjustment layers depend on existing pictures. Trimming or hiding the
  // underlying footage must never extend delivery with a silent black tail.
  return clips.map(c=>!c.adjustment?c:c.start>=end||c.start+c.duration<=start?
    {...c,hidden:true}:{...c,duration:Math.min(c.duration,end-c.start)});
}
export function outputView(p){
  if(p[resolved])return p;
  const clips=activeClips(p);
  if(!p.timeline||clips===p.timeline.clips)return p;
  return {...p,[resolved]:true,timeline:{...p.timeline,clips}};
}
export function targetLane(p,role,selected){
  const choice=lanesOf(p).find(l=>l.id===selected&&l.role===role);
  return choice?.id??role;
}
export function groupSelection(p,ids,kind='link',name=''){
  const selected=linkedIds(p,ids);
  const clips=p.timeline.clips.filter(c=>selected.has(c.id)&&!c.soundBinding);
  if(clips.length<2)throw Error('请按住 Shift 选择至少两个片段。');
  if(clips.some(c=>isLocked(p,c)))throw Error('选区中有锁定片段。');
  const previous=groupsOf(p).filter(g=>g.members.some(id=>selected.has(id)));
  const mixes=new Set(previous.map(g=>JSON.stringify([!!g.muted,!!g.hidden,g.gainDb||0])));
  if(previous.reduce((n,g)=>n+g.members.length,0)<clips.length)mixes.add('[false,false,0]');
  if(mixes.size>1)throw Error('所选编组的静音、可见性或音量不同，请先统一组属性再合并。');
  const keep=previous[0]||{},single=previous.length===1&&keep.members.length===clips.length;
  return [...previous.map(g=>({op:'ungroup',id:g.id})),
    {op:'group',group:{...keep,id:crypto.randomUUID(),kind,name:name.trim()||(single&&keep.name)||(kind==='compound'?'复合片段':'关联片段'),members:clips.map(c=>c.id)}}];
}
export function groupBounds(p,g){
  const ids=new Set(g.members),items=p.timeline.clips.filter(c=>ids.has(c.id));
  return {start:Math.min(...items.map(c=>c.start)),end:Math.max(...items.map(c=>c.start+c.duration)),items};
}

// A compound is a presentation of existing members, never a baked movie. Retain
// original ids in the inspector, renderer, lock checks and undo records.
export function timelineRows(p,isolated){
  const lanes=lanesOf(p),groups=groupsOf(p),clips=p.timeline.clips;
  const members=new Map(),display=new Map(clips.map(c=>[c.id,c]));
  const rank=new Map(lanes.map((l,i)=>[l.id,i]));
  const linked=new Map();
  for(const g of groups){
    for(const id of g.members)linked.set(id,g);
    if(g.kind!=='compound'||isolated===g.id)continue;
    const items=g.members.map(id=>display.get(id)).filter(Boolean);
    if(!items.length)continue;
    const top=items.reduce((a,b)=>rank.get(laneOf(a))<=rank.get(laneOf(b))?a:b);
    const start=Math.min(...items.map(c=>c.start)),end=Math.max(...items.map(c=>c.start+c.duration));
    for(const c of items){display.delete(c.id);members.set(c.id,top.id);}
    display.set(top.id,{...top,start,duration:end-start,folded:g});
  }
  return {members,display,linked};
}
export function dropLane(p,c,l){
  if(!l||l.locked||isLocked(p,c)||c.soundBinding||!accepts(c.track,l.role)||c.speechGroup&&l.role!==c.track)return null;
  if(laneOf(c)===l.id)return null;
  return {op:'update',id:c.id,changes:{laneId:l.id,track:l.role}};
}
