import {validateBuses,audible,route} from '../www/mix-routing.js';
import {compositionOrder,overlapOnStage} from './viewport.mjs';
import {copyAttributes} from '../www/library-tools.js';
import {validateAdjustments} from '../www/adjustments.js';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {checkParents} from '../www/layer-links.js';
import {activePair,isLocked,decibels,syncPairs,lanesOf,roles,laneOf,laneFor,groupsOf,audioRole,stockLanes,activeClips} from '../www/tracks.js';

const fail=(s,status=422)=>{throw Object.assign(Error(s),{status});};
const check=(ok,s)=>{if(!ok)fail(s);};
const validId=id=>typeof id==='string'&&/^[\w-][\w.-]{0,99}$/.test(id)&&!['__proto__','prototype','constructor'].includes(id);
const title=(s,limit=64)=>typeof s==='string'&&s.trim()&&s.length<=limit&&!/[\x00-\x1f]/.test(s);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const optional=(o,fields)=>fields.every(k=>!Object.hasOwn(o,k)||typeof o[k]==='boolean');
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
const laneFields=['id','role','name','locked','hidden','muted','solo','gainDb','pan','sync','compression','color'];
const groupFields=['id','name','kind','members','hidden','muted','gainDb'];
const markers=['id','frame','label','color'];
const validColor=s=>s===undefined||/^#[0-9a-f]{6}$/i.test(s);
export const metaKeys=['lanes','groups','markers','master','catalog','presets'];
export const structureOps=new Set(['catalog','preset','preset-remove','lane-add','lane-update','lane-remove','lane-move','marker','marker-remove','group','ungroup','group-update','master']);

function checkLane(l){
  check(exact(l,laneFields)&&validId(l.id)&&Object.hasOwn(roles,l.role)&&title(l.name),'轨道名称、编号或用途无效。');
  check(optional(l,['locked','muted','hidden','solo','sync'])&&validColor(l.color),'轨道开关或颜色无效。');
  check(finite(l.gainDb??0,-60,12)&&finite(l.pan??0,-100,100)&&finite(l.compression??0,0,100),'轨道混音范围无效。');
  if(!audioRole(l.role))check(!(l.solo||l.gainDb||l.pan||l.compression||l.muted),'文字轨道没有音频总线。');
  if(['music','narration'].includes(l.role))check(!l.hidden,'音轨请用静音。');
}
function checkGroup(g){
  check(exact(g,groupFields)&&validId(g.id)&&title(g.name)&&['link','compound'].includes(g.kind)&&
    optional(g,['muted','hidden'])&&finite(g.gainDb??0,-60,12)&&Array.isArray(g.members)&&g.members.length>=2,'片段组的类型、名称或成员无效。');
}
function checkMarker(m,p){
  check(exact(m,markers)&&validId(m.id)&&Number.isSafeInteger(m.frame)&&m.frame>=0&&m.frame<p.profile.fps*86400&&
    typeof m.label==='string'&&m.label.length<=90&&validColor(m.color),'请提供有效的标记时间和名称。');
}
function mixAffects(c,p,left={},right={}){
  const {buses:a={},...masterA}=left,{buses:b={},...masterB}=right;
  if(!same(masterA,masterB))return true;
  const asset=p.assets?.find(x=>x.id===c.assetId);
  if(c.muted||!asset?.hasAudio)return false;
  const id=route(c,asset);
  const changes=k=>!same(a[k],b[k])||audible(a,k)!==audible(b,k);
  return changes(id)||id==='music'&&c.ducking!==false&&changes('voice');
}
function checkMaster(m){
  try{validateBuses(m?.buses);}catch(e){fail(e.message);}
  check(exact(m,['gainDb','limiter','compression','buses'])&&finite(m.gainDb??0,-60,12)&&finite(m.limiter??-0.35,-24,0)&&finite(m.compression??0,0,100),'主输出混音范围无效。');
}
function entries(list,limit){
  check(Array.isArray(list)&&list.length<=limit,'时间线轨道或标记数量无效。');
  check(new Set(list.map(l=>l?.id)).size===list.length,'时间线有重复编号。');
  return list;
}
function checkCatalog(p){
  const ids=new Set(p.assets?.map(a=>a.id));
  for(const item of entries(p.timeline.catalog??[],10000)){
    check(exact(item,['id','favorite','folder','tags'])&&ids.has(item.id)&&typeof item.favorite==='boolean','素材或收藏状态无效。');
    check((item.folder===''||title(item.folder,48))&&Array.isArray(item.tags)&&item.tags.length<=16&&
      item.tags.every(t=>title(t,30))&&new Set(item.tags).size===item.tags.length,'分箱名称至多 48 字，可设置 16 个不重复标签。');
  }
  const props={video:['pictureAdjust'],sound:['audioAdjust','gain'],text:['style']};
  for(const item of entries(p.timeline.presets??[],128)){
    const {id,name,kind,changes}=item;
    check(exact(item,['id','name','kind','changes'])&&validId(id)&&title(name)&&Object.hasOwn(props,kind)&&
      exact(changes,props[kind])&&props[kind].every(k=>Object.hasOwn(changes,k))&&JSON.stringify(changes).length<=32768,'片段预设无效。');
    if(kind==='text')check(changes.style&&typeof changes.style==='object'&&!Array.isArray(changes.style),'文字样式无效。');
    if(kind==='sound')check(finite(changes.gain,0,8),'预设音量无效。');
    const lut=changes.pictureAdjust?.look?.lut;
    if(lut)check(p.luts?.some(a=>a.sha256===lut),'预设引用的调色表不属于工程。');
    validateAdjustments({track:kind==='sound'?'music':kind==='text'?'caption':'video',...changes},{hasAudio:true});
  }
}

