import {graphicKeys} from './clip-automation.js';
import {localKeys,sample} from './envelopes.js';

const visualTracks=new Set(['video','graphic','caption']);
export const movableLayer=c=>!!c&&visualTracks.has(c.track)&&!c.adjustment;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const precision=n=>Math.round(n*1e6)/1e6;
const axes=['x','y','opacity','rotation','scale'];
const defaults={x:0,y:0,opacity:1,rotation:0,scale:1};

export function checkParents(clips){
  const live=new Map(clips.map(c=>[c.id,c]));
  for(const c of clips){
    if(c.parentId==null)continue;
    const ids=new Set([c.id]);
    let parent=c;
    while(parent.parentId!=null){
      if(ids.has(parent.parentId))throw Error('父子图层不能构成循环。');
      if(ids.size>8)throw Error('父子关系最多连接八层。');
      ids.add(parent.parentId);
      const next=live.get(parent.parentId);
      if(!next)throw Error('父图层不存在。请先解除子图层的跟随，或一并删除。');
      if(!movableLayer(parent)||!movableLayer(next))throw Error('请选择画面、字幕或图形图层。');
      parent=next;
    }
  }
}

// Follow motion around each layer's own anchor. Linking does not snap a
// title to the parent or make its source in/out follow the parent's trim.
function baseMotion(c){
  if(c.track==='video'||c.motion){
    const channels=['offsetX','offsetY','opacity','rotation','scale'];
    const keys=channels.map(k=>localKeys(c,k));
    return {times:keys.flat().map(k=>k.frame),read:f=>({
      x:sample(keys[0],f)/100,y:sample(keys[1],f)/100,opacity:sample(keys[2],f,100)/100,
      rotation:sample(keys[3],f),scale:sample(keys[4],f,100)/100
    })};
  }
  const keys=graphicKeys(c),x=c.geometry?.x??.5,y=c.geometry?.y??(c.track==='caption'?.86:.28);
  return {times:keys.map(k=>k.frame),read:f=>{
    const i=Math.max(0,keys.findLastIndex(k=>k.frame<=f)),a=keys[i],b=keys[i+1]||a;
    const t=clamp((f-a.frame)/Math.max(1,b.frame-a.frame),0,1);
    const out=Object.fromEntries(axes.map(k=>[k,a[k]+(b[k]-a[k])*t]));
    return {...out,x:out.x-x,y:out.y-y};
  }};
}
function localMotion(c){
  const base=baseMotion(c);
  if(!c.followPath?.length)return base;
  const times=c.followPath.map(k=>k.frame);
  const x=c.followPath.map(k=>({frame:k.frame,value:k.x})),y=c.followPath.map(k=>({frame:k.frame,value:k.y}));
  return {times:[...base.times,...times],read:f=>{
    const v=base.read(f);
    return {...v,x:v.x+sample(x,f),y:v.y+sample(y,f)};
  }};
}
function reduce(rows,limit){
  const selected=new Set([0,rows.length-1]);
  while(selected.size<Math.min(limit,rows.length)){
    const indices=[...selected].sort((a,b)=>a-b);
    let max=1,pick;
    for(let i=1;i<indices.length;i++){
      const a=rows[indices[i-1]],b=rows[indices[i]];
      for(let j=indices[i-1]+1;j<indices[i];j++){
        const v=rows[j],t=(v.frame-a.frame)/(b.frame-a.frame);
        for(const k of axes){
          const err=Math.abs(v[k]-a[k]-(b[k]-a[k])*t)*(k==='rotation'?8:2048);
          if(err>max){max=err;pick=j;}
        }
      }
    }
    if(pick==null)break;
    selected.add(pick);
  }
  return [...selected].sort((a,b)=>a-b).map(i=>rows[i]);
}