export function checkLayout(p){
  try{checkParents(p.timeline.clips);}catch(e){fail(e.message);}
  checkCatalog(p);
  const {timeline:t}=p;
  const lanes=entries(lanesOf(p),128);
  for(const l of lanes)checkLane(l);
  const index=new Map(lanes.map(l=>[l.id,l]));
  for(const l of stockLanes)check(index.get(l.id)?.role===l.role,'缺少内建用途轨。');
  const clips=new Map();
  for(const c of t.clips){
    check(index.get(laneOf(c))?.role===c.track,'片段的目标轨道与用途不匹配。');
    check(!['busPan','busCompression','laneOrder'].some(k=>Object.hasOwn(c,k)),'轨道参数只允许在混音台或轨道上调整。');
    clips.set(c.id,c);
  }
  const prior=new Set();
  for(const c of t.clips)if(c.cutPair!=null){
    const link=c.cutPair;
    check(exact(link,['kind','left','pre','post','shape'])&&activePair(clips.get(link.left),c)&&
      !prior.has(link.left)&&link.pre+link.post<=5*p.profile.fps&&(!Object.hasOwn(link,'shape')||['tri','qsin'].includes(link.shape)),
      '此操作会拆开双片剪点。请先用剪点手柄还原硬切。');
    prior.add(link.left);
  }
  const members=new Set();
  for(const g of entries(t.groups??[],10000)){
    checkGroup(g);
    for(const id of g.members){
      check(clips.has(id)&&!clips.get(id).soundBinding&&!members.has(id),'组内片段缺失、重复或为绑定音效。');
      members.add(id);
    }
  }
  const frames=new Set();
  for(const m of entries(t.markers??[],10000)){
    checkMarker(m,p);check(!frames.has(m.frame),'同一帧已有标记。');frames.add(m.frame);
  }
  if(t.master!==undefined)checkMaster(t.master);
}

function unlockedGroup(p,group){
  const ids=new Set(group.members);
  if(p.timeline.clips.some(c=>ids.has(c.id)&&(c.locked||laneFor(p,c)?.locked)))fail('组内有锁定片段或锁定轨道。',409);
}

export function changeLayout(p,cmd,actor){
  const t=p.timeline,{op,id}=cmd,user=actor==='user';
  if(op==='catalog'){
    if(!Array.isArray(cmd.items)||!cmd.items.length||cmd.items.length>10000)fail('请提交素材整理项目。');
    const index=new Map((t.catalog||[]).map(item=>[item.id,item]));
    for(const item of cmd.items){
      if(!item||!validId(item.id))fail('素材编号无效。');
      index.set(item.id,structuredClone(item));
    }
    t.catalog=[...index.values()];
    return;
  }
  if(op==='preset'||op==='preset-remove'){
    const items=t.presets??=[];
    const i=items.findIndex(item=>item.id===id);
    if(op==='preset-remove'){
      if(i<0)fail('预设不存在。');
      items.splice(i,1);
    }else{
      if(i>=0)fail('预设编号冲突。');
      const reference=t.clips.find(c=>c.id===cmd.source);
      if(!reference)fail('请选择有效片段。');
      items.push({id:id??randomUUID(),name:cmd.name,...copyAttributes(reference)});
    }
    return;
  }
  if(op.startsWith('lane-')){
    const lanes=t.lanes??=structuredClone(stockLanes);
    const pos=lanes.findIndex(l=>l.id===id),lane=lanes[pos];
    if(op==='lane-add'){
      const item=structuredClone(cmd.lane);checkLane(item);
      if(item.locked&&!user)fail('锁定轨道仅限用户操作。',409);
      if(lanes.some(l=>l.id===item.id))fail('该轨道编号已存在。',409);
      const at=cmd.index??lanes.length;
      check(Number.isInteger(at)&&at>=0&&at<=lanes.length,'请选择有效的插入位置。');
      lanes.splice(at,0,item);return;
    }
    if(!lane)fail('轨道已改变，请刷新。',409);
    if(lane.locked&&!(user&&op==='lane-update'&&cmd.changes?.locked===false&&Object.keys(cmd.changes).length===1))
      fail('请先解锁轨道「'+lane.name+'」。',409);
    if(op==='lane-update'){
      const patch=cmd.changes;
      check(exact(patch,laneFields.slice(2)),'轨道用途和编号不能更改。');
      if('locked' in patch&&!user)fail('锁定轨道仅限用户操作。',409);
      const next={...lane,...patch};checkLane(next);lanes[pos]=next;
    }else if(op==='lane-remove'){
      if(stockLanes.some(l=>l.id===id))fail('内建轨道用于自动剪辑，请保留此轨。');
      if(t.clips.some(c=>laneOf(c)===id))fail('请先将轨道内的片段移走。',409);
      lanes.splice(pos,1);
    }else{
      check(Number.isInteger(cmd.index)&&cmd.index>=0&&cmd.index<lanes.length,'轨道位置无效。');
      const crossed=lanes.slice(Math.min(pos,cmd.index),Math.max(pos,cmd.index)+1);
      if(crossed.some(l=>l.role===lane.role&&l.locked))fail('无法跨过已锁定的同类轨道。',409);
      lanes.splice(pos,1);lanes.splice(cmd.index,0,lane);
    }
  }else if(op==='master'){
    check(exact(cmd.changes,['gainDb','limiter','compression','buses']),'无效的主输出设置。');
    const mix={...t.master,...cmd.changes};checkMaster(mix);t.master=mix;
  }else if(op==='marker'||op==='marker-remove'){
    const list=t.markers??=[];
    if(op==='marker'){
      const item=structuredClone(cmd.marker);checkMarker(item,p);
      const i=list.findIndex(m=>m.id===item.id);
      if(i<0)list.push(item);else list[i]=item;
      list.sort((a,b)=>a.frame-b.frame);
    }else{
      const i=list.findIndex(m=>m.id===id);
      if(i<0)fail('该标记已删除。',409);list.splice(i,1);
    }
  }else{
    const groups=t.groups??=[];
    if(op==='group'){
      const g=structuredClone(cmd.group);checkGroup(g);unlockedGroup(p,g);
      const available=new Set(t.clips.filter(c=>!c.soundBinding).map(c=>c.id));
      for(const prev of groups)for(const k of prev.members)available.delete(k);
      check(!groups.some(prev=>prev.id===g.id)&&g.members.every(id=>available.delete(id)),'关联的编号重复或片段不在可用选区。');
      groups.push(g);return;
    }
    const index=groups.findIndex(g=>g.id===id),g=groups[index];
    if(!g)fail('片段组已改变，请刷新。',409);
    unlockedGroup(p,g);
    if(op==='ungroup')groups.splice(index,1);
    else{
      check(exact(cmd.changes,['name','muted','hidden','gainDb']),'组内成员需要重新编组。');
      const next={...g,...cmd.changes};checkGroup(next);groups[index]=next;
    }
  }
}