export function linkedLayers(clips){
  if(!clips.some(c=>c.parentId!=null||c.followPath?.length))return clips;
  checkParents(clips);
  const byId=new Map(clips.map(c=>[c.id,c])),cache=new Map();
  return clips.map(c=>{
    if(c.parentId==null&&!c.followPath?.length)return c;
    const inputs=[],edges=new Set([0,c.duration]);
    for(let item=c;item;item=byId.get(item.parentId)){
      if(!cache.has(item.id))cache.set(item.id,localMotion(item));
      const {times,read}=cache.get(item.id),offset=item.start-c.start;
      inputs.push(f=>read(f-offset));
      for(const t of times)if(t+offset>=0&&t+offset<=c.duration){
        edges.add(t+offset);if(t+offset>0)edges.add(t+offset-1);
      }
    }
    const order=[...edges].sort((a,b)=>a-b);
    for(let i=1;i<order.length;i++){
      const span=order[i]-order[i-1],count=Math.min(16,span);
      for(let k=1;k<count;k++)edges.add(order[i-1]+Math.round(span*k/count));
    }
    const video=c.track==='video'||c.motion;
    const rows=reduce([...edges].sort((a,b)=>a-b).map(frame=>{
      const out={frame,...defaults};
      for(const at of inputs){
        const v=at(frame);
        out.x+=v.x;out.y+=v.y;out.rotation+=v.rotation;out.scale*=v.scale;out.opacity*=v.opacity;
      }
      return out;
    }),video?48:128);
    if(!video){
      const x=c.geometry?.x??.5,y=c.geometry?.y??(c.track==='caption'?.86:.28);
      return {...c,...c.track==='caption'&&{portraitPlacement:'free'},keyframes:rows.map(k=>({...k,
        x:precision(k.x+x),y:precision(k.y+y),scale:clamp(k.scale,.01,10)}))};
    }
    const envelope={...c.envelope};
    for(const [k,key,unit,max] of [['x','offsetX',100,100],['y','offsetY',100,100],['rotation','rotation',1,360],
      ['scale','scale',100,300],['opacity','opacity',100,100]]){
      delete envelope[key];
      if(rows.some(row=>row[k]!==defaults[k]))envelope[key]=rows.map(row=>({
        frame:row.frame+(envelope.offset||0),value:precision(clamp(row[k]*unit,k==='scale'?5:k==='opacity'?0:-max,max)),ease:'linear'
      }));
    }
    if(c.motion)return {...c,parentMotion:envelope};
    return {...c,envelope};
  });
}

export function parentPlan(p,id,parentId){
  const c=p.timeline.clips.find(c=>c.id===id);
  if(!movableLayer(c))throw Error('请选择一个可运动的画面、图形或字幕。');
  if(parentId!==null&&typeof parentId!=='string')throw Error('请选择父图层，或传 null 解除跟随。');
  checkParents(p.timeline.clips.map(k=>k.id===id?{...k,parentId}:k));
  return [{op:'update',id,changes:{parentId}}];
}

// Copies share references only within the copy. A new taker must not inherit
// a link to an old soundtrack or a parent from a previous paste.
export function cloneLayers(clips,groups,start){
  if(!Number.isSafeInteger(start)||start<0||!clips.length)throw Error('请指定起始帧和至少一个片段。');
  const copies=structuredClone(clips),origin=Math.min(...clips.map(c=>c.start));
  const ids=new Map(copies.map(c=>[c.id,crypto.randomUUID()]));
  const takes=new Map();
  for(const c of copies){
    c.id=ids.get(c.id);
    c.start+=start-origin;c.locked=false;
    if(Number.isFinite(c.actionFrame))c.actionFrame+=start-origin;
    delete c.stackOrigin;delete c.soundBinding;
    if(c.parentId){
      if(ids.has(c.parentId))c.parentId=ids.get(c.parentId);else delete c.parentId;
    }
    if(c.cutPair){
      if(ids.has(c.cutPair.left))c.cutPair.left=ids.get(c.cutPair.left);else delete c.cutPair;
    }
    if(c.syncTake){
      if(!takes.has(c.syncTake))takes.set(c.syncTake,crypto.randomUUID());
      c.syncTake=takes.get(c.syncTake);
    }
    if(c.speechGroup)c.speechGroup=ids.get(c.speechGroup)||c.id;
  }
  return {clips:copies,groups:groups.map(g=>({...g,id:crypto.randomUUID(),members:g.members.map(k=>ids.get(k)).filter(Boolean)})).filter(g=>g.members.length>=2)};
}
export function instancePlan(p,{groupId,start}){
  const g=p.timeline.groups?.find(g=>g.id===groupId&&g.kind==='compound');
  if(!g)throw Error('请先选择复合片段。');
  const items=p.timeline.clips.filter(c=>g.members.includes(c.id)&&!c.soundBinding);
  const {clips,groups}=cloneLayers(items,[g],start);
  if(!groups.length)throw Error('没有可复用的复合片段成员。');
  return [...clips.map(clip=>({op:'add',clip})),...groups.map(group=>({op:'group',group}))];
}