// Extract only timing fields. Other inspector changes are private to the side
// that was edited, e.g. a gain must never be pasted onto the muted picture.
const clocks=['sourceIn','duration','timeMap','sampleWindow','speed'];
function pairOperation(cmd,live,actor){
  if(['time-map','speed','trim','split'].includes(cmd.op))return cmd;
  const clip=live.get(cmd.id);
  const independent=cmd.individual===true&&actor==='user';
  if(cmd.op==='remove'&&!independent)return {op:'remove',id:cmd.id};
  if(cmd.op==='move'&&!independent)return {op:'move',id:cmd.id,start:cmd.start};
  if(cmd.op!=='update'||!cmd.changes)return;
  if(cmd.changes.assetId!==undefined&&clip?.assetId!==cmd.changes.assetId)
    return {op:'replace-source',id:cmd.id};
  const keys=independent?clocks:[...clocks,'start'],changes={};
  for(const key of keys)if(Object.hasOwn(cmd.changes,key))changes[key]=cmd.changes[key];
  if(Object.keys(changes).length)return {op:'update',id:cmd.id,changes};
}
function mirrorTiming(pairs,timing,extras){
  const pending=[...pairs],done=new Set();
  const comparable=({id,newId,...cmd})=>cmd;
  for(const [v,a] of pending){
    if(done.has(v)||done.has(a)||v===a)fail('同期声和画面的分割编号重复。');
    done.add(v);done.add(a);
    const picture=timing.get(v),sound=timing.get(a);
    if(picture&&sound&&!same(picture.map(e=>comparable(e.cmd)),sound.map(e=>comparable(e.cmd))))
      fail('关联的同期声和画面须使用相同的剪点、原片入点和速度，需要单独调整请先解除关联。');
    for(const [i,{cmd,order}] of (picture||sound||[]).entries()){
      if(cmd.op==='replace-source')fail('请先解除画面与同期声的关联，再单独替换原片。');
      const copy={...cmd,id:picture?a:v};
      if(cmd.op==='split'){
        if(!cmd.newId)fail('分割需要新片段编号。');
        copy.newId=randomUUID();
        pending.push([picture?.[i].cmd.newId??copy.newId,sound?.[i].cmd.newId??copy.newId]);
      }
      if(!picture||!sound)extras.push({order,cmd:copy});
    }
  }
}

// A normal move follows sync partners even if combined with a color edit or
// expressed as update.start. Range edits already address every survivor.
export function linkedMoves(p,commands,actor){
  if(!groupsOf(p).length)return commands;
  const live=new Map(p.timeline.clips.map(c=>[c.id,c])),edits=new Map(),manual=new Set(),removed=new Set();
  const result=[...commands];
  const retime=new Map(),extras=[];
  for(const [order,cmd] of commands.entries()){
    if(!cmd)continue;
    if(cmd.op==='ungroup')removed.add(cmd.id);
    const op=pairOperation(cmd,live,actor);
    if(op){
      if(!retime.has(cmd.id))retime.set(cmd.id,[]);
      retime.get(cmd.id).push({cmd:op,order});
    }
    const start=cmd.op==='move'?cmd.start:cmd.op==='update'?cmd.changes?.start:undefined;
    if(start===undefined||!live.has(cmd.id))continue;
    if(actor==='user'&&cmd.individual===true){manual.add(cmd.id);continue;}
    edits.set(cmd.id,start-live.get(cmd.id).start);
  }
  for(const group of groupsOf(p)){
    if(removed.has(group.id))continue;
    const pairs=retime.size?syncPairs(p,group,live):[];
    mirrorTiming(pairs,retime,extras);
    const mirrored=new Set(pairs.filter(([a,b])=>edits.has(a)||edits.has(b)).flat());
    const deltas=group.members.filter(k=>edits.has(k)).map(k=>edits.get(k));
    if(!deltas.length)continue;
    if(!deltas.every(n=>n===deltas[0]))fail('关联片段应按相同距离移动，若要单独调整请先解除关联。');
    if(!deltas[0])continue;
    for(const id of group.members)if(!edits.has(id)&&!manual.has(id)&&!mirrored.has(id)&&live.has(id))
      result.push({op:'move',id,start:live.get(id).start+deltas[0]});
  }
  // Mirror time edits in the same order, including references to the newly
  // allocated right sides of earlier splits in the same batch.
  return [...result,...extras.sort((a,b)=>a.order-b.order).map(e=>e.cmd)];
}
export function reconcileGroups(p,commands){
  if(!p.timeline.groups?.length)return;
  const clips=new Map(p.timeline.clips.map(c=>[c.id,c]));
  const splits=commands.filter(c=>c.op==='split');
  p.timeline.groups=p.timeline.groups.flatMap(g=>{
    const members=new Set(g.members),cuts=new Set();
    for(const cut of splits)if(members.has(cut.id)){
      members.add(cut.newId);
      // Earlier ripples in the same transaction can move this entire pair.
      const right=clips.get(cut.newId);
      if(right)cuts.add(right.start);
    }
    const remain=[...members].filter(id=>clips.has(id));
    if(remain.length<2){
      // Removing a member during isolated editing dissolves a two-clip
      // group. A surviving clip must not suddenly become visible or audible.
      const survivor=clips.get(remain[0]);
      if(survivor&&(g.hidden||g.muted||g.gainDb)){
        if(isLocked(p,survivor))fail('移除成员会影响已锁定的片段组。',409);
        if(g.hidden)survivor.hidden=true;
        if(g.muted&&audioRole(survivor.track))survivor.muted=true;
        if(g.gainDb&&audioRole(survivor.track)){
          const gain=(survivor.gain??1)*decibels(g.gainDb);
          if(gain>16)fail('解散后单段音量超过上限，请先调低组音量。');
          survivor.gain=gain;
        }
      }
      return [];
    }
    // Cutting a linked picture and its sync sound together creates two independent
    // pairs. A one-sided cut or an insert that closes a gap keeps the group intact.
    const points=[...cuts].filter(at=>remain.every(id=>{
      const c=clips.get(id);return c.start>=at||c.start+c.duration<=at;
    })).sort((a,b)=>a-b);
    const bins=Array.from({length:points.length+1},()=>[]);
    for(const id of remain)bins[points.filter(n=>n<=clips.get(id).start).length].push(id);
    if(bins.some(list=>list.length<2))return [{...g,members:remain}];
    return bins.map((parts,i)=>({...g,id:i?randomUUID():g.id,members:parts}));
  });
}
export function protectTracks(before,p,actor='user'){
  if(actor!=='user'){
    const previous=activeClips({timeline:before}),next=activeClips(p),current=new Map(next.map(c=>[c.id,c]));
    // Adjustment layers are stored on graphic lanes, but operate on the entire
    // composited video. Compare only the ordered stack over a protected window.
    const stack=clips=>compositionOrder(clips.filter(c=>c.adjustment&&!c.hidden&&c.enabled!==false&&c.pictureAdjust?.opacity!==0));
    const left=stack(previous),right=stack(next);
    const pictures=clips=>compositionOrder(clips.filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false));
    const top=previous.some(c=>c.track==='video'&&c.locked)?[pictures(previous),pictures(next)]:null;
    const covering=(layers,c)=>{
      const front=layers.slice(layers.findIndex(v=>v.id===c.id)+1);
      return front.filter(v=>v.start<c.start+c.duration&&c.start<v.start+v.duration&&overlapOnStage(c,v,p.profile)).map(v=>v.id);
    };
    const over=(layers,c)=>layers.filter(a=>a.start<c.start+c.duration&&c.start<a.start+a.duration)
      .map(({laneOrder,...values})=>values);
    for(const c of previous){
      if(!c.locked)continue;
      if(c.track==='video'&&!c.hidden&&c.enabled!==false&&!same(covering(top[0],c),covering(top[1],c)))
        fail('上层画面变化会改变已锁定镜头的可见范围。',409);
      if(c.track==='video'&&!c.hidden&&c.enabled!==false&&(left.length||right.length)&&!same(over(left,c),over(right,c)))
        fail('调节层将改变已锁定镜头的画面，请避开其区间。',409);
      if(!same(c,current.get(c.id))||audioRole(c.track)&&mixAffects(c,p,before.master,p.timeline.master))
        fail('该操作会改变已锁定片段的输出。',409);
    }
  }
  // Also run after implicit sound regeneration and on history replay.
  const old=new Map(before.clips.map(c=>[c.id,c])),now=new Map(p.timeline.clips.map(c=>[c.id,c]));
  for(const b of now.values()){
    const left=b.cutPair?.left;
    if(left&&old.has(left)&&!same(old.get(b.id)?.cutPair,b.cutPair)&&isLocked({timeline:before},old.get(left)))
      fail('请先解锁相邻镜头或声音。',409);
  }
  for(const b of before.clips){
    const link=b.cutPair;if(!link)continue;
    const oldA=old.get(link.left),a=now.get(link.left),next=now.get(b.id);
    if(!next&&!a)continue;
    if(!next||!a&&!activePair(now.get(next.cutPair?.left),next))fail('请先还原硬切，再单独移除转场一侧。',409);
    const pairChanged=!same(link,next.cutPair)||link.kind==='transition'&&!same(b.transition,next.transition);
    if(!pairChanged)continue;
    if(isLocked({timeline:before},oldA)||isLocked({timeline:before},b))fail('请先解锁剪点两侧的片段和轨道。',409);
    if(!next.cutPair&&(a.start+a.duration!==next.start||link.kind==='transition'&&next.transition))
      fail('请从双片剪点还原硬切。',409);
  }
  const locked=new Set(lanesOf({timeline:before}).filter(l=>l.locked).map(l=>l.id));
  const remaining=new Set(lanesOf(p).filter(l=>l.locked).map(l=>l.id));
  for(const id of locked){
    if(!remaining.has(id))continue;
    for(const c of [...old.values(),...now.values()])if(laneOf(c)===id&&!same(old.get(c.id),now.get(c.id)))
      fail('修改会影响已锁定的轨道或绑定声音。',409);
  }
  for(const g of before.groups||[]){
    if(!g.members.some(id=>old.get(id)?.locked||old.has(id)&&locked.has(laneOf(old.get(id)))))continue;
    if(!g.members.every(id=>same(old.get(id),now.get(id))||same({...old.get(id),locked:false},now.get(id))))
      fail('不能间接移动已锁定的组内成员。',409);
  }
}
